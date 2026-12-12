"""
Test set-up: every test gets its own empty database in a temporary folder.
The real database (backend/data) and backend/.env are never read or touched,
and the photo-reading models are not loaded (main.py is not imported).
"""

import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

_TMP = Path(tempfile.mkdtemp(prefix="epigraphy-tests-"))
atexit.register(shutil.rmtree, _TMP, ignore_errors=True)
os.environ["DATABASE_PATH"] = str(_TMP / "start.db")
os.environ["JWT_SECRET"] = "test-only-secret-" + "x" * 40
os.environ["ADMIN_EMAIL"] = "owner@example.test"
os.environ["ADMIN_PASSWORD"] = "Owner-pass-2026"
os.environ["ADMIN_NAME"] = "Owner"
for name in ("SMTP_HOST", "SMTP_FROM", "APP_URL", "ADMIN_RESET_2FA", "SENTRY_DSN", "GOOGLE_CLIENT_ID"):
    os.environ.pop(name, None)

import db  # noqa: E402
import auth  # noqa: E402
import reports  # noqa: E402
import activity  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from guard import RequestGuard  # noqa: E402


def build_app() -> FastAPI:
    app = FastAPI()
    app.include_router(auth.router)
    app.include_router(reports.router)
    app.include_router(activity.build_router(auth.current_user, auth.require_admin, auth.client_ip))

    @app.get("/boom")
    def boom():
        raise RuntimeError("secret internal detail")

    @app.post("/echo")
    async def echo():
        return {"ok": True}

    app.add_middleware(RequestGuard, max_body=1024, too_large="Too large.")
    app.add_middleware(CORSMiddleware, allow_origins=["https://site.example"], allow_methods=["*"],
                       allow_headers=["*"], expose_headers=["X-Request-ID"])
    return app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.init_db()
    auth.ensure_admin()
    with TestClient(build_app(), raise_server_exceptions=False) as c:
        yield c


def register(client, name="Meena", email="meena@example.test", password="Kalvettu-2026"):
    r = client.post("/auth/register", json={"name": name, "email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def owner_session(client):
    r = client.post("/auth/login", json={"email": "owner@example.test", "password": "Owner-pass-2026"})
    assert r.status_code == 200, r.text
    return r.json()
