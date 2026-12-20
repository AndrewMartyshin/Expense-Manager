#!/bin/sh
set -eu
cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME="expensecheck$(openssl rand -hex 8)"
export POSTGRES_PASSWORD="$(openssl rand -hex 32)" APP_PORT=0 POSTGRES_PORT=0

cleanup() { docker compose down -v --remove-orphans; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
address() { printf 'http://%s' "$(docker compose port app 8080)"; }

docker compose config --quiet
docker compose up -d --build --wait
python3 smoke.py "$(address)"
credentials='{"name":"Persistence check","email":"persistence@example.test","password":"compose test only"}'
curl -fsS -H 'Content-Type: application/json' -d "$credentials" "$(address)/api/auth/register" >/dev/null
docker compose down
docker compose up -d --wait
curl -fsS -H 'Content-Type: application/json' -d "$credentials" "$(address)/api/auth/login" |
    python3 -c 'import json,sys; assert json.load(sys.stdin)["email"] == "persistence@example.test"'
python3 smoke.py "$(address)"
printf '%s\n' 'OK: cold start and account persistence after container recreation'
