"""
Ancient Tamil Inscription Translator — FastAPI Backend
Endpoints (the main ones; /docs lists all when API docs are on):
    GET  /health        — liveness check
    POST /detect-lines  — the lines of an inscription photo
    POST /translate     — full segmentation + classification pipeline
    POST /refine-ai     — word division and translation by the language model
    POST /segment-only  — segmentation only (no classification, administrators)
    /auth/...           — accounts and sign-in (auth.py)
    /reports            — "this reading is wrong" reports (reports.py)

Settings (backend/.env or the host's environment; see .env.example):
    APP_ENV=production      turns off the API docs and warns about unsafe settings
    ALLOWED_ORIGINS         the website addresses allowed to call this API, comma-separated
    MAX_UPLOAD_MB           largest photo accepted (default 15)
    MAX_IMAGE_PIXELS        largest photo accepted in pixels (default 60 million)
    INFERENCE_QUEUE         readings allowed to wait at once before "busy" (default 6)
    TORCH_THREADS           processor cores one reading uses (default: all, at most 8)
    WARM_UP=0               skip the practice reading at start-up
    LOG_LEVEL               INFO by default; DEBUG shows the segmentation details
    SENTRY_DSN              optional: send errors to Sentry (pip install sentry-sdk)
"""

import io
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import threading
import time
import urllib.parse
import uuid
import sys
import gc
from pathlib import Path
from typing import List, Optional, Dict

_BACKEND_DIR = Path(__file__).resolve().parent

# backend/.env (or the project root's) before any setting is read
try:
    from dotenv import load_dotenv
    for _env_file in (_BACKEND_DIR / ".env", _BACKEND_DIR.parent / ".env"):
        if _env_file.exists():
            load_dotenv(_env_file)
            break
except ImportError:
    pass

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
)
log = logging.getLogger("epigraphy")

APP_ENV = os.environ.get("APP_ENV", "development").strip().lower()
IS_PRODUCTION = APP_ENV == "production"

# The largest photo accepted. OpenCV reads its pixel limit when it loads, so
# this is set before cv2 is imported; a bigger picture is refused, not decoded.
MAX_UPLOAD_BYTES = int(float(os.environ.get("MAX_UPLOAD_MB", "15")) * 1024 * 1024)
MAX_IMAGE_PIXELS = int(os.environ.get("MAX_IMAGE_PIXELS", "60000000"))
os.environ["OPENCV_IO_MAX_IMAGE_PIXELS"] = str(MAX_IMAGE_PIXELS)
# The letter-finding library must not install packages by itself while the server runs
os.environ.setdefault("YOLO_AUTOINSTALL", "false")



def _cpu_budget() -> int:
    """The processor cores this server may use, a container's CPU limit included."""
    n = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else (os.cpu_count() or 1)
    try:  # docker run --cpus / compose "cpus:" (cgroup v2)
        with open("/sys/fs/cgroup/cpu.max") as f:
            quota, period = f.read().split()[:2]
        if quota != "max":
            n = min(n, max(1, int(quota) // int(period)))
    except (OSError, ValueError):
        pass
    return max(1, n)


# Cores one reading uses. Readings take turns (see run_model), so one reading
# may use several cores: measured on the inscription test photo, 1 core took
# 71 s, 4 cores 22 s and 8 cores 18 s, with the same letters every time.
# More than 8 gains almost nothing.
TORCH_THREADS = max(1, int(os.environ.get("TORCH_THREADS") or min(8, _cpu_budget())))
for _var in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[_var] = str(TORCH_THREADS)   # before torch and numpy load

import torch
# These two settings belong to each thread: they are set again in the thread
# that runs the readings (see _MODEL_THREAD).
torch.set_num_threads(TORCH_THREADS)
torch.set_grad_enabled(False)

import cv2
import uvicorn
import numpy as np
from fastapi import FastAPI, File, Form, UploadFile, HTTPException, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

# Guarantee backend directory is in sys.path when launching from root or child directories
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from segmentation import segment_words, segment_lines, _is_stone_crack_or_blank
import segmentation
import line_finder
import classifier
from nlp_engine import nlp_engine
from gemini_engine import gemini_epigraphic_refine, is_gemini_enabled
import activity
import auth
import jobs
import reports
import usage
from guard import RequestGuard
from auth import client_ip, current_user, require_admin

# ── Error reporting to Sentry (optional, free tier) ──
_SENTRY_DSN = os.environ.get("SENTRY_DSN", "").strip()
if _SENTRY_DSN:
    try:
        import sentry_sdk
        sentry_sdk.init(dsn=_SENTRY_DSN, environment=APP_ENV, send_default_pii=False,
                        max_request_body_size="never", traces_sample_rate=0.0)  # no bodies: no passwords, no photos
        log.info("Errors are reported to Sentry.")
    except ImportError:
        log.warning("SENTRY_DSN is set but sentry-sdk is not installed (pip install sentry-sdk).")

# ── Aksharamukha transliteration (optional — graceful fallback if missing) ──
try:
    from aksharamukha import transliterate as _aksha
    def _to_roman(text: str) -> str:
        """Transliterate Tamil Unicode → ISO-15919 Roman phonetic."""
        try:
            return _aksha.process('Tamil', 'ISO', text)
        except Exception:
            return text
    _AKSHA_AVAILABLE = True
except ImportError:
    def _to_roman(text: str) -> str:
        return text
    _AKSHA_AVAILABLE = False

# Unknown class label — shown as ? in UI
_UNKNOWN_CLASS = "அறியப்படாதது"

# ─────────────────────────────────────────────
#  APP SETUP
# ─────────────────────────────────────────────
_DOCS_ON = os.environ.get("ENABLE_API_DOCS", "0" if IS_PRODUCTION else "1").strip().lower() in ("1", "true", "yes")
app = FastAPI(
    title="Ancient Tamil Inscription Translator",
    description="Segments and classifies ancient Tamil inscription images.",
    version="2.0.0",
    docs_url="/docs" if _DOCS_ON else None,
    redoc_url="/redoc" if _DOCS_ON else None,
    openapi_url="/openapi.json" if _DOCS_ON else None,
)
app.include_router(auth.router)
app.include_router(reports.router)
app.include_router(activity.build_router(current_user, require_admin, client_ip))


def _allowed_origins() -> List[str]:
    raw = os.environ.get("ALLOWED_ORIGINS", "").strip()
    if not raw:
        if IS_PRODUCTION:
            log.warning("ALLOWED_ORIGINS is not set: any website may call this API. "
                        "Set it to the site's address, e.g. https://inscriptions.example.org")
        return ["*"]
    return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]


# Added first, so it runs inside CORS (the last added middleware is the outermost)
app.add_middleware(RequestGuard, max_body=MAX_UPLOAD_BYTES + 256 * 1024,
                   too_large=f"The photo is too large. Send one under {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_origin_regex=os.environ.get("ALLOWED_ORIGIN_REGEX") or None,
    allow_credentials=False,  # the session travels in the Authorization header, not in cookies
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "Retry-After", "X-Limit"],
    max_age=86400,
)

# ─────────────────────────────────────────────
#  MEMORY DATABASE (VECTOR SIMILARITY)
# ─────────────────────────────────────────────
def _state_file(setting: str, bundled: Path) -> str:
    """Where a file the administrators' tools keep changing is kept. By default the
    copy next to this code; with the setting (e.g. on a container's data volume, so
    it survives a rebuild) there, starting from the bundled copy the first time."""
    chosen = os.environ.get(setting, "").strip()
    if not chosen:
        return str(bundled)
    target = Path(chosen)
    if not target.exists() and bundled.exists():
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(bundled, target)
            log.info("%s: started from the bundled %s", setting, bundled.name)
        except OSError as e:
            log.warning("%s: could not copy the bundled %s (%s)", setting, bundled.name, type(e).__name__)
    return str(target)


