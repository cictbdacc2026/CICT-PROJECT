from conftest import bearer, owner_session, register

import auth
import db
import mailer
import totp


# ── Registering and signing in ──────────────────────────────────────────────

def test_register_and_me(client):
    s = register(client)
    r = client.get("/auth/me", headers=bearer(s["token"]))
    assert r.status_code == 200
    assert r.json()["user"] == {"id": s["user"]["id"], "name": "Meena", "email": "meena@example.test",
                                "role": "user", "two_factor": False, "has_password": True, "google": False}
    assert r.headers["cache-control"] == "no-store"


def test_register_refuses_weak_or_duplicate(client):
    r = client.post("/auth/register", json={"name": "A", "email": "a@example.test", "password": "password123"})
    assert r.status_code == 422
    r = client.post("/auth/register", json={"name": "A", "email": "abcdefgh@example.test", "password": "abcdefgh"})
    assert r.status_code == 422  # the email's name part as the password
    register(client)
    r = client.post("/auth/register", json={"name": "B", "email": "MEENA@example.test", "password": "Kalvettu-2026"})
    assert r.status_code == 409


def test_wrong_password_is_throttled(client):
    register(client)
    for _ in range(5):
        r = client.post("/auth/login", json={"email": "meena@example.test", "password": "wrong-password"})
        assert r.status_code == 401
    r = client.post("/auth/login", json={"email": "meena@example.test", "password": "Kalvettu-2026"})
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 0


def test_throttle_stores_no_email(client):
    register(client)
    client.post("/auth/login", json={"email": "meena@example.test", "password": "wrong-password"})
    with auth._db() as conn:
        keys = [row["key"] for row in conn.execute("SELECT key FROM login_fails")]
    assert keys and all("@" not in k and len(k) == 64 for k in keys)


# ── Password change, signing out everywhere ─────────────────────────────────

def test_change_password_ends_other_sessions(client):
    s = register(client)
    old = s["token"]
    r = client.post("/auth/password", headers=bearer(old),
                    json={"current_password": "not-it-at-all", "new_password": "Pudhiya-2026"})
    assert r.status_code == 403
    r = client.post("/auth/password", headers=bearer(old),
                    json={"current_password": "Kalvettu-2026", "new_password": "Pudhiya-2026"})
    assert r.status_code == 200
    new = r.json()["token"]
    assert client.get("/auth/me", headers=bearer(old)).status_code == 401
    assert client.get("/auth/me", headers=bearer(new)).status_code == 200
    r = client.post("/auth/login", json={"email": "meena@example.test", "password": "Pudhiya-2026"})
    assert r.status_code == 200


def test_sign_out_everywhere(client):
    s = register(client)
    r = client.post("/auth/logout-all", headers=bearer(s["token"]))
    assert r.status_code == 200
    assert client.get("/auth/me", headers=bearer(s["token"])).status_code == 401


# ── Readings: keep, list, export, delete ────────────────────────────────────

def test_readings_export_and_delete(client):
    s = register(client)
    h = bearer(s["token"])
    ids = [client.post("/auth/readings", headers=h, json={"filename": f"stone{i}.jpg", "reading": "கல்"}).json()["id"]
           for i in range(3)]
    other = register(client, name="Ravi", email="ravi@example.test")
    assert client.delete(f"/auth/readings/{ids[0]}", headers=bearer(other["token"])).status_code == 404
    assert client.delete(f"/auth/readings/{ids[0]}", headers=h).status_code == 200
    assert client.delete(f"/auth/readings/{ids[0]}", headers=h).status_code == 404
    data = client.get("/auth/readings/export", headers=h).json()
    assert data["account"]["email"] == "meena@example.test"
    assert sorted(r["id"] for r in data["readings"]) == ids[1:]
    assert "password_hash" not in data["account"]


def test_reading_keeps_its_everyday_meaning(client):
    h = bearer(register(client)["token"])
    body = {"filename": "stone.jpg", "reading": "கழஞ்சு பொன்", "meaning_ta": "கோயிலுக்குப் பொன் கொடுக்கப்பட்டது.",
            "english": "Gold was given to the temple."}
    assert client.post("/auth/readings", headers=h, json=body).status_code == 200
    kept = client.get("/auth/readings", headers=h).json()["readings"][0]
    assert kept["meaning_ta"] == body["meaning_ta"] and kept["english"] == body["english"]
    assert client.get("/auth/readings/export", headers=h).json()["readings"][0]["meaning_ta"] == body["meaning_ta"]
    # a reading kept before the meaning existed has none
    client.post("/auth/readings", headers=h, json={"reading": "கல்"})
    assert client.get("/auth/readings", headers=h).json()["readings"][0]["meaning_ta"] is None


