package main

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const indexBenchmarkSource = ` FROM transactions AS t
JOIN categories AS c ON c.id = t.category_id
WHERE t.profile_id = 1 AND t.currency = 'RUB'`

const indexBenchmarkPeriod = ` AND t.occurred_on BETWEEN '2026-10-01' AND '2026-10-31'`
const indexBenchmarkCategory = ` AND c.code = 'groceries'`
const indexBenchmarkOrder = ` ORDER BY t.occurred_on DESC, t.id DESC`
const indexBenchmarkItems = `SELECT t.id::text AS id, t.wallet_id, c.code AS category, t.type, t.amount_minor,
to_char(t.occurred_on, 'YYYY-MM-DD') AS date, t.created_at`

var transactionReadIndexes = []struct {
	name    string
	columns string
}{
	{"idx_transactions_profile_date_id", "profile_id, occurred_on, id"},
	{"idx_transactions_profile_currency_category_date_id", "profile_id, currency, category_id, occurred_on, id"},
}

var indexBenchmarkQueries = []struct {
	name string
	sql  string
}{
	{"api-list", `SELECT * FROM transactions WHERE profile_id = 1 ORDER BY occurred_on DESC, id DESC`},
	{"ui-list", indexBenchmarkItems + indexBenchmarkSource + indexBenchmarkOrder},
	{"ui-date", indexBenchmarkItems + indexBenchmarkSource + indexBenchmarkPeriod + indexBenchmarkOrder},
	{"ui-category", indexBenchmarkItems + indexBenchmarkSource + indexBenchmarkCategory + indexBenchmarkOrder},
	{"ui-category-date", indexBenchmarkItems + indexBenchmarkSource + indexBenchmarkPeriod + indexBenchmarkCategory + indexBenchmarkOrder},
	{"ui-summary-date", `SELECT t.type, c.code AS category, SUM(t.amount_minor) AS amount_minor` +
		indexBenchmarkSource + indexBenchmarkPeriod + ` GROUP BY t.type, c.code ORDER BY t.type, c.code`},
	{"ui-balance", `SELECT COALESCE(SUM(t.amount_minor) FILTER (WHERE t.type = 'income'), 0) AS income,
COALESCE(SUM(t.amount_minor) FILTER (WHERE t.type = 'expense'), 0) AS expense` + indexBenchmarkSource},
}

type indexBenchmarkPlan struct {
	IndexName string               `json:"Index Name"`
	Hit       int                  `json:"Shared Hit Blocks"`
	Read      int                  `json:"Shared Read Blocks"`
	Children  []indexBenchmarkPlan `json:"Plans"`
}

func (p indexBenchmarkPlan) indexNames() []string {
	var names []string
	if p.IndexName != "" {
		names = append(names, p.IndexName)
	}
	for _, child := range p.Children {
		names = append(names, child.indexNames()...)
	}
	return names
}

type indexBenchmarkResult struct {
	medianMS float64
	buffers  int
	indexes  string
}

