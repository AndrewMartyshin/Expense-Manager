// Package main содержит HTTP-сервер приложения «РасходМенеджер».
package main

import (
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func setupRouter(auth authHandlers) *gin.Engine {
	r := gin.Default()
	_ = r.SetTrustedProxies(nil)
	r.HandleMethodNotAllowed = true
	for _, path := range []string{"/docs", "/docs/*file"} {
		r.GET(path, gin.WrapF(serveDocs))
		r.HEAD(path, gin.WrapF(serveDocs))
	}
	r.GET("/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	if _, err := os.Stat("frontend/dist/index.html"); err == nil {
		r.GET("/", func(c *gin.Context) { c.File("frontend/dist/index.html") })
		r.Static("/assets", "frontend/dist/assets")
		r.GET("/legal", func(c *gin.Context) { c.File("frontend/dist/legal/index.html") })
		r.GET("/legal/", func(c *gin.Context) { c.File("frontend/dist/legal/index.html") })
	}

	origin := http.NewCrossOriginProtection()
	api := r.Group("/api", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		if origin.Check(c.Request) != nil {
			fail(c, http.StatusForbidden, "cross_origin_request")
			c.Abort()
		}
	})

	api.POST("/auth/register", auth.register)
	api.POST("/auth/login", auth.login)
	api.POST("/auth/logout", auth.logout)

	session := api.Group("/auth", auth.requireSession)
	session.GET("/me", auth.me)
	registerOnboarding(session, auth.db)
	session.GET("/tokens", auth.listAPITokens)
	session.POST("/tokens", auth.createAPIToken)
	session.DELETE("/tokens/:id", auth.revokeAPIToken)

	private := api.Group("", auth.requireAccess)

	query := func(c *gin.Context) *gorm.DB { return auth.db.WithContext(c.Request.Context()) }
	ownProfile := func(c *gin.Context) *gorm.DB { return query(c).Where("id = ?", profileID(c)) }
	ownTransactions := func(c *gin.Context) *gorm.DB { return query(c).Where("profile_id = ?", profileID(c)) }

	registerRecords[Profile](private, "/profiles", "id", "id ASC", ownProfile, nil)
	registerRecords[Category](private, "/categories", "id", "id ASC", query, nil)
	registerRecords[Currency](private, "/currencies", "code", "code ASC", query, nil)
	registerRecords[Transaction](private, "/transactions", "id", "occurred_on DESC, id DESC", ownTransactions, createTransaction(auth.db))
	registerSettings(private, auth.db)
	registerWallets(private, auth.db)
	registerUI(private.Group("/ui"), auth.db)

	return r
}

func main() {
	dsn := getenv("DATABASE_URL", "host=localhost user=expense password=expense dbname=expense port=5432 sslmode=disable")
	secureCookie, err := strconv.ParseBool(getenv("SESSION_COOKIE_SECURE", "false"))
	if err != nil {
		log.Fatal("SESSION_COOKIE_SECURE must be a boolean")
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		TranslateError: true,
		Logger: logger.New(log.New(os.Stderr, "", log.LstdFlags), logger.Config{
			LogLevel:             logger.Warn,
			SlowThreshold:        200 * time.Millisecond,
			ParameterizedQueries: true,
		}),
	})
	if err != nil {
		log.Fatalf("db connect: %v", err)
	}
	if err := db.AutoMigrate(&Profile{}, &Account{}, &Session{}, &APIToken{}, &Category{}, &Currency{}, &Wallet{}, &Transaction{}, &WalletTransfer{}); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	if err := backfillWallets(db); err != nil {
		log.Fatalf("backfill wallets: %v", err)
	}
	if err := seedUI(db); err != nil {
		log.Fatalf("seed dictionaries: %v", err)
	}

	dummyHash, err := bcrypt.GenerateFromPassword([]byte("unused password for missing accounts"), bcrypt.DefaultCost)
	if err != nil {
		log.Fatalf("prepare auth: %v", err)
	}
	auth := authHandlers{db: db, secureCookie: secureCookie, dummyHash: dummyHash}
	if err := setupRouter(auth).Run(":" + getenv("PORT", "8080")); err != nil {
		log.Fatal(err)
	}
}
