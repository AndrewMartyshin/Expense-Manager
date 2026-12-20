package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const defaultWalletName = "Основной"

type Wallet struct {
	ID        uint    `gorm:"primaryKey" json:"id"`
	ProfileID uint    `gorm:"not null;uniqueIndex:ux_wallet_profile_name" json:"-"`
	Name      string  `gorm:"not null;uniqueIndex:ux_wallet_profile_name" json:"name"`
	Profile   Profile `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
}

// A single row records both sides so there is no intermediate debit or credit.
type WalletTransfer struct {
	ID             uint      `gorm:"primaryKey" json:"id"`
	ProfileID      uint      `gorm:"not null;uniqueIndex:ux_transfer_profile_idem" json:"-"`
	FromWalletID   uint      `gorm:"not null;check:chk_transfer_wallets,from_wallet_id <> to_wallet_id" json:"from_wallet_id"`
	ToWalletID     uint      `gorm:"not null" json:"to_wallet_id"`
	AmountMinor    int64     `gorm:"not null;check:chk_transfer_amount,amount_minor > 0" json:"amount_minor"`
	Date           time.Time `gorm:"type:date;not null" json:"-"`
	IdempotencyKey *string   `gorm:"size:120;uniqueIndex:ux_transfer_profile_idem" json:"-"`
	Profile        Profile   `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
	FromWallet     Wallet    `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
	ToWallet       Wallet    `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
}

func backfillWallets(db *gorm.DB) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`INSERT INTO wallets (profile_id, name)
			SELECT id, ? FROM profiles ON CONFLICT (profile_id, name) DO NOTHING`, defaultWalletName).Error; err != nil {
			return err
		}
		return tx.Exec(`UPDATE transactions AS t SET wallet_id = w.id
			FROM wallets AS w WHERE t.wallet_id IS NULL AND t.profile_id = w.profile_id AND w.name = ?`, defaultWalletName).Error
	})
}

func transactionWallet(ctx *gin.Context, db *gorm.DB, requested *uint) (*uint, bool) {
	var wallet Wallet
	query := db.Where("profile_id = ?", profileID(ctx))
	if requested == nil {
		query = query.Where("name = ?", defaultWalletName)
	} else {
		query = query.Where("id = ?", *requested)
	}
	if err := query.First(&wallet).Error; err != nil {
		if requested != nil && errors.Is(err, gorm.ErrRecordNotFound) {
			fail(ctx, http.StatusBadRequest, "invalid_wallet")
		} else {
			fail(ctx, http.StatusInternalServerError, "db error")
		}
		return nil, false
	}
	return &wallet.ID, true
}

func walletFilter(ctx *gin.Context, query *gorm.DB) (*gorm.DB, bool) {
	raw, exists := ctx.GetQuery("wallet_id")
	if !exists {
		return query, true
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		fail(ctx, http.StatusBadRequest, "invalid_wallet")
		return nil, false
	}
	return query.Where("wallet_id = ?", id), true
}

func ledgerDate(raw string) (time.Time, bool) {
	date, err := time.Parse(time.DateOnly, raw)
	return date, err == nil && date.Year() >= 1 && raw <= time.Now().UTC().Add(3*time.Hour).Format(time.DateOnly)
}

type transferItem struct {
	ID           uint   `json:"id"`
	FromWalletID uint   `json:"from_wallet_id"`
	ToWalletID   uint   `json:"to_wallet_id"`
	AmountMinor  int64  `json:"amount_minor"`
	Date         string `json:"date"`
}

func (t WalletTransfer) item() transferItem {
	return transferItem{ID: t.ID, FromWalletID: t.FromWalletID, ToWalletID: t.ToWalletID, AmountMinor: t.AmountMinor, Date: t.Date.Format(time.DateOnly)}
}

