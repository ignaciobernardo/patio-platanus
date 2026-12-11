#!/usr/bin/env bash
# Corre en swiss: construye la imagen y cambia el contenedor solo si el build salió bien.
set -euo pipefail
REPO_DIR="${REPO_DIR:-/home/debian/swiss-composes/poker}"
cd "$REPO_DIR"
exec 9> .deploy.lock
flock 9
touch .env
docker compose -f docker-compose.production.yml build web api
docker compose -f docker-compose.production.yml up -d --wait --wait-timeout 90 api web
docker exec poker-web wget -q -O /dev/null http://127.0.0.1/healthz
echo "Poker desplegado: ${DEPLOY_SHA:-manual}"
