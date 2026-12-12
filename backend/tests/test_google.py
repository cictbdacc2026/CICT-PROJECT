"""Sign in with Google: the ID token is checked against a stand-in Google key
made here, so nothing in these tests reaches Google."""

import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from conftest import bearer, register

import auth
import totp

CLIENT_ID = "test-client.apps.googleusercontent.com"
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class _StandInKeys:
    """Google's published keys, as PyJWKClient gives them: here, one key of our own."""
    def get_signing_key_from_jwt(self, token):
        jwt.get_unverified_header(token)  # a token that is not a JWT fails here, as with Google's keys
        return type("Key", (), {"key": _KEY.public_key()})()


@pytest.fixture(autouse=True)
def google(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", CLIENT_ID)
    monkeypatch.setattr(auth, "_google_keys", lambda: _StandInKeys())


def id_token(sub="g-1001", email="kavya@gmail.test", name="Kavya", verified=True, aud=CLIENT_ID,
             iss="https://accounts.google.com", age=0, key=None):
    now = int(time.time()) - age
    claims = {"sub": sub, "email": email, "email_verified": verified, "name": name, "aud": aud, "iss": iss,
              "iat": now, "exp": now + 3600}
    return jwt.encode(claims, key or _KEY, algorithm="RS256", headers={"kid": "stand-in"})


def test_config_offers_google_only_when_set(client, monkeypatch):
    assert client.get("/auth/config").json()["google_client_id"] == CLIENT_ID
    monkeypatch.delenv("GOOGLE_CLIENT_ID")
    assert client.get("/auth/config").json()["google_client_id"] is None
    r = client.post("/auth/google", json={"credential": id_token()})
    assert r.status_code == 404


def test_first_google_sign_in_makes_a_reader_account(client):
    r = client.post("/auth/google", json={"credential": id_token()})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["user"]["email"] == "kavya@gmail.test" and s["user"]["name"] == "Kavya"
    assert s["user"]["role"] == "user" and s["user"]["has_password"] is False and s["user"]["google"] is True
    me = client.get("/auth/me", headers=bearer(s["token"])).json()["user"]
    assert me["id"] == s["user"]["id"]
    # the next time, the same account
    again = client.post("/auth/google", json={"credential": id_token()}).json()
    assert again["user"]["id"] == s["user"]["id"]
    # it has no password to sign in with
    r = client.post("/auth/login", json={"email": "kavya@gmail.test", "password": "!"})
    assert r.status_code == 401


def test_google_joins_an_account_with_the_same_email(client):
    old = register(client, name="Kavya", email="kavya@gmail.test")
    r = client.post("/auth/google", json={"credential": id_token(email="Kavya@Gmail.test")})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["user"]["id"] == old["user"]["id"]
    assert s["user"]["has_password"] is True and s["user"]["google"] is True
    # sessions opened before the join have ended
    assert client.get("/auth/me", headers=bearer(old["token"])).status_code == 401
    # and the password still works
    r = client.post("/auth/login", json={"email": "kavya@gmail.test", "password": "Kalvettu-2026"})
    assert r.status_code == 200


@pytest.mark.parametrize("change", [
    {"aud": "someone-else.apps.googleusercontent.com"},
    {"iss": "https://accounts.example.test"},
    {"verified": False},
    {"age": 7300},  # expired an hour ago
    {"key": _OTHER_KEY},  # not signed by Google
])
def test_bad_google_tokens_are_refused(client, change):
    r = client.post("/auth/google", json={"credential": id_token(**change)})
    assert r.status_code == 401
    assert "token" not in r.json()


def test_not_a_token(client):
    r = client.post("/auth/google", json={"credential": "x" * 40})
    assert r.status_code == 401


def test_blocked_account_cannot_sign_in_with_google(client):
    s = client.post("/auth/google", json={"credential": id_token()}).json()
    with auth._db_lock, auth._db() as conn:
        conn.execute("UPDATE users SET disabled = 1 WHERE id = ?", (s["user"]["id"],))
    assert client.post("/auth/google", json={"credential": id_token()}).status_code == 403


def test_google_sign_in_still_asks_for_the_two_step_code(client):
    s = client.post("/auth/google", json={"credential": id_token()}).json()
    h = bearer(s["token"])
    setup = client.post("/auth/2fa/setup", headers=h).json()
    step = totp.current_step()
    r = client.post("/auth/2fa/enable", headers=h, json={"code": totp.code_at(setup["secret"], step)})
    assert r.status_code == 200
    r = client.post("/auth/google", json={"credential": id_token()})
    assert r.json()["mfa_required"] is True and "token" not in r.json()


def test_account_without_password_confirms_with_google(client):
    s = client.post("/auth/google", json={"credential": id_token()}).json()
    h = bearer(s["token"])
    # no password to give
    r = client.post("/auth/me/delete", headers=h, json={"password": "anything-at-all"})
    assert r.status_code == 403 and "no password yet" in r.json()["detail"]
    # another Google account's confirmation is not enough
    r = client.post("/auth/me/delete", headers=h, json={"google_credential": id_token(sub="g-2002")})
    assert r.status_code == 403
    # nor an old one
    r = client.post("/auth/me/delete", headers=h, json={"google_credential": id_token(age=1800)})
    assert r.status_code == 403
    # a first password, confirmed with Google
    r = client.post("/auth/password", headers=h, json={"google_credential": id_token(), "new_password": "Ola-chuvadi-77"})
    assert r.status_code == 200, r.text
    s2 = r.json()
    assert s2["user"]["has_password"] is True
    assert client.post("/auth/login", json={"email": "kavya@gmail.test", "password": "Ola-chuvadi-77"}).status_code == 200
    # then a fresh Google confirmation deletes the account
    r = client.post("/auth/me/delete", headers=bearer(s2["token"]), json={"google_credential": id_token()})
    assert r.status_code == 200
    assert client.post("/auth/login", json={"email": "kavya@gmail.test", "password": "Ola-chuvadi-77"}).status_code == 401
