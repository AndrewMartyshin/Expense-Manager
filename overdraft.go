package main

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var errOverdraft = errors.New("insufficient funds")

// Serializing writes by profile makes balance checks safe across concurrent requests.
func protectedWrite(db *gorm.DB, owner uint, write func(*gorm.DB) error) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var profile Profile
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&profile, owner).Error; err != nil {
			return err
		}
		if err := write(tx); err != nil {
			return err
		}
		if profile.PreventOverdraft {
			return checkBalances(tx, owner)
		}
		return nil
	})
}

func checkBalances(db *gorm.DB, owner uint) error {
	var count int64
	err := db.Raw(`
		SELECT count(*) FROM (
			SELECT wallet_id, currency, SUM(delta) AS balance FROM (
				SELECT wallet_id, currency, CASE WHEN type = 'income' THEN amount_minor ELSE -amount_minor END AS delta
				FROM transactions WHERE profile_id = ?
				UNION ALL SELECT from_wallet_id, 'RUB', -amount_minor FROM wallet_transfers WHERE profile_id = ?
				UNION ALL SELECT to_wallet_id, 'RUB', amount_minor FROM wallet_transfers WHERE profile_id = ?
			) movements GROUP BY wallet_id, currency HAVING SUM(delta) < 0
		) deficits`, owner, owner, owner).Scan(&count).Error
	if err != nil {
		return err
	}
	if count > 0 {
		return errOverdraft
	}
	return nil
}

func registerSettings(group *gin.RouterGroup, db *gorm.DB) {
	group.GET("/settings", func(ctx *gin.Context) {
		var profile Profile
		if err := db.WithContext(ctx.Request.Context()).First(&profile, profileID(ctx)).Error; err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
			return
		}
		ctx.JSON(http.StatusOK, gin.H{"prevent_overdraft": profile.PreventOverdraft})
	})
	group.PATCH("/settings", func(ctx *gin.Context) {
		var input struct {
			PreventOverdraft *bool `json:"prevent_overdraft" binding:"required"`
		}
		if err := ctx.ShouldBindJSON(&input); err != nil {
			fail(ctx, http.StatusBadRequest, "invalid_settings")
			return
		}
		conn := db.WithContext(ctx.Request.Context())
		err := conn.Transaction(func(tx *gorm.DB) error {
			var profile Profile
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&profile, profileID(ctx)).Error; err != nil {
				return err
			}
			if *input.PreventOverdraft {
				if err := checkBalances(tx, profile.ID); err != nil {
					return err
				}
			}
			return tx.Model(&profile).Update("prevent_overdraft", *input.PreventOverdraft).Error
		})
		if errors.Is(err, errOverdraft) {
			fail(ctx, http.StatusConflict, "negative_balance")
		} else if err != nil {
			fail(ctx, http.StatusInternalServerError, "db error")
		} else {
			ctx.JSON(http.StatusOK, gin.H{"prevent_overdraft": *input.PreventOverdraft})
		}
	})
}
