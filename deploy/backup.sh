#!/bin/sh
# Nightly backup on the server that runs docker-compose.yml (see docs/production.md):
# a checked copy of the database and the administrators' files, taken inside the
# container, copied out to ./backups, and (if rclone has a remote called "offsite")
# copied off the server. Keeps two weeks.
#
# deploy/setup.sh schedules it. By hand: crontab -e, then add
#   0 21 * * * cd /opt/cict-inscriptions && sh deploy/backup.sh >> backups/backup.log 2>&1
# (21:00 on a server that keeps UTC is 02:30 in India)
set -eu

cd "$(dirname "$0")/.."
mkdir -p backups
echo "── $(date -u '+%Y-%m-%d %H:%M:%S') UTC"

docker compose exec -T api python backend/backup_db.py --to /app/backend/data/backups --keep 14
docker compose cp api:/app/backend/data/backups/. backups/

# here too, keep only the newest 14
ls -1d backups/inscriptions-* 2>/dev/null | sort | head -n -14 | xargs -r rm -rf

if command -v rclone >/dev/null 2>&1 && rclone listremotes | grep -q '^offsite:'; then
  rclone sync backups offsite:cict-inscriptions-backups --exclude backup.log
  echo "copied off the server"
fi
