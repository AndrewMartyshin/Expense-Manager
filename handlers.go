package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// fail отправляет JSON-ответ с сообщением об ошибке и заданным HTTP-статусом.
func fail(c *gin.Context, status int, msg string) {
	c.JSON(status, gin.H{"error": msg})
}

// registerRecords регистрирует чтение записей. Если предусмотрено создание,
// та же выборка используется при удалении, чтобы сохранить ограничения доступа.
func registerRecords[T any](g *gin.RouterGroup, path, pk, order string, query func(*gin.Context) *gorm.DB, create gin.HandlerFunc) {
	g.GET(path, func(c *gin.Context) {
		items := make([]T, 0)
		if err := query(c).Order(order).Find(&items).Error; err != nil {
			fail(c, http.StatusInternalServerError, "db error")
			return
		}
		c.JSON(http.StatusOK, items)
	})

	g.GET(path+"/:id", func(c *gin.Context) {
		id, ok := parseID(c, pk)
		if !ok {
			return
		}
		var item T
		err := query(c).Where(pk+" = ?", id).First(&item).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(c, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			fail(c, http.StatusInternalServerError, "db error")
			return
		}
		c.JSON(http.StatusOK, item)
	})

	if create == nil {
		return
	}

	g.POST(path, create)
	g.DELETE(path+"/:id", func(c *gin.Context) {
		id, ok := parseID(c, pk)
		if !ok {
			return
		}
		conn := query(c)
		var res *gorm.DB
		var err error
		if path == "/transactions" {
			err = protectedWrite(conn.Session(&gorm.Session{NewDB: true}), profileID(c), func(tx *gorm.DB) error {
				res = tx.Where("profile_id = ? AND "+pk+" = ?", profileID(c), id).Delete(new(T))
				return res.Error
			})
		} else {
			res = conn.Where(pk+" = ?", id).Delete(new(T))
			err = res.Error
		}
		if errors.Is(err, errOverdraft) {
			fail(c, http.StatusConflict, "insufficient_funds")
			return
		}
		if errors.Is(err, gorm.ErrForeignKeyViolated) {
			fail(c, http.StatusConflict, "record is referenced by other records")
			return
		}
		if err != nil {
			fail(c, http.StatusInternalServerError, "db error")
			return
		}
		if res.RowsAffected == 0 {
			fail(c, http.StatusNotFound, "not found")
			return
		}
		c.Status(http.StatusNoContent)
	})
}

// parseID: для числовых таблиц id обязан быть числом (иначе Postgres вернёт ошибку
// приведения типа и получится 500 вместо 400); у currencies ключ — строковый код.
// Возвращает uint64 для числового ключа или строку в верхнем регистре для остальных.
// При ошибке разбора отправляет 400 и возвращает nil, false; ноль допускается.
func parseID(c *gin.Context, pk string) (any, bool) {
	raw := c.Param("id")
	if pk != "id" {
		return strings.ToUpper(raw), true
	}
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		fail(c, http.StatusBadRequest, "id must be a positive integer")
		return nil, false
	}
	return n, true
}

// createTransaction возвращает обработчик создания финансовой операции.
// Принимает положительную сумму в минимальных единицах валюты и дату YYYY-MM-DD.
// Ключ идемпотентности действует в пределах профиля: повторный запрос
// с тем же ключом возвращает существующую запись без сравнения содержимого.
// Новая запись возвращается с 201, существующая — с 200. Ошибки ввода
// и внешних ключей приводят к 400, неразрешённый конфликт уникальности —
// к 409, прочие ошибки записи в БД — к 500.
func createTransaction(conn *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in struct {
			WalletID       *uint  `json:"wallet_id" binding:"omitempty,min=1,max=9223372036854775807"`
			CategoryID     uint   `json:"category_id" binding:"required"`
			Currency       string `json:"currency" binding:"required,len=3"`
			Type           string `json:"type" binding:"required,oneof=income expense"`
			AmountMinor    int64  `json:"amount_minor" binding:"required,gt=0"`
			OccurredOn     string `json:"occurred_on" binding:"required"` // YYYY-MM-DD
			Description    string `json:"description"`
			IdempotencyKey string `json:"idempotency_key"`
		}
		if err := c.ShouldBindJSON(&in); err != nil {
			fail(c, http.StatusBadRequest, err.Error())
			return
		}
		day, err := time.Parse("2006-01-02", in.OccurredOn)
		if err != nil {
			fail(c, http.StatusBadRequest, "occurred_on must be a date in YYYY-MM-DD format")
			return
		}

		db := conn.WithContext(c.Request.Context())
		tx := Transaction{
			ProfileID:   profileID(c),
			CategoryID:  in.CategoryID,
			Currency:    strings.ToUpper(in.Currency),
			Type:        in.Type,
			AmountMinor: in.AmountMinor,
			OccurredOn:  day,
			Description: in.Description,
		}
		if in.IdempotencyKey != "" {
			tx.IdempotencyKey = &in.IdempotencyKey

			// Повтор запроса с тем же ключом — отдаём уже созданную операцию, дубль не пишем.
			if existing, found := findByIdempotencyKey(db, tx.ProfileID, in.IdempotencyKey); found {
				c.JSON(http.StatusOK, existing)
				return
			}
		}

		walletID, ok := transactionWallet(c, db, in.WalletID)
		if !ok {
			return
		}
		tx.WalletID = walletID
		err = protectedWrite(db, tx.ProfileID, func(conn *gorm.DB) error {
			return conn.Create(&tx).Error
		})
		switch {
		case errors.Is(err, errOverdraft):
			fail(c, http.StatusConflict, "insufficient_funds")
		case errors.Is(err, gorm.ErrForeignKeyViolated):
			fail(c, http.StatusBadRequest, "category or currency does not exist")
		case errors.Is(err, gorm.ErrDuplicatedKey):
			// Два одинаковых запроса пришли одновременно: проигравший возвращает запись победителя.
			if existing, found := findByIdempotencyKey(db, tx.ProfileID, in.IdempotencyKey); found {
				c.JSON(http.StatusOK, existing)
				return
			}
			fail(c, http.StatusConflict, "duplicate transaction")
		case err != nil:
			fail(c, http.StatusInternalServerError, "db error")
		default:
			c.JSON(http.StatusCreated, tx)
		}
	}
}

// findByIdempotencyKey ищет транзакцию по профилю и ключу идемпотентности.
// Второе возвращаемое значение равно true только при успешном чтении записи;
// отсутствие записи и ошибки БД не различаются.
func findByIdempotencyKey(db *gorm.DB, profileID uint, key string) (Transaction, bool) {
	var t Transaction
	err := db.Where("profile_id = ? AND idempotency_key = ?", profileID, key).First(&t).Error
	return t, err == nil
}
