#!/usr/bin/env bash
set -euo pipefail

repository=https://github.com/AndrewMartyshin/Expense-Manager.git
revision=cd6c4cb330244457299c94be86ca2b039620a3c0
project_dir="$HOME/Expense-Manager-release"
app_url=http://127.0.0.1:18080

action="${1:-start}"
case "$action" in
    start|stop) ;;
    *) echo 'Использование: bash ./setup.sh [start|stop]' >&2; exit 1 ;;
esac

platform="$(uname -s)"
wsl=false
case "$platform" in
    Darwin)
        if ! command -v docker >/dev/null && [[ -x /Applications/Docker.app/Contents/Resources/bin/docker ]]; then
            export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
        fi
        ;;
    Linux)
        if [[ -n "${WSL_DISTRO_NAME:-}" ]]; then
            wsl=true
        fi
        ;;
    *) echo 'Запустите setup.sh на Linux, macOS или в Ubuntu через WSL 2.' >&2; exit 1 ;;
esac

admin=()
if (( EUID != 0 )); then
    admin=(sudo)
fi

install_linux_dependencies() {
    local packages=() docker_packages=() package
    for package in git python3; do
        if ! command -v "$package" >/dev/null; then
            packages+=("$package")
        fi
    done

    if [[ "$wsl" == false ]]; then
        if ! command -v docker >/dev/null; then
            docker_packages=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)
        elif ! docker compose version >/dev/null 2>&1; then
            docker_packages=(docker-compose-plugin)
        fi
    fi

    if (( ${#packages[@]} == 0 && ${#docker_packages[@]} == 0 )); then
        return
    fi
    if [[ -r /etc/os-release ]]; then
        . /etc/os-release
    fi
    case "${ID:-}" in
        ubuntu|debian) ;;
        *)
            echo 'Установите Git, Python 3, Docker Engine и Docker Compose v2 для своего дистрибутива.' >&2
            exit 1
            ;;
    esac

    if (( ${#docker_packages[@]} )); then
        packages+=(ca-certificates curl)
    fi
    echo 'Устанавливаю недостающие зависимости.'
    "${admin[@]}" apt-get update
    "${admin[@]}" apt-get install -y "${packages[@]}"

    if (( ${#docker_packages[@]} )); then
        if ! apt-cache show "${docker_packages[0]}" >/dev/null 2>&1; then
            "${admin[@]}" install -m 0755 -d /etc/apt/keyrings
            "${admin[@]}" curl -fsSL "https://download.docker.com/linux/$ID/gpg" \
                -o /etc/apt/keyrings/docker.asc
            "${admin[@]}" chmod a+r /etc/apt/keyrings/docker.asc
            "${admin[@]}" tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/$ID
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
            "${admin[@]}" apt-get update
        fi
        "${admin[@]}" apt-get install -y "${docker_packages[@]}"
        if [[ "${docker_packages[0]}" == docker-ce ]]; then
            "${admin[@]}" systemctl enable --now docker
        fi
    fi
}

if [[ "$action" == start ]]; then
    if [[ "$platform" == Linux ]]; then
        install_linux_dependencies
    elif ! git --version >/dev/null 2>&1 || ! python3 --version >/dev/null 2>&1; then
        echo 'Установите инструменты Apple командой xcode-select --install и повторите запуск.' >&2
        exit 1
    fi
fi

docker_cmd=(docker)
if [[ "$platform" == Darwin || "$wsl" == true ]]; then
    if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
        if [[ "$wsl" == true ]]; then
            echo 'Запустите Docker Desktop в Windows и включите интеграцию WSL для Ubuntu.' >&2
        else
            echo 'Установите и запустите Docker Desktop на Mac, затем повторите команду.' >&2
        fi
        exit 1
    fi
elif ! docker info >/dev/null 2>&1; then
    docker_cmd=("${admin[@]}" docker)
    "${docker_cmd[@]}" info >/dev/null
fi

compose=("${docker_cmd[@]}" compose --env-file .env -f compose.local.yaml)
if [[ "$action" == stop ]]; then
    cd "$project_dir"
    "${compose[@]}" stop
    exit
fi

if [[ ! -e "$project_dir" ]]; then
    git clone --branch release --single-branch "$repository" "$project_dir"
    git -C "$project_dir" switch --detach "$revision"
fi
cd "$project_dir"
if [[ "$(git rev-parse --show-toplevel)" != "$(pwd -P)" ||
      "$(git remote get-url origin)" != "$repository" ||
      "$(git rev-parse HEAD)" != "$revision" ]]; then
    printf 'В %s ожидается копия release на коммите %s.\n' "$project_dir" "$revision" >&2
    exit 1
fi

# The release builds the frontend but does not register its routes.
python3 <<'PY'
from pathlib import Path

path = Path("main.go")
source = path.read_text(encoding="utf-8")
old = '\tif err := setupRouter(db).Run(":" + getenv("PORT", "8080")); err != nil {'
new = '''\tprofileID, err := seedUI(db)
\tif err != nil {
\t\tlog.Fatalf("seed UI: %v", err)
\t}
\trouter := setupRouter(db)
\tregisterUI(router.Group("/api/ui"), db, profileID)
\trouter.Static("/assets", "frontend/dist/assets")
\trouter.StaticFile("/", "frontend/dist/index.html")
\tif err := router.Run(":" + getenv("PORT", "8080")); err != nil {'''
if new not in source:
    if source.count(old) != 1:
        raise SystemExit("Неожиданное содержимое main.go")
    path.write_text(source.replace(old, new, 1), encoding="utf-8")
PY

if [[ ! -e .env ]]; then
    (
        umask 077
        set -o noclobber
        python3 -c 'from secrets import token_hex; print("POSTGRES_PASSWORD=" + token_hex(32))' > .env
    )
fi
unset POSTGRES_PASSWORD

if [[ ! -e compose.local.yaml ]]; then
    cat > compose.local.yaml <<'YAML'
name: expense-manager-local
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: expense
      POSTGRES_DB: expense
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "expense", "-d", "expense"]
      interval: 3s
      timeout: 3s
      retries: 30
  app:
    build: .
    environment:
      DATABASE_URL: "host=db user=expense password=${POSTGRES_PASSWORD:?} dbname=expense port=5432 sslmode=disable"
    ports:
      - "127.0.0.1:18080:8080"
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
      interval: 3s
      timeout: 3s
      retries: 30
volumes:
  pgdata:
YAML
fi

"${compose[@]}" config --quiet
if ! "${compose[@]}" up -d --build --wait --wait-timeout 120; then
    "${compose[@]}" ps -a
    "${compose[@]}" logs --tail=80 app db
    exit 1
fi

if [[ "$wsl" == true ]]; then
    if command -v curl.exe >/dev/null; then
        curl.exe -fsS "$app_url/health"
    else
        "${compose[@]}" exec -T app wget -qO- http://127.0.0.1:8080/health
    fi
    printf '\n'
else
    python3 smoke.py "$app_url"
fi
printf 'Expense Manager запущен. Откройте %s в браузере.\n' "$app_url"