MEMORY_FILE = _state_file("CORRECTIONS_MEMORY_PATH", _BACKEND_DIR / "corrections_memory.json")
correction_memory = []
_last_features = {}  # Cache to hold features for the /remember endpoint

def load_memory():
    global correction_memory
    if os.path.exists(MEMORY_FILE):
        try:
            with open(MEMORY_FILE, 'r', encoding='utf-8') as f:
                data = json.load(f)
                if isinstance(data, list):
                    correction_memory = data
                else:
                    correction_memory = [] # migrate old hash db
        except:
            pass

def save_memory():
    try:
        tmp_path = MEMORY_FILE + ".tmp"
        with open(tmp_path, 'w', encoding='utf-8') as f:
            json.dump(correction_memory, f, ensure_ascii=False)
        os.replace(tmp_path, MEMORY_FILE)
    except Exception as e:
        log.error("Error saving memory: %s", e)

load_memory()

USER_BOXES_PATH = _state_file("USER_BOXES_PATH", _BACKEND_DIR / "user_boxes.json")
user_boxes_db = {}

def load_user_boxes():
    global user_boxes_db
    if os.path.exists(USER_BOXES_PATH):
        try:
            with open(USER_BOXES_PATH, "r", encoding="utf-8") as f:
                user_boxes_db = json.load(f)
        except Exception:
            user_boxes_db = {}

def save_user_boxes():
    try:
        tmp_path = USER_BOXES_PATH + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(user_boxes_db, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, USER_BOXES_PATH)
    except Exception as e:
        log.error("Error saving user boxes: %s", e)

load_user_boxes()

def compute_image_hash(raw_bytes: bytes) -> str:
    """Computes MD5 hash of raw image bytes for 100% exact visual content matching."""
    if not raw_bytes:
        return ""
    return hashlib.md5(raw_bytes).hexdigest()

def normalize_fname(fn: str) -> str:
    if not fn:
        return ""
    s = urllib.parse.unquote(str(fn))
    s = os.path.basename(s)
    s = " ".join(s.split()).lower()
    return s

def get_user_boxes_for_image(img_hash: str, filename: str):
    """
    Looks up saved layout using MD5 Image Content Hash (100% invariant to browser filename renames)
    with filename matching as fallback. Ignores generic region crop names.
    """
    # 1. Match by MD5 Image Content Hash
    if img_hash and img_hash in user_boxes_db:
        log.info("Saved layout matched by content hash %s", img_hash[:8])
        val = user_boxes_db[img_hash]
        return val.get("boxes", val) if isinstance(val, dict) else val

    if not filename:
        return []

    target_norm = normalize_fname(filename)
    # Ignore generic crop filenames so region crops never load wrong full-image layout boxes
    if target_norm in ["cropped_region.jpg", "region_crop.jpg", "blob", "image.jpg", "image.png", "upload.jpg"]:
        return []

    raw_unquoted = urllib.parse.unquote(str(filename))
    base = os.path.basename(raw_unquoted)

    # 2. Match by exact unquoted basename
    if base in user_boxes_db and base not in ["cropped_region.jpg", "region_crop.jpg"]:
        val = user_boxes_db[base]
        return val.get("boxes", val) if isinstance(val, dict) else val
    if raw_unquoted in user_boxes_db and raw_unquoted not in ["cropped_region.jpg", "region_crop.jpg"]:
        val = user_boxes_db[raw_unquoted]
        return val.get("boxes", val) if isinstance(val, dict) else val

    # 3. Match by normalized whitespace / case-insensitive filename
    for k, val in user_boxes_db.items():
        if normalize_fname(k) == target_norm:
            return val.get("boxes", val) if isinstance(val, dict) else val

    return []

def cosine_similarity(v1, v2):
    v1 = np.array(v1)
    v2 = np.array(v2)
    return float(np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9))


def apply_ugsm_auto_segmentation(model_regions: List[Dict], image: np.ndarray) -> List[Dict]:
    """
    Universal Glyph Segmentation Memory (UGSM) Engine:
    Examines detected character regions against global learned character vector memory (correction_memory).
    - Auto-Merges over-segmented adjacent boxes if combined crop matches a learned character vector.
    """
    if not model_regions or not correction_memory:
        return model_regions

    img_h, img_w = image.shape[:2]

    # How confidently the classifier reads each box on its own. A box it reads as a
    # letter with high confidence is a whole character, not an over-segmented
    # fragment: two such boxes must never be merged just because their combined
    # crop resembles a saved correction (e.g. 'ய' + 'ர' being glued into a saved 'வா').
    FRAGMENT_CONF = 0.60
    part_crops = [image[r["y"]:min(img_h, r["y"] + r["h"]), r["x"]:min(img_w, r["x"] + r["w"])]
                  for r in model_regions]
    valid = [c.size > 0 for c in part_crops]
    part_res = classifier.classify_batch([c for c, ok in zip(part_crops, valid) if ok])
    part_conf, k = [], 0
    for ok in valid:
        if ok:
            part_conf.append(part_res[k]["confidence"]); k += 1
        else:
            part_conf.append(0.0)

    result_regions = []
    i = 0
    while i < len(model_regions):
        curr = model_regions[i]

        # Check auto-merge with next adjacent box if on same line
        merged = False
        if i + 1 < len(model_regions):
            nxt = model_regions[i + 1]
            has_fragment = min(part_conf[i], part_conf[i + 1]) < FRAGMENT_CONF
            if curr.get("line", 1) == nxt.get("line", 1) and has_fragment:
                mx = min(curr["x"], nxt["x"])
                my = min(curr["y"], nxt["y"])
                mw = max(curr["x"] + curr["w"], nxt["x"] + nxt["w"]) - mx
                mh = max(curr["y"] + curr["h"], nxt["y"] + nxt["h"]) - my
                
                mcrop = image[my:min(img_h, my+mh), mx:min(img_w, mx+mw)]
                if mcrop.size > 0:
                    mfeat = classifier.extract_features(mcrop)
                    if mfeat is not None:
                        for mem in reversed(correction_memory):
                            sim = cosine_similarity(mfeat, mem["vector"])
                            if sim >= 0.88 and mem["modern_tamil"] != "__IGNORE__":
                                log.debug("UGSM merged boxes %s+%s (sim=%.2f)", curr['id'], nxt['id'], sim)
                                result_regions.append({
                                    "id": curr["id"],
                                    "x": mx, "y": my, "w": mw, "h": mh,
                                    "line": curr.get("line", 1),
                                    "saved_tamil": mem["modern_tamil"],
                                    "crop": mcrop
                                })
                                i += 2
                                merged = True
                                break
        if not merged:
            cx, cy, cw, ch = curr["x"], curr["y"], curr["w"], curr["h"]
            crop = image[cy:min(img_h, cy+ch), cx:min(img_w, cx+cw)]
            if crop.size > 0:
                curr["crop"] = crop
                result_regions.append(curr)
            i += 1

    return result_regions


@app.get("/")
def root():
    return {"status": "online", "message": "Classical Tamil Epigraphy Suite API", "version": "2.0.0"}

# Pre-warm the model at startup so the first request is not slow
@app.on_event("startup")
async def _warmup():
    auth.init_db()
    auth.ensure_admin()
    activity.record("server.started", detail=os.environ.get("APP_VERSION", "").strip())
    if IS_PRODUCTION and not os.environ.get("JWT_SECRET", "").strip():
        log.warning("JWT_SECRET is not set: sign-in tokens use a key kept in backend/data. "
                    "Set JWT_SECRET so sessions survive a redeploy.")
    if not is_gemini_enabled():
        log.warning("GEMINI_API_KEY is not set: visitors get the letters, without translations.")
    try:
        classifier._ensure_loaded()
        log.info("Model loaded successfully at startup.")
    except FileNotFoundError as e:
        log.warning("Model not available at startup: %s", e)
    if os.environ.get("WARM_UP", "1").strip() != "0":
        _MODEL_THREAD.submit(_warm_up_models)
    else:
        _models_ready.set()


