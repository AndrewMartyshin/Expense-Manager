package main

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type openingWallet struct {
	Name         string `json:"name"`
	BalanceMinor *int64 `json:"balance_minor"`
}

func registerOnboarding(group *gin.RouterGroup, db *gorm.DB) {
	group.GET("/onboarding", func(ctx *gin.Context) {
		var account Account
		if err := db.WithContext(ctx.Request.Context()).First(&account, "profile_id = ?", profileID(ctx)).Error; err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusOK, gin.H{"pending": account.SetupPending})
	})
	group.POST("/onboarding", func(ctx *gin.Context) {
		ctx.Request.Body = http.MaxBytesReader(ctx.Writer, ctx.Request.Body, 16384)
		var input struct {
			Wallets []openingWallet `json:"wallets"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil || len(input.Wallets) > 50 {
			fail(ctx, http.StatusBadRequest, "invalid_opening_wallets")
			return
		}
		seen := make(map[string]bool)
		for i := range input.Wallets {
			wallet := &input.Wallets[i]
			wallet.Name = strings.TrimSpace(wallet.Name)
			if wallet.Name == "" || utf8.RuneCountInString(wallet.Name) > 80 || strings.ContainsFunc(wallet.Name, unicode.IsControl) || wallet.BalanceMinor == nil || *wallet.BalanceMinor < -1000000000 || *wallet.BalanceMinor > 1000000000 || seen[wallet.Name] {
				fail(ctx, http.StatusBadRequest, "invalid_opening_wallets")
				return
			}
			seen[wallet.Name] = true
		}
		owner := profileID(ctx)
		err := db.WithContext(ctx.Request.Context()).Transaction(func(tx *gorm.DB) error {
			var profile Profile
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&profile, owner).Error; err != nil {
				return err
			}
			var account Account
			if err := tx.First(&account, "profile_id = ?", owner).Error; err != nil {
				return err
			}
			if !account.SetupPending {
				return nil
			}
			var categories []Category
			if err := tx.Where("code IN ?", []string{"opening_income", "opening_expense"}).Find(&categories).Error; err != nil {
				return err
			}
			ids := make(map[string]uint)
			for _, category := range categories {
				ids[category.Type] = category.ID
			}
			date, err := time.Parse(time.DateOnly, time.Now().UTC().Add(3*time.Hour).Format(time.DateOnly))
			if err != nil {
				return err
			}
			for _, opening := range input.Wallets {
				var wallet Wallet
				if opening.Name == defaultWalletName {
					if err := tx.Where("profile_id = ? AND name = ?", owner, defaultWalletName).First(&wallet).Error; err != nil {
						return err
					}
				} else {
					wallet = Wallet{ProfileID: owner, Name: opening.Name}
					if err := tx.Create(&wallet).Error; err != nil {
						return err
					}
				}
				amount := *opening.BalanceMinor
				if amount != 0 {
					kind := "income"
					if amount < 0 {
						kind = "expense"
						amount = -amount
					}
					entry := Transaction{ProfileID: owner, WalletID: &wallet.ID, CategoryID: ids[kind], Currency: "RUB", Type: kind, AmountMinor: amount, OccurredOn: date, Description: "Начальный остаток"}
					if err := tx.Create(&entry).Error; err != nil {
						return err
					}
				}
			}
			if profile.PreventOverdraft {
				if err := checkBalances(tx, owner); err != nil {
					return err
				}
			}
			return tx.Model(&account).Update("setup_pending", false).Error
		})
		switch {
		case errors.Is(err, errOverdraft):
			fail(ctx, http.StatusConflict, "insufficient_funds")
		case errors.Is(err, gorm.ErrDuplicatedKey):
			fail(ctx, http.StatusConflict, "wallet_name_taken")
		case err != nil:
			fail(ctx, http.StatusInternalServerError, "db error")
		default:
			ctx.JSON(http.StatusOK, gin.H{"pending": false})
		}
	})
}
