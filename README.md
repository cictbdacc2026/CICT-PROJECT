# Tamil Inscription Reading System

A web application of the Central Institute of Classical Tamil (CICT) for reading
Tamil stone inscriptions from a photograph. A visitor photographs an
inscription, chooses the lines (or an area, or the whole photo) to read, and
gets the text as carved, in modern Tamil and in English. Every reading is saved
to the visitor's account.

## What it is made of

**Two sites at one address** (`frontend/`, React 18 + Vite 5):

- **The temple site** for computers and tablets: the visitor signs in at a gate
  in the sky and walks, by scrolling, through a 3D temple (React Three Fiber /
  three.js) to the reading workspace. The 3D quality follows the device
  (`src/components/temple3d/device.js`): high-end machines get the sharpest
  rendering, and any device that cannot hold its frame rate steps down
  smoothly while it runs. Machines without usable graphics get the same site
  over a painted sky.
- **The phone site** (`src/mobile/`): the reading workstation alone, no 3D,
  for phones and phone-sized windows. Installable on a home screen.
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
    E --> F["Gemini: word spacing, modern Tamil, English"]
    F --> G["Reading: as carved, modern Tamil, English"]
```

| File | Role |
|---|---|
| `backend/main.py` | API, reading pipeline, correction memory |
| `backend/auth.py` | Accounts (SQLite, JWT), saved readings, user management |
| `backend/line_finder.py` | Finds the lines of text on a photo |
| `backend/segmentation.py` | Glyph segmentation (YOLOv8 `models/best.pt` and contours) |
| `backend/classifier.py` | Glyph classifier (`models/ancient_tamil_classifier.pth`) |
| `backend/gemini_engine.py` | Contextual reading and translation with Google Gemini |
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
endpoints need an administrator.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | Health check |
| `POST` | `/auth/register`, `/auth/login` | Create an account, sign in |
| `GET` | `/auth/me` | The signed-in user |
| `GET` / `POST` | `/auth/readings` | The user's saved readings |
| `POST` | `/detect-lines` | Find the lines on a photo |
| `POST` | `/translate` | Read the chosen lines, area or whole photo |
| `POST` | `/refine-ai` | The Gemini reading and translation |
| `GET` / `POST` / `PATCH` / `DELETE` | `/auth/users…` | User management (administrators) |
| various | `/api/…` | Correction memory and dataset tools (administrators) |

## Deployment

The frontend is built by Vercel from `frontend/` (`vercel.json`); the backend
runs from the `Dockerfile` (Render or Hugging Face Spaces). Step-by-step
guides are in `docs/`.

## Credits

Third-party 3D models and textures, with their licences, are listed in
`frontend/CREDITS.md`. Several are CC BY-NC (non-commercial).

Readings and translations are produced by software and must be checked by a
qualified epigraphist before citation or publication.
