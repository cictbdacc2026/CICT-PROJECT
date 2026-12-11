"""
"This reading is wrong": visitors report a reading, administrators review it.

    POST  /reports          a signed-in visitor reports a reading
    GET   /reports          administrators: the reports (?status=open|resolved|dismissed|all)
    PATCH /reports/{id}     administrators: mark resolved or dismissed, add a note
"""

from __future__ import annotations

from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

import usage
from auth import current_user, require_admin
import activity
from db import connect, db_lock, now_iso

router = APIRouter(prefix="/reports", tags=["reports"])


class ReportIn(BaseModel):
    kind: str = Field(pattern="^(letters|translation|other)$")
    message: str = Field(min_length=1, max_length=2000)
    filename: Optional[str] = Field(default=None, max_length=255)
    reading: Optional[str] = Field(default=None, max_length=20000)
    modern_tamil: Optional[str] = Field(default=None, max_length=20000)
    english: Optional[str] = Field(default=None, max_length=20000)


class ReportUpdateIn(BaseModel):
    status: Optional[str] = Field(default=None, pattern="^(open|resolved|dismissed)$")
    admin_note: Optional[str] = Field(default=None, max_length=2000)


_COLS = ("SELECT r.id, r.created_at, r.kind, r.message, r.filename, r.reading, r.modern_tamil, r.english, "
         "r.status, r.admin_note, r.resolved_at, u.name AS user_name, u.email AS user_email, "
         "a.name AS resolved_by_name FROM reports r JOIN users u ON u.id = r.user_id "
         "LEFT JOIN users a ON a.id = r.resolved_by")


@router.post("", status_code=status.HTTP_201_CREATED)
def create_report(body: ReportIn, user: Dict = Depends(current_user)):
    if not body.message.strip():
        raise HTTPException(422, "Say what looks wrong.")
    usage.check(user, "report")
    with db_lock, connect() as conn:
        cur = conn.execute(
            "INSERT INTO reports (user_id, created_at, kind, message, filename, reading, modern_tamil, english) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (user["id"], now_iso(), body.kind, body.message.strip(), body.filename, body.reading,
             body.modern_tamil, body.english))
    usage.add(user, "report")
    return {"id": cur.lastrowid}


@router.get("")
def list_reports(status_: str = Query("open", alias="status", pattern="^(open|resolved|dismissed|all)$"),
                 _: Dict = Depends(require_admin)):
    with connect() as conn:
        if status_ == "all":
            rows = conn.execute(f"{_COLS} ORDER BY r.created_at DESC LIMIT 500").fetchall()
        else:
            rows = conn.execute(f"{_COLS} WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 500",
                                (status_,)).fetchall()
        counts = {r["status"]: r["n"] for r in conn.execute("SELECT status, COUNT(*) AS n FROM reports GROUP BY status")}
    return {"reports": [dict(r) for r in rows],
            "counts": {k: counts.get(k, 0) for k in ("open", "resolved", "dismissed")}}


@router.patch("/{report_id}")
def update_report(report_id: int, body: ReportUpdateIn, admin: Dict = Depends(require_admin)):
    if body.status is None and body.admin_note is None:
        raise HTTPException(422, "Nothing to change.")
    with db_lock, connect() as conn:
        before = conn.execute("SELECT status FROM reports WHERE id = ?", (report_id,)).fetchone()
        if before is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That report no longer exists.")
        if body.status is not None and body.status != before["status"]:
            activity.record({"open": "report.reopened", "resolved": "report.resolved", "dismissed": "report.dismissed"}
                            [body.status], actor=admin, detail=f"#{report_id}", conn=conn)
        if body.status is not None:
            done = body.status != "open"
            conn.execute("UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?",
                         (body.status, now_iso() if done else None, admin["id"] if done else None, report_id))
        if body.admin_note is not None:
            conn.execute("UPDATE reports SET admin_note = ? WHERE id = ?", (body.admin_note.strip() or None, report_id))
        row = conn.execute(f"{_COLS} WHERE r.id = ?", (report_id,)).fetchone()
    return {"report": dict(row)}