def test_database_from_before_the_meaning_gets_the_column(tmp_path, monkeypatch):
    import sqlite3
    path = tmp_path / "old.db"
    with sqlite3.connect(path) as conn:
        conn.execute("CREATE TABLE readings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, "
                     "created_at TEXT NOT NULL, filename TEXT, reading TEXT, modern_tamil TEXT, english TEXT)")
        conn.execute("INSERT INTO readings (user_id, created_at, reading) VALUES (1, '2026-01-01', 'கல்')")
    monkeypatch.setattr(db, "DB_PATH", path)
    db.init_db()
    db.init_db()  # a second start changes nothing
    with sqlite3.connect(path) as conn:
        assert "meaning_ta" in {r[1] for r in conn.execute("PRAGMA table_info(readings)")}
        assert conn.execute("SELECT reading, meaning_ta FROM readings").fetchall() == [("கல்", None)]


# ── Deleting the account ────────────────────────────────────────────────────

def test_delete_own_account(client):
    s = register(client)
    h = bearer(s["token"])
    client.post("/auth/readings", headers=h, json={"reading": "கல்"})
    assert client.post("/auth/me/delete", headers=h, json={"password": "wrong-one"}).status_code == 403
    assert client.post("/auth/me/delete", headers=h, json={"password": "Kalvettu-2026"}).status_code == 200
    assert client.get("/auth/me", headers=h).status_code == 401
    with auth._db() as conn:
        assert conn.execute("SELECT COUNT(*) FROM readings").fetchone()[0] == 0
    r = client.post("/auth/login", json={"email": "meena@example.test", "password": "Kalvettu-2026"})
    assert r.status_code == 401


def test_owner_cannot_delete_own_account(client):
    s = owner_session(client)
    r = client.post("/auth/me/delete", headers=bearer(s["token"]), json={"password": "Owner-pass-2026"})
    assert r.status_code == 409


# ── Two-step sign-in ────────────────────────────────────────────────────────

