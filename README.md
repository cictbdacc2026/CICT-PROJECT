# Tamil Inscription Reading System

A web application of the Central Institute of Classical Tamil (CICT) for reading
Tamil stone inscriptions from a photograph. A visitor photographs an
inscription, chooses the lines (or an area, or the whole photo) to read, and
gets the text as carved, and what it says in everyday Tamil and in plain
English, side by side (in whole sentences, and in both languages whatever the
site's language). Every reading is saved to the visitor's account.

## What it is made of

**Two sites at one address** (`frontend/`, React 18 + Vite 5):

- **The temple site** for computers, tablets and phones: the visitor signs in at a gate
  in the sky and walks, by scrolling, through a 3D temple (React Three Fiber /
  three.js) to the reading workspace. The 3D quality follows the device
  (`src/components/temple3d/device.js`): high-end machines get the sharpest
  rendering, and any device that cannot hold its frame rate steps down
  smoothly while it runs. Machines without usable graphics get the same site
  over a painted sky.
- **The phone site** (`src/mobile/`): the reading workstation alone, no 3D.
  Kept as a backup: phones too weak for 3D get it, and `PHONE_SITE=simple`
  (in `.env`, no rebuild) gives it to every phone; `?site=simple` switches
  one phone for testing (`docs/production.md`, section 7.2). Installable on a
  home screen.
- **Administrators' tools** on either: user accounts, the correction memory
  and the training dataset.

Which site a visit opens is decided in `src/siteKind.js` (and repeated in
`index.html` for early downloads).

**The reading pipeline** (`backend/`, FastAPI):

```mermaid
graph TD
    A["Photo of an inscription"] --> B["OpenCV preprocessing"]
    B --> C["Line finding / YOLOv8 glyph detection"]
    C --> D["Glyph classifier (150 classes)"]
    D --> E["Correction memory (expert overrides)"]
    E --> F["Gemini: word spacing, everyday-Tamil meaning, English"]
    F --> G["Reading: as carved; meaning in Tamil and in English"]
```

| File | Role |
|---|---|
| `backend/main.py` | API, reading pipeline, correction memory |
| `backend/auth.py` | Accounts (SQLite, JWT; optional Sign in with Google), saved readings, user management |
| `backend/line_finder.py` | Finds the lines of text on a photo |
| `backend/segmentation.py` | Glyph segmentation (YOLOv8 `models/best.pt` and contours) |
| `backend/classifier.py` | Glyph classifier (`models/ancient_tamil_classifier.pth`) |
| `backend/gemini_engine.py` | Contextual reading and translation with Google Gemini |
| `backend/meaning.py` | Keeps only whole, certain sentences of the everyday-Tamil meaning |
| `backend/nlp_engine.py` | Tamil n-gram language model (`models/tamil_*grams.json`) |

## Project structure

```
backend/            FastAPI server (Python)
frontend/           React site: the temple site, the phone site, admin tools
  src/components/temple3d/   the 3D temple
  src/mobile/                the phone site
  src/reading/               the reading workspace shared by both
  public/                    3D models, textures, sky, icons
models/             trained models and their label maps
scripts/tools/      dataset, memory and report utilities
scripts/training/   training scripts (Kaggle / Colab)
docs/               setup, deployment guides and project reports
app.py, Dockerfile  backend entry points for hosting (Render / Hugging Face)
vercel.json         frontend hosting (Vercel)
```

Kept out of the repository (see `.gitignore`): secrets (`backend/.env`), the
account database (`backend/data/`), datasets (`data/`), training checkpoints,
`node_modules` and build output.

## Running it locally

Prerequisites: Python 3.10+, Node.js 18+, and a Gemini API key from
[Google AI Studio](https://aistudio.google.com/).

**Backend** (port 8000):

```bash
python -m venv venv
venv\Scripts\activate            # Linux/macOS: source venv/bin/activate
pip install -r backend/requirements.txt
copy backend\.env.example backend\.env   # then fill in the values
python app.py
```

`backend/.env` holds the Gemini key and the first administrator's account;
the administrator is created on first start.

**Frontend** (port 5173):

```bash
cd frontend
npm install
npm run dev
```

On Windows, `setup.bat` does the one-time setup, and `run_backend.bat` and
`run_frontend.bat` start the two servers.

## API

All reading endpoints need a signed-in user; the `/api/*` maintenance
endpoints need an administrator. With `APP_ENV=production` the interactive
docs (`/docs`) are off.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | Health check (models, database, translation) |
| `GET` | `/auth/config` | What sign-in offers (password reset by email or not) |
| `POST` | `/auth/register`, `/auth/login`, `/auth/login/2fa` | Create an account, sign in, the authenticator code |
| `POST` | `/auth/forgot`, `/auth/reset/check`, `/auth/reset` | Forgotten password, by an emailed link |
| `GET` | `/auth/me` | The signed-in user |
| `POST` | `/auth/password`, `/auth/logout-all`, `/auth/me/delete` | Change password, sign out everywhere, delete the account |
| `POST` | `/auth/2fa/setup`, `/auth/2fa/enable`, `/auth/2fa/disable` | Two-step sign-in, for any account |
| `GET` / `POST` / `DELETE` | `/auth/readings…` | The user's saved readings; `/auth/readings/export` downloads everything kept |
| `POST` | `/detect-lines` | Find the lines on a photo |
| `POST` | `/translate` | Read the chosen lines, area or whole photo |
| `POST` | `/refine-ai` | The Gemini reading and translation |
| `POST` / `GET` / `PATCH` | `/reports…` | Readers report a wrong reading; administrators resolve them |
| `GET` / `POST` / `PATCH` / `DELETE` | `/auth/users…` | User management (administrators) |
| `GET` | `/admin/system`, `/admin/activity` | The System page: server state, use, account activity (administrators) |
| `POST` | `/client-errors` | Errors in visitors' browsers, sent by the site (no sign-in; a few per visitor) |
| `GET` / `DELETE` | `/admin/client-errors` | Those errors, for administrators |
| various | `/api/…` | Correction memory and dataset tools (administrators) |

Each account has daily limits on readings, translations and reports
(`backend/.env.example`); administrators have none.

## Tests

```bash
pip install -r backend/requirements-test.txt   # no models needed
python -m pytest backend/tests

cd frontend
npm run build
npm run test:e2e        # browser tests of the built site; every server answer is a stand-in
```

Both run on GitHub for every push and pull request (`.github/workflows/ci.yml`).

On a server, `python backend/selfcheck.py` checks the model files, the settings,
the database and does a test reading; `--url https://<site>/` checks the live
site from outside.

For a real-device check of the 3D scene, `?quality=low|medium|high` in the
address picks a quality by hand; the System page lists any "3D scene" errors
that visitors' browsers report. Phones and tablets with a capable graphics chip
(iOS 17 or later; recent Snapdragon, Dimensity, Tensor and Exynos flagships)
get the full scene with its shadows, others the light one (see
`frontend/src/components/temple3d/device.js`).

## Deployment

**`docs/production.md`** is the guide to installing the site on the Institute's
own server or on any cloud server (Intel/AMD or Arm), at its own subdomain or
in a folder of the main site:

- with Docker: `docker-compose.yml`, the website served by Caddy, which also gets
  the HTTPS certificate and passes `/api/` to the reading service;
- or without it: `deploy/nginx-site.conf` and `deploy/cict-inscriptions.service`.

It also covers the cloud provider's side (ports, DNS, a free Oracle server for
a trial), the settings, email, translations, monitoring (the System page,
Uptime Kuma), nightly backups and restore (`deploy/backup.sh`,
`deploy/restore.sh`), updating, a security checklist, troubleshooting, and a
checklist before launch. Everything is free and open source.

(`vercel.json` and the `Dockerfile` also suit hosted platforms such as Vercel,
Render, Hugging Face Spaces or Cloud Run; the older guides in `docs/` describe
those.)

## Credits

Third-party 3D models and textures, with their licences, are listed in
`frontend/CREDITS.md`. Several are CC BY-NC (non-commercial).

Readings and translations are produced by software and must be checked by a
qualified epigraphist before citation or publication.