func TestTransactionReadIndexes(t *testing.T) {
	dsn := os.Getenv("EXPENSE_INDEX_TEST_DSN")
	if dsn == "" {
		t.Skip("set EXPENSE_INDEX_TEST_DSN to a disposable PostgreSQL database")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	err = db.Connection(func(conn *gorm.DB) error {
		conn = conn.Session(&gorm.Session{NewDB: true})
		schema := fmt.Sprintf("expense_index_test_%d", time.Now().UnixNano())
		indexTestExec(t, conn, "CREATE SCHEMA "+schema)
		defer func() {
			if err := conn.Exec("DROP SCHEMA " + schema + " CASCADE").Error; err != nil {
				t.Errorf("clean up temporary schema: %v", err)
			}
		}()
		indexTestExec(t, conn, "SET search_path TO "+schema)

		migrate := func() {
			if err := conn.AutoMigrate(&Profile{}, &Category{}, &Currency{}, &Wallet{}, &Transaction{}); err != nil {
				t.Fatalf("migrate transaction schema: %v", err)
			}
			verifyTransactionReadIndexes(t, conn)
		}
		migrate()
		for _, index := range transactionReadIndexes {
			indexTestExec(t, conn, "DROP INDEX "+schema+"."+index.name)
		}
		seedIndexBenchmark(t, conn)

		before := make([]indexBenchmarkResult, len(indexBenchmarkQueries))
		results := make([]string, len(indexBenchmarkQueries))
		for i, query := range indexBenchmarkQueries {
			results[i] = indexQueryResult(t, conn, query.sql)
			before[i] = measureIndexQuery(t, conn, query.sql)
		}
		migrate()
		// A restart must also accept indexes already created by an operator.
		migrate()

		var version string
		if err := conn.Raw("SHOW server_version").Scan(&version).Error; err != nil {
			t.Fatal(err)
		}
		t.Logf("PostgreSQL %s, 300000 transactions, 600 profiles; median of 7 runs after warm-up", version)
		t.Log("query | before ms | after ms | before shared blocks | after shared blocks | indexes before | indexes after")
		for i, query := range indexBenchmarkQueries {
			if indexQueryResult(t, conn, query.sql) != results[i] {
				t.Errorf("%s: query results changed after index creation", query.name)
			}
			after := measureIndexQuery(t, conn, query.sql)
			t.Logf("%s | %.3f | %.3f | %d | %d | %s | %s", query.name, before[i].medianMS, after.medianMS,
				before[i].buffers, after.buffers, before[i].indexes, after.indexes)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func indexTestExec(t *testing.T, db *gorm.DB, sql string) {
	t.Helper()
	if err := db.Exec(sql).Error; err != nil {
		t.Fatalf("execute benchmark SQL: %v", err)
	}
}

func verifyTransactionReadIndexes(t *testing.T, db *gorm.DB) {
	t.Helper()
	for _, index := range transactionReadIndexes {
		var row struct {
			IsValid    bool
			Definition string
		}
		err := db.Raw(`SELECT i.indisvalid AS is_valid, pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index AS i JOIN pg_class AS c ON c.oid = i.indexrelid
WHERE i.indrelid = 'transactions'::regclass AND c.relname = ?`, index.name).Scan(&row).Error
		if err != nil {
			t.Fatal(err)
		}
		if !row.IsValid || !strings.HasSuffix(row.Definition, " USING btree ("+index.columns+")") {
			t.Fatalf("unexpected definition for %s: %q, valid=%t", index.name, row.Definition, row.IsValid)
		}
	}
}

func indexQueryResult(t *testing.T, db *gorm.DB, sql string) string {
	t.Helper()
	var result string
	if err := db.Raw("SELECT COALESCE(json_agg(benchmark_rows)::text, '[]') FROM (" + sql + ") AS benchmark_rows").Scan(&result).Error; err != nil {
		t.Fatalf("read benchmark query result: %v", err)
	}
	return result
}

func measureIndexQuery(t *testing.T, db *gorm.DB, sql string) indexBenchmarkResult {
	t.Helper()
	var samples []float64
	var buffers []int
	var names []string
	for run := 0; run < 8; run++ {
		var raw string
		if err := db.Raw("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + sql).Scan(&raw).Error; err != nil {
			t.Fatalf("explain benchmark query: %v", err)
		}
		var rows []struct {
			Plan indexBenchmarkPlan
			Time float64 `json:"Execution Time"`
		}
		if err := json.Unmarshal([]byte(raw), &rows); err != nil || len(rows) != 1 {
			t.Fatalf("unexpected query plan: %v", err)
		}
		if run == 0 {
			continue
		}
		plan := rows[0].Plan
		samples = append(samples, rows[0].Time)
		buffers = append(buffers, plan.Hit+plan.Read)
		names = plan.indexNames()
	}
	slices.Sort(samples)
	slices.Sort(buffers)
	return indexBenchmarkResult{samples[len(samples)/2], buffers[len(buffers)/2], strings.Join(names, ", ")}
}

func seedIndexBenchmark(t *testing.T, db *gorm.DB) {
	t.Helper()
	if err := seedUI(db); err != nil {
		t.Fatal(err)
	}
	indexTestExec(t, db, `INSERT INTO profiles (id, name, role, created_at)
SELECT n, 'Synthetic profile ' || n, 'user', now() FROM generate_series(1, 600) AS series(n)`)
	indexTestExec(t, db, `INSERT INTO currencies (code, name, minor_units) VALUES ('USD', 'Dollar', 2)`)
	indexTestExec(t, db, `SELECT setseed(0.421)`)
	indexTestExec(t, db, `WITH category_lookup AS (
    SELECT array_agg(id ORDER BY id) AS ids FROM categories
), fixture AS (
    SELECT
        CASE WHEN n <= 50000 THEN 1 ELSE 2 + (n % 599) END AS profile,
        (random() * 11)::integer + 1 AS category,
        CASE WHEN random() < 0.9 THEN 'RUB' ELSE 'USD' END AS currency,
        (100 + random() * 400000)::bigint AS amount,
        DATE '2025-01-01' + floor(random() * 718)::integer AS day
    FROM generate_series(1, 300000) AS series(n)
)
INSERT INTO transactions (profile_id, category_id, currency, type, amount_minor, occurred_on, created_at, updated_at)
SELECT f.profile, c.id, f.currency, c.type, f.amount, f.day, now(), now()
FROM fixture AS f
CROSS JOIN category_lookup AS cl
JOIN categories AS c ON c.id = cl.ids[f.category]`)
	indexTestExec(t, db, "VACUUM (ANALYZE) transactions")
}
