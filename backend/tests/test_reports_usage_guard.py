from conftest import bearer, owner_session, register

import usage


# ── Reports of wrong readings ───────────────────────────────────────────────

def test_report_flow(client):
    s = register(client)
    h = bearer(s["token"])
    r = client.post("/reports", headers=h, json={"kind": "letters", "message": "The third letter is ண not ன",
                                                  "reading": "கல்வெட்டு", "filename": "stone.jpg"})
    assert r.status_code == 201
    rid = r.json()["id"]
    assert client.get("/reports", headers=h).status_code == 403

    admin = bearer(owner_session(client)["token"])
    data = client.get("/reports", headers=admin).json()
    assert data["counts"] == {"open": 1, "resolved": 0, "dismissed": 0}
    assert data["reports"][0]["user_email"] == "meena@example.test"

    r = client.patch(f"/reports/{rid}", headers=admin, json={"status": "resolved", "admin_note": "Fixed in memory"})
    assert r.status_code == 200
    assert r.json()["report"]["status"] == "resolved" and r.json()["report"]["resolved_by_name"] == "Owner"
    assert client.get("/reports", headers=admin).json()["reports"] == []
    assert len(client.get("/reports?status=all", headers=admin).json()["reports"]) == 1
    assert client.get("/reports?status=bogus", headers=admin).status_code == 422
    assert client.patch("/reports/999", headers=admin, json={"status": "dismissed"}).status_code == 404

    # deleting the account takes its reports with it
    client.post("/auth/me/delete", headers=h, json={"password": "Kalvettu-2026"})
    assert client.get("/reports?status=all", headers=admin).json()["reports"] == []


def test_report_daily_limit(client, monkeypatch):
    monkeypatch.setitem(usage.LIMITS, "report", 2)
    h = bearer(register(client)["token"])
    for _ in range(2):
        assert client.post("/reports", headers=h, json={"kind": "other", "message": "x"}).status_code == 201
    r = client.post("/reports", headers=h, json={"kind": "other", "message": "x"})
    assert r.status_code == 429 and r.headers["x-limit"] == "daily-report"


# ── Daily limits and reused translations ────────────────────────────────────

def test_daily_limit_and_admin_exemption(client, monkeypatch):
    monkeypatch.setitem(usage.LIMITS, "ai", 2)
    user = register(client)["user"]
    user = {**user, "role": "user"}
    usage.check(user, "ai")
    usage.add(user, "ai")
    usage.add(user, "ai")
    try:
        usage.check(user, "ai")
        raise AssertionError("the limit was not applied")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 429
    usage.check({**user, "role": "admin"}, "ai")  # administrators have no limit


def test_translation_cache_roundtrip(client):
    key = usage.cache_key({"raw": ["க", "ல்"], "alts": [], "lines": []})
    assert key == usage.cache_key({"lines": [], "alts": [], "raw": ["க", "ல்"]})
    assert usage.cache_get(key) is None
    usage.cache_put(key, {"ai_refined_sentence": "கல்"})
    assert usage.cache_get(key) == {"ai_refined_sentence": "கல்"}


# ── The request guard ───────────────────────────────────────────────────────

def test_errors_hide_details_and_keep_cors(client):
    r = client.get("/boom", headers={"Origin": "https://site.example"})
    assert r.status_code == 500
    body = r.json()
    assert "secret internal detail" not in r.text
    assert body["request_id"] == r.headers["x-request-id"]
    assert r.headers["access-control-allow-origin"] == "https://site.example"


def test_security_headers_and_request_id(client):
    r = client.get("/auth/config", headers={"X-Request-ID": "abc123-test"})
    assert r.headers["x-request-id"] == "abc123-test"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    r = client.get("/auth/config", headers={"X-Request-ID": "bad id with spaces"})
    assert r.headers["x-request-id"] != "bad id with spaces"


def test_too_large_body_is_refused(client):
    r = client.post("/echo", content=b"x" * 2048, headers={"Content-Type": "application/octet-stream"})
    assert r.status_code == 413 and r.json()["detail"] == "Too large."
    assert client.post("/echo", content=b"x" * 10).status_code == 200


def test_cors_only_for_the_site(client):
    r = client.options("/auth/login", headers={"Origin": "https://evil.example",
                                               "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") != "https://evil.example"
    r = client.options("/auth/login", headers={"Origin": "https://site.example",
                                               "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "https://site.example"
