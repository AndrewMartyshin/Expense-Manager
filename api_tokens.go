package main

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const (
	apiTokenPrefix = "em_"
	apiTokenBytes  = 32
	apiTokenTTL    = 30 * 24 * time.Hour
	scopeRead      = "read"
	scopeReadWrite = "read_write"
)

type APIToken struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	AccountID uint      `gorm:"not null;index" json:"-"`
	Account   Account   `gorm:"foreignKey:AccountID;references:ProfileID;constraint:OnDelete:CASCADE" json:"-"`
	TokenHash string    `gorm:"size:64;not null;uniqueIndex" json:"-"`
	Name      string    `gorm:"not null" json:"name"`
	Scope     string    `gorm:"not null;check:chk_api_token_scope,scope IN ('read','read_write')" json:"scope"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `gorm:"not null" json:"expires_at"`
}

func (a authHandlers) listAPITokens(c *gin.Context) {
	items := []APIToken{}
	err := a.db.WithContext(c.Request.Context()).Where("account_id = ?", profileID(c)).Order("id DESC").Find(&items).Error
	if err != nil {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

func (a authHandlers) createAPIToken(c *gin.Context) {
	var input struct {
		Name  string `json:"name"`
		Scope string `json:"scope"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "invalid_request")
		return
	}
	name := strings.TrimSpace(input.Name)
	if name == "" || utf8.RuneCountInString(name) > 80 || strings.ContainsFunc(name, unicode.IsControl) {
		fail(c, http.StatusBadRequest, "invalid_token_name")
		return
	}
	if input.Scope == "" {
		input.Scope = scopeRead
	}
	if input.Scope != scopeRead && input.Scope != scopeReadWrite {
		fail(c, http.StatusBadRequest, "invalid_token_scope")
		return
	}

	var raw [apiTokenBytes]byte
	rand.Read(raw[:])
	now := time.Now().UTC().Truncate(time.Microsecond)
	token := APIToken{
		AccountID: profileID(c),
		TokenHash: tokenHash(raw[:]),
		Name:      name,
		Scope:     input.Scope,
		CreatedAt: now,
		ExpiresAt: now.Add(apiTokenTTL),
	}
	if err := a.db.WithContext(c.Request.Context()).Create(&token).Error; err != nil {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, struct {
		APIToken
		Token string `json:"token"`
	}{token, apiTokenPrefix + base64.RawURLEncoding.EncodeToString(raw[:])})
}

func (a authHandlers) revokeAPIToken(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	result := a.db.WithContext(c.Request.Context()).Where("id = ? AND account_id = ?", id, profileID(c)).Delete(&APIToken{})
	switch {
	case result.Error != nil:
		fail(c, http.StatusInternalServerError, "db error")
	case result.RowsAffected == 0:
		fail(c, http.StatusNotFound, "token_not_found")
	default:
		c.Status(http.StatusNoContent)
	}
}

func (a authHandlers) requireAccess(c *gin.Context) {
	credentials := strings.Fields(c.GetHeader("Authorization"))
	if len(credentials) == 0 || !strings.EqualFold(credentials[0], "Bearer") {
		a.requireSession(c)
		return
	}
	if len(credentials) != 2 {
		rejectAPIToken(c)
		return
	}
	encoded, ok := strings.CutPrefix(credentials[1], apiTokenPrefix)
	if !ok || len(encoded) != base64.RawURLEncoding.EncodedLen(apiTokenBytes) {
		rejectAPIToken(c)
		return
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(encoded)
	if err != nil {
		rejectAPIToken(c)
		return
	}
	var token APIToken
	err = a.db.WithContext(c.Request.Context()).
		Where("token_hash = ? AND expires_at > ?", tokenHash(raw), time.Now()).First(&token).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		rejectAPIToken(c)
		return
	}
	if err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "db error"})
		return
	}
	if token.Scope != scopeReadWrite && c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "insufficient_token_scope"})
		return
	}
	if setRequestProfile(c, token.AccountID) {
		c.Next()
	}
}

func rejectAPIToken(c *gin.Context) {
	c.Header("WWW-Authenticate", `Bearer realm="Expense Manager", error="invalid_token"`)
	c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid_api_token"})
}
