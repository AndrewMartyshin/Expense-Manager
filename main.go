// Package main содержит точку входа HTTP-сервера приложения «РасходМенеджер».
// Пакет отвечает за конфигурацию приложения, подключение к PostgreSQL,
// миграцию схемы базы данных и регистрацию REST API.
package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// getenv возвращает непустое значение переменной окружения key.
// Если переменная отсутствует или содержит пустую строку, возвращает fallback.
// Значение возвращается без дополнительной обработки или валидации.
func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// setupRouter создаёт и возвращает HTTP-маршрутизатор Gin с зарегистрированными
// маршрутами проверки доступности сервера и API финансовых сущностей.
//
// db — инициализированное подключение GORM, используемое обработчиками API.
// Для каждой сущности регистрируются операции создания, чтения списка,
// чтения отдельной записи и удаления. Маршрутизатор не запускает HTTP-сервер.
func setupRouter(db *gorm.DB) *gin.Engine {
	r := gin.Default() // Logger + Recovery: паника в обработчике не роняет сервер

	// Проверка доступности HTTP-сервера возвращает 200 OK без обращения к БД.
	r.GET("/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })

	// Все маршруты финансовых сущностей используют общий префикс /api.
	api := r.Group("/api")
	// Профили и категории идентифицируются по id; списки сортируются по id.
	registerCRD[Profile](api, db, "/profiles", "id", "id ASC", createProfile(db))
	registerCRD[Category](api, db, "/categories", "id", "id ASC", createCategory(db))
	// Для валют первичным ключом и полем сортировки служит строковый код.
	registerCRD[Currency](api, db, "/currencies", "code", "code ASC", createCurrency(db))
	// Транзакции сортируются по дате операции от новых к старым.
	// При совпадении дат записи упорядочиваются по убыванию id.
	registerCRD[Transaction](api, db, "/transactions", "id", "occurred_on DESC, id DESC", createTransaction(db))

	return r
}

// main инициализирует приложение и запускает HTTP-сервер.
//
// Конфигурация задаётся переменными окружения:
//   - DATABASE_URL — строка подключения к PostgreSQL; по умолчанию
//     используется локальная база expense на порту 5432 без SSL.
//   - PORT — порт HTTP-сервера; по умолчанию 8080.
//
// Перед запуском сервера выполняется автоматическая миграция схемы БД.
// Ошибки подключения, миграции или работы HTTP-сервера приводят
// к записи сообщения в журнал и завершению процесса с ненулевым кодом.
func main() {
	dsn := getenv("DATABASE_URL", "host=localhost user=expense password=expense dbname=expense port=5432 sslmode=disable")

	// TranslateError превращает ошибки Postgres в gorm.ErrDuplicatedKey / ErrForeignKeyViolated,
	// чтобы в хендлерах не разбирать коды ошибок драйвера вручную.
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError: true})
	if err != nil {
		log.Fatalf("db connect: %v", err)
	}

	// Для базового этапа таблицы создаёт AutoMigrate; позже его стоит заменить SQL-миграциями.
	if err := db.AutoMigrate(&Profile{}, &Category{}, &Currency{}, &Transaction{}); err != nil {
		log.Fatalf("migrate: %v", err)
	}

	// Run блокирует выполнение до завершения работы сервера или ошибки.
	// Пустой хост в адресе означает прослушивание всех доступных интерфейсов.
	if err := setupRouter(db).Run(":" + getenv("PORT", "8080")); err != nil {
		log.Fatal(err)
	}
}