# Set once the reading models have done their first reading (see _warm_up_models)
_models_ready = threading.Event()


def _warm_up_models() -> None:
    """One small reading right after start, in the background, so that the first
    visitor's reading is not the slow one: the models settle on their first run,
    which takes about ten seconds longer than any run after it. It runs in the
    model thread, so a visitor who reads meanwhile simply waits for it to finish."""
    try:
        img = np.full((360, 1100, 3), 228, np.uint8)
        cv2.putText(img, "KALVETTU", (40, 240), cv2.FONT_HERSHEY_SIMPLEX, 4, (40, 40, 40), 12)
        ok, buf = cv2.imencode(".jpg", img)
        started = time.perf_counter()
        line_finder.find_lines(segmentation._YOLO_MODEL, img)
        _translate_pipeline(buf.tobytes(), "warm-up.jpg", "smart", 4, None, False, None)
        log.info("Reading models ready (first reading took %.1f s).", time.perf_counter() - started)
    except Exception:
        log.warning("The warm-up reading failed: readings may fail too. See the error below.", exc_info=True)
    finally:
        _models_ready.set()


# ─────────────────────────────────────────────
#  RESPONSE SCHEMAS
# ─────────────────────────────────────────────
class Top3Item(BaseModel):
    modern_tamil: str
    confidence: float


class WordResult(BaseModel):
    id:           int
    x:            int
    y:            int
    w:            int
    h:            int
    class_id:     str
    modern_tamil: str
    confidence:   float
    line:         int
    is_unknown:   bool = False
    ambiguous_options: List[str] = []
    is_memorized: bool = False


class TranslateResponse(BaseModel):
    words:          List[WordResult]
    full_sentence:  str
    roman_sentence: str           # ISO-15919 romanized transliteration
    raw_sentence:   Optional[str] = None
    ai_refined_sentence: Optional[str] = None
    ai_meaning:     Optional[str] = None
    ai_word_breakdown: Optional[List[Dict]] = None
    alternative_sentences: List[str] = []
    alternative_roman_sentences: List[str] = []
    word_count:     int
    line_count:     int
    image_width:    int
    image_height:   int
    img_hash:       Optional[str] = None


class BoundingBox(BaseModel):
    id:   int
    x:    int
    y:    int
    w:    int
    h:    int
    line: int


class SegmentResponse(BaseModel):
    boxes:        List[BoundingBox]
    word_count:   int
    line_count:   int
    image_width:  int
    image_height: int


# ─────────────────────────────────────────────
#  HELPERS
# ─────────────────────────────────────────────
_TOO_LARGE = (f"The photo is too large. Send one under {MAX_UPLOAD_BYTES // (1024 * 1024)} MB "
              f"and {MAX_IMAGE_PIXELS // 1_000_000} megapixels.")


async def read_photo(file: UploadFile) -> bytes:
    """The uploaded photo's bytes, refused (413) past MAX_UPLOAD_MB."""
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=_TOO_LARGE)
    if not data:
        raise HTTPException(status_code=400, detail="The photo is empty. Choose it again.")
    return data


def _decode_image(data: bytes) -> np.ndarray:
    """Decode raw bytes into a BGR OpenCV image."""
    # the size is read from the file's header first: a huge picture is refused
    # before memory is spent decoding it
    try:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            w, h = im.size
        if w * h > MAX_IMAGE_PIXELS:
            raise HTTPException(status_code=413, detail=_TOO_LARGE)
    except HTTPException:
        raise
    except Exception as exc:
        if type(exc).__name__ == "DecompressionBombError":
            raise HTTPException(status_code=413, detail=_TOO_LARGE)
    arr = np.frombuffer(data, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="This file could not be opened as a photo. "
                                                    "Use a JPEG, PNG or WebP picture.")
    return img


# ── Model runs, one at a time ──
# Every model run (readings, line finding, the admin tools, the warm-up) goes to
# one dedicated thread, so runs take turns: the letter finder (YOLO) and the
# classifier must not run from two threads at once, and one run using all its
# cores finishes sooner than two side by side. PyTorch keeps its core count and
# gradient switch per thread, so they are set once, in that thread. The server
# keeps answering everything else meanwhile; with INFERENCE_QUEUE runs already
# waiting, the visitor is asked to try again shortly instead of waiting long.
from concurrent.futures import ThreadPoolExecutor


def _model_thread_setup() -> None:
    torch.set_num_threads(TORCH_THREADS)
    torch.set_grad_enabled(False)


_MODEL_THREAD = ThreadPoolExecutor(max_workers=1, thread_name_prefix="reading",
                                   initializer=_model_thread_setup)
_INFER_QUEUE_MAX = max(1, int(os.environ.get("INFERENCE_QUEUE", "6")))
_infer_waiting = 0  # changed only on the event loop

# what the administrators' System page shows about the models (activity.py)
activity.model_status = lambda: {
    "loaded": classifier.is_model_loaded(),
    "ready": _models_ready.is_set(),
    "threads": TORCH_THREADS,
    "cores": _cpu_budget(),
    "waiting": _infer_waiting,
    "queue_limit": _INFER_QUEUE_MAX,
}


async def run_model(fn, *args, **kwargs):
    global _infer_waiting
    if _infer_waiting >= _INFER_QUEUE_MAX:
        raise HTTPException(status_code=503, headers={"Retry-After": "30"},
                            detail="Many people are reading inscriptions right now. Please try again in a minute.")
    _infer_waiting += 1
    try:
        return await asyncio.get_running_loop().run_in_executor(
            _MODEL_THREAD, lambda: fn(*args, **kwargs))
    finally:
        _infer_waiting -= 1


def _build_sentence(words: List[WordResult]) -> str:
    """Join modern Tamil characters into a sentence, line-break between lines."""
    if not words:
        return ""
    lines: dict[int, list[str]] = {}
    for w in words:
        lines.setdefault(w.line, []).append(w.modern_tamil)
    return "  ".join(
        "".join(lines[ln]) for ln in sorted(lines)
    )


# ─────────────────────────────────────────────
#  ROUTES
# ─────────────────────────────────────────────
@app.get("/health")
async def health():
    """Liveness / readiness check."""
    loaded = classifier.is_model_loaded()
    try:
        num_classes = classifier.get_num_classes() if loaded else 28
    except Exception:
        num_classes = 28
    try:
        with auth._db() as conn:
            conn.execute("SELECT 1")
        db_ok = True
    except Exception:
        db_ok = False
    return {
        "status":       "ok" if db_ok else "degraded",
        "model_loaded": loaded,
        "models_ready": _models_ready.is_set(),
        "classes":      num_classes,
        "database":     db_ok,
        "translation":  is_gemini_enabled(),
    }


@app.post("/detect-lines", dependencies=[Depends(current_user)])
async def detect_lines(file: UploadFile = File(...), user: Dict = Depends(current_user)):
    """
    The lines of the inscription, top to bottom, for the visitor to choose from.
    Each line is its course y = a + b·x, its extent x0…x1, how far its letters
    reach above and below the course (up, down) and its outline (pts).
    """
    usage.check(user, "read")
    image = _decode_image(await read_photo(file))
    img_h, img_w = image.shape[:2]
    try:
        lines = await run_model(line_finder.find_lines, segmentation._YOLO_MODEL, image)
    except HTTPException:
        raise
    except Exception:
        log.exception("Line detection failed")
        raise HTTPException(status_code=500, detail="The lines of this photo could not be found. "
                                                    "Try again, or choose the area yourself.")
    return {
        "width": img_w,
        "height": img_h,
        "lines": [{"id": i + 1, **{k: (round(v, 3) if isinstance(v, float) else v) for k, v in L.items() if k != "pts"},
                   "pts": [[round(x, 1), round(y, 1)] for x, y in L["pts"]]}
                  for i, L in enumerate(lines)],
    }


