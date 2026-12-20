#!/bin/sh
set -eu

usage() {
    printf '%s\n' 'Использование: ./setup.sh [start|stop]'
}

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

case "${1:-start}" in
    start|stop) action="${1:-start}" ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
esac
[ "$#" -le 1 ] || fail 'Передайте одну команду: start или stop.'

cd "$(dirname "$0")"
[ -f docker-compose.yml ] || fail 'Запустите setup.sh из клона Expense-Manager.'
command -v docker >/dev/null 2>&1 || fail 'Установите Docker с Compose v2. Ссылки есть в README.'
docker compose version >/dev/null 2>&1 || fail 'Установите плагин Docker Compose v2.'
docker info >/dev/null || fail 'Запустите Docker и проверьте, что у пользователя есть доступ к нему.'

if [ "$action" = stop ]; then
    docker compose stop
    exit 0
fi

prepare_env() {
    if [ -e .env ] || [ -L .env ] || [ "${POSTGRES_PASSWORD+x}" = x ] ||
       [ -n "${COMPOSE_ENV_FILES:-}" ] || [ -n "${COMPOSE_DISABLE_ENV_FILE:-}" ]; then
        return
    fi

    command -v python3 >/dev/null 2>&1 || fail 'Для первого запуска установите Python 3 или задайте пароль PostgreSQL в .env.'

    config=$(docker compose config --format json)
    pgdata=$(printf '%s' "$config" | python3 -c 'import json, sys; print(json.load(sys.stdin)["volumes"]["pgdata"]["name"])')
    volumes=$(docker volume ls -q)
    if printf '%s\n' "$volumes" | grep -Fxq "$pgdata"; then
        return
    fi

    (
        umask 077
        python3 <<'PYTHON'
from secrets import token_hex

with open(".env", "x", encoding="utf-8") as env_file:
    env_file.write(f"POSTGRES_PASSWORD={token_hex(32)}\n")
PYTHON
    )
}

docker compose up --help | grep -q -- '--wait-timeout' ||
    fail 'Обновите Docker Compose до версии с поддержкой up --wait-timeout.'
prepare_env
docker compose config --quiet
if ! docker compose up -d --build --wait --wait-timeout 120; then
    docker compose ps -a
    fail 'Запуск не завершился. Для диагностики выполните docker compose logs --tail=80 app db.'
fi

address=$(docker compose port app 8080)
printf 'РасходМенеджер запущен. Локальный адрес: http://%s\n' "$address"
