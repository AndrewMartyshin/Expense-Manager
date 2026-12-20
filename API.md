# REST API Expense Manager

Примеры рассчитаны на локальный запуск по адресу `http://127.0.0.1:8080`. Фронтенд обращается к `/api` на том же хосте. Для JSON-запросов используйте `Content-Type: application/json`. [Инструкция запуска](INSTALLATION.md)

## Доступность и сессия

| Метод и путь | Доступ | Успешный ответ |
| --- | --- | --- |
| `GET /health` | Публичный | `200`, `{"status":"ok"}`. |
| `POST /api/auth/register` | Публичный | `201`, объект пользователя и cookie сессии. |
| `POST /api/auth/login` | Публичный | `200`, объект пользователя и cookie сессии. |
| `GET /api/auth/me` | Сессия | `200`, объект текущего пользователя. |
| `POST /api/auth/logout` | Публичный | `204`, текущая сессия отозвана при наличии. |

Тело регистрации содержит `name`, `email` и `password`. Имя после удаления пробелов с краёв должно содержать от 1 до 80 символов. Почта нормализуется до нижнего регистра. Минимальная длина пароля — 12 символов, максимальный размер — 72 байта. Для входа передайте `email` и `password`.

Регистрация, вход и `/api/auth/me` возвращают объект следующего вида.

```json
{"id":1,"name":"Анна","email":"anna@example.test"}
```

Регистрация и вход устанавливают cookie `expense_session` на 7 дней с `HttpOnly`, `SameSite=Lax` и путём `/api`. При запуске за HTTPS с `SESSION_COOKIE_SECURE=true` добавляется `Secure`. После выхода сервер удаляет сессию и сбрасывает cookie. Владелец операций определяется по сессии. Если клиент передаёт `X-Expense-Profile`, сервер проверяет его совпадение с ID профиля в сессии.

## Операции и отчёты веб-интерфейса

Все маршруты раздела требуют активной сессии. Суммы указаны в копейках, валюта — `RUB`.

| Метод и путь | Параметры | Успешный ответ |
| --- | --- | --- |
| `GET /api/ui/transactions` | `date_from`, `date_to`, `category`, `sort` | `200`, объект с массивом `items` и количеством `count`. |
| `POST /api/ui/transactions` | JSON с полями `category`, `type`, `date`, `amount_minor` | `201`, созданная операция. |
| `DELETE /api/ui/transactions/{id}` | ID операции в пути | `204`. |
| `GET /api/ui/balance` | — | `200`, `income_minor`, `expense_minor` и `balance_minor` за всё время. |
| `GET /api/ui/summary` | `date_from`, `date_to` | `200`, массив `items` с полями `type`, `category`, `amount_minor`. |

Границы периода задаются в формате `YYYY-MM-DD` и включаются в выборку. В `category` указывается код категории, например `groceries`. Порядок по умолчанию — от новых операций к старым. Значение `sort=asc` меняет порядок на обратный. При совпадении дат используется ID. Сводка учитывает все категории выбранного периода.

Пример тела запроса на создание.

```json
{"category":"groceries","type":"expense","date":"2025-12-01","amount_minor":45050}
```

`45050` означает 450,50 ₽. Допустимы суммы от 1 до 1 000 000 000 копеек, типы `income` и `expense`. Используйте текущую дату по Москве или более раннюю. Категория должна соответствовать типу. В ответе UI API поле `id` — строка, а дата возвращается в поле `date`.

Примеры запросов с фильтрацией по периоду.

```text
GET /api/ui/transactions?date_from=2025-12-01&date_to=2025-12-31&category=groceries&sort=asc
GET /api/ui/summary?date_from=2025-12-01&date_to=2025-12-31
```

## Профиль, справочники и общий API операций

| Метод и путь | Ответ и поведение |
| --- | --- |
| `GET /api/profiles`, `GET /api/profiles/{id}` | `200`, текущий профиль в массиве либо как один объект. |
| `GET /api/categories`, `GET /api/categories/{id}` | `200`, категории для чтения. |
| `GET /api/currencies`, `GET /api/currencies/{code}` | `200`, валюты для чтения. Код приводится к верхнему регистру. |
| `GET /api/transactions`, `GET /api/transactions/{id}` | `200`, собственные операции во всех доступных валютах. |
| `POST /api/transactions` | `201`, новая операция. `200`, существующая операция при повторе ключа идемпотентности. |
| `DELETE /api/transactions/{id}` | `204`, собственная операция удалена. |

Общий API принимает `category_id`, трёхбуквенный код `currency`, `type`, положительную сумму `amount_minor` и дату `occurred_on` в формате `YYYY-MM-DD`. Необязательные поля — `description` и `idempotency_key`. Сумма выражена в минимальных единицах соответствующей валюты. Повторный запрос с тем же ключом для текущего профиля возвращает уже созданную операцию без повторной записи.

## Ошибки

В случае ошибки сервер возвращает объект с полем `error`, например `{"error":"session_required"}`.

| Код | Значение и примеры |
| --- | --- |
| `400` | Некорректное тело, дата, сумма, категория или ID. Регистрация может вернуть `invalid_name`, `invalid_email`, `invalid_password` или `invalid_request`. |
| `401` | Ошибка входа `invalid_credentials` либо отсутствие действующей сессии `session_required`. |
| `403` | Запрос с другого origin отклонён проверкой `cross_origin_request`. |
| `404` | Запись отсутствует в области доступа текущего профиля. |
| `409` | Конфликт, например `email_taken` при повторной регистрации. |
| `500` | Внутренняя ошибка приложения или БД. |

## Пример работы с cookie

Запускайте этот пример на локальной или тестовой установке. Он создаёт тестовый аккаунт и одну операцию.

```bash
(
  set -eu
  base=http://127.0.0.1:8080
  cookies=$(mktemp)
  trap 'unlink "$cookies"' EXIT
  email="api-demo-$(date +%s)@example.test"

  curl -fsS -c "$cookies" -H 'Content-Type: application/json' \
    -d "{\"name\":\"Демо\",\"email\":\"$email\",\"password\":\"local-demo-password\"}" \
    "$base/api/auth/register"
  printf '\n'

  curl -fsS -b "$cookies" -H 'Content-Type: application/json' \
    -d '{"category":"groceries","type":"expense","date":"2025-12-01","amount_minor":45050}' \
    "$base/api/ui/transactions"
  printf '\n'

  curl -fsS -b "$cookies" "$base/api/ui/balance"
  printf '\n'

  curl -fsS -b "$cookies" -c "$cookies" -X POST "$base/api/auth/logout"
)
```

Сессии и проверка доступа реализованы в `auth.go`, маршруты UI — в `ui.go`, общий API — в `handlers.go`. [Исходники в development](https://github.com/AndrewMartyshin/Expense-Manager/tree/development)