def _segment_selection(image: np.ndarray, selection: Dict, mode: str, merge_gap: int) -> List[Dict]:
    """
    Reads only what the visitor chose: whole lines (as given by /detect-lines)
    and rectangles they drew. Everything is read line by line, top to bottom;
    each line in two halves (see segmentation.segment_lines).
    """
    img_h, img_w = image.shape[:2]
    items = []
    for raw in (selection.get("lines") or [])[:60]:
        L = line_finder.clean_line(raw, img_w, img_h)
        if L:
            items.append((L["a"] + L["b"] * (L["x0"] + L["x1"]) / 2, "line", L))
    for raw in (selection.get("regions") or [])[:20]:
        try:
            x, y, w, h = (int(round(float(raw[k]))) for k in ("x", "y", "w", "h"))
        except (KeyError, TypeError, ValueError):
            continue
        x, y = max(0, x), max(0, y)
        w, h = min(img_w - x, w), min(img_h - y, h)
        if w >= 8 and h >= 8:
            items.append((y + h / 2, "region", (x, y, w, h)))
    items.sort(key=lambda it: it[0])

    out: List[Dict] = []
    next_line = 1
    for _, kind, what in items:
        if kind == "line":
            found = segment_lines(image, [what], mode=mode, merge_gap_x=merge_gap, first_line=next_line)
            next_line += 1
        else:
            x, y, w, h = what
            found = segment_words(image[y:y + h, x:x + w], mode=mode, merge_gap_x=merge_gap)
            for r in found:
                r["x"] += x
                r["y"] += y
                r["line"] = next_line + r.get("line", 1) - 1
                r.pop("crop", None)
            next_line = max([next_line] + [r["line"] + 1 for r in found])
        out.extend(found)
    for i, r in enumerate(out):
        r["id"] = i + 1
    return out


@app.post("/translate", response_model=TranslateResponse, dependencies=[Depends(current_user)])
async def translate(
    file: UploadFile = File(...),
    mode: str = Form("smart"),
    merge_gap: int = Form(4),
    custom_boxes_json: str = Form(None),
    is_region_crop: str = Form("false"),
    selection_json: str = Form(None),
    user: Dict = Depends(current_user),
):
    """
    Full pipeline: segment inscription → classify each region.

    Accepts any image format supported by OpenCV (JPEG, PNG, BMP, TIFF, WEBP).
    selection_json, if given, limits the reading to the visitor's choice:
    {"lines": [lines from /detect-lines], "regions": [{x, y, w, h}]}.
    """
    selection = None
    if selection_json:
        try:
            selection = json.loads(selection_json)
            if not isinstance(selection, dict) or not (selection.get("lines") or selection.get("regions")):
                selection = None
        except ValueError:
            raise HTTPException(status_code=400, detail="The selection could not be read.")
    is_region_active = str(is_region_crop).lower().strip() in ("true", "1", "yes")
    custom_boxes = None
    if custom_boxes_json:
        try:
            custom_boxes = json.loads(custom_boxes_json)
            if not isinstance(custom_boxes, list):
                raise ValueError
        except ValueError:
            raise HTTPException(status_code=400, detail="The boxes could not be read.")

    usage.check(user, "read")
    raw = await read_photo(file)
    fname = getattr(file, "filename", None)
    started = time.perf_counter()
    try:
        result = await run_model(_translate_pipeline, raw, fname, mode, merge_gap, custom_boxes, is_region_active, selection)
    except HTTPException:
        raise  # busy, or a photo that can't be read: not the models failing
    except Exception:
        activity.reading_done(time.perf_counter() - started, ok=False)
        raise
    activity.reading_done(time.perf_counter() - started, ok=True)
    usage.add(user, "read")
    return result