def test_totp_rfc6238_vectors():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # "12345678901234567890"
    assert totp.code_at(secret, 59 // 30) == "287082"
    assert totp.code_at(secret, 1111111109 // 30) == "081804"
    assert totp.code_at(secret, 1234567890 // 30) == "005924"
    assert totp.verify(secret, "287082", at=59) == 1
    assert totp.verify(secret, "287082", last_step=1, at=59) is None  # once only


def _turn_on_two_step(client, token):
    h = bearer(token)
    setup = client.post("/auth/2fa/setup", headers=h).json()
    assert setup["uri"].startswith("otpauth://totp/")
    assert setup["qr_svg"] and "<svg" in setup["qr_svg"]
    assert client.post("/auth/2fa/enable", headers=h, json={"code": "000000"}).status_code == 422
    step = totp.current_step()
    r = client.post("/auth/2fa/enable", headers=h, json={"code": totp.code_at(setup["secret"], step)})
    assert r.status_code == 200, r.text
    codes = r.json()["recovery_codes"]
    assert len(codes) == 10 and len(set(codes)) == 10
    return setup["secret"], step, codes


def test_two_step_sign_in(client):
    s = register(client)
    secret, step, codes = _turn_on_two_step(client, s["token"])
    r = client.post("/auth/login", json={"email": "meena@example.test", "password": "Kalvettu-2026"})
    body = r.json()
    assert r.status_code == 200 and body["mfa_required"] and "token" not in body
    mfa = body["mfa_token"]
    # the half-way token is not a session
    assert client.get("/auth/me", headers=bearer(mfa)).status_code == 401
    # the code already used to turn it on is refused
    assert client.post("/auth/login/2fa", json={"mfa_token": mfa, "code": totp.code_at(secret, step)}).status_code == 401
    r = client.post("/auth/login/2fa", json={"mfa_token": mfa, "code": totp.code_at(secret, step + 1)})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["two_factor"] is True
    # a recovery code works once
    mfa = client.post("/auth/login", json={"email": "meena@example.test", "password": "Kalvettu-2026"}).json()["mfa_token"]
    assert client.post("/auth/login/2fa", json={"mfa_token": mfa, "code": codes[0].upper()}).status_code == 200
    assert client.post("/auth/login/2fa", json={"mfa_token": mfa, "code": codes[0]}).status_code == 401


def test_two_step_turn_off_and_admin_reset(client):
    s = register(client)
    secret, step, codes = _turn_on_two_step(client, s["token"])
    h = bearer(s["token"])
    r = client.post("/auth/2fa/disable", headers=h, json={"password": "Kalvettu-2026", "code": "123456"})
    assert r.status_code == 422
    r = client.post("/auth/2fa/disable", headers=h, json={"password": "Kalvettu-2026", "code": codes[1]})
    assert r.status_code == 200
    assert client.get("/auth/me", headers=h).json()["user"]["two_factor"] is False
    # an administrator can turn it off for someone who lost the phone, not for the owner
    _turn_on_two_step(client, s["token"])
    admin = bearer(owner_session(client)["token"])
    r = client.patch(f"/auth/users/{s['user']['id']}", headers=admin, json={"reset_two_factor": True})
    assert r.status_code == 200 and r.json()["user"]["two_factor"] is False
    owner_id = owner_session(client)["user"]["id"]
    r = client.patch(f"/auth/users/{owner_id}", headers=admin, json={"reset_two_factor": True})
    assert r.status_code == 409


# ── Forgotten password ──────────────────────────────────────────────────────

def test_forgot_password_off_without_email(client):
    assert client.get("/auth/config").json()["password_reset"] is False
    assert client.post("/auth/forgot", json={"email": "meena@example.test"}).status_code == 503


def test_forgot_and_reset_password(client, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_FROM", "no-reply@example.test")
    monkeypatch.setenv("APP_URL", "https://site.example/")
    sent = []
    monkeypatch.setattr(mailer, "send", lambda to, subject, text: sent.append((to, text)) or True)
    assert client.get("/auth/config").json()["password_reset"] is True

    s = register(client)
    unknown = client.post("/auth/forgot", json={"email": "nobody@example.test"})
    known = client.post("/auth/forgot", json={"email": "Meena@example.test"})
    assert unknown.status_code == known.status_code == 200
    assert unknown.json() == known.json()  # nothing says whether the account exists
    assert len(sent) == 1 and sent[0][0] == "meena@example.test"
    link = [w for w in sent[0][1].split() if w.startswith("https://site.example/?reset=")][0]
    token = link.split("reset=")[1]

    assert client.post("/auth/reset/check", json={"token": token}).json() == {"valid": True}
    assert client.post("/auth/reset", json={"token": token, "new_password": "12345678"}).status_code == 422
    assert client.post("/auth/reset", json={"token": token, "new_password": "Pudhiya-2026"}).status_code == 200
    assert client.post("/auth/reset", json={"token": token, "new_password": "Another-2026"}).status_code == 400
    assert client.post("/auth/reset/check", json={"token": token}).json() == {"valid": False}
    assert client.get("/auth/me", headers=bearer(s["token"])).status_code == 401
    r = client.post("/auth/login", json={"email": "meena@example.test", "password": "Pudhiya-2026"})
    assert r.status_code == 200


def test_forgot_password_is_rate_limited(client, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_FROM", "no-reply@example.test")
    monkeypatch.setenv("APP_URL", "https://site.example")
    monkeypatch.setattr(mailer, "send", lambda *a: True)
    for _ in range(3):
        assert client.post("/auth/forgot", json={"email": "x@example.test"}).status_code == 200
    assert client.post("/auth/forgot", json={"email": "x@example.test"}).status_code == 429


# ── Administrators ──────────────────────────────────────────────────────────

def test_admin_password_reset_ends_their_sessions(client):
    s = register(client)
    admin = bearer(owner_session(client)["token"])
    r = client.patch(f"/auth/users/{s['user']['id']}", headers=admin, json={"password": "Set-by-admin-26"})
    assert r.status_code == 200
    assert client.get("/auth/me", headers=bearer(s["token"])).status_code == 401
    users = client.get("/auth/users", headers=admin).json()["users"]
    assert {u["email"] for u in users} == {"owner@example.test", "meena@example.test"}
    assert all("two_factor" in u for u in users)


def test_non_admin_cannot_list_users(client):
    s = register(client)
    assert client.get("/auth/users", headers=bearer(s["token"])).status_code == 403
