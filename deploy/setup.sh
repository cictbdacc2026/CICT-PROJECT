#!/bin/bash
# Writes the site's two settings files by asking a few questions:
#   backend/.env   the reading service: the administrator, the keys, email
#   .env           the site's address
# Run it on the server, in the site's folder:
#   cd /opt/cict-inscriptions && bash deploy/setup.sh
# and then start the site:  docker compose up -d --build
#
# What you type stays on this server, in those two files (readable by you only).
# Run it again to change the answers; the old files are kept as *.before-<time>.
# Every setting is explained in backend/.env.example and docs/production.md.

set -eu
cd "$(dirname "$0")/.."
[ -f docker-compose.yml ] || { echo "Run this in the site's folder (where docker-compose.yml is)."; exit 1; }

bold=$(tput bold 2>/dev/null || true); plain=$(tput sgr0 2>/dev/null || true)
title() { printf '\n%s%s%s\n' "$bold" "$*" "$plain"; }
note() { printf '   %s\n' "$@"; }

# ask VAR "question" [default]
ask() {
	local ans
	if [ -n "${3:-}" ]; then read -r -p "   $2 [$3]: " ans; ans=${ans:-$3}
	else read -r -p "   $2: " ans; fi
	printf -v "$1" '%s' "$ans"
}
# ask_secret VAR "question" : not shown while typed
ask_secret() {
	local ans
	read -r -s -p "   $2: " ans; echo
	printf -v "$1" '%s' "$ans"
}
# A value is written between single quotes, so it may not hold one
no_quote() { case $1 in *"'"*) echo "   It cannot contain the ' character. Try again."; return 1;; esac; }

title "Settings for the Tamil Inscription Reading System"
note "Press Enter to take the value in [brackets]. Ctrl+C stops without changing anything."

# ── 1. The address ─────────────────────────────────────────────────────────
title "1. The site's address"
note "The name visitors type, without https://. For example:"
note "  cict-inscriptions-trial.duckdns.org  (a free name from duckdns.org)"
note "  inscriptions.cict.in                 (the Institute's own name, later)"
note "Its DNS record must point to this server's public IP address first."
while :; do
	ask SITE "Address"
	SITE=$(printf '%s' "$SITE" | tr 'A-Z' 'a-z' | sed 's#^https\?://##; s#/.*$##; s/[[:space:]]//g')
	if printf '%s' "$SITE" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'; then break; fi
	note "That is not a web address. Try again."
done
IP=$(getent ahostsv4 "$SITE" 2>/dev/null | awk 'NR==1{print $1}')
if [ -n "$IP" ]; then
	note "$SITE points to $IP. Check that this is the server's public IP"
	note "(shown in the cloud console); otherwise HTTPS cannot be set up."
else
	note "Warning: $SITE does not point anywhere yet. Set its DNS record (or the"
	note "DuckDNS entry) to this server's public IP before starting the site."
fi

# ── 2. The administrator ───────────────────────────────────────────────────
title "2. The owner's administrator account"
note "Made when the site first starts. The password is used only then: change"
note "it later in the site itself (Your account). Turn on two-step sign-in there too."
ask ADMIN_NAME "Name" "Administrator"
until no_quote "$ADMIN_NAME"; do ask ADMIN_NAME "Name" "Administrator"; done
while :; do
	ask ADMIN_EMAIL "Email address (to sign in with)"
	ADMIN_EMAIL=$(printf '%s' "$ADMIN_EMAIL" | tr 'A-Z' 'a-z' | tr -d '[:space:]')
	if printf '%s' "$ADMIN_EMAIL" | grep -Eq '^[^@'"'"']+@[^@'"'"']+\.[a-z]{2,}$'; then break; fi
	note "That is not an email address. Try again."
done
while :; do
	ask_secret ADMIN_PASSWORD "Password (12 characters or more; not shown)"
	no_quote "$ADMIN_PASSWORD" || continue
	if [ ${#ADMIN_PASSWORD} -lt 12 ]; then note "Use 12 characters or more."; continue; fi
	if [ "$(printf '%s' "$ADMIN_PASSWORD" | tr 'A-Z' 'a-z')" = "$ADMIN_EMAIL" ]; then note "Don't use the email address."; continue; fi
	ask_secret again "The same password again"
	[ "$again" = "$ADMIN_PASSWORD" ] && break
	note "The two did not match. Try again."
done

# ── 3. Translations ────────────────────────────────────────────────────────
title "3. Translations (Google Gemini, free)"
note "Without a key the site still reads the letters, but does not divide the"
note "words or translate them. Get a free key: https://aistudio.google.com"
note "→ Get API key → Create API key. Press Enter to leave it for later."
while :; do
	ask_secret GEMINI_API_KEY "Gemini API key (not shown)"
	GEMINI_API_KEY=$(printf '%s' "$GEMINI_API_KEY" | tr -d '[:space:]')
	no_quote "$GEMINI_API_KEY" && break
done
if [ -n "$GEMINI_API_KEY" ]; then note "Key saved (ends in ${GEMINI_API_KEY: -4})."; else note "No key: translations off for now."; fi

# ── 4. Email ───────────────────────────────────────────────────────────────
title "4. Email, for \"Forgot password?\" links"
note "1  A Gmail account, with an app password (myaccount.google.com/apppasswords;"
note "   two-step verification must be on for that Google account). 500 emails a day."
note "2  Another mail server (the Institute's own, or Brevo)."
note "3  Not now. The site works; an administrator can set new passwords instead."
ask MAIL "Choose 1, 2 or 3" "3"
SMTP_HOST=; SMTP_PORT=587; SMTP_USER=; SMTP_PASSWORD=; SMTP_FROM=
case $MAIL in
1)
	SMTP_HOST=smtp.gmail.com
	ask SMTP_USER "Gmail address"
	ask_secret SMTP_PASSWORD "App password, 16 letters (not shown)"
	SMTP_PASSWORD=$(printf '%s' "$SMTP_PASSWORD" | tr -d '[:space:]')
	SMTP_FROM="Tamil Inscriptions <$SMTP_USER>"
	;;
2)
	ask SMTP_HOST "Mail server (host name)"
	ask SMTP_PORT "Port" "587"
	ask SMTP_USER "User name"
	ask_secret SMTP_PASSWORD "Password (not shown)"
	ask SMTP_FROM "Sender" "Tamil Inscriptions <no-reply@${SITE#*.}>"
	;;
