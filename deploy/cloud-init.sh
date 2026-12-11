#!/bin/bash
# The first start of a new cloud server (Ubuntu 22.04 or 24.04), done by itself:
#   - installs Docker and git, and security updates;
#   - opens the site's ports (80, 443) in the server's own firewall, where the
#     image closes them (Oracle Cloud's Ubuntu images do);
#   - puts the site's code in /opt/cict-inscriptions.
#
# Paste this whole file where the provider asks for it while creating the server:
#   Oracle Cloud   "Show advanced options" > "Management" > "Paste cloud-init script"
#   AWS            "Advanced details" > "User data"
#   Google Cloud   "Management" > "Automation" > "Startup script"
#   Azure          "Advanced" > "Custom data"
#   DigitalOcean   "Advanced options" > "Add initialization scripts"
#
# Keep this file plain ASCII: some cloud tools (the Azure CLI) refuse other
# characters in it.
#
# It takes about 5 minutes after the server starts. Then, signed in over SSH:
#   cat /var/log/cict-setup.log         (ends with "All done")
#   cd /opt/cict-inscriptions && bash deploy/setup.sh
# (docs/production.md, section 3).

REPO=https://github.com/cictbdacc2026/CICT-PROJECT.git
DIR=/opt/cict-inscriptions

set -eu
exec >>/var/log/cict-setup.log 2>&1
echo "== $(date -u '+%Y-%m-%d %H:%M UTC') first start"
[ -e /var/log/cict-setup.done ] && { echo "Already set up."; exit 0; }

# The server's ordinary user (ubuntu on most images, opc on some)
OWNER=$(getent passwd 1000 | cut -d: -f1)
[ -n "$OWNER" ] || OWNER=root

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl git unattended-upgrades

# Oracle's images let only SSH in: add the web ports before their final "reject"
# rule. Saved before Docker is installed, so that Docker's own rules are not
# saved with them (Docker makes those afresh at every start).
if iptables -S INPUT 2>/dev/null | grep -q -- '-j REJECT'; then
	for port in "tcp 80" "tcp 443" "udp 443"; do
		set -- $port
		if ! iptables -C INPUT -p "$1" -m state --state NEW --dport "$2" -j ACCEPT 2>/dev/null; then
			at=$(iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" {print $1; exit}')
			iptables -I INPUT "$at" -p "$1" -m state --state NEW --dport "$2" -j ACCEPT
		fi
	done
	command -v netfilter-persistent >/dev/null && netfilter-persistent save
	echo "Opened ports 80/tcp, 443/tcp and 443/udp in the server's firewall."
fi

# Docker, from Docker's own packages (free, open source)
if ! command -v docker >/dev/null; then
	curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
[ "$OWNER" = root ] || usermod -aG docker "$OWNER"

# The site's code, owned by the ordinary user
if [ ! -d "$DIR/.git" ]; then
	git clone --depth 1 "$REPO" "$DIR"
fi
chown -R "$OWNER": "$DIR"

touch /var/log/cict-setup.done
echo "All done. Next: sign in over SSH, then  cd $DIR && bash deploy/setup.sh"
