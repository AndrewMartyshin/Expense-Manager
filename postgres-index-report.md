# Индексы PostgreSQL для выборок операций

Добавлены два B-tree-индекса таблицы `transactions`.

| Индекс | Столбцы по порядку | Запросы |
| --- | --- | --- |
| `idx_transactions_profile_date_id` | `profile_id, occurred_on, id` | Список операций профиля, фильтрация по датам и сводка за период |
| `idx_transactions_profile_currency_category_date_id` | `profile_id, currency, category_id, occurred_on, id` | Список операций с фильтром по категории, в том числе за период |

Индексы объявлены в модели GORM. PostgreSQL создаёт их через `CREATE INDEX CONCURRENTLY`. Прежние индексы и ограничения сохранены.

## Результаты

Исходный замер выполнен на версии `6bdb770` до добавления счетов. Числа относятся к тестовой базе.

| Запрос | До, мс | После, мс | Общие блоки до | Общие блоки после |
| --- | ---: | ---: | ---: | ---: |
| Полный список операций API | 23,824 | 29,516 | 738 | 738 |
| Полный рублёвый список | 39,569 | 54,849 | 837 | 837 |
| Рублёвый список за месяц | 5,627 | 3,081 | 722 | 681 |
| Рублёвый список по категории | 13,648 | 4,712 | 4 023 | 700 |
| Рублёвый список по категории за месяц | 3,043 | 0,273 | 249 | 161 |
| Сводка по категориям за месяц | 3,145 | 1,393 | 722 | 681 |
| Баланс за всё время | 14,028 | 13,889 | 709 | 709 |

- Фильтр по категории и месяцу ускорился с **3,043 до 0,273 мс** (**11,1 раза**). Фильтр только по категории ускорился с **13,648 до 4,712 мс** (**2,9 раза**). В обоих случаях PostgreSQL выбрал индекс по профилю, валюте, категории и дате.
- Для списка и сводки за месяц PostgreSQL использовал индекс по профилю и дате. Сводка ускорилась с **3,145 до 1,393 мс** (**2,3 раза**).
- Для полных списков и баланса PostgreSQL выбрал те же индексы и обратился к тому же числу блоков. В этих замерах полный рублёвый список занял **54,849 мс** после изменения против **39,569 мс** до него. Этот замер не подтверждает ускорения полного списка.

## Методика

Тест запускался на PostgreSQL 16.16 в отдельном контейнере. Временная схема содержит 300 000 синтетических операций и 600 профилей. У проверяемого профиля 50 000 операций. Данные распределены по 718 дням и 12 категориям, около 90% операций в рублях.

Тест проверяет создание индексов на новой схеме, убирает только два новых индекса из временной таблицы, измеряет исходные запросы и заново создаёт индексы через `AutoMigrate`. Каждый SQL-запрос выполнялся с `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`. Время взято из `Execution Time`. Блоки — сумма `Shared Hit Blocks` и `Shared Read Blocks`.

Для каждого состояния сделано три независимых прогона на одинаковом наборе данных. В каждом прогоне после разогрева сделано семь замеров. В таблице приведена медиана трёх медиан. Тест проверил, что PostgreSQL считает оба индекса действительными, а строки, порядок и суммы всех семи запросов совпадают до и после. Время зависит от объёма данных и плана PostgreSQL. Сетевой обмен и работа браузера в эти числа не входят. Два новых индекса на этом наборе данных занимают около 29 МБ.

## Проверка после объединения с development

В версии на базе `834d793` тест учитывает таблицу счетов и поле `wallet_id`. На PostgreSQL 16.16 прошли создание индексов в пустой схеме, обновление заполненной таблицы и повторный запуск `AutoMigrate` с уже существующими индексами. Результаты всех семи запросов совпали до и после создания индексов.

В одном контрольном прогоне (медиана семи измерений) выборка по категории за месяц заняла 3,326 мс до и 0,392 мс после. Полный рублёвый список занял 59,660 и 63,402 мс соответственно. Это отдельный прогон, его результаты не входят в исходную таблицу.

## Повторить тест

Запускайте на отдельной тестовой базе. Из корня репозитория:

```bash
(
  set -eu
  export POSTGRES_PASSWORD=expense POSTGRES_PORT=0
  project="expense-index-bench-$(openssl rand -hex 6)"
  docker compose -p "$project" up -d --wait db
  trap 'docker compose -p "$project" down -v' EXIT
  addr=$(docker compose -p "$project" port db 5432)
  EXPENSE_INDEX_TEST_DSN="postgres://expense:expense@$addr/expense?sslmode=disable" \
    go test -count=3 -run '^TestTransactionReadIndexes$' -v ./...
)
```

## Применить на работающем сервере

Команда использует запущенный PostgreSQL-контейнер Expense Manager. Пересоздавать контейнер приложения не требуется.

```bash
docker exec -i expense-manager-test-db-1 sh -ec \
  'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "${POSTGRES_DB:-$POSTGRES_USER}"' <<'SQL'
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_transactions_profile_date_id
    ON public.transactions (profile_id, occurred_on, id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_transactions_profile_currency_category_date_id
    ON public.transactions (profile_id, currency, category_id, occurred_on, id);
ANALYZE public.transactions;

SELECT c.relname AS index_name, i.indisvalid AS is_valid
FROM pg_index AS i
JOIN pg_class AS c ON c.oid = i.indexrelid
WHERE i.indrelid = 'public.transactions'::regclass
  AND c.relname IN (
      'idx_transactions_profile_date_id',
      'idx_transactions_profile_currency_category_date_id'
  )
ORDER BY c.relname;
SQL
```

В выводе ожидаются оба индекса со значением `t` в столбце `is_valid`.