def _translate_pipeline(raw: bytes, fname: Optional[str], mode: str, merge_gap: int,
                        custom_boxes: Optional[List[Dict]], is_region_active: bool,
                        selection: Optional[Dict], progress=None) -> "TranslateResponse":
    """The reading itself. Runs in a worker thread, one reading at a time (see run_model).
    progress, if given, is told each step as it begins ("finding", then "reading"): a
    reading job (jobs.py) shows it to the reader, and stops the reading there if asked."""
    if progress:
        progress("finding")
    # ── 1. Decode image ─────────────────────────────────────────────────
    img_hash = compute_image_hash(raw)
    image = _decode_image(raw)
    img_h, img_w = image.shape[:2]

    # ── 2. Segment ──────────────────────────────────────────────────────
    try:
        saved_boxes = get_user_boxes_for_image(img_hash, fname)

        if custom_boxes is not None:
            raw_regions = []
            for i, box in enumerate(custom_boxes):
                x, y, w, h = int(box["x"]), int(box["y"]), int(box["w"]), int(box["h"])
                crop = image[y:min(img_h, y+h), x:min(img_w, x+w)]
                if crop.size > 0:
                    raw_regions.append({
                        "x": x, "y": y, "w": w, "h": h, 
                        "line": box.get("line", 1), 
                        "id": i + 1, 
                        "crop": crop,
                        "saved_tamil": box.get("modern_tamil")
                    })
            regions = raw_regions
        else:
            # Fresh AI model segmentation is ALWAYS executed as base: the whole
            # image, or only the lines and regions the visitor chose
            if selection:
                model_regions = _segment_selection(image, selection, mode, merge_gap)
                if not model_regions:
                    raise HTTPException(status_code=422, detail="No characters were found in the chosen lines or regions.")
            else:
                model_regions = segment_words(image, mode, merge_gap)
            # Universal Glyph Segmentation Memory (UGSM) Auto-Merge/Split
            model_regions = apply_ugsm_auto_segmentation(model_regions, image)
            
            # Character-level delta overlay: If user saved custom boxes for this full image, overlay ONLY matching user character edits
            if saved_boxes and not is_region_active and not selection:
                log.info("Merging %d saved character boxes onto the fresh segmentation", len(saved_boxes))
                merged_list = []
                for fr in model_regions:
                    fx, fy, fw, fh = fr["x"], fr["y"], fr["w"], fr["h"]
                    # Check if user edited this character box
                    best_match = None
                    best_iou = 0.0
                    for sb in saved_boxes:
                        sx, sy, sw, sh = int(sb["x"]), int(sb["y"]), int(sb["w"]), int(sb["h"])
                        ix1, iy1 = max(fx, sx), max(fy, sy)
                        ix2, iy2 = min(fx + fw, sx + sw), min(fy + fh, sy + sh)
                        if ix1 < ix2 and iy1 < iy2:
                            inter = (ix2 - ix1) * (iy2 - iy1)
                            union = (fw * fh) + (sw * sh) - inter
                            iou = inter / max(1.0, union)
                            if iou > best_iou:
                                best_iou = iou
                                best_match = sb
                                
                    if best_match and best_iou > 0.35:
                        sx, sy, sw, sh = int(best_match["x"]), int(best_match["y"]), int(best_match["w"]), int(best_match["h"])
                        raw_c = str(best_match.get("modern_tamil", "")).strip()
                        clean_c = raw_c.split(',')[0].strip() if ',' in raw_c else raw_c
                        crop = image[sy:min(img_h, sy+sh), sx:min(img_w, sx+sw)]
                        if crop.size > 0:
                            merged_list.append({
                                "id": fr["id"], "x": sx, "y": sy, "w": sw, "h": sh,
                                "line": best_match.get("line", fr.get("line", 1)),
                                "saved_tamil": clean_c if clean_c and clean_c != "?" else None,
                                "crop": crop
                            })
                    else:
                        crop = image[fy:min(img_h, fy+fh), fx:min(img_w, fx+fw)]
                        if crop.size > 0:
                            fr["crop"] = crop
                            merged_list.append(fr)
                            
                regions = merged_list
            else:
                regions = []
                for fr in model_regions:
                    fx, fy, fw, fh = fr["x"], fr["y"], fr["w"], fr["h"]
                    crop = image[fy:min(img_h, fy+fh), fx:min(img_w, fx+fw)]
                    if crop.size > 0:
                        fr["crop"] = crop
                        regions.append(fr)
                        
            regions.sort(key=lambda r: (r.get("line", 1), r["x"]))
            for i, r in enumerate(regions):
                r["_id"] = i + 1
    except HTTPException:
        raise
    except Exception:
        log.exception("Segmentation failed")
        raise HTTPException(status_code=500, detail="The letters in this photo could not be separated. "
                                                    "Try again, or choose a smaller area.")

    if len(regions) == 0:
        h, w = image.shape[:2]
        regions = [{"id": 1, "x": 0, "y": 0, "w": w, "h": h, "line": 1, "crop": image}]

    if len(regions) < 1:
        raise HTTPException(
            status_code=400,
            detail="No word regions detected in the image. "
                   "Try a higher-contrast image or adjust segmentation parameters."
        )

    # ── 3. Classify all crops in one batch ──────────────────────────────
    if progress:
        progress("reading")
    try:
        crops   = [r["crop"] for r in regions]
        results = classifier.classify_batch(crops)
        
        # Inject memory overrides using Cosine Similarity (Few-Shot KNN)
        for i, r in enumerate(regions):
            features = results[i].get("features", [])
            _last_features[r["id"]] = features
            
            best_mem_char = None
            best_sim = 0.0
            matching_chars = []
            
            if features:
                # Scan from newest to oldest to prioritize recent user corrections
                for mem in reversed(correction_memory):
                    sim = cosine_similarity(features, mem["vector"])
                    if sim >= 0.86:
                        c_val = mem["modern_tamil"]
                        if c_val == "__IGNORE__":
                            results[i]["is_ignored"] = True
                            break
                        if c_val not in matching_chars:
                            matching_chars.append(c_val)
                        if sim > best_sim:
                            best_sim = sim
                            best_mem_char = c_val
            
            # If box loaded from user_boxes.json layout, preserve saved character choice
            if r.get("saved_tamil"):
                results[i]["memorized_options"] = [r["saved_tamil"]]
                results[i]["ai_original_tamil"] = results[i]["modern_tamil"]
                results[i]["modern_tamil"] = r["saved_tamil"]
                results[i]["is_memorized"] = True
            # If the structure matches past vector corrections, apply the best memorized character
            elif best_mem_char and not results[i].get("is_ignored"):
                results[i]["memorized_options"] = matching_chars
                results[i]["ai_original_tamil"] = results[i]["modern_tamil"] # Save the AI's original guess
                results[i]["modern_tamil"] = best_mem_char # Default to best memorized match
        # Filter out user-ignored memory boxes and extreme noise (confidence >= 0.02)
        valid_indices = [
            i for i in range(len(regions))
            if not results[i].get("is_ignored") and (results[i].get("is_memorized") or results[i]["confidence"] >= 0.02)
        ]
        if valid_indices:
            regions = [regions[i] for i in valid_indices]
            results = [results[i] for i in valid_indices]
    except Exception:
        log.exception("Classification failed")
        raise HTTPException(status_code=500, detail="The letters could not be read this time. Please try again.")

    # ── 3.5. NLP Contextual Disambiguation ───────────────────────────────
    # Group results by line
    lines = {}
    for i, r in enumerate(regions):
        l = r["line"]
        if l not in lines:
            lines[l] = []
        lines[l].append(i)

    # Sanitize initial modern_tamil results while preserving full raw_chars for UI popover alternatives
    for r in results:
        if "modern_tamil" in r:
            raw_c = str(r.get("raw_chars", r["modern_tamil"]))
            r["raw_chars"] = raw_c
            if "," in raw_c and not r.get("is_memorized"):
                r["modern_tamil"] = raw_c.split(",")[0].strip()

    # Dotted <-> Base Consonant Mappings for Contextual Phonetic Expansion
    PULLI_MAP = {'க': 'க்', 'ங': 'ங்', 'ச': 'ச்', 'ஞ': 'ஞ்', 'ட': 'ட்', 'ண': 'ண்', 'த': 'த்', 'ந': 'ந்', 'ப': 'ப்', 'ம': 'ம்', 'ய': 'ய்', 'ர': 'ர்', 'ல': 'ல்', 'வ': 'வ்', 'ழ': 'ழ்', 'ள': 'ள்', 'ற': 'ற்', 'ன': 'ன்'}
    UNPULLI_MAP = {v: k for k, v in PULLI_MAP.items()}

    # Run Beam Search for each line
    all_alt_paths = []
    for l, indices in lines.items():
        sequence_options = []
        for i in indices:
            top3 = results[i].get("top3", [])
            raw_cls = results[i].get("raw_chars", results[i]["modern_tamil"])
            top1_variations = [c.strip() for c in raw_cls.replace(' ', '').split(',') if c.strip()]
            
            if results[i].get("is_memorized"):
                mem_chars = results[i].get("memorized_options", [results[i]["modern_tamil"]])
                ui_chars = list(dict.fromkeys(mem_chars + top1_variations))
                nlp_candidates = [(c, 0.95) for c in mem_chars]
            else:
                ui_chars = top1_variations
                nlp_candidates = []
                for t in top3:
                    conf = float(t.get("confidence", 0.5))
                    t_chars = [c.strip() for c in str(t.get("raw_options", t.get("modern_tamil", ""))).split(',') if c.strip()]
                    for c in t_chars:
                        if c not in [p[0] for p in nlp_candidates]:
                            nlp_candidates.append((c, conf))

            # Expand with base <-> pulli counterparts
            expanded_tuples = []
            seen_c = set()
            for c, conf in nlp_candidates:
                if c not in seen_c:
                    seen_c.add(c)
                    expanded_tuples.append((c, conf))
                if c in UNPULLI_MAP and UNPULLI_MAP[c] not in seen_c:
                    seen_c.add(UNPULLI_MAP[c])
                    expanded_tuples.append((UNPULLI_MAP[c], conf))
                if c in PULLI_MAP and PULLI_MAP[c] not in seen_c:
                    seen_c.add(PULLI_MAP[c])
                    expanded_tuples.append((PULLI_MAP[c], conf))

            sequence_options.append(expanded_tuples)
            results[i]["ambiguous_options"] = list(dict.fromkeys(ui_chars + [t[0] for t in expanded_tuples]))
            
        # Beam search decoding for top 10 mathematical sentence combinations
        top_k_paths = nlp_engine.beam_search_decode(sequence_options, top_k=10)
        
        best_path = top_k_paths[0] if top_k_paths else []
        for seq_idx, i in enumerate(indices):
            # Only allow NLP Beam Search to override modern_tamil if classifier confidence is low (< 50%)
            # and the box is NOT user-memorized or high-confidence (preserves true predictions like 'ன்' 90%)
            if results[i].get("confidence", 0.0) < 0.50 and not results[i].get("is_memorized"):
                if best_path and seq_idx < len(best_path):
                    results[i]["modern_tamil"] = best_path[seq_idx]
            else:
                raw_c = str(results[i]["modern_tamil"])
                results[i]["modern_tamil"] = raw_c.split(',')[0].strip()
                
        # Store clean alternative paths (filter out duplicate paths)
        for alt_path in top_k_paths[1:]:
            all_alt_paths.append((indices, alt_path))

    # ── 4. Build response ────────────────────────────────────────────────
    # Guarantee zero raw commas bleed into modern_tamil results for ALL boxes
    for r in results:
        raw_val = str(r.get("modern_tamil", "")).strip()
        if "," in raw_val:
            r["modern_tamil"] = raw_val.split(",")[0].strip()

    words: List[WordResult] = []
    for region, cls_result in zip(regions, results):
        tamil_char   = cls_result["modern_tamil"]
        is_unknown   = (tamil_char == _UNKNOWN_CLASS)
        display_char = "?" if is_unknown else tamil_char
        raw_top3     = cls_result.get("top3", [])
        top3_items   = [
            Top3Item(
                modern_tamil = ("?" if t["modern_tamil"] == _UNKNOWN_CLASS else t["modern_tamil"]),
                confidence   = t["confidence"],
            )
            for t in raw_top3
        ]
        words.append(WordResult(
            id           = region["id"],
            x            = region["x"],
            y            = region["y"],
            w            = region["w"],
            h            = region["h"],
            class_id     = cls_result["class_id"],
            modern_tamil = display_char,
            confidence   = cls_result["confidence"],
            line         = region["line"],
            is_unknown   = is_unknown,
            ambiguous_options = cls_result.get("ambiguous_options", []),
            is_memorized = cls_result.get("is_memorized", False)
        ))

    raw_sentence   = _build_sentence(words)
    sentence       = raw_sentence
    roman_sentence = _to_roman(sentence)
    line_count     = max((w.line for w in words), default=0)
    ai_refined_sentence = None
    ai_meaning          = None

    # Build alternative sentences (guaranteed zero raw commas)
    alternative_sentences = []
    alternative_roman_sentences = []
    for indices, alt_path in all_alt_paths:
        alt_words = []
        for w in words:
            clean_word = WordResult(**w.dict())
            if "," in clean_word.modern_tamil:
                clean_word.modern_tamil = clean_word.modern_tamil.split(",")[0].strip()
            alt_words.append(clean_word)
            
        for seq_idx, i in enumerate(indices):
            if seq_idx < len(alt_path):
                raw_c = str(alt_path[seq_idx]).strip()
                clean_c = raw_c.split(",")[0].strip() if "," in raw_c else raw_c
                alt_words[i].modern_tamil = clean_c
                
        alt_sentence = _build_sentence(alt_words)
        if "," in alt_sentence:
            alt_sentence = alt_sentence.replace(",", "").strip()
            
        if alt_sentence != sentence and alt_sentence not in alternative_sentences:
            alternative_sentences.append(alt_sentence)
            alternative_roman_sentences.append(_to_roman(alt_sentence))
            
    # Fast Initial Output: Leave AI Refinement for on-demand button click
    ai_refined_sentence = None
    ai_meaning = None
    ai_breakdown = None
            
    return TranslateResponse(
        words          = words,
        full_sentence  = sentence,
        roman_sentence = roman_sentence,
        raw_sentence   = raw_sentence,
        ai_refined_sentence = ai_refined_sentence,
        ai_meaning     = ai_meaning,
        ai_word_breakdown = ai_breakdown,
        alternative_sentences = alternative_sentences,
        alternative_roman_sentences = alternative_roman_sentences,
        word_count     = len(words),
        line_count     = line_count,
        image_width    = img_w,
        image_height   = img_h,
        img_hash       = img_hash,
    )


