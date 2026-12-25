#!/bin/sh
set -eu
cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME="expensecheck$(openssl rand -hex 8)"
export POSTGRES_PASSWORD="$(openssl rand -hex 32)" APP_PORT=0

cleanup() { docker compose down -v --remove-orphans; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
address() { printf 'http://%s' "$(docker compose port app 8080)"; }

docker compose config --quiet
docker compose up -d --build --wait
python3 smoke.py "$(address)"
curl -fsS -H 'Content-Type: application/json' -d '{"code":"TST","name":"Persistence check","minor_units":2}' "$(address)/api/currencies" >/dev/null
docker compose down
docker compose up -d --wait
curl -fsS "$(address)/api/currencies/TST" | python3 -c 'import json,sys; assert json.load(sys.stdin)["code"] == "TST"'
python3 smoke.py "$(address)"
printf '%s\n' 'OK: cold start and database persistence after container recreation'
