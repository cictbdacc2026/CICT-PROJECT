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
DUCKDNS_URL=${DUCKDNS_URL:-https://www.duckdns.org/update}   # changed only by tests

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
# cron_add MARK LINE : put LINE in this user's crontab, in place of an earlier line holding MARK
cron_add() {
	command -v crontab >/dev/null || return 1
	{ crontab -l 2>/dev/null | grep -vF -- "$1" || true; echo "$2"; } | crontab -
}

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

# A DuckDNS name: this server points it at itself, now and every 5 minutes
IP=; DUCK_TOKEN=; duck=
case $SITE in
*.duckdns.org)
	duck=${SITE%.duckdns.org}; duck=${duck##*.}
	note ""
	note "DuckDNS: this server can point $SITE at itself, now and every"
	note "5 minutes after, so its IP is never typed by hand. Your token is at the"
	note "top of https://www.duckdns.org once signed in. Press Enter to skip."
	while :; do
		ask_secret DUCK_TOKEN "DuckDNS token (not shown)"
		DUCK_TOKEN=$(printf '%s' "$DUCK_TOKEN" | tr -d '[:space:]')
		[ -z "$DUCK_TOKEN" ] && break
		if ! printf '%s' "$DUCK_TOKEN" | grep -Eq '^[0-9a-fA-F-]{36}$'; then
			note "A DuckDNS token has 36 characters, like a1b2c3d4-e5f6-… Try again."
			continue
		fi
		reply=$(curl -fsS -m 20 "$DUCKDNS_URL?domains=$duck&token=$DUCK_TOKEN&verbose=true" 2>/dev/null || true)
		if [ "$(printf '%s\n' "$reply" | head -n 1)" = OK ]; then
			IP=$(printf '%s\n' "$reply" | sed -n 2p)
			note "Done: $SITE now points to $IP, this server's public IP."
			break
		fi
		note "DuckDNS did not accept it. Check that the name \"$duck\" is added"
		note "under your account at duckdns.org, and the token. Try again, or press Enter."
	done
	;;
esac
if [ -z "$IP" ]; then
	IP=$(getent ahostsv4 "$SITE" 2>/dev/null | awk 'NR==1{print $1}')
	if [ -n "$IP" ]; then
		note "$SITE points to $IP. Check that this is the server's public IP"
		note "(shown in the cloud console); otherwise HTTPS cannot be set up."
	else
		note "Warning: $SITE does not point anywhere yet. Set its DNS record (or the"
		note "DuckDNS entry) to this server's public IP before starting the site."
	fi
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

# ── 5. Sign in with Google ─────────────────────────────────────────────────
title "5. Sign in with Google (optional)"
note "Visitors can sign in with their Google account instead of a password."
note "It needs a free OAuth client ID from console.cloud.google.com (APIs & Services,"
note "Credentials, Create credentials, OAuth client ID, Web application), with"
note "https://$SITE under Authorised JavaScript origins. docs/production.md has the steps."
note "Paste the client ID (it ends in .apps.googleusercontent.com), or press Enter to skip;"
note "type - to turn it off."
GOOGLE_CLIENT_ID=
[ -f backend/.env ] && GOOGLE_CLIENT_ID=$(sed -n "s/^GOOGLE_CLIENT_ID=['\"]\{0,1\}\([^'\"]*\)['\"]\{0,1\}$/\1/p" backend/.env | head -n 1)
while :; do
	ask GOOGLE_IN "Client ID" "${GOOGLE_CLIENT_ID:-none}"
	GOOGLE_IN=$(printf '%s' "$GOOGLE_IN" | tr -d '[:space:]')
	case $GOOGLE_IN in
	none|-|"") GOOGLE_CLIENT_ID=; break ;;
	*.apps.googleusercontent.com) no_quote "$GOOGLE_IN" && { GOOGLE_CLIENT_ID=$GOOGLE_IN; break; } ;;
	*) note "That is not a client ID: it ends in .apps.googleusercontent.com." ;;
	esac
done

# ── 6. Backups ─────────────────────────────────────────────────────────────
title "6. Backups"
note "A checked copy of the accounts, saved readings and corrections, into"
note "$PWD/backups (deploy/backup.sh; the newest 14 are kept). When?"
note "1  Every night at 02:30 India time: for a server that is always on."
note "2  Each time the server is switched on: for a server that is switched on"
note "   only for demos (a nightly backup would never run on it)."
note "3  Not now."
ask BACKUP "Choose 1, 2 or 3" "1"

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
	echo
	if [ -n "$GOOGLE_CLIENT_ID" ]; then echo "GOOGLE_CLIENT_ID='$GOOGLE_CLIENT_ID'"
	else echo "# Sign in with Google off (deploy/setup.sh again, or GOOGLE_CLIENT_ID from backend/.env.example)"; fi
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

# DuckDNS: the token stays in the home folder, readable by this user only
scheduled=
if [ -n "$DUCK_TOKEN" ]; then
	mkdir -p "$HOME/.duckdns"
	cat > "$HOME/.duckdns/update.sh" <<-EOF
		#!/bin/sh
		# Keeps $SITE pointing at this server's public IP (written by deploy/setup.sh).
		# The answer, OK or KO, is in last.txt next to this file.
		curl -fsS -m 20 -o "$HOME/.duckdns/last.txt" "$DUCKDNS_URL?domains=$duck&token=$DUCK_TOKEN&ip="
	EOF
	chmod 700 "$HOME/.duckdns" "$HOME/.duckdns/update.sh"
	if cron_add ".duckdns/update.sh" "*/5 * * * * sh $HOME/.duckdns/update.sh >/dev/null 2>&1"; then
		scheduled="$scheduled
   - every 5 minutes: $SITE kept pointing at this server"
	else
		note "cron is missing: add  */5 * * * * sh $HOME/.duckdns/update.sh  with crontab -e."
	fi
fi

# The backup: nightly at 02:30 in India (21:00 on a server that keeps UTC), or
# 3 minutes after each start, once the site is running again
when=; what=
case $BACKUP in
1)
	if [ "$(date +%z)" = "+0000" ]; then when="0 21 * * *"; else when="30 2 * * *"; fi
	what="every night: a backup" ;;
2)
	when="@reboot sleep 180 &&"
	what="each time the server starts: a backup" ;;
esac
if [ -n "$when" ]; then
	mkdir -p backups
	if cron_add "deploy/backup.sh" "$when cd '$PWD' && sh deploy/backup.sh >> backups/backup.log 2>&1"; then
		scheduled="$scheduled
   - $what into $PWD/backups (its log: backups/backup.log)"
	else
		note "cron is missing: see docs/production.md, section 10, to schedule the backup."
	fi
elif command -v crontab >/dev/null && crontab -l 2>/dev/null | grep -qF "deploy/backup.sh"; then
	crontab -l 2>/dev/null | grep -vF "deploy/backup.sh" | crontab -
	note "The scheduled backup is off."
fi

title "Saved: backend/.env and .env (readable by you only)."
if [ -n "$scheduled" ]; then note "Scheduled (crontab -l shows them):$scheduled"; fi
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
