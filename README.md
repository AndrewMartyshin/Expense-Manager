# РасходМенеджер

Веб-приложение для учёта личных доходов и расходов. Бэкенд использует Go, Gin, GORM и PostgreSQL, интерфейс собран на React и TypeScript.

## Быстрый запуск

Нужны Git и запущенный Docker с Compose v2. Python 3 используется для генерации пароля на первом запуске. На Linux можно использовать Docker Engine, на macOS и Windows — Docker Desktop. На Windows команды выполняются в терминале WSL 2 с включённой интеграцией Docker Desktop. [Установка Docker](https://docs.docker.com/get-started/get-docker/) · [Docker в WSL 2](https://docs.docker.com/desktop/features/wsl/)

```bash
git clone --branch development https://github.com/AndrewMartyshin/Expense-Manager.git
cd Expense-Manager
./setup.sh
```

Скрипт собирает приложение, запускает PostgreSQL и ждёт готовности обоих контейнеров. При стандартном первом запуске он создаёт `.env` со случайным паролем для новой базы. Сохраните этот файл для следующих запусков. По умолчанию приложение доступно по адресу `http://127.0.0.1:8080`. Откройте адрес из вывода, зарегистрируйтесь и добавьте первую операцию. После регистрации вход выполняется автоматически.

```bash
./setup.sh stop       # остановить контейнеры и сохранить данные
./setup.sh start      # запустить или пересобрать приложение
docker compose ps
docker compose logs --tail=80 app db
```

### Настройки запуска

Параметры можно задать в `.env` в корне проекта. Для смены занятого порта добавьте строку `APP_PORT=18080` и запустите скрипт снова.

| Переменная | Назначение |
| --- | --- |
| `APP_PORT` | Локальный порт приложения. По умолчанию `8080`. |
| `POSTGRES_PORT` | Локальный порт PostgreSQL. По умолчанию `5432`. Значение `0` отдаёт выбор свободного порта Docker. |
| `POSTGRES_PASSWORD` | Пароль PostgreSQL. Для существующего тома используйте пароль, с которым база уже была создана. |
| `SESSION_COOKIE_SECURE` | Установите `true`, если браузер открывает приложение по HTTPS. Для локального HTTP оставьте `false`. |

### Запуск на сервере

Оба порта Compose привязаны к `127.0.0.1`. Для доступа по домену настройте HTTPS-прокси на локальный `APP_PORT`. Например, с `APP_PORT=18080` прокси направляет запросы на `http://127.0.0.1:18080`. Задайте `SESSION_COOKIE_SECURE=true`. Для новой серверной базы можно задать `POSTGRES_PORT=0`, чтобы избежать конфликта с установленным PostgreSQL.

Обновляйте действующую установку из её каталога Compose с тем же именем проекта, томом PostgreSQL и настройками подключения. Команда `./setup.sh` запускает проект из каталога текущего клона.

### Локальная разработка

Для прямого запуска нужны Go 1.25+ и Node.js 22.12+. Если контейнер `app` уже занимает порт `8080`, освободите его командой `docker compose stop app`.

Из корня проекта запустите PostgreSQL и API. Эти команды используют пароль и порт PostgreSQL из текущего Compose-проекта.

```bash
docker compose up -d --wait db
db_address=$(docker compose port db 5432)
db_password=$(docker compose exec -T db printenv POSTGRES_PASSWORD)
DATABASE_URL="host=127.0.0.1 port=${db_address##*:} user=expense password=$db_password dbname=expense sslmode=disable" go run .
```

В другом терминале запустите Vite.

```bash
cd frontend
npm ci
npm run dev
```

Vite проксирует API на `http://127.0.0.1:8080`. Если порт Go изменён через `PORT`, задайте `API_PROXY_TARGET`.

## API

| Метод | Путь | Действие |
| --- | --- | --- |
| POST | `/api/auth/register` | Создать аккаунт и сессию. Тело JSON содержит `name`, `email`, `password` |
| POST | `/api/auth/login` | Войти по `email` и `password` |
| GET | `/api/auth/me` | Получить `id`, `name` и `email` текущего пользователя |
| POST | `/api/auth/logout` | Завершить текущую сессию |
| GET | `/api/profiles`, `/api/profiles/:id` | Прочитать свой профиль |
| GET | `/api/categories`, `/api/categories/:id` | Прочитать справочник категорий |
| GET | `/api/currencies`, `/api/currencies/:code` | Прочитать справочник валют |
| GET, POST | `/api/transactions` | Прочитать или добавить свои операции |
| GET, DELETE | `/api/transactions/:id` | Прочитать или удалить свою операцию |
| GET, POST | `/api/ui/transactions` | Прочитать или добавить свои рублёвые операции |
| DELETE | `/api/ui/transactions/:id` | Удалить свою рублёвую операцию |
| GET | `/api/ui/balance`, `/api/ui/summary` | Получить свой баланс и сводку по категориям |

Вход и регистрация устанавливают cookie сессии на семь дней. Для запросов к закрытым маршрутам отправляйте эту cookie. Владельца новой операции сервер определяет по сессии. `amount_minor` хранит сумму в минимальных единицах валюты. Повторный `POST /api/transactions` с тем же `idempotency_key` для того же аккаунта возвращает уже созданную запись.

При обновлении существующей базы операции и профили сохраняются. Зарегистрированный пользователь получает новый профиль с пустым реестром. Для восстановления доступа к старым операциям администратор базы может перенести их на подтверждённый профиль владельца.

## Проверка

`python3 smoke.py http://localhost:8080` проверяет сборку фронтенда, вход, выход, разграничение доступа между двумя аккаунтами и операции с расходами. `./verify-compose.sh` запускает ту же проверку в отдельном Compose-проекте и проверяет сохранение аккаунта после пересоздания контейнеров.
