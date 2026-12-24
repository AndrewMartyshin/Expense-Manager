package main

import "time"

// Модели 1-в-1 повторяют схему БД: profiles, categories, currencies, transactions.
// Имена таблиц GORM выводит сам (Profile -> profiles, Category -> categories, ...).

// Profile представляет профиль, к которому относятся финансовые операции.
type Profile struct {
	PreventOverdraft bool      `gorm:"not null;default:false" json:"prevent_overdraft"`
	ID               uint      `gorm:"primaryKey" json:"id"`
	Name             string    `gorm:"not null" json:"name"`
	Role             string    `gorm:"not null" json:"role"`
	CreatedAt        time.Time `json:"created_at"`
}

// Category представляет категорию доходов или расходов
// с уникальным кодом и типом income или expense.
type Category struct {
	ID   uint   `gorm:"primaryKey" json:"id"`
	Code string `gorm:"not null;uniqueIndex" json:"code"`
	Name string `gorm:"not null" json:"name"`
	Type string `gorm:"not null;check:chk_category_type,type IN ('income','expense')" json:"type"`
}

// Currency: первичный ключ — сам код валюты (RUB, USD), а не числовой id.
// MinorUnits определяет количество десятичных знаков денежной суммы.
type Currency struct {
	Code       string `gorm:"primaryKey;size:3" json:"code"`
	Name       string `gorm:"not null" json:"name"`
	MinorUnits int    `gorm:"not null;check:chk_currency_minor,minor_units >= 0" json:"minor_units"`
}

// Transaction представляет финансовую операцию, связанную с профилем,
// категорией и валютой. Сумма хранится в минимальных единицах валюты
// (например, в копейках для RUB), а направление операции задаётся полем Type.
type Transaction struct {
	WalletID   *uint `gorm:"index:idx_transactions_wallet" json:"wallet_id"`
	ID         uint  `gorm:"primaryKey;index:idx_transactions_profile_date_id,priority:3;index:idx_transactions_profile_currency_category_date_id,priority:5" json:"id"`
	ProfileID  uint  `gorm:"not null;index;uniqueIndex:ux_tx_profile_idem;index:idx_transactions_profile_date_id,priority:1,option:CONCURRENTLY;index:idx_transactions_profile_currency_category_date_id,priority:1,option:CONCURRENTLY" json:"profile_id"`
	CategoryID uint  `gorm:"not null;index;index:idx_transactions_profile_currency_category_date_id,priority:3" json:"category_id"`
	// Колонка называется currency (как на схеме) и ссылается на currencies.code.
	Currency    string    `gorm:"size:3;not null;index:idx_transactions_profile_currency_category_date_id,priority:2" json:"currency"`
	Type        string    `gorm:"not null;check:chk_tx_type,type IN ('income','expense')" json:"type"`
	AmountMinor int64     `gorm:"not null;check:chk_tx_amount,amount_minor > 0" json:"amount_minor"`
	OccurredOn  time.Time `gorm:"type:date;not null;index;index:idx_transactions_profile_date_id,priority:2;index:idx_transactions_profile_currency_category_date_id,priority:4" json:"occurred_on"`
	Description string    `json:"description"`
	// Указатель, чтобы «нет ключа» хранилось как NULL: в Postgres NULL-ы в
	// уникальном индексе не конфликтуют, а непустые ключи уникальны в рамках профиля.
	IdempotencyKey *string   `gorm:"uniqueIndex:ux_tx_profile_idem" json:"idempotency_key,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`

	// Связи нужны только для создания внешних ключей в БД, в JSON не отдаём.
	Wallet      Wallet   `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
	Profile     Profile  `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
	Category    Category `gorm:"constraint:OnDelete:RESTRICT" json:"-"`
	CurrencyRef Currency `gorm:"foreignKey:Currency;references:Code;constraint:OnDelete:RESTRICT" json:"-"`
}
