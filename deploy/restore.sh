#!/bin/sh
# Put a backup back, on the server that runs docker-compose.yml (see
# docs/production.md, "Backups"). The reading service is stopped for a minute.
#
#   sh deploy/restore.sh backups/inscriptions-20261211-023000
#
# Try it once on a test machine before you need it.
set -eu

cd "$(dirname "$0")/.."
B="${1:?Name the backup folder, for example backups/inscriptions-20261211-023000}"
[ -f "$B/epigraphy.db.gz" ] || { echo "There is no epigraphy.db.gz in $B" >&2; exit 1; }
B="$(cd "$B" && pwd)"

echo "Restoring $B"
docker compose stop api

# In a one-off container with the same data volume, as root, so the files can
# be given to the service's own user (uid 10001) afterwards. The old database's
# -wal and -shm files go first: left in place, SQLite would apply them to the
# restored database.
docker compose run --rm --no-deps --user root -v "$B:/restore:ro" api sh -c '
  set -e
  D=/app/backend/data
  rm -f "$D/epigraphy.db-wal" "$D/epigraphy.db-shm"
  gunzip -c /restore/epigraphy.db.gz > "$D/epigraphy.db"
  for f in corrections_memory.json user_boxes.json jwt_secret; do
    if [ -f "/restore/$f" ]; then cp "/restore/$f" "$D/$f"; fi
  done
  chown -R 10001:10001 "$D"
  python -c "import sqlite3; c = sqlite3.connect(\"$D/epigraphy.db\"); print(\"Database check:\", c.execute(\"PRAGMA integrity_check\").fetchone()[0]); print(\"Accounts:\", c.execute(\"SELECT COUNT(*) FROM users\").fetchone()[0])"
'

docker compose start api
echo "Done. Check it: docker compose exec api python backend/selfcheck.py"
