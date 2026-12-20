package main

import (
	"bufio"
	"bytes"
	"encoding/csv"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// importCSV validates the complete file before committing any transactions.
func importCSV(db *gorm.DB) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		ctx.Request.Body = http.MaxBytesReader(ctx.Writer, ctx.Request.Body, 2<<20)
		input := bufio.NewReader(ctx.Request.Body)
		if prefix, _ := input.Peek(3); bytes.Equal(prefix, []byte{0xef, 0xbb, 0xbf}) {
			_, _ = input.Discard(3)
		}
		reader := csv.NewReader(input)
		reader.Comma = ';'
		reader.FieldsPerRecord = 5
		header, err := reader.Read()
		if err != nil || strings.Join(header, ";") != "Дата;Тип;Категория;Счёт;Сумма, ₽" {
			fail(ctx, http.StatusBadRequest, "invalid_csv_header")
			return
		}
		records, err := reader.ReadAll()
		if err != nil || len(records) == 0 || len(records) > 1000 {
			fail(ctx, http.StatusBadRequest, "invalid_csv_size")
			return
		}
		owner := profileID(ctx)
		conn := db.WithContext(ctx.Request.Context())
		var categories []Category
		var wallets []Wallet
		if conn.Find(&categories).Error != nil || conn.Where("profile_id = ?", owner).Find(&wallets).Error != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		categoryIDs := make(map[string]uint)
		for _, category := range categories {
			categoryIDs[category.Type+"\x00"+category.Name] = category.ID
		}
		walletIDs := make(map[string]uint)
		for _, wallet := range wallets {
			walletIDs[wallet.Name] = wallet.ID
		}
		items := make([]Transaction, 0, len(records))
		for index, row := range records {
			kind := ""
			switch strings.TrimSpace(row[1]) {
			case "Доход":
				kind = "income"
			case "Расход":
				kind = "expense"
			}
			date, valid := ledgerDate(strings.TrimSpace(row[0]))
			name := strings.TrimSpace(row[2])
			wallet := strings.TrimSpace(row[3])
			amount := strings.ReplaceAll(strings.TrimSpace(row[4]), ",", ".")
			parts := strings.Split(amount, ".")
			var minor int64
			if len(parts) <= 2 && len(parts[0]) > 0 && len(parts[0]) <= 8 {
				digits := parts[0]
				if len(parts) == 1 {
					digits += "00"
				} else if len(parts[1]) == 1 {
					digits += parts[1] + "0"
				} else if len(parts[1]) == 2 {
					digits += parts[1]
				} else {
					digits = ""
				}
				if digits != "" && strings.Trim(digits, "0123456789") == "" {
					minor, _ = strconv.ParseInt(digits, 10, 64)
				}
			}
			categoryID := categoryIDs[kind+"\x00"+name]
			walletID := walletIDs[wallet]
			if !valid || kind == "" || !utf8.ValidString(name) || categoryID == 0 || walletID == 0 || minor < 1 || minor > 1000000000 {
				ctx.JSON(http.StatusBadRequest, gin.H{"error": "invalid_csv_row", "row": index + 2})
				return
			}
			items = append(items, Transaction{ProfileID: owner, WalletID: &walletID, CategoryID: categoryID, Currency: "RUB", Type: kind, AmountMinor: minor, OccurredOn: date})
		}
		err = protectedWrite(conn, owner, func(tx *gorm.DB) error {
			return tx.CreateInBatches(&items, 200).Error
		})
		if errors.Is(err, errOverdraft) {
			fail(ctx, http.StatusConflict, "insufficient_funds")
			return
		}
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusCreated, gin.H{"count": len(items)})
	}
}
