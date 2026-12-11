from conftest import bearer, owner_session, register

import activity
import db


def actions(client, admin):
    return [e["action"] for e in client.get("/admin/activity", headers=admin).json()["events"]]


def test_activity_log_records_account_and_admin_events(client):
    s = register(client)
    h = bearer(s["token"])
    admin = bearer(owner_session(client)["token"])
    uid = s["user"]["id"]

    assert client.post("/auth/password", headers=h, json={"current_password": "Kalvettu-2026",
                                                           "new_password": "Kalvettu-2027!"}).status_code == 200
    assert client.patch(f"/auth/users/{uid}", headers=admin, json={"disabled": True}).status_code == 200
    assert client.patch(f"/auth/users/{uid}", headers=admin, json={"disabled": True}).status_code == 200  # no change
    assert client.patch(f"/auth/users/{uid}", headers=admin, json={"disabled": False, "role": "admin"}).status_code == 200
    client.post("/auth/login", json={"email": "owner@example.test", "password": "wrong-password-1"})

    events = client.get("/admin/activity", headers=admin).json()["events"]
    got = [e["action"] for e in events]
    assert got[:6] == ["admin.signin_failed", "user.unblocked", "user.role", "user.blocked",
                       "password.changed", "admin.signed_in"]
    assert "account.created" in got
    blocked = next(e for e in events if e["action"] == "user.blocked")
    assert blocked["actor_name"] == "Owner" and blocked["target_name"] == "Meena"
    assert next(e for e in events if e["action"] == "user.role")["detail"] == "admin"
    # nothing secret, no email addresses
    assert "example.test" not in str(events) and "Kalvettu" not in str(events)
    # readers can't see it
    assert client.get("/admin/activity", headers=bearer(register(client, email="b@example.test")["token"])).status_code == 403


def test_deleting_an_account_removes_its_name_from_the_log(client):
    s = register(client)
    h = bearer(s["token"])
    client.post("/auth/logout-all", headers=h)
    h = bearer(client.post("/auth/login", json={"email": "meena@example.test", "password": "Kalvettu-2026"}).json()["token"])
    assert client.post("/auth/me/delete", headers=h, json={"password": "Kalvettu-2026"}).status_code == 200
    admin = bearer(owner_session(client)["token"])
    events = client.get("/admin/activity", headers=admin).json()["events"]
    assert "Meena" not in str(events)
    assert {"account.created", "signout.everywhere", "account.deleted"} <= {e["action"] for e in events}


def test_report_status_changes_are_logged_once(client):
    h = bearer(register(client)["token"])
    rid = client.post("/reports", headers=h, json={"kind": "other", "message": "x"}).json()["id"]
    admin = bearer(owner_session(client)["token"])
    client.patch(f"/reports/{rid}", headers=admin, json={"status": "resolved"})
    client.patch(f"/reports/{rid}", headers=admin, json={"admin_note": "only a note"})
    client.patch(f"/reports/{rid}", headers=admin, json={"status": "open"})
    got = actions(client, admin)
    assert got.count("report.resolved") == 1 and got.count("report.reopened") == 1


def test_browser_errors_are_kept_once_with_a_count_and_without_secrets(client, monkeypatch):
    monkeypatch.setattr(activity, "_per_visitor", activity._Rate(10, 600))
    monkeypatch.setattr(activity, "_everyone", activity._Rate(120, 3600))
    body = {"kind": "error", "message": "TypeError: x is undefined",
            "source": "https://site.example/assets/index-abc.js?v=1:10:5",
            "stack": "TypeError: x is undefined\n    at f (https://site.example/assets/index-abc.js:10:5)",
            "page": "https://site.example/?reset=SECRET-TOKEN-123#x", "release": "1.0"}
    ua = {"User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/141.0.0.0 Mobile Safari/537.36"}
    for _ in range(3):
        assert client.post("/client-errors", json=body, headers=ua).status_code == 204
    # noise from browser extensions is not kept
    client.post("/client-errors", json={"message": "boom", "stack": "at chrome-extension://abc/x.js:1:1"})

    admin = bearer(owner_session(client)["token"])
    errors = client.get("/admin/client-errors", headers=admin).json()["errors"]
    assert len(errors) == 1
    e = errors[0]
    assert e["count"] == 3 and e["browser"] == "Chrome 141, Android"
    assert "SECRET" not in str(e) and e["page"] == "https://site.example/"
    assert client.get("/admin/client-errors", headers=bearer(register(client)["token"])).status_code == 403
    assert client.delete("/admin/client-errors", headers=admin).json() == {"cleared": 1}


def test_browser_error_reports_are_limited_per_visitor(client, monkeypatch):
    monkeypatch.setattr(activity, "_per_visitor", activity._Rate(2, 600))
    monkeypatch.setattr(activity, "_everyone", activity._Rate(120, 3600))
    for i in range(5):
        client.post("/client-errors", json={"message": f"error {i}"})
    admin = bearer(owner_session(client)["token"])
    assert len(client.get("/admin/client-errors", headers=admin).json()["errors"]) == 2
    assert client.post("/client-errors", json={"message": ""}).status_code == 422


def test_system_overview(client, tmp_path):
    h = bearer(register(client)["token"])
    admin = bearer(owner_session(client)["token"])
    (db.DB_PATH.parent / "last_backup.json").write_text('{"at": "2026-12-01T02:30:00+00:00", "accounts": 2}')
    activity.reading_done(12.5, ok=True)
    r = client.get("/admin/system", headers=admin)
    assert r.status_code == 200
    data = r.json()
    assert data["counts"]["accounts"] == 2 and data["counts"]["admins"] == 1
    assert len(data["usage_30d"]) == 30
    assert data["backup"]["accounts"] == 2
    assert data["models"]["typical_seconds"] is not None
    assert data["storage"]["database_bytes"] > 0
    assert client.get("/admin/system", headers=h).status_code == 403


def test_browser_names():
    b = activity._browser
    assert b("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
             "Version/18.0 Mobile/15E148 Safari/604.1") == "Safari 18, iPhone"
    assert b("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0") == "Firefox 140, Windows"
    assert b("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
             "Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0") == "Edge 141, Windows"
    assert b("") == "Other browser"