func registerWallets(group *gin.RouterGroup, db *gorm.DB) {
	group.GET("/wallets", func(ctx *gin.Context) {
		items := []struct {
			Wallet
			BalanceMinor int64 `json:"balance_minor"`
			IsDefault    bool  `json:"is_default"`
		}{}
		owner := profileID(ctx)
		err := db.WithContext(ctx.Request.Context()).Raw(`
			SELECT w.id, w.name, w.name = ? AS is_default, COALESCE(totals.balance, 0) AS balance_minor
			FROM wallets AS w
			LEFT JOIN (
				SELECT wallet_id, SUM(delta) AS balance FROM (
					SELECT wallet_id, CASE WHEN type = 'income' THEN amount_minor ELSE -amount_minor END AS delta
					FROM transactions WHERE profile_id = ? AND currency = 'RUB'
					UNION ALL SELECT from_wallet_id, -amount_minor FROM wallet_transfers WHERE profile_id = ?
					UNION ALL SELECT to_wallet_id, amount_minor FROM wallet_transfers WHERE profile_id = ?
				) AS movements GROUP BY wallet_id
			) AS totals ON totals.wallet_id = w.id
			WHERE w.profile_id = ? ORDER BY is_default DESC, w.id`, defaultWalletName, owner, owner, owner, owner).Scan(&items).Error
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusOK, items)
	})
	group.POST("/wallets", func(ctx *gin.Context) {
		var input struct {
			Name string `json:"name"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil {
			fail(ctx, http.StatusBadRequest, "invalid_wallet_name")
			return
		}
		name := strings.TrimSpace(input.Name)
		if name == "" || strings.ContainsRune(name, 0) || utf8.RuneCountInString(name) > 80 {
			fail(ctx, http.StatusBadRequest, "invalid_wallet_name")
			return
		}
		wallet := Wallet{ProfileID: profileID(ctx), Name: name}
		err := db.WithContext(ctx.Request.Context()).Create(&wallet).Error
		switch {
		case errors.Is(err, gorm.ErrDuplicatedKey):
			fail(ctx, http.StatusConflict, "wallet_name_taken")
		case err != nil:
			fail(ctx, http.StatusInternalServerError, "db error")
		default:
			ctx.JSON(http.StatusCreated, gin.H{"id": wallet.ID, "name": wallet.Name, "balance_minor": 0, "is_default": false})
		}
	})
	group.GET("/transfers", func(ctx *gin.Context) {
		items := []transferItem{}
		err := db.WithContext(ctx.Request.Context()).Model(&WalletTransfer{}).
			Select("id, from_wallet_id, to_wallet_id, amount_minor, to_char(date, 'YYYY-MM-DD') AS date").
			Where("profile_id = ?", profileID(ctx)).Order("date DESC, id DESC").Scan(&items).Error
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusOK, items)
	})
	group.POST("/transfers", func(ctx *gin.Context) {
		var input struct {
			FromWalletID   uint   `json:"from_wallet_id" binding:"required,max=9223372036854775807"`
			ToWalletID     uint   `json:"to_wallet_id" binding:"required,max=9223372036854775807"`
			AmountMinor    int64  `json:"amount_minor" binding:"min=1,max=1000000000"`
			Date           string `json:"date" binding:"required"`
			IdempotencyKey string `json:"idempotency_key" binding:"max=120"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil || input.FromWalletID == input.ToWalletID || strings.ContainsRune(input.IdempotencyKey, 0) {
			fail(ctx, http.StatusBadRequest, "invalid_transfer")
			return
		}
		date, valid := ledgerDate(input.Date)
		if !valid {
			fail(ctx, http.StatusBadRequest, "invalid date")
			return
		}
		conn := db.WithContext(ctx.Request.Context())
		owner := profileID(ctx)
		var owned int64
		err := conn.Model(&Wallet{}).Where("profile_id = ? AND id IN ?", owner, []uint{input.FromWalletID, input.ToWalletID}).Count(&owned).Error
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		if owned != 2 {
			fail(ctx, http.StatusBadRequest, "invalid_wallet")
			return
		}
		transfer := WalletTransfer{ProfileID: owner, FromWalletID: input.FromWalletID, ToWalletID: input.ToWalletID, AmountMinor: input.AmountMinor, Date: date}
		if input.IdempotencyKey != "" {
			transfer.IdempotencyKey = &input.IdempotencyKey
		}
		err = protectedWrite(conn, owner, func(tx *gorm.DB) error {
			return tx.Create(&transfer).Error
		})
		if errors.Is(err, errOverdraft) {
			fail(ctx, http.StatusConflict, "insufficient_funds")
			return
		}
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			var existing WalletTransfer
			err = conn.Where("profile_id = ? AND idempotency_key = ?", owner, input.IdempotencyKey).First(&existing).Error
			if err == nil {
				if existing.item().Date != input.Date || existing.FromWalletID != input.FromWalletID || existing.ToWalletID != input.ToWalletID || existing.AmountMinor != input.AmountMinor {
					fail(ctx, http.StatusConflict, "transfer_key_conflict")
					return
				}
				ctx.JSON(http.StatusOK, existing.item())
				return
			}
		}
		if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusCreated, transfer.item())
	})
}
