#!/bin/sh
# Backup of the public stack: database + images and masks. Never deletes old ones. Usage: deploy/backup.sh [folder]
# Restore steps are in deploy/README.md. The files hold patient data: never commit or share them.
set -eu
cd "$(dirname "$0")/.."
out="${1:-deploy/backups}/$(date +%Y%m%d-%H%M%S)"
dc() { docker compose -f docker-compose.yml -f deploy/public.yml --env-file deploy/.env.public "$@"; }
mkdir -p "$out"
dc exec -T db pg_dump -U pbl6 -Fc pbl6 > "$out/db.dump"
dc exec -T api tar -C /srv -czf - data > "$out/data.tgz"
echo "$out"
