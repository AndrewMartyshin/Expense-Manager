package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type uiItem struct {
	WalletID    uint      `json:"wallet_id"`
	ID          string    `json:"id"`
	Category    string    `json:"category"`
	Type        string    `json:"type"`
	AmountMinor int64     `json:"amount_minor"`
	Date        string    `json:"date"`
	CreatedAt   time.Time `json:"created_at"`
}

func seedUI(db *gorm.DB) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&Currency{Code: "RUB", Name: "Рубль", MinorUnits: 2}).Error; err != nil {
			return err
		}
		categories := []Category{
			{Code: "opening_income", Name: "Начальный остаток", Type: "income"},
			{Code: "opening_expense", Name: "Начальный остаток", Type: "expense"},
			{Code: "uncategorized_income", Name: "Без категории", Type: "income"},
			{Code: "uncategorized_expense", Name: "Без категории", Type: "expense"},
			{Code: "salary", Name: "Зарплата", Type: "income"},
			{Code: "freelance", Name: "Подработка", Type: "income"},
			{Code: "gifts", Name: "Подарки", Type: "income"},
			{Code: "other_income", Name: "Прочие доходы", Type: "income"},
			{Code: "groceries", Name: "Продукты", Type: "expense"},
			{Code: "transport", Name: "Транспорт", Type: "expense"},
			{Code: "housing", Name: "Жильё", Type: "expense"},
			{Code: "health", Name: "Здоровье", Type: "expense"},
			{Code: "entertainment", Name: "Развлечения", Type: "expense"},
			{Code: "education", Name: "Образование", Type: "expense"},
			{Code: "clothing", Name: "Одежда", Type: "expense"},
			{Code: "other_expense", Name: "Прочие расходы", Type: "expense"},
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&categories).Error
	})
}

func uiPeriod(ctx *gin.Context, query *gorm.DB) (*gorm.DB, bool) {
	from, to := ctx.Query("date_from"), ctx.Query("date_to")
	for _, value := range []string{from, to} {
		if value != "" {
			if _, err := time.Parse(time.DateOnly, value); err != nil {
				fail(ctx, 400, "invalid date")
				return nil, false
			}
		}
	}
	if from != "" && to != "" && from > to {
		fail(ctx, 400, "invalid period")
		return nil, false
	}
	if from != "" {
		query = query.Where("occurred_on >= ?", from)
	}
	if to != "" {
		query = query.Where("occurred_on <= ?", to)
	}
	return query, true
}