class RefineRequest(BaseModel):
    raw_characters: List[str] = Field(max_length=4000)
    alternative_sentences: Optional[List[str]] = Field(default=[], max_length=50)
    line_groups: Optional[List[Dict]] = Field(default=[], max_length=400)


class RefineResponse(BaseModel):
    ai_refined_sentence: str
    modern_tamil_sentence: Optional[str] = ""
    tamil_meaning: Optional[str] = ""  # what it says, in everyday Tamil: whole sentences
    plain_english: Optional[str] = ""  # the same meaning in plain English, beside it
    english_translation: Optional[str] = ""
    ai_meaning: Optional[str] = None
    english_meaning: Optional[str] = None
    ai_word_breakdown: Optional[List[Dict]] = None
    line_breakdown: Optional[List[Dict]] = []
    alternative_sentences: List[str] = []
    roman_sentence: str = ""


@app.post("/refine-ai", response_model=RefineResponse)
async def refine_ai_endpoint(req: RefineRequest, user: Dict = Depends(current_user)):
    """
    Word division and translation of the letters read, by the language model.
    The same letters again get the answer already made (no limit used, no wait);
    otherwise the account's daily limit applies (usage.py).
    """
    return RefineResponse(**await refine_letters(req.raw_characters, req.alternative_sentences or [],
                                                 req.line_groups or [], user))


async def refine_letters(raw_characters: List[str], alternative_sentences: List[str],
                         line_groups: List[Dict], user: Dict) -> Dict:
    """The translation of the letters read (/refine-ai, and a reading job's last step)."""
    key = usage.cache_key({"raw": raw_characters, "alts": alternative_sentences or [],
                           "lines": line_groups or []})
    cached = await asyncio.to_thread(usage.cache_get, key)
    if cached is not None:
        return RefineResponse(**cached).model_dump()
    usage.check(user, "ai")
    if not is_gemini_enabled():
        raise HTTPException(status_code=503, detail="Translation is not available on this server right now. "
                                                    "The letters were read.")
    res = await asyncio.to_thread(gemini_epigraphic_refine, raw_characters, alternative_sentences, line_groups)
    if not res or "full_sentence" not in res:
        raise HTTPException(status_code=503, headers={"Retry-After": "60"},
                            detail="Translation is busy right now. The letters were read; try the translation again in a minute.")
        
    refined_sentence = res["full_sentence"]
    modern_sentence = res.get("modern_tamil_sentence", refined_sentence)
    tamil_meaning = res.get("tamil_meaning", "") or ""
    plain_english = res.get("plain_english", "") or ""
    eng_trans = res.get("english_translation", "")
    # the note on the inscription, in Tamil and in English
    meaning = res.get("context_tamil") or res.get("meaning", "")
    eng_meaning = res.get("context_english") or res.get("english_meaning", "")
    breakdown = res.get("word_breakdown", [])
    line_breakdown = res.get("line_breakdown", [])
    alts = res.get("alternative_readings", [])[:10]
    roman = _to_roman(refined_sentence)
    
    answer = RefineResponse(
        ai_refined_sentence=refined_sentence,
        modern_tamil_sentence=modern_sentence,
        tamil_meaning=tamil_meaning,
        plain_english=plain_english,
        english_translation=eng_trans,
        ai_meaning=meaning,
        english_meaning=eng_meaning,
        ai_word_breakdown=breakdown,
        line_breakdown=line_breakdown,
        alternative_sentences=alts,
        roman_sentence=roman
    )
    usage.add(user, "ai")
    await asyncio.to_thread(usage.cache_put, key, answer.model_dump())
    return answer.model_dump()


# ── Readings that carry on without the page (jobs.py) ──
async def _job_read(raw: bytes, fname: Optional[str], selection: Optional[Dict], progress) -> Dict:
    result = await run_model(_translate_pipeline, raw, fname, "smart", 4, None, False, selection, progress)
    return result.model_dump()


jobs.configure(read=_job_read, translate=refine_letters, read_photo=read_photo)
app.include_router(jobs.build_router(current_user))


class RememberRequest(BaseModel):
    word_id: int
    modern_tamil: str

@app.post("/api/remember", dependencies=[Depends(require_admin)])
def remember_correction(req: RememberRequest):
    if req.word_id in _last_features:
        new_vec = _last_features[req.word_id]
        global correction_memory
        # Remove any existing close vector matches (>0.88 similarity) so the new correction replaces old choices
        correction_memory = [
            mem for mem in correction_memory
            if cosine_similarity(new_vec, mem["vector"]) <= 0.88
        ]
        correction_memory.append({
            "vector": new_vec,
            "modern_tamil": req.modern_tamil
        })
        save_memory()
        return {"status": "ok"}
    return {"status": "not_found"}


