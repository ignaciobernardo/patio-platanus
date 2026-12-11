#!/usr/bin/env bash
# Desde el Mac: sube la carpeta a swiss y despliega. Igual que founder-fighters.
set -euo pipefail
cd "$(dirname "$0")/.."
ssh swiss 'mkdir -p /home/debian/swiss-composes/poker'
rsync -az --delete --exclude=.git --exclude='*.zip' --exclude=.deploy.lock --exclude=/.env --exclude=/api/data --exclude=/api/.env.local ./ swiss:/home/debian/swiss-composes/poker/
ssh swiss 'bash /home/debian/swiss-composes/poker/scripts/deploy-production.sh'