*) MAIL=3 ;;
esac
for v in "$SMTP_HOST" "$SMTP_PORT" "$SMTP_USER" "$SMTP_PASSWORD" "$SMTP_FROM"; do
	no_quote "$v" || { echo "   Run the script again."; exit 1; }
done

# ── Write the files ────────────────────────────────────────────────────────
# Keep the sign-in secret of an earlier run: a new one would sign everyone out
JWT_SECRET=
[ -f backend/.env ] && JWT_SECRET=$(sed -n "s/^JWT_SECRET=['\"]\{0,1\}\([^'\"]*\)['\"]\{0,1\}$/\1/p" backend/.env | head -n 1)
[ ${#JWT_SECRET} -ge 32 ] || JWT_SECRET=$(head -c 48 /dev/urandom | base64 | tr -d '\n=+/')

stamp=$(date +%Y%m%d-%H%M%S)
for f in backend/.env .env; do [ -f "$f" ] && cp -p "$f" "$f.before-$stamp"; done
umask 077

{
	echo "# Written by deploy/setup.sh on $(date '+%Y-%m-%d %H:%M'). backend/.env.example explains"
	echo "# every setting; after a change: docker compose up -d"
	echo "APP_ENV=production"
	echo "JWT_SECRET='$JWT_SECRET'"
	echo "ALLOWED_ORIGINS=https://$SITE"
	echo "APP_URL=https://$SITE"
	echo
	echo "ADMIN_NAME='$ADMIN_NAME'"
	echo "ADMIN_EMAIL='$ADMIN_EMAIL'"
	echo "ADMIN_PASSWORD='$ADMIN_PASSWORD'"
	echo
	if [ -n "$GEMINI_API_KEY" ]; then echo "GEMINI_API_KEY='$GEMINI_API_KEY'"; else echo "#GEMINI_API_KEY="; fi
	echo
	if [ "$MAIL" != 3 ]; then
		echo "SMTP_HOST='$SMTP_HOST'"
		echo "SMTP_PORT=$SMTP_PORT"
		echo "SMTP_USER='$SMTP_USER'"
		echo "SMTP_PASSWORD='$SMTP_PASSWORD'"
		echo "SMTP_FROM='$SMTP_FROM'"
	else
		echo "# Email off (deploy/setup.sh again, or SMTP_* from backend/.env.example)"
	fi
} > backend/.env

# Memory the reading service may use: the server's, less 2 GB for the rest,
# between 3 and 8 GB (it needs about 3 GB while it reads)
mem_gb=$(awk '/MemTotal/ {printf "%d", $2 / 1048576}' /proc/meminfo 2>/dev/null || echo 8)
limit=$(( mem_gb - 2 ))
if [ $limit -lt 3 ]; then limit=3; fi
if [ $limit -gt 8 ]; then limit=8; fi
version=$(sed -n 's/^APP_VERSION=//p' .env 2>/dev/null | head -n 1)

{
	echo "# Written by deploy/setup.sh on $(date '+%Y-%m-%d %H:%M'). deploy/site.env.example explains"
	echo "# every setting; after a change: docker compose up -d --build"
	echo "SITE_ADDRESS=$SITE"
	echo "BASE_PATH=/"
	echo "SITE_URL=https://$SITE"
	echo "HTTP_PORT=80"
	echo "HTTPS_PORT=443"
	echo "API_MEMORY_LIMIT=${limit}g"
	echo "APP_VERSION=${version:-1.0.0}"
} > .env
chmod 600 backend/.env .env

title "Saved: backend/.env and .env (readable by you only)."
if [ -f ".env.before-$stamp" ] || [ -f "backend/.env.before-$stamp" ]; then
	note "The earlier files are kept as .env.before-$stamp."
fi
title "Next"
note "1. Start the site (the first time takes 15 to 25 minutes):"
note "     docker compose up -d --build"
note "2. Check it (every line should say [ ok ]):"
note "     docker compose exec api python backend/selfcheck.py"
note "     docker compose exec api python backend/selfcheck.py --url https://$SITE/"
if [ "$MAIL" != 3 ]; then
	note "     docker compose exec api python backend/selfcheck.py --email $ADMIN_EMAIL"
fi
note "3. Open https://$SITE , sign in as $ADMIN_EMAIL, and turn on two-step"
note "   sign-in in Your account."
