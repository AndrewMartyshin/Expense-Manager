package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const (
	sessionCookie = "expense_session"
	sessionTTL    = 7 * 24 * time.Hour
	sessionBytes  = 32
)

type Account struct {
	SetupPending bool    `gorm:"not null;default:false" json:"-"`
	ProfileID    uint    `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Profile      Profile `gorm:"constraint:OnDelete:CASCADE" json:"-"`
	Email        string  `gorm:"size:254;not null;uniqueIndex" json:"-"`
	PasswordHash []byte  `gorm:"not null" json:"-"`
}

type Session struct {
	TokenHash string    `gorm:"size:64;primaryKey" json:"-"`
	AccountID uint      `gorm:"not null;index" json:"-"`
	Account   Account   `gorm:"foreignKey:AccountID;references:ProfileID;constraint:OnDelete:CASCADE" json:"-"`
	ExpiresAt time.Time `gorm:"not null" json:"-"`
}

type signedInUser struct {
	ID    uint   `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

type credentials struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type authHandlers struct {
	db           *gorm.DB
	secureCookie bool
	dummyHash    []byte
}

func (a authHandlers) register(c *gin.Context) {
	input, ok := readCredentials(c)
	if !ok {
		return
	}
	name := strings.TrimSpace(input.Name)
	if name == "" || utf8.RuneCountInString(name) > 80 || strings.ContainsFunc(name, unicode.IsControl) {
		fail(c, http.StatusBadRequest, "invalid_name")
		return
	}
	address, err := mail.ParseAddress(input.Email)
	if err != nil || address.Address != input.Email || len(input.Email) > 254 {
		fail(c, http.StatusBadRequest, "invalid_email")
		return
	}
	if utf8.RuneCountInString(input.Password) < 12 || len(input.Password) > 72 ||
		strings.TrimSpace(input.Password) == "" {
		fail(c, http.StatusBadRequest, "invalid_password")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	if err != nil {
		fail(c, http.StatusInternalServerError, "auth error")
		return
	}

	profile := Profile{Name: name, Role: "user"}
	var token string
	err = a.db.WithContext(c.Request.Context()).Transaction(func(db *gorm.DB) error {
		if err := db.Create(&profile).Error; err != nil {
			return err
		}
		if err := db.Create(&Wallet{ProfileID: profile.ID, Name: defaultWalletName}).Error; err != nil {
			return err
		}
		if err := db.Create(&Account{ProfileID: profile.ID, Email: input.Email, PasswordHash: hash, SetupPending: true}).Error; err != nil {
			return err
		}
		token, err = startSession(c, db, profile.ID)
		return err
	})
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		fail(c, http.StatusConflict, "email_taken")
		return
	}
	if err != nil {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}

	a.writeCookie(c, token, int(sessionTTL.Seconds()))
	c.JSON(http.StatusCreated, signedInUser{ID: profile.ID, Name: profile.Name, Email: input.Email})
}

func (a authHandlers) login(c *gin.Context) {
	input, ok := readCredentials(c)
	if !ok {
		return
	}
	if input.Email == "" || len(input.Email) > 254 || len(input.Password) == 0 || len(input.Password) > 72 {
		fail(c, http.StatusUnauthorized, "invalid_credentials")
		return
	}

	db := a.db.WithContext(c.Request.Context())
	var account Account
	err := db.Preload("Profile").Where("email = ?", input.Email).First(&account).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}
	hash := account.PasswordHash
	if errors.Is(err, gorm.ErrRecordNotFound) {
		// Сравнение с фиктивным хешем занимает столько же времени, сколько проверка пароля аккаунта.
		hash = a.dummyHash
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(input.Password)) != nil || account.ProfileID == 0 {
		fail(c, http.StatusUnauthorized, "invalid_credentials")
		return
	}

	var token string
	err = db.Transaction(func(tx *gorm.DB) error {
		var err error
		token, err = startSession(c, tx, account.ProfileID)
		return err
	})
	if err != nil {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}

	a.writeCookie(c, token, int(sessionTTL.Seconds()))
	c.JSON(http.StatusOK, signedInUser{ID: account.ProfileID, Name: account.Profile.Name, Email: account.Email})
}

func readCredentials(c *gin.Context) (credentials, bool) {
	var input credentials
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "invalid_request")
		return input, false
	}
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	return input, true
}

func startSession(c *gin.Context, db *gorm.DB, id uint) (string, error) {
	var raw [sessionBytes]byte
	rand.Read(raw[:])
	now := time.Now()
	if err := db.Where("account_id = ? AND expires_at <= ?", id, now).Delete(&Session{}).Error; err != nil {
		return "", err
	}
	if hash := requestSessionHash(c); hash != "" {
		if err := db.Delete(&Session{}, "token_hash = ?", hash).Error; err != nil {
			return "", err
		}
	}
	session := Session{TokenHash: tokenHash(raw[:]), AccountID: id, ExpiresAt: now.Add(sessionTTL)}
	if err := db.Create(&session).Error; err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw[:]), nil
}

func tokenHash(token []byte) string {
	sum := sha256.Sum256(token)
	return hex.EncodeToString(sum[:])
}

func requestSessionHash(c *gin.Context) string {
	token, err := c.Cookie(sessionCookie)
	if err != nil || len(token) != base64.RawURLEncoding.EncodedLen(sessionBytes) {
		return ""
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil {
		return ""
	}
	return tokenHash(raw)
}

func (a authHandlers) writeCookie(c *gin.Context, token string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/api",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   a.secureCookie || c.Request.TLS != nil,
		SameSite: http.SameSiteLaxMode,
	})
}

const profileIDKey = "profileID"

func profileID(c *gin.Context) uint {
	return c.GetUint(profileIDKey)
}

func setRequestProfile(c *gin.Context, id uint) bool {
	expected := c.GetHeader("X-Expense-Profile")
	if expected != "" && expected != strconv.FormatUint(uint64(id), 10) {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session_required"})
		return false
	}
	c.Set(profileIDKey, id)
	return true
}

func (a authHandlers) requireSession(c *gin.Context) {
	hash := requestSessionHash(c)
	if hash != "" {
		var session Session
		err := a.db.WithContext(c.Request.Context()).
			Where("token_hash = ? AND expires_at > ?", hash, time.Now()).First(&session).Error
		if err == nil {
			if setRequestProfile(c, session.AccountID) {
				c.Next()
			}
			return
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			fail(c, http.StatusInternalServerError, "db error")
			c.Abort()
			return
		}
	}
	fail(c, http.StatusUnauthorized, "session_required")
	c.Abort()
}

func (a authHandlers) me(c *gin.Context) {
	var account Account
	err := a.db.WithContext(c.Request.Context()).Preload("Profile").
		First(&account, "profile_id = ?", profileID(c)).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		fail(c, http.StatusUnauthorized, "session_required")
		return
	}
	if err != nil {
		fail(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, signedInUser{ID: account.ProfileID, Name: account.Profile.Name, Email: account.Email})
}

func (a authHandlers) logout(c *gin.Context) {
	if hash := requestSessionHash(c); hash != "" {
		if err := a.db.WithContext(c.Request.Context()).Delete(&Session{}, "token_hash = ?", hash).Error; err != nil {
			fail(c, http.StatusInternalServerError, "db error")
			return
		}
	}
	a.writeCookie(c, "", -1)
	c.Status(http.StatusNoContent)
}
