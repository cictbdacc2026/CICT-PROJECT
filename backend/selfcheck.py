"""
Checks that this server can read inscriptions, before and after it goes live.

    python backend/selfcheck.py                         the files, settings and a test reading
    python backend/selfcheck.py --photo inscription.jpg also time a reading of a real photo
    python backend/selfcheck.py --url https://site/     also check the live website from outside
    python backend/selfcheck.py --email you@example.org send a test email
    python backend/selfcheck.py --gemini                ask the language model once (uses a little quota)

With Docker:  docker compose exec api python backend/selfcheck.py
It reads the same settings as the server (backend/.env) and changes nothing:
no account is made and the database is opened read-only. It prints no secret.
Exit code 0: nothing failed (warnings are allowed); 1: something must be fixed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
ROOT = BACKEND.parent
MODELS = ROOT / "models"

# The model files the readings were tested with. A different file is allowed
# (a retrained model), but readings can then differ from the tested ones.
TESTED_MODELS = {
    "best.pt": "08bb22a72a842cc45a1dac6d54ce2f1c0447f4e5621fccbaf621beeb3721facf",
    "ancient_tamil_classifier.pth": "2ef7e013458879ee038fe712c086ec30fe63d49d3929db60067427aee1370b8c",
}
MODEL_DATA = ["class_to_idx.json", "idx_to_chars.json", "tamil_bigrams.json", "tamil_trigrams.json"]

failed = 0
warned = 0


def ok(text: str, hint: str = "") -> None:  # (hint: only for the same call shape as warn)
    print(f"  [ ok ] {text}")


def warn(text: str, hint: str = "") -> None:
    global warned
    warned += 1
    print(f"  [warn] {text}")
    if hint:
        print(f"         {hint}")


def fail(text: str, hint: str = "") -> None:
    global failed
    failed += 1
    print(f"  [FAIL] {text}")
    if hint:
        print(f"         {hint}")


def section(title: str) -> None:
    print(f"\n{title}")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def check_python() -> None:
    section("Python and packages")
    v = sys.version_info
    (ok if v >= (3, 10) else fail)(f"Python {v.major}.{v.minor}.{v.micro}")
    if v[:2] != (3, 14):
        warn("The packages were tested with Python 3.14", "Other versions usually work; the Docker image uses 3.14.")
    try:
        from importlib.metadata import version, PackageNotFoundError
    except ImportError:
        return
    pins = {}
    for line in (BACKEND / "requirements.txt").read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if "==" in line and not line.startswith("-"):
            name, ver = line.split("==", 1)
            pins[name.split("[", 1)[0].strip()] = ver.strip()
    other = []
    for name, want in pins.items():
        try:
            have = version(name)
        except PackageNotFoundError:
            fail(f"{name} is not installed", "Run: pip install -r backend/requirements.txt")
            continue
        if have.split("+", 1)[0] != want:
            other.append(f"{name} {have} (tested {want})")
    if other:
        warn("Packages at other versions than tested: " + ", ".join(other),
             "Readings may differ slightly. pip install -r backend/requirements.txt installs the tested ones.")
    elif pins:
        ok(f"{len(pins)} packages at the tested versions")


def check_model_files() -> None:
    section("Model files")
    for name, tested in TESTED_MODELS.items():
        path = MODELS / name
        if not path.exists():
            fail(f"models/{name} is missing", "Copy the models folder from the project's repository.")
            continue
        with open(path, "rb") as f:
            head = f.read(64)
        if head.startswith(b"version https://git-lfs"):
            fail(f"models/{name} is a Git LFS pointer, not the model", "Run: git lfs pull")
            continue
        size = path.stat().st_size / 1e6
        if sha256(path) == tested:
            ok(f"models/{name} ({size:.0f} MB), the tested model")
        else:
            warn(f"models/{name} ({size:.0f} MB) is not the tested model",
                 "Fine if it was retrained on purpose; otherwise copy it again (a partial copy also shows here).")
    for name in MODEL_DATA:
        path = MODELS / name
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            ok(f"models/{name} ({len(data)} entries)")
        except FileNotFoundError:
            fail(f"models/{name} is missing")
        except ValueError:
            fail(f"models/{name} is damaged (not valid JSON)", "Copy it again from the repository.")


def check_settings() -> None:
    section("Settings (backend/.env)")
    env = os.environ.get
    production = env("APP_ENV", "development").strip().lower() == "production"
    (ok if production else warn)(f"APP_ENV={env('APP_ENV', 'development')}",
                                 "" if production else "Set APP_ENV=production on the live server.")

    secret = env("JWT_SECRET", "").strip()
    if len(secret) >= 32:
        ok("JWT_SECRET is set")
    elif secret:
        fail("JWT_SECRET is too short (under 32 characters)",
             'Make one with: python -c "import secrets; print(secrets.token_urlsafe(48))"')
    elif (BACKEND / "data" / "jwt_secret").exists() or Path(env("DATABASE_PATH", "x")).with_name("jwt_secret").exists():
        warn("JWT_SECRET is not set: sessions use the key kept in the data folder",
             "That works while the data folder is kept; setting JWT_SECRET is safer.")
    else:
        warn("JWT_SECRET is not set", "Set it, or everyone is signed out whenever the data folder is replaced.")

    if env("ADMIN_EMAIL", "").strip() and env("ADMIN_PASSWORD", "").strip():
        ok("The administrator account is set (ADMIN_EMAIL, ADMIN_PASSWORD)")
    else:
        warn("ADMIN_EMAIL or ADMIN_PASSWORD is not set", "No administrator account is made at start-up.")

    origins = env("ALLOWED_ORIGINS", "").strip()
    if origins:
        ok(f"ALLOWED_ORIGINS={origins}")
    elif production:
        warn("ALLOWED_ORIGINS is not set: any website may call this API",
             "Set it to the site's address, e.g. https://inscriptions.example.org")

    if env("GEMINI_API_KEY", "").strip():
        ok(f"Translations on (GEMINI_API_KEY is set; model {env('GEMINI_MODEL', 'gemini-3.5-flash-lite')})")
    else:
        warn("GEMINI_API_KEY is not set", "Visitors get the letters without word division and translation.")

    import mailer
    if mailer.enabled():
        url = mailer.app_url()
        ok(f"Email on (through {env('SMTP_HOST')}:{env('SMTP_PORT', '587')}; links to {url})")
        if production and not url.startswith("https://"):
            warn("APP_URL does not start with https://", "Password-reset links should use the secure address.")
    else:
        warn("Email is off (SMTP_HOST, SMTP_FROM or APP_URL missing)",
             'The site then does not offer "Forgot password?". See docs/production.md, "Email".')


def check_storage() -> None:
    section("Storage")
    import db
    folders = {db.DB_PATH.parent}
    for name in ("CORRECTIONS_MEMORY_PATH", "USER_BOXES_PATH"):
        if os.environ.get(name):
            folders.add(Path(os.environ[name]).parent)
    for folder in sorted(folders):
        try:
            folder.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=folder, prefix=".selfcheck-"):
                pass
            ok(f"{folder} can be written")
        except OSError as e:
            fail(f"{folder} cannot be written ({e.strerror})",
                 "The server's user must own this folder (Docker: the api-data volume).")
        free = shutil.disk_usage(folder).free / 1e9
        (ok if free >= 2 else warn)(f"{free:.1f} GB free on that disk",
                                    "" if free >= 2 else "Keep at least 2 GB free for the database and backups.")

    if not db.DB_PATH.exists():
        warn(f"No database yet at {db.DB_PATH}", "It is made when the server first starts.")
        return
    try:
        conn = sqlite3.connect(f"file:{db.DB_PATH.as_posix()}?mode=ro", uri=True, timeout=10)
        with conn:
            check = conn.execute("PRAGMA quick_check").fetchone()[0]
            users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            admins = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]
        conn.close()
        size = db.DB_PATH.stat().st_size / 1e6
        if check == "ok":
            ok(f"Database sound ({size:.1f} MB, {users} accounts, {admins} administrator{'s' if admins != 1 else ''})")
        else:
            fail("The database is damaged", "Restore the latest backup (docs/production.md, \"Backups\").")
        if admins == 0:
            warn("No administrator account yet", "Set ADMIN_EMAIL and ADMIN_PASSWORD, then restart the server.")
    except sqlite3.Error as e:
        fail(f"The database could not be read ({e})")

    backups = sorted((ROOT / "backups").glob("inscriptions-*")) if (ROOT / "backups").exists() else []
    if backups:
        age = (time.time() - backups[-1].stat().st_mtime) / 86400
        (ok if age < 2 else warn)(f"Latest backup {age:.1f} days old ({backups[-1].name})",
                                  "" if age < 2 else "Backups should run every night (deploy/backup.sh).")


def check_memory() -> None:
    section("Memory and processor")
    limit = None
    try:
        raw = Path("/sys/fs/cgroup/memory.max").read_text().strip()
        limit = None if raw == "max" else int(raw) / 1e9
    except (OSError, ValueError):
        pass
    total = None
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                total = int(line.split()[1]) / 1e6
    except OSError:
        pass
    room = min(x for x in (limit, total) if x) if (limit or total) else None
    if room is None:
        ok("Memory: not measured on this system")
    elif room >= 3:
        ok(f"{room:.1f} GB memory for the server")
    else:
        warn(f"Only {room:.1f} GB memory for the server", "Readings need about 2 GB; 4 GB or more is comfortable.")


def check_reading(photo: str | None) -> None:
    section("Reading models")
    try:
        import numpy as np
        import cv2
        import main
        import classifier
        import line_finder
        import segmentation
    except Exception as e:
        fail(f"The server code could not be loaded: {type(e).__name__}: {e}")
        return
    ok(f"One reading uses {main.TORCH_THREADS} processor core{'s' if main.TORCH_THREADS != 1 else ''} (TORCH_THREADS)")
    try:
        started = time.perf_counter()
        classifier._ensure_loaded()
        classes = classifier.get_num_classes()
        names = len(json.loads((MODELS / "class_to_idx.json").read_text(encoding="utf-8")))
        if segmentation._YOLO_MODEL is None:
            fail("The letter finder (models/best.pt) did not load")
            return
        ok(f"Models loaded in {time.perf_counter() - started:.1f} s ({classes} letter classes)")
        if classes != names:
            fail(f"The classifier has {classes} classes but class_to_idx.json lists {names}",
                 "The model and its class list come from different trainings: copy both again.")
    except Exception as e:
        fail(f"The models could not be loaded: {type(e).__name__}: {e}")
        return

    main._model_thread_setup()
    img = np.full((360, 1100, 3), 228, np.uint8)
    cv2.putText(img, "KALVETTU", (40, 240), cv2.FONT_HERSHEY_SIMPLEX, 4, (40, 40, 40), 12)
    jobs = [("a test picture", cv2.imencode(".jpg", img)[1].tobytes())]
    if photo:
        try:
            jobs.append((Path(photo).name, Path(photo).read_bytes()))
        except OSError as e:
            fail(f"The photo could not be opened ({e.strerror})")
    for label, raw in jobs:
        try:
            image = main._decode_image(raw)
            started = time.perf_counter()
            lines = line_finder.find_lines(segmentation._YOLO_MODEL, image)
            line_time = time.perf_counter() - started
            started = time.perf_counter()
            result = main._translate_pipeline(raw, "selfcheck.jpg", "smart", 4, None, False, None)
            took = time.perf_counter() - started
            ok(f"Read {label}: {len(lines)} lines in {line_time:.1f} s, "
               f"{len(result.words)} letters in {took:.1f} s")
            if took > 90:
                warn("That reading was slow", "More processor cores (TORCH_THREADS) or a lighter server load help.")
        except Exception as e:
            fail(f"Reading {label} failed: {type(e).__name__}: {e}")


def check_email(to: str) -> None:
    section("Email")
    import mailer
    if not mailer.enabled():
        fail("Email is off, so nothing was sent (SMTP_HOST, SMTP_FROM or APP_URL missing)")
        return
    sent = mailer.send(to, "Test from the Tamil inscription site",
                       "This test email shows that the site can send password-reset links.\n\n"
                       f"Sent by backend/selfcheck.py from {mailer.app_url()}.")
    if sent:
        ok(f"Test email handed to {os.environ.get('SMTP_HOST')}: check the inbox (and spam folder) of {to}")
    else:
        fail("The test email could not be sent", "The log line above says why (wrong password, port or blocked server).")


def check_gemini() -> None:
    section("Translation (language model)")
    from gemini_engine import gemini_epigraphic_refine, is_gemini_enabled
    if not is_gemini_enabled():
        fail("GEMINI_API_KEY is not set")
        return
    started = time.perf_counter()
    try:
        answer = gemini_epigraphic_refine(["ஸ்ரீ", "ரா", "ஜ", "ரா", "ஜ"])
    except Exception as e:
        answer = None
        print(f"         {type(e).__name__}: {e}")
    if answer:
        ok(f"The language model answered in {time.perf_counter() - started:.1f} s")
    else:
        fail("The language model did not answer",
             "Check the key, its daily quota and that this server can reach generativelanguage.googleapis.com.")


def check_site(url: str) -> None:
    section(f"Live website ({url})")
    url = url.rstrip("/") + "/"

    def get(address: str):
        req = urllib.request.Request(address, headers={"User-Agent": "cict-selfcheck"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()
        except (urllib.error.URLError, OSError) as e:
            return None, None, str(getattr(e, "reason", e)).encode()

    status, headers, body = get(url)
    if status != 200:
        fail(f"The site did not open (status {status or body.decode(errors='replace')})")
        return
    ok("The site opens")
    if b'id="root"' not in body:
        warn("The page does not look like this site's start page")
    for name, label in (("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "referrer policy")):
        (ok if headers.get(name) else warn)(f"Security header {name}" + ("" if headers.get(name) else " is missing"))
    if url.startswith("https://"):
        (ok if headers.get("Strict-Transport-Security") else warn)(
            "HTTPS only (Strict-Transport-Security)" if headers.get("Strict-Transport-Security")
            else "Strict-Transport-Security is missing")
        plain, _, _ = get("http://" + url[len("https://"):])
        if plain is None:
            ok("Plain http:// is closed")

    status, _, body = get(url + "api/health")
    try:
        health = json.loads(body) if status == 200 else None
    except ValueError:
        health = None
    if not health:
        fail(f"The reading service did not answer at {url}api/health (status {status})",
             "Check that the api container (or the systemd service) runs and the proxy forwards /api/.")
        return
    ok("The reading service answers through the website")
    (ok if health.get("database") else fail)("Database " + ("reachable" if health.get("database") else "NOT reachable"))
    (ok if health.get("model_loaded") else fail)("Models " + ("loaded" if health.get("model_loaded") else "NOT loaded"))
    if health.get("models_ready") is False:
        warn("The models are still warming up", "Wait a minute after a restart and check again.")
    (ok if health.get("translation") else warn)("Translations " + ("on" if health.get("translation") else "off"))
    status, _, _ = get(url + "privacy.html")
    (ok if status == 200 else warn)("Privacy page " + ("found" if status == 200 else f"not found ({status})"))


def main_cli() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0].strip(),
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--photo", help="also time a reading of this inscription photo")
    parser.add_argument("--url", help="also check the live website at this address")
    parser.add_argument("--email", metavar="ADDRESS", help="send a test email to this address")
    parser.add_argument("--gemini", action="store_true", help="ask the language model once (uses quota)")
    parser.add_argument("--site-only", action="store_true", help="with --url: check only the live website")
    args = parser.parse_args()

    # The same settings as the server, quietly
    os.environ.setdefault("LOG_LEVEL", "WARNING")
    os.environ.setdefault("YOLO_VERBOSE", "False")
    os.environ.setdefault("WARM_UP", "0")
    sys.path.insert(0, str(BACKEND))
    try:
        from dotenv import load_dotenv
        for env_file in (BACKEND / ".env", ROOT / ".env"):
            if env_file.exists():
                load_dotenv(env_file)
                break
    except ImportError:
        pass

    print("Tamil inscription site: self-check")
    if not (args.url and args.site_only):
        check_python()
        check_model_files()
        check_settings()
        check_storage()
        check_memory()
        check_reading(args.photo)
        if args.email:
            check_email(args.email)
        if args.gemini:
            check_gemini()
    if args.url:
        check_site(args.url)

    print()
    if failed:
        print(f"{failed} problem{'s' if failed != 1 else ''} to fix, {warned} warning{'s' if warned != 1 else ''}.")
        return 1
    print(f"Everything needed works ({warned} warning{'s' if warned != 1 else ''}).")
    return 0


if __name__ == "__main__":
    sys.exit(main_cli())