@app.post("/api/classify-crop", dependencies=[Depends(require_admin)])
async def classify_crop(
    file: UploadFile = File(...),
    x: int = Form(...),
    y: int = Form(...),
    w: int = Form(...),
    h: int = Form(...),
    filename: Optional[str] = Form(None)
):
    """
    Classifies a manually drawn bounding box crop and saves it to user_boxes.json.
    """
    image = _decode_image(await read_photo(file))

    ih, iw = image.shape[:2]
    x1 = max(0, x)
    y1 = max(0, y)
    x2 = min(iw, x + w)
    y2 = min(ih, y + h)

    if x2 <= x1 or y2 <= y1:
        crop = image
    else:
        crop = image[y1:y2, x1:x2]

    results = await run_model(classifier.classify_batch, [crop])
    res = results[0]

    # Automatically save newly drawn box shape & feature vector into memory!
    features = res.get("features", [])
    if features:
        global correction_memory
        correction_memory.append({
            "vector": features,
            "modern_tamil": res["modern_tamil"]
        })
        save_memory()

    return {
        "modern_tamil": res["modern_tamil"],
        "confidence": float(res["confidence"]),
        "top3": res.get("top3", [])
    }


class SaveSegmentationRequest(BaseModel):
    filename: str
    boxes: List[Dict]
    img_hash: Optional[str] = None

@app.post("/api/save-final-segmentation", dependencies=[Depends(require_admin)])
async def save_final_segmentation(req: SaveSegmentationRequest):
    """
    Saves the final user-edited segmentation layout for an image filename to user_boxes.json.
    """
    global user_boxes_db
    raw_fn = req.filename or "custom_image.jpg"
    fname = urllib.parse.unquote(os.path.basename(raw_fn)).strip()
    
    clean_boxes = []
    for b in req.boxes:
        clean_boxes.append({
            "x": int(b.get("x", 0)),
            "y": int(b.get("y", 0)),
            "w": int(b.get("w", 10)),
            "h": int(b.get("h", 10)),
            "modern_tamil": str(b.get("modern_tamil", ""))
        })
        
    # Remove any existing normalized duplicates before updating
    target_norm = normalize_fname(fname)
    for k in list(user_boxes_db.keys()):
        if normalize_fname(k) == target_norm:
            del user_boxes_db[k]

    user_boxes_db[fname] = clean_boxes
    if req.img_hash:
        user_boxes_db[req.img_hash] = clean_boxes
        log.info("Indexed %d custom boxes under content hash %s", len(clean_boxes), req.img_hash[:8])

    save_user_boxes()

    # Automatically extract and save feature vectors into global vector memory for cross-image learning
    global correction_memory
    saved_vec_count = 0
    for b in req.boxes:
        c_val = str(b.get("modern_tamil", "")).strip()
        if c_val and c_val != "?":
            box_id = b.get("id")
            if box_id and box_id in _last_features:
                vec = _last_features[box_id]
                correction_memory = [
                    mem for mem in correction_memory
                    if cosine_similarity(vec, mem["vector"]) <= 0.88
                ]
                correction_memory.append({
                    "vector": vec,
                    "modern_tamil": c_val
                })
                saved_vec_count += 1
    save_memory()

    log.info("Saved %d custom boxes and %d character vectors", len(clean_boxes), saved_vec_count)
    return {"status": "ok", "saved_count": len(clean_boxes), "filename": fname, "saved_vectors": saved_vec_count}


class ForgetRequest(BaseModel):
    word_id: int

@app.post("/api/forget-memory", dependencies=[Depends(require_admin)])
def forget_memory(req: ForgetRequest):
    if req.word_id in _last_features:
        target_vec = _last_features[req.word_id]
        global correction_memory
        initial_len = len(correction_memory)
        correction_memory = [
            mem for mem in correction_memory
            if cosine_similarity(target_vec, mem["vector"]) <= 0.85
        ]
        save_memory()
        return {"status": "ok", "removed": initial_len - len(correction_memory)}
    return {"status": "not_found"}


@app.get("/api/memory-summary", dependencies=[Depends(require_admin)])
def get_memory_summary():
    """
    Returns full summary of saved character vector memories and layout memories for Memory Studio.
    """
    vec_summary = []
    for idx, mem in enumerate(correction_memory):
        vec_summary.append({
            "index": idx,
            "modern_tamil": mem.get("modern_tamil", "?"),
            "vector_len": len(mem.get("vector", []))
        })
        
    return {
        "vector_memory_count": len(correction_memory),
        "vector_memories": vec_summary,
        "layout_memory_count": len(user_boxes_db),
        "layout_memories": user_boxes_db
    }

@app.delete("/api/delete-vector-memory/{index}", dependencies=[Depends(require_admin)])
def delete_vector_memory(index: int):
    global correction_memory
    if 0 <= index < len(correction_memory):
        removed = correction_memory.pop(index)
        save_memory()
        return {"status": "ok", "removed": removed.get("modern_tamil")}
    raise HTTPException(status_code=400, detail="Invalid index")

class DeleteLayoutRequest(BaseModel):
    filename: str

@app.post("/api/delete-layout-memory", dependencies=[Depends(require_admin)])
def delete_layout_memory(req: DeleteLayoutRequest):
    global user_boxes_db
    fname = os.path.basename(req.filename)
    if fname in user_boxes_db:
        del user_boxes_db[fname]
        save_user_boxes()
        return {"status": "ok", "deleted": fname}
    # Check fallback key
    for k in list(user_boxes_db.keys()):
        if os.path.basename(k) == fname or fname in k:
            del user_boxes_db[k]
            save_user_boxes()
            return {"status": "ok", "deleted": k}
    return {"status": "not_found"}

@app.post("/api/clear-segmentation-memory", dependencies=[Depends(require_admin)])
@app.post("/api/clear-layout-memory", dependencies=[Depends(require_admin)])
def clear_layout_memory_all():
    global user_boxes_db
    count = len(user_boxes_db)
    user_boxes_db = {}
    save_user_boxes()
    return {"status": "ok", "message": f"Cleared {count} saved segmentation & layout memories"}

@app.post("/api/clear-vector-memory", dependencies=[Depends(require_admin)])
def clear_vector_memory_all():
    global correction_memory
    count = len(correction_memory)
    correction_memory = []
    save_memory()
    return {"status": "ok", "message": f"Cleared {count} character vector memories"}

@app.post("/api/clear-all-memory", dependencies=[Depends(require_admin)])
def clear_all_memory():
    global correction_memory, user_boxes_db
    v_count = len(correction_memory)
    l_count = len(user_boxes_db)
    correction_memory = []
    user_boxes_db = {}
    save_memory()
    save_user_boxes()
    return {"status": "ok", "message": f"Cleared {v_count} vector memories and {l_count} layout memories"}


@app.post("/segment-only", response_model=SegmentResponse, dependencies=[Depends(require_admin)])
async def segment_only(
    file: UploadFile = File(...),
    merge_gap: int = Form(4)
):
    """
    Segmentation only — returns bounding boxes without classification.
    Useful for tuning segmentation parameters independently.
    """
    image = _decode_image(await read_photo(file))
    img_h, img_w = image.shape[:2]

    try:
        regions = await run_model(segment_words, image, merge_gap_x=merge_gap)
    except HTTPException:
        raise
    except Exception:
        log.exception("Segmentation failed")
        raise HTTPException(status_code=500, detail="The letters in this photo could not be separated.")

    if len(regions) == 0:
        h, w = image.shape[:2]
        regions = [{"id": 1, "x": 0, "y": 0, "w": w, "h": h, "line": 1, "crop": image}]

    if len(regions) < 1:
        raise HTTPException(
            status_code=400,
            detail="No word regions detected in the image."
        )

    boxes = [
        BoundingBox(
            id   = r["id"],
            x    = r["x"],
            y    = r["y"],
            w    = r["w"],
            h    = r["h"],
            line = r["line"],
        )
        for r in regions
    ]

    line_count = max((b.line for b in boxes), default=0)

    return SegmentResponse(
        boxes        = boxes,
        word_count   = len(boxes),
        line_count   = line_count,
        image_width  = img_w,
        image_height = img_h,
    )


