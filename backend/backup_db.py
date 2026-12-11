"""A dated backup of everything the service keeps: the account database (accounts,
saved readings, reports, two-step sign-in), the correction memory and the drawn boxes.

Safe while the server runs: the database is copied with SQLite's own online backup,
then checked. Old backups beyond --keep are removed. Standard library only.

    python backend/backup_db.py                      # into ./backups
    python backend/backup_db.py --to /mnt/backups --keep 30

In the container (docker-compose.yml), into the data volume, then out to the host:

    docker compose exec -T api python backend/backup_db.py --to /app/backend/data/backups
    docker compose cp api:/app/backend/data/backups/. ./backups/

Copy ./backups somewhere off the server too (docs/production.md, "Backups": rsync to
another server, or rclone). The backups hold personal data: keep them private, never in git.
deploy/restore.sh puts one back.

To restore: stop the server, put the .db file (unzipped) where DATABASE_PATH points
(default backend/data/epigraphy.db) and the two .json files where they belong, start.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
PREFIX = "inscriptions-"


def _setting(name: str, default: Path) -> Path:
    value = os.environ.get(name, "").strip()
    return Path(value) if value else default


def backup(dest: Path, keep: int) -> Path:
    db = _setting("DATABASE_PATH", BACKEND / "data" / "epigraphy.db")
    if not db.exists():
        sys.exit(f"No database at {db} (set DATABASE_PATH if it lives elsewhere).")
    dest.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    folder = dest / f"{PREFIX}{stamp}"
    folder.mkdir()

    # the database: an online copy, checked, then compressed
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "epigraphy.db"
        src = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=30)
        dst = sqlite3.connect(copy)
        try:
            src.backup(dst)
            ok = dst.execute("PRAGMA integrity_check").fetchone()[0]
            users = dst.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            readings = dst.execute("SELECT COUNT(*) FROM readings").fetchone()[0]
        finally:
            dst.close()
            src.close()
        if ok != "ok":
            shutil.rmtree(folder, ignore_errors=True)
            sys.exit(f"The copy failed its check ({ok}); nothing was kept.")
        with open(copy, "rb") as fin, gzip.open(folder / "epigraphy.db.gz", "wb", compresslevel=6) as fout:
            shutil.copyfileobj(fin, fout)

    # the administrators' files, and the sign-in secret when it was generated rather than set
    others = [
        _setting("CORRECTIONS_MEMORY_PATH", BACKEND / "corrections_memory.json"),
        _setting("USER_BOXES_PATH", BACKEND / "user_boxes.json"),
        db.parent / "jwt_secret",
    ]
    for f in others:
        if f.exists():
            shutil.copy2(f, folder / f.name)

    # keep the newest `keep` backups
    old = sorted(p for p in dest.iterdir() if p.is_dir() and p.name.startswith(PREFIX))
    for p in old[:-keep] if keep > 0 else []:
        shutil.rmtree(p, ignore_errors=True)

    size = sum(p.stat().st_size for p in folder.iterdir())
    # for the administrators' System page: when the last good backup was taken
    try:
        (db.parent / "last_backup.json").write_text(json.dumps({
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "folder": folder.name,
            "accounts": users, "readings": readings, "bytes": size}), encoding="utf-8")
    except OSError:
        pass
    print(f"Backed up {users} accounts and {readings} readings to {folder} ({size / 1024:.0f} KB).")
    return folder


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--to", type=Path, default=Path("backups"), help="folder for the backups (default ./backups)")
    ap.add_argument("--keep", type=int, default=14, help="how many backups to keep (default 14; 0 keeps all)")
    args = ap.parse_args()
    backup(args.to, args.keep)


if __name__ == "__main__":
    main()
