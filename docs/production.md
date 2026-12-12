# Installing the Tamil Inscription Reading System on a server

This guide is for the person who installs and looks after the site, on the
Institute's own server or on a cloud server (section 3). Everything it uses is free and open source; nothing
needs a paid account. Allow about an hour the first time.

The system has two parts, which run on one server and are reached at one address:

| Part | What it is | Where it runs |
|---|---|---|
| The website | Static files (HTML, JavaScript, the 3D scene) | Caddy (with Docker) or nginx |
| The reading service | Python (FastAPI) with the reading models (PyTorch, YOLO), and an SQLite database for accounts | A container, or a systemd service |

The website calls the reading service at `<site address>/api/...`, so only one
address and one HTTPS certificate are needed.

**Contents**

1. [What the server needs](#1-what-the-server-needs)
2. [Where the site lives](#2-where-the-site-lives)
3. [On a cloud server](#3-on-a-cloud-server)
4. [Install with Docker (recommended)](#4-install-with-docker-recommended)
5. [Install without Docker (nginx and systemd)](#5-install-without-docker-nginx-and-systemd)
6. [Settings](#6-settings)
7. [Email](#7-email)
8. [Translations](#8-translations)
9. [Watching over it](#9-watching-over-it)
10. [Backups](#10-backups)
11. [Updating](#11-updating)
12. [Security checklist](#12-security-checklist)
13. [When something goes wrong](#13-when-something-goes-wrong)
14. [Before launch](#14-before-launch)

---

## 1. What the server needs

| | Minimum | Comfortable |
|---|---|---|
| Processor | 4 cores | 8 cores or more |
| Memory | 4 GB | 8 GB |
| Disk | 15 GB free | 30 GB free |
| Graphics card | not needed | not needed |
| System | any 64-bit Linux (Ubuntu 22.04 or 24.04, Debian 12, RHEL 9 and the like), on Intel/AMD or Arm | |

A reading of a typical inscription photo takes about 18 seconds with 8 cores,
22 seconds with 4, 37 with 2 and 70 seconds with 1. Readings take turns, one at a time,
and each uses all the cores it is given (`TORCH_THREADS`); the site is meant for
a small number of readers, and this keeps it smooth for them.

**Network**

- In: ports 80 and 443 from the internet. Or only from the Institute's gateway,
  if that already handles HTTPS (section 2).
- Out: HTTPS to `generativelanguage.googleapis.com` for translations, and the
  mail server's port (587 or 465) for password-reset emails.

## 2. Where the site lives

Decide two things with whoever manages the Institute's domain.

**Its address.**

- **Its own subdomain** (recommended): `https://inscriptions.cict.in`. Ask for
  a DNS `A` record pointing that name at this server.
- **A folder of the main site**: `https://www.cict.in/inscriptions/`. The main
  site's web server then passes `/inscriptions/` to this server (section 5.5).

**Who provides HTTPS.**

- **This server**, if it is reachable from the internet on ports 80 and 443.
  Caddy, in the Docker install, gets and renews a free Let's Encrypt
  certificate by itself. Without Docker, use certbot (section 5.4).
- **The Institute's gateway or main web server**, if it already ends HTTPS for
  the Institute's sites. This server then serves plain HTTP on a port the
  gateway passes visits to, and is told the gateway's address
  (`TRUSTED_PROXIES`, section 4.3), so that it still tells visitors apart.

## 3. On a cloud server

If the Institute rents a server from a cloud provider instead of using one of
its own, the site is installed in exactly the same way (section 4). Any
provider works: the government's cloud (NIC's MeghRaj), AWS, Google Cloud,
Microsoft Azure, Oracle Cloud, DigitalOcean and others. First, in the
provider's console:

**1. Create the server.**

| | Choose |
|---|---|
| Size | 4 virtual CPUs and 8 GB of memory, or more (section 1). No graphics card. |
| Processor | Intel/AMD (x86-64) or Arm (AWS Graviton, Google Axion, Oracle Ampere): the site runs on both |
| System | Ubuntu 24.04 LTS |
| Region | The one nearest the readers. For India: Mumbai, Hyderabad, Pune, Chennai, Delhi or Bangalore |
| Disk | 30 GB or more |
| Address | A fixed public IPv4 address (called static, reserved or elastic), so the DNS record never has to change |
| Sign-in | An SSH key, not a password |
| Initialization script (called cloud-init, user data or startup script) | The whole of `deploy/cloud-init.sh`. At the first start it installs Docker, opens the ports inside the server where the image closes them, and puts the code in `/opt/cict-inscriptions` |

**2. Open the ports.** The provider's firewall is in its console: a *security
group* (AWS), a *VPC firewall rule* (Google Cloud), a *network security group*
(Azure), the subnet's *security list* (Oracle) or a *cloud firewall*
(DigitalOcean). Let in:

| Port | For |
|---|---|
| TCP 22 | SSH. If you can, only from the Institute's own address |
| TCP 80 | The certificate, and sending visitors on to HTTPS |
| TCP 443 | HTTPS |
| UDP 443 | HTTP/3, faster on phone networks. Optional: browsers fall back to TCP by themselves |

Oracle's Ubuntu images also block these ports inside the server.
`deploy/cloud-init.sh` opens them; without it, on Oracle only:

```sh
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

These rules are that server's firewall: leave out `ufw` in section 12.

**3. Give it a name.** Ask the Institute's domain manager for a DNS `A` record
from the site's name to the server's public address, for example
`inscriptions.cict.in → 203.0.113.10`. `nslookup inscriptions.cict.in` shows
when it has arrived (minutes to a few hours).

For a trial before the Institute's name is ready, a free name from
DuckDNS (https://www.duckdns.org) works the same way: sign in, add a name such
as `cict-inscriptions-trial`, and use `cict-inscriptions-trial.duckdns.org` as
the site's address in section 4.3. `deploy/setup.sh` then asks for the DuckDNS
token (at the top of the DuckDNS page) and points the name at the server by
itself, then keeps it pointing there every 5 minutes; without it, type the
server's public IP at DuckDNS.
To move to the Institute's name later, change `SITE_ADDRESS` and `SITE_URL` in
`.env`, and `ALLOWED_ORIGINS` and `APP_URL` in `backend/.env`. Then run
`docker compose up -d --build`.

**4. Install the site**, signed in over SSH (`ssh ubuntu@<the server's address>`).
With `deploy/cloud-init.sh`, Docker and the code are already there:

```sh
tail -n 3 /var/log/cict-setup.log     # "All done" (about 5 minutes after the start)
cd /opt/cict-inscriptions
bash deploy/setup.sh                  # asks for the settings (section 4.3)
docker compose up -d --build          # then section 4.4 and 4.5
```

If `docker` answers "permission denied", sign out and in again. Without the
script: section 4, from 4.1.

### 3.1 A free server for a trial: Oracle Cloud Always Free

Oracle gives one Arm server at no cost. It is enough to try the site on the
internet before the Institute's server is ready. The limits as of December
2026: 2 cores and 12 GB of memory, 200 GB of disk, 10 TB of traffic a month.

1. Sign up at https://www.oracle.com/cloud/free/. A card is asked for, to
   check who you are; nothing is charged within the free limits. Free servers
   are made only in the **home region**, which cannot be changed later: choose
   *India South (Hyderabad)* or *India West (Mumbai)*.
2. **Compute → Instances → Create instance**:
   - image: *Canonical Ubuntu 24.04*;
   - shape: *Ampere VM.Standard.A1.Flex*, 2 OCPUs and 12 GB;
   - your SSH public key;
   - boot volume: 50 GB;
   - *Show advanced options → Management → Paste cloud-init script*: the whole
     of `deploy/cloud-init.sh`.

   "Out of capacity" means Oracle has no free Arm servers there at that
   moment: try another availability domain, or try again later.
3. **Networking → Virtual cloud networks →** the server's network **→ Security
   Lists → Default Security List → Add Ingress Rules**: source `0.0.0.0/0`,
   TCP, destination port `80,443`; and again for UDP, port `443`.
4. Then steps 3 and 4 above: the name, and the install.

What to expect from it:

- With 2 cores, a reading takes about twice as long as on a 4-core server:
  around 40 seconds to a minute. The System page shows the typical time.
- Oracle may take back a free server that looks idle for 7 days (processor,
  network and memory all under 20%), and a quiet site can look idle.
  Upgrading the account to Pay As You Go keeps the same free limits. Many users
  report that it also stops this, but Oracle does not promise it. Keep the
  backups copied off the server (section 10), and treat it as a trial server,
  not the site's permanent home.

### 3.2 Fast for every reader

- **The region**: a server near the readers saves time on every request. For
  readers in India, use an Indian region.
- **HTTP/3**: keep UDP 443 open (step 2).
- **No CDN needed**: the site's files are compressed, and browsers keep them
  (the code for a year, the 3D scene's files for a day). A second visit
  loads from the reader's own device. A CDN is not needed for a site of this
  size.
- **The 3D scene** sets its own quality on each device: full on a strong
  computer, lighter on a weak one or a tablet, and the phone layout on
  phones. Where a device has no graphics support, the site shows a painted sky
  instead and works the same.

**If the Institute's domain is behind Cloudflare** (or another CDN):

- set `TRUSTED_PROXIES` in `.env` to Cloudflare's address ranges
  (https://www.cloudflare.com/ips/). Without it, every visitor looks like
  Cloudflare to the site, and the sign-in limits are shared by all of them;
- set the record to *DNS only* until the site has its certificate (the
  `web` log says so), then turn the proxy on;
- SSL/TLS mode: *Full (strict)*. Leave *Always Use HTTPS* off: the site sends
  visitors to HTTPS itself, and Caddy needs plain HTTP to renew its
  certificate;
- turn *Rocket Loader* off: it rewrites the page's scripts;
- Cloudflare stops waiting for an answer after 100 seconds, so give the server
  4 cores or more.

## 4. Install with Docker (recommended)

Docker keeps the reading service's Python packages apart from everything else
on the server, and one command starts, stops or updates the whole site.

### 4.1 Install Docker

On Ubuntu (other systems: https://docs.docker.com/engine/install/):

```sh
sudo apt-get update && sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER      # then sign out and in again
docker compose version             # should print v2.x
```

### 4.2 Get the code

```sh
sudo mkdir -p /opt/cict-inscriptions && sudo chown $USER /opt/cict-inscriptions
git clone https://github.com/cictbdacc2026/CICT-PROJECT.git /opt/cict-inscriptions
cd /opt/cict-inscriptions
ls -l models/best.pt models/ancient_tamil_classifier.pth   # about 52 MB and 22 MB
```

Without git, copy the project folder over (for example with `scp` or a USB
drive). The `models` folder must come with it.

### 4.3 Settings

The easy way: `bash deploy/setup.sh` asks for the site's address, the
administrator, the Gemini key and the email account, explains each, and
writes both files below (readable by you only). Run it again to change them.

Or by hand:

```sh
cp backend/.env.example backend/.env
cp deploy/site.env.example .env
nano backend/.env       # the reading service: section 6
nano .env               # the address: SITE_ADDRESS, BASE_PATH, SITE_URL
```

For the site's address in `.env`:

| The site is at | HTTPS by | `.env` |
|---|---|---|
| `https://inscriptions.cict.in` | this server | `SITE_ADDRESS=inscriptions.cict.in` `BASE_PATH=/` `SITE_URL=https://inscriptions.cict.in` |
| `https://inscriptions.cict.in` | the gateway | `SITE_ADDRESS=:80` `HTTP_PORT=8080` (the gateway passes visits to port 8080) `BASE_PATH=/` `TRUSTED_PROXIES=<the gateway's address>` |
| `https://www.cict.in/inscriptions/` | the main web server | `SITE_ADDRESS=:80` `HTTP_PORT=8080` `BASE_PATH=/inscriptions/` `SITE_URL=https://www.cict.in/inscriptions/` `TRUSTED_PROXIES=<the main web server's address>` |

`backend/.env` and `.env` hold passwords and keys. They are never in git; keep
them readable only by you (`chmod 600 backend/.env .env`).

### 4.4 Start

```sh
docker compose up -d --build        # the first build takes 5 to 15 minutes
docker compose ps                   # both "api" and "web" should be "running"
docker compose logs -f api          # Ctrl+C to stop watching
```

The log ends with `Reading models ready (first reading took … s)` about a
minute after the start.

### 4.5 Check

```sh
docker compose exec api python backend/selfcheck.py
docker compose exec api python backend/selfcheck.py --url https://inscriptions.cict.in/
```

The first command checks the model files, the settings, the database, the
memory, and does a test reading. The second checks the live site from outside:
the page, the security headers, HTTPS, and the reading service through the
proxy. If the server cannot reach its own public address, run the second check
from any computer with Python 3:
`python3 backend/selfcheck.py --url https://inscriptions.cict.in/ --site-only`. Every line should say `[ ok ]`. A `[warn]` says what to set; a `[FAIL]`
says what to fix.

Then open the site, sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and:

- in **Your account → Two-step sign-in**, turn on two-step sign-in;
- open **System**: every tile should be green except those you chose to leave off.

## 5. Install without Docker (nginx and systemd)

Use this route when Docker is not allowed on the server.

### 5.1 Python and the reading service

The reading service is tested with Python 3.14. On a system with an older
Python, `uv` (free, open source) installs 3.14 alongside it without touching
the system's own:

```sh
sudo useradd --system --create-home --shell /bin/bash cict
sudo mkdir -p /opt/cict-inscriptions && sudo chown cict: /opt/cict-inscriptions
sudo -iu cict
git clone https://github.com/cictbdacc2026/CICT-PROJECT.git /opt/cict-inscriptions
curl -LsSf https://astral.sh/uv/install.sh | sh && . ~/.local/bin/env
# Python goes under /opt, not the home folder: the service may not read /home
UV_PYTHON_INSTALL_DIR=/opt/cict-inscriptions/.python uv python install 3.14
cd /opt/cict-inscriptions
$(UV_PYTHON_INSTALL_DIR=/opt/cict-inscriptions/.python uv python find 3.14) -m venv venv
venv/bin/pip install -r backend/requirements.txt    # about 1.5 GB, a few minutes
cp backend/.env.example backend/.env && chmod 600 backend/.env && nano backend/.env
venv/bin/python backend/selfcheck.py
exit
```

### 5.2 The service

```sh
sudo cp /opt/cict-inscriptions/deploy/cict-inscriptions.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now cict-inscriptions
systemctl status cict-inscriptions
journalctl -u cict-inscriptions -f      # the log
```

It listens on `127.0.0.1:8000` only; nginx passes `/api/` to it.

### 5.3 The website

Build it on any computer with Node.js 20 or newer, the server included, then
copy the result to nginx's folder:

```sh
cd /opt/cict-inscriptions/frontend
npm ci
BASE_PATH=/ VITE_BACKEND_URL=/api SITE_URL=https://inscriptions.cict.in APP_VERSION=1.0.0 npm run build
sudo mkdir -p /var/www/cict-inscriptions
sudo rsync -a --delete dist/ /var/www/cict-inscriptions/
```

For a folder of the main site use `BASE_PATH=/inscriptions/` and
`VITE_BACKEND_URL=/inscriptions/api`.

### 5.4 nginx

```sh
sudo apt-get install -y nginx
sudo cp /opt/cict-inscriptions/deploy/nginx-site.conf /etc/nginx/sites-available/cict-inscriptions
sudo nano /etc/nginx/sites-available/cict-inscriptions      # server_name
sudo ln -s /etc/nginx/sites-available/cict-inscriptions /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
# HTTPS from Let's Encrypt (free), renewed by itself:
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d inscriptions.cict.in
```

### 5.5 A folder of the main site

On the main site's nginx, pass the folder to this server:

```nginx
location /inscriptions/ {
    proxy_pass http://<this server>:8080/inscriptions/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 20m;
    proxy_read_timeout 180s;
}
```

(Apache: `ProxyPass /inscriptions/ http://<this server>:8080/inscriptions/`
with `ProxyPreserveHost On`.) The comments in `deploy/nginx-site.conf` show the
matching setup on this server.

## 6. Settings

In `backend/.env`. `backend/.env.example` explains every setting; these are the
ones to set:

| Setting | Value |
|---|---|
| `APP_ENV` | `production` |
| `JWT_SECRET` | 64 random characters: `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`. Changing it later signs everyone out. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The owner's administrator account, made at the first start. Use a long password and turn on two-step sign-in. |
| `ALLOWED_ORIGINS` | The site's address, e.g. `https://inscriptions.cict.in` (no folder, no trailing `/`) |
| `APP_URL` | The site's full address, folder included, for the links in emails |
| `GEMINI_API_KEY` | For translations (section 8). Without it, the letters are read but not translated. |
| `SMTP_*` | For "Forgot password?" (section 7) |
| `GOOGLE_CLIENT_ID` | Optional: "Sign in with Google" (section 7.1) |
| `TORCH_THREADS` | Cores one reading uses. Default: all of them, at most 8. Lower it if the server runs other services. |

After a change: `docker compose up -d` (Docker) or
`sudo systemctl restart cict-inscriptions`.

## 7. Email

Email is only used for password-reset links. Without it the site works, but
does not offer "Forgot password?" (an administrator can still set a new
password on the Access page).

| Option | Settings | Free limit |
|---|---|---|
| The Institute's own mail server (best) | Ask the IT team for host, port, a user and password for an address such as `no-reply@cict.in` | — |
| A Gmail account with an app password | `SMTP_HOST=smtp.gmail.com` `SMTP_PORT=587` `SMTP_USER=<address>` `SMTP_PASSWORD=<16-letter app password>` | 500 a day |
| Brevo | `SMTP_HOST=smtp-relay.brevo.com` `SMTP_PORT=587` and the SMTP key from its settings | 300 a day |

Also set `SMTP_FROM="Tamil Inscriptions <no-reply@cict.in>"` and `APP_URL`. Test:

```sh
docker compose exec api python backend/selfcheck.py --email your-address@example.org
```

If the message lands in spam, ask the domain's manager to add the mail
server to the domain's SPF record.

### 7.1 Sign in with Google (optional)

Readers can sign in with their Google account instead of a password. The first
time, it makes their account; an account that already has their email is
joined to it. Two-step sign-in, where it is on, still asks for its code. It is
free, and needs only a client ID (no client secret, nothing to install):

1. At https://console.cloud.google.com, with an Institute Google account, make
   a project (for example "Tamil Inscriptions").
2. **APIs & Services → OAuth consent screen**: user type *External*; the app's
   name, the support email, the site's address, and the privacy notice's address
   (`https://<site>/privacy.html`). Publish it (*In production*); the scopes it
   needs (name, email) need no review by Google.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   type *Web application*. Under **Authorised JavaScript origins** add the
   site's address, e.g. `https://inscriptions.cict.in` (and
   `http://localhost:5173` for development). No redirect address is needed.
4. Copy the client ID (it ends in `.apps.googleusercontent.com`) into
   `backend/.env` as `GOOGLE_CLIENT_ID=…` (or run `deploy/setup.sh` again),
   then `docker compose up -d`.

The button then shows on both sites' sign-in screens. The client ID is not a
secret: it is in every page that shows the button. Remove the line (and
restart) to turn the button off; accounts made with Google can then sign in by
setting a password with "Forgot password?", or an administrator can set one.

### 7.2 Which site phones get

Phones get the 3D temple site, like computers. The simpler phone site is kept
as a backup, and comes back for every phone with one setting in `.env` (next
to `docker-compose.yml`), with no rebuild:

```sh
PHONE_SITE=simple        # phones get the phone site; 3d (the default) for the temple site
docker compose up -d
```

Phones too weak for 3D (or whose browser draws without the graphics chip)
always get the phone site. One phone can be switched for testing by opening
the site with `?site=simple` (or `?site=3d`) at the end of the address; it
remembers the choice until `?site=auto`.

## 8. Translations

Word division and translation come from Google's Gemini model, called over
HTTPS. The free tier is enough for this site:

1. Sign in at https://aistudio.google.com with an Institute Google account.
2. **Get API key → Create API key**. Put it in `GEMINI_API_KEY`.
3. Check it: `docker compose exec api python backend/selfcheck.py --gemini`
   (this asks the model once).

The same letters are translated once and then reused from the database, and
each reader may ask for `AI_TRANSLATIONS_PER_DAY` translations a day (default
30). If the daily quota runs out, readers still get the letters, and
translations start again the next day.

## 9. Watching over it

- **The System page** (administrators, in the site's header) shows whether the
  reading models are ready, the typical reading time, the services that are on,
  the last backup, free disk space, use over 30 days, errors that visitors'
  browsers ran into, and the account activity (sign-ups, administrators'
  sign-ins and changes).
- **Health address**: `https://<site>/api/health` answers
  `{"status":"ok","models_ready":true,…}`.
- **An alert when the site stops answering**: Uptime Kuma (free, open source)
  is included:

  ```sh
  docker compose --profile monitoring up -d
  ssh -L 3001:localhost:3001 <you>@<server>    # from your own computer, then open http://localhost:3001
  ```

  Add a monitor of type HTTP for `https://<site>/api/health`, every 5 minutes,
  and a notification (email, Telegram and many others).
- **Logs**: `docker compose logs --since 1h api` (or `journalctl -u cict-inscriptions`).
  Every error answer carries a request id (`X-Request-ID`) that finds its line in the log.

## 10. Backups

What must be kept is in the `api-data` volume (Docker) or `backend/data`:

- the accounts and saved readings (`epigraphy.db`);
- the correction memory;
- the drawn boxes;
- the sign-in key.

`deploy/backup.sh` takes a checked copy while the site runs, keeps 14 of them in
`./backups`, and the System page shows when the last one was taken.

`deploy/setup.sh` offers to run it every night at 02:30 India time, or, for a
server switched on only for demos, each time it starts. By hand:

```sh
crontab -e
# add (21:00 on a server that keeps UTC is 02:30 in India):
0 21 * * * cd /opt/cict-inscriptions && sh deploy/backup.sh >> backups/backup.log 2>&1
```

Without Docker, use `venv/bin/python backend/backup_db.py --to /opt/cict-inscriptions/backups`.

**A copy off the server** (a backup on the same disk does not survive the disk):

- To another Institute server or NAS:
  `rsync -a /opt/cict-inscriptions/backups/ backup-host:/backups/cict-inscriptions/`
  in the same crontab.
- Or with rclone (free) to any storage it supports. Run `rclone config` and
  name the remote `offsite`; `deploy/backup.sh` then copies there by itself.

The backups hold personal data (names and email addresses): keep them where
only administrators can read them.

**To restore** (Docker):

```sh
sh deploy/restore.sh backups/inscriptions-<date>
```

It stops the reading service, puts the database and the files back, checks the
database, and starts the service again.

Without Docker:

1. `sudo systemctl stop cict-inscriptions`.
2. Delete `backend/data/epigraphy.db-wal` and `backend/data/epigraphy.db-shm`.
3. Unzip `epigraphy.db.gz` to `backend/data/epigraphy.db`.
4. Copy the `.json` files and `jwt_secret` to `backend/data/`.
5. `sudo chown -R cict: backend/data`.
6. Start the service again.

Try a restore once before launch, on a test machine.

## 11. Updating

```sh
cd /opt/cict-inscriptions
sh deploy/backup.sh                    # first, a backup
git pull
nano .env                              # raise APP_VERSION
docker compose up -d --build
docker compose exec api python backend/selfcheck.py
```

To go back: `git checkout <previous version>` and `docker compose up -d --build`.

The reading packages are pinned to the versions the readings were tested with
(`backend/requirements.txt`). Change one only on purpose, and compare readings
before and after (`selfcheck.py --photo <inscription photo>`).

Without Docker: `git pull`, `venv/bin/pip install -r backend/requirements.txt`,
`sudo systemctl restart cict-inscriptions`, then build and copy the website again
(section 5.3).

## 12. Security checklist

- [ ] Only ports 22, 80 and 443 open: `sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw allow 443/udp && sudo ufw enable`.
      (With Docker, published ports bypass ufw, which is why the reading service
      and Uptime Kuma are never published to the outside. On a cloud server, the
      provider's firewall does this job (section 3); on Oracle, skip ufw.)
- [ ] SSH with keys only; password sign-in off.
- [ ] Security updates on: `sudo apt-get install unattended-upgrades`.
- [ ] `APP_ENV=production`, a long `JWT_SECRET`, `ALLOWED_ORIGINS` set to the site's address.
- [ ] `backend/.env` and `.env` readable by their owner only (`chmod 600`).
- [ ] Every administrator has two-step sign-in on (Access page: the "Two-step" mark).
- [ ] Backups run every night and are copied off the server.
- [ ] `selfcheck.py --url` shows HTTPS only, and the security headers present.

## 13. When something goes wrong

| What you see | Likely cause | What to do |
|---|---|---|
| The site does not open | `web` not running, firewall, DNS | `docker compose ps`; `docker compose logs web`; check the DNS record and ports 80/443; on a cloud server, its firewall (section 3, step 2) |
| Everyone gets "Too many sign-in attempts" at once | visits come through a gateway or CDN the server does not know about | Set `TRUSTED_PROXIES` in `.env` (section 4.3), then `docker compose up -d` |
| "The reading service cannot be reached" banner | `api` stopped, or still starting | `docker compose logs api`; wait a minute after a restart |
| Readings fail with "busy" | many readings at once | Wait; or raise `INFERENCE_QUEUE`; more cores make readings shorter |
| Readings very slow | few cores, or `TORCH_THREADS` too low | System page shows the typical time; give the server more cores |
| The api container keeps restarting | out of memory | `docker compose logs api`; raise `API_MEMORY_LIMIT`; at least 4 GB free memory |
| No translations | key missing, quota used up, outbound HTTPS blocked | `selfcheck.py --gemini`; allow `generativelanguage.googleapis.com` |
| No "Forgot password?" | email not set | Section 7; `selfcheck.py --email` |
| Everyone signed out after an update | `JWT_SECRET` unset and the data volume replaced | Set `JWT_SECRET` |
| Certificate errors | DNS not pointing here yet, or port 80 closed | `docker compose logs web`; Caddy retries by itself |
| The 3D temple does not show | the visitor's device has no graphics chip, or WebGL is off | Expected: the site shows the painted sky instead and works the same. Repeated "3D scene" errors on the System page name the browsers affected |
| A [FAIL] in selfcheck | | The line underneath says what to do |

## 14. Before launch

- [ ] Fill in the bracketed places in `frontend/public/privacy.html` and
      `frontend/public/terms.html`: the grievance officer, how long logs are kept,
      the contact address. Have the Institute's legal or administration office approve them.
- [ ] `selfcheck.py` and `selfcheck.py --url` without a `[FAIL]`.
- [ ] The owner's account: two-step sign-in on, recovery codes kept safely.
- [ ] A test reading with a real inscription photo, on a computer and on a phone.
- [ ] Backups scheduled and copied off the server; one restore tried.
- [ ] Uptime Kuma (or another monitor) watching `/api/health`.