func registerUI(group *gin.RouterGroup, db *gorm.DB) {
	ledger := func(ctx *gin.Context) *gorm.DB {
		return db.WithContext(ctx.Request.Context()).Table("transactions AS t").Joins("JOIN categories AS c ON c.id = t.category_id").Where("t.profile_id = ? AND t.currency = ?", profileID(ctx), "RUB")
	}
	group.GET("/transactions", func(ctx *gin.Context) {
		query, ok := uiPeriod(ctx, ledger(ctx))
		if !ok {
			return
		}
		query, ok = walletFilter(ctx, query)
		if !ok {
			return
		}
		if category := ctx.Query("category"); category != "" {
			query = query.Where("c.code IN ?", strings.Split(category, ","))
		}
		order := "t.occurred_on DESC, t.id DESC"
		if ctx.Query("sort") == "asc" {
			order = "t.occurred_on ASC, t.id ASC"
		}
		items := []uiItem{}
		err := query.Select("t.id::text AS id, t.wallet_id, c.code AS category, t.type, t.amount_minor, to_char(t.occurred_on, 'YYYY-MM-DD') AS date, t.created_at").Order(order).Scan(&items).Error
		if err != nil {
			fail(ctx, 500, "db error")
			return
		}
		ctx.JSON(200, gin.H{"items": items, "count": len(items)})
	})
	group.GET("/balance", func(ctx *gin.Context) {
		var totals struct{ Income, Expense int64 }
		err := ledger(ctx).Select("COALESCE(SUM(t.amount_minor) FILTER (WHERE t.type = 'income'), 0) AS income, COALESCE(SUM(t.amount_minor) FILTER (WHERE t.type = 'expense'), 0) AS expense").Scan(&totals).Error
		if err != nil {
			fail(ctx, 500, "db error")
			return
		}
		ctx.JSON(200, gin.H{"income_minor": totals.Income, "expense_minor": totals.Expense, "balance_minor": totals.Income - totals.Expense})
	})
	group.GET("/summary", func(ctx *gin.Context) {
		query, ok := uiPeriod(ctx, ledger(ctx))
		if !ok {
			return
		}
		items := []struct {
			Entries     int64  `json:"-"`
			Type        string `json:"type"`
			Category    string `json:"category"`
			AmountMinor int64  `json:"amount_minor"`
		}{}
		err := query.Select("t.type, c.code AS category, SUM(t.amount_minor) AS amount_minor, COUNT(*) AS entries").Group("t.type, c.code").Order("t.type, c.code").Scan(&items).Error
		if err != nil {
			fail(ctx, 500, "db error")
			return
		}
		var count int64
		for _, item := range items {
			count += item.Entries
		}
		ctx.JSON(200, gin.H{"items": items, "count": count})
	})
	group.POST("/transactions/import", importCSV(db))
	group.POST("/transactions", func(ctx *gin.Context) {
		var input struct {
			WalletID       *uint  `json:"wallet_id" binding:"omitempty,min=1,max=9223372036854775807"`
			IdempotencyKey string `json:"idempotency_key" binding:"max=120"`
			Category       string `json:"category" binding:"required"`
			Type           string `json:"type" binding:"oneof=income expense"`
			Date           string `json:"date" binding:"required"`
			AmountMinor    int64  `json:"amount_minor" binding:"min=1,max=1000000000"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil {
			fail(ctx, 400, "invalid transaction")
			return
		}
		date, valid := ledgerDate(input.Date)
		if !valid {
			fail(ctx, 400, "invalid date")
			return
		}
		var category Category
		conn := db.WithContext(ctx.Request.Context())
		err := conn.Where("code = ? AND type = ?", input.Category, input.Type).First(&category).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(ctx, 400, "invalid category")
			return
		}
		if err != nil {
			fail(ctx, 500, "db error")
			return
		}
		walletID, ok := transactionWallet(ctx, conn, input.WalletID)
		if !ok {
			return
		}
		item := Transaction{WalletID: walletID, ProfileID: profileID(ctx), CategoryID: category.ID, Currency: "RUB", Type: input.Type, AmountMinor: input.AmountMinor, OccurredOn: date}
		if input.IdempotencyKey != "" {
			item.IdempotencyKey = &input.IdempotencyKey
		}
		returning := clause.Returning{Columns: []clause.Column{
			{Name: "id"},
			{Name: "created_at"},
		}}
		err = protectedWrite(conn, profileID(ctx), func(tx *gorm.DB) error {
			return tx.Clauses(returning).Create(&item).Error
		})
		if errors.Is(err, errOverdraft) {
			fail(ctx, http.StatusConflict, "insufficient_funds")
			return
		}
		status := http.StatusCreated
		if errors.Is(err, gorm.ErrDuplicatedKey) && input.IdempotencyKey != "" {
			existing, found := findByIdempotencyKey(conn, profileID(ctx), input.IdempotencyKey)
			if !found {
				fail(ctx, http.StatusInternalServerError, "db error")
				return
			}
			if existing.Type != input.Type || existing.Currency != "RUB" || existing.CategoryID != category.ID ||
				existing.WalletID == nil || *existing.WalletID != *walletID || existing.AmountMinor != input.AmountMinor ||
				existing.OccurredOn.Format(time.DateOnly) != input.Date {
				fail(ctx, http.StatusConflict, "transaction_key_conflict")
				return
			}
			item = existing
			status = http.StatusOK
			err = nil
		}
		if err != nil {
			fail(ctx, 500, "db error")
			return
		}
		ctx.JSON(status, uiItem{WalletID: *walletID, ID: strconv.FormatUint(uint64(item.ID), 10), Category: category.Code, Type: item.Type, AmountMinor: item.AmountMinor, Date: input.Date, CreatedAt: item.CreatedAt})
	})
	group.PATCH("/transactions/:id/category", func(ctx *gin.Context) {
		id, ok := parseID(ctx, "id")
		if !ok {
			return
		}
		var input struct {
			Category string `json:"category" binding:"required,max=100"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil {
			fail(ctx, http.StatusBadRequest, "invalid category")
			return
		}
		conn := db.WithContext(ctx.Request.Context())
		var item Transaction
		err := conn.Where("id = ? AND profile_id = ? AND currency = ?", id, profileID(ctx), "RUB").First(&item).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(ctx, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		var category Category
		err = conn.Where("code = ? AND type = ?", input.Category, item.Type).First(&category).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(ctx, http.StatusBadRequest, "invalid category")
			return
		}
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		result := conn.Model(&Transaction{}).
			Where("id = ? AND profile_id = ? AND currency = ? AND type = ?", id, profileID(ctx), "RUB", item.Type).
			Update("category_id", category.ID)
		if result.Error != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
		} else if result.RowsAffected == 0 {
			fail(ctx, http.StatusNotFound, "not found")
		} else {
			ctx.Status(http.StatusNoContent)
		}
	})
	group.DELETE("/transactions/:id", func(ctx *gin.Context) {
		id, ok := parseID(ctx, "id")
		if !ok {
			return
		}
		var result *gorm.DB
		err := protectedWrite(db.WithContext(ctx.Request.Context()), profileID(ctx), func(tx *gorm.DB) error {
			result = tx.Where("id = ? AND profile_id = ? AND currency = ?", id, profileID(ctx), "RUB").Delete(&Transaction{})
			return result.Error
		})
		if errors.Is(err, errOverdraft) {
			fail(ctx, http.StatusConflict, "insufficient_funds")
		} else if err != nil {
			fail(ctx, 500, "db error")
		} else if result.RowsAffected == 0 {
			fail(ctx, 404, "not found")
		} else {
			ctx.Status(http.StatusNoContent)
		}
	})
}
