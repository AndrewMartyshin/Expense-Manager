# РасходМенеджер — базовый CRD backend

Go + Gin + GORM + Postgres. Create / Read / Delete для profiles, categories, currencies, transactions.

## Полный локальный запуск

Сохраните [setup.sh](setup.sh). Скрипт скачает ветку `release` в `~/Expense-Manager-release`, соберёт фронтенд и API, поднимет PostgreSQL и проверит приложение. После успешного запуска откройте [http://127.0.0.1:18080](http://127.0.0.1:18080) в браузере на том же компьютере.

### Linux

Откройте терминал в папке с `setup.sh` и выполните команду.

```bash
bash ./setup.sh
```

На Ubuntu и Debian скрипт установит недостающие зависимости. Если терминал запросит пароль `sudo`, введите пароль учётной записи Linux. Для других дистрибутивов заранее установите Git, Python 3, Docker Engine и Docker Compose v2. [Установка Docker Engine](https://docs.docker.com/engine/install/)

### macOS

1. Если `git` или `python3` недоступны, выполните `xcode-select --install` и дождитесь завершения установки. [Инструменты командной строки Apple](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools)
2. Установите Docker Desktop для своего Mac и запустите его. Дождитесь, пока Docker Engine будет готов. [Docker Desktop для Mac](https://docs.docker.com/desktop/setup/install/mac-install/)
3. Откройте Терминал в папке с `setup.sh` и выполните команду.

```bash
bash ./setup.sh
```

### Windows

1. Если Ubuntu ещё не установлен в WSL, откройте PowerShell от имени администратора и выполните `wsl --install -d Ubuntu`. После установки перезагрузите компьютер, откройте Ubuntu и создайте учётную запись Linux. В выводе `wsl -l -v` у Ubuntu должна быть версия `2`. При необходимости выполните `wsl --set-version Ubuntu 2`. [Установка WSL](https://learn.microsoft.com/windows/wsl/install)
2. Установите и запустите Docker Desktop с движком WSL 2. В **Settings → Resources → WSL Integration** включите Ubuntu и примените настройки. [Docker Desktop для Windows](https://docs.docker.com/desktop/setup/install/windows-install/) · [Интеграция с WSL](https://docs.docker.com/desktop/features/wsl/)
3. Откройте PowerShell в папке с `setup.sh` и выполните команду. Проект сохранится в домашней папке Ubuntu внутри WSL. Открывайте сайт в браузере Windows.

```powershell
wsl -d Ubuntu -- bash ./setup.sh
```

### Остановка и повторный запуск

В той же папке выполните `bash ./setup.sh stop` на Linux или macOS, либо `wsl -d Ubuntu -- bash ./setup.sh stop` в PowerShell. Данные PostgreSQL сохранятся. Для повторного запуска используйте исходную команду.

## Эндпоинты

| Метод | Путь | Действие |
| --- | --- | --- |
| POST / GET | `/api/profiles` | создать / список |
| GET / DELETE | `/api/profiles/:id` | получить / удалить |
| POST / GET | `/api/categories` | то же |
| GET / DELETE | `/api/categories/:id` | то же |
| POST / GET | `/api/currencies` | то же |
| GET / DELETE | `/api/currencies/:code` | то же (ключ — код валюты) |
| POST / GET | `/api/transactions` | то же (список: свежие сверху) |
| GET / DELETE | `/api/transactions/:id` | то же |

## Быстрая проверка

```bash
curl -X POST localhost:8080/api/profiles   -d '{"name":"Аня"}'
curl -X POST localhost:8080/api/currencies -d '{"code":"RUB","name":"Рубль","minor_units":2}'
curl -X POST localhost:8080/api/categories -d '{"code":"food","name":"Продукты","type":"expense"}'
curl -X POST localhost:8080/api/transactions -d '{
  "profile_id":1,"category_id":1,"currency":"RUB","type":"expense",
  "amount_minor":45050,"occurred_on":"2026-11-26","description":"Пятёрочка",
  "idempotency_key":"abc-1"}'
curl localhost:8080/api/transactions
curl -X DELETE localhost:8080/api/transactions/1
```

`amount_minor` — сумма в минимальных единицах (45050 = 450,50 ₽).
Повторный POST с тем же `idempotency_key` для того же профиля вернёт уже созданную операцию (200), а не дубль.