# ─────────────────────────────────────────────
#  DATASET STUDIO ENDPOINTS
# ─────────────────────────────────────────────
import uuid
import base64
from pathlib import Path

# Resolve CLEANED DATA SET relative to this backend file
_DATASET_ROOT = Path(__file__).resolve().parent.parent / "CLEANED DATA SET"


class DatasetCropItem(BaseModel):
    corrected: str
    x:         int
    y:         int
    w:         int
    h:         int


@app.post("/api/dataset/add-crops", dependencies=[Depends(require_admin)])
async def dataset_add_crops(
    file:        UploadFile = File(...),
    corrections: str        = Form(...),   # JSON-encoded list of DatasetCropItem
):
    """
    Crop corrected characters from the uploaded image and save them
    into the CLEANED DATA SET training folders.
    """
    try:
        items = json.loads(corrections)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid corrections JSON.")

    image = _decode_image(await read_photo(file))
    img_h, img_w = image.shape[:2]

    _DATASET_ROOT.mkdir(parents=True, exist_ok=True)

    saved          = 0
    skipped        = 0
    classes_updated: list[str] = []

    for item in items:
        char = item.get("corrected", "").strip()
        if not char or len(char) > 12 or any(c in char for c in '/\\:*?"<>|') or char.startswith("."):
            skipped += 1
            continue

        x = float(item.get("x", 0))
        y = float(item.get("y", 0))
        w = float(item.get("w", 0))
        h = float(item.get("h", 0))
        orig_w = float(item.get("orig_w", 0))
        orig_h = float(item.get("orig_h", 0))

        if w <= 0 or h <= 0:
            skipped += 1
            continue

        # Scale coordinates if segmentation image resolution differed from uploaded image resolution
        if orig_w > 0 and orig_h > 0 and (abs(orig_w - img_w) > 2 or abs(orig_h - img_h) > 2):
            scale_x = img_w / orig_w
            scale_y = img_h / orig_h
            x = x * scale_x
            y = y * scale_y
            w = w * scale_x
            h = h * scale_y

        ix, iy, iw, ih = int(x), int(y), int(w), int(h)

        # 5% padding so the character isn't perfectly touching the crop edge
        px = max(0, int(iw * 0.05))
        py = max(0, int(ih * 0.05))
        y1 = max(0, iy - py);  y2 = min(img_h, iy + ih + py)
        x1 = max(0, ix - px);  x2 = min(img_w, ix + iw + px)

        crop = image[y1:y2, x1:x2]
        if crop.size == 0:
            skipped += 1
            continue

        # Find or create the matching class folder
        target_folder: Optional[Path] = None
        for folder in _DATASET_ROOT.iterdir():
            if not folder.is_dir():
                continue
            folder_chars = [c.strip() for c in folder.name.replace(" ", "").split(",")]
            if char in folder_chars:
                target_folder = folder
                break

        if target_folder is None:
            target_folder = _DATASET_ROOT / char
            target_folder.mkdir(parents=True, exist_ok=True)

        out_path = target_folder / f"correction_{uuid.uuid4().hex[:8]}.jpg"
        ok, buf  = cv2.imencode(".jpg", crop)
        if ok:
            out_path.write_bytes(buf.tobytes())
            saved += 1
            if char not in classes_updated:
                classes_updated.append(char)
        else:
            skipped += 1

    return {"saved": saved, "skipped": skipped, "classes_updated": classes_updated}


@app.get("/api/dataset/stats", dependencies=[Depends(require_admin)])
async def dataset_stats():
    """
    Return per-class image counts and up to 4 small preview thumbnails (base64).
    """
    if not _DATASET_ROOT.exists():
        return {"classes": []}

    result = []
    THUMB = 64   # thumbnail size px

    for folder in sorted(_DATASET_ROOT.iterdir()):
        if not folder.is_dir():
            continue

        images = sorted(
            list(folder.glob("*.jpg")) +
            list(folder.glob("*.png")) +
            list(folder.glob("*.jpeg"))
        )

        previews: list[str] = []
        for img_path in images[:4]:
            try:
                data = img_path.read_bytes()
                arr  = np.frombuffer(data, np.uint8)
                img  = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                if img is None:
                    continue
                h, w  = img.shape[:2]
                scale = THUMB / max(h, w)
                nh, nw = max(1, int(h * scale)), max(1, int(w * scale))
                thumb = cv2.resize(img, (nw, nh))
                _, tbuf = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, 70])
                previews.append(base64.b64encode(tbuf).decode())
            except Exception:
                pass

        result.append({
            "class_name": folder.name,
            "count":      len(images),
            "previews":   previews,
        })

    return {"classes": result}


@app.get("/api/dataset/class-images/{class_name}", dependencies=[Depends(require_admin)])
async def dataset_class_images(class_name: str):
    """
    Return ALL images in a class folder as base64 thumbnails with filenames.
    Used by the Dataset Studio detail modal to show every crop.
    """
    safe_class = Path(class_name).name
    folder = _DATASET_ROOT / safe_class

    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail=f"Class '{safe_class}' not found.")

    images = sorted(
        list(folder.glob("*.jpg")) +
        list(folder.glob("*.png")) +
        list(folder.glob("*.jpeg"))
    )

    THUMB = 96   # slightly larger thumbnail for the detail view
    result = []

    for idx, img_path in enumerate(images):
        try:
            data = img_path.read_bytes()
            arr  = np.frombuffer(data, np.uint8)
            img  = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if img is None:
                continue
            h, w  = img.shape[:2]
            scale = THUMB / max(h, w)
            nh, nw = max(1, int(h * scale)), max(1, int(w * scale))
            thumb = cv2.resize(img, (nw, nh))
            _, tbuf = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, 80])
            result.append({
                "index":    idx,
                "filename": img_path.name,
                "b64":      base64.b64encode(tbuf).decode(),
            })
        except Exception:
            pass

    return {"class_name": safe_class, "total": len(images), "images": result}


class DeleteCropRequest(BaseModel):
    class_name: str
    filename:   str


@app.delete("/api/dataset/crop", dependencies=[Depends(require_admin)])
async def dataset_delete_crop(req: DeleteCropRequest):
    """Delete a single crop image from the dataset folder."""
    safe_class = Path(req.class_name).name
    safe_file  = Path(req.filename).name
    target = _DATASET_ROOT / safe_class / safe_file
    if not target.exists():
        raise HTTPException(status_code=404, detail="File not found.")
    if not target.is_file():
        raise HTTPException(status_code=400, detail="Not a file.")
    target.unlink()
    return {"status": "deleted", "file": safe_file}


class DeleteByIndexRequest(BaseModel):
    class_name: str
    index:      int


@app.delete("/api/dataset/crop-by-index", dependencies=[Depends(require_admin)])
async def dataset_delete_crop_by_index(req: DeleteByIndexRequest):
    """Delete the Nth image (sorted alphabetically) in a class folder."""
    safe_class = Path(req.class_name).name
    folder = _DATASET_ROOT / safe_class
    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail="Class folder not found.")

    images = sorted(
        list(folder.glob("*.jpg")) +
        list(folder.glob("*.png")) +
        list(folder.glob("*.jpeg"))
    )

    if req.index < 0 or req.index >= len(images):
        raise HTTPException(status_code=404, detail=f"Index {req.index} out of range (folder has {len(images)} images).")

    target = images[req.index]
    target.unlink()
    return {"status": "deleted", "file": target.name}


# ─────────────────────────────────────────────
#  ENTRY POINT
# ─────────────────────────────────────────────
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
