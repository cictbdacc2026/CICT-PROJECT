"""
Sending email (password-reset links) through any SMTP service.

Free options: Brevo (300 emails a day), or the institute's own mail server.
Set in backend/.env:
    SMTP_HOST=smtp-relay.brevo.com
    SMTP_PORT=587
    SMTP_USER=...
    SMTP_PASSWORD=...
    SMTP_FROM="Tamil Inscriptions <no-reply@your-domain>"
    APP_URL=https://your-site        (the address of the website, for the link)
With SMTP_HOST or APP_URL missing, email is off and the site does not offer
"Forgot password?".
"""

from __future__ import annotations

import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import make_msgid

log = logging.getLogger("epigraphy.mail")


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def app_url() -> str:
    return _env("APP_URL").rstrip("/")


def enabled() -> bool:
    return bool(_env("SMTP_HOST") and _env("SMTP_FROM") and app_url())


def send(to: str, subject: str, text: str) -> bool:
    """Send a plain-text email. Returns False (and logs why) if it could not be sent."""
    if not enabled():
        log.warning("Email is not configured; nothing sent")
        return False
    msg = EmailMessage()
    msg["From"] = _env("SMTP_FROM")
    msg["To"] = to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid()
    msg.set_content(text)
    host, port = _env("SMTP_HOST"), int(_env("SMTP_PORT", "587") or 587)
    user, password = _env("SMTP_USER"), os.environ.get("SMTP_PASSWORD", "")
    try:
        context = ssl.create_default_context()
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, timeout=20, context=context)
        else:
            server = smtplib.SMTP(host, port, timeout=20)
        with server:
            if port != 465 and _env("SMTP_STARTTLS", "1") != "0":
                server.starttls(context=context)
            if user:
                server.login(user, password)
            server.send_message(msg)
        return True
    except Exception as exc:  # the visitor is never told whether this worked
        log.error("Email could not be sent (%s)", type(exc).__name__)
        return False
