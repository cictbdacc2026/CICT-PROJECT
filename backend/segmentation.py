"""
segmentation.py -- Universal Character-level Region Extraction.

Works on ALL inscription types:
  - Colour stone slab photos (orange/tan stone, carved grooves)
  - Black-and-white scanned inscription documents
  - Clean printed document images
  - Dark background images
  - Phone-camera photos of documents

Pipeline:
  1  Resize to max 1800px (preserve aspect ratio)
  2  Convert to grayscale
  3  Detect image type from statistical features
  4  Run ALL applicable preprocessing strategies, pick the best
  5  Dilate (connect strokes within characters only)
  6  Find + filter contours by size / aspect ratio
  7  Remove overlapping boxes (IoU)
  8  Cluster into lines, sort by line then x
  9  Map back to original resolution
"""

from __future__ import annotations

import os
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
import torch

try:
    from ultralytics import YOLO
except ImportError:
    YOLO = None

import line_finder

import logging
log = logging.getLogger("epigraphy.segmentation")

# Heavy trained YOLO model (models/best.pt) enabled by default for maximum local accuracy
_ENABLE_HEAVY_YOLO = os.environ.get("ENABLE_YOLO", "true").lower() in ("true", "1", "yes")

_YOLO_MODEL = None
_YOLO_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "models", "best.pt")
if not os.path.exists(_YOLO_PATH):
    _YOLO_PATH = os.path.join(os.path.dirname(__file__), "best.pt")

if _ENABLE_HEAVY_YOLO and YOLO and os.path.exists(_YOLO_PATH):
    try:
        _YOLO_MODEL = YOLO(_YOLO_PATH)
        log.debug(f"[SEG] Loaded YOLO model from {_YOLO_PATH}")
    except Exception as e:
        log.debug(f"[WARN] Failed to load YOLO model: {e}")
else:
    log.debug("[INFO] Lightweight OpenCV Contour Mode active (optimized for free-tier 512MB RAM servers).")

# ---------------------------------------------
#  Optional debug image saving
# ---------------------------------------------
_DEBUG_DIR: Optional[str] = os.environ.get("SEG_DEBUG_DIR", "")


def _save_debug(filename: str, img: np.ndarray) -> None:
    if not _DEBUG_DIR:
        return
    os.makedirs(_DEBUG_DIR, exist_ok=True)
    cv2.imwrite(os.path.join(_DEBUG_DIR, filename), img)


# ---------------------------------------------
#  Resize helper
# ---------------------------------------------
def _resize_to_max(img: np.ndarray, max_width: int) -> np.ndarray:
    h, w = img.shape[:2]
    if w <= max_width:
        return img.copy()
    scale = max_width / w
    return cv2.resize(img, (max_width, int(h * scale)), interpolation=cv2.INTER_AREA)


# ---------------------------------------------
#  Image type detection
# ---------------------------------------------
def _detect_image_type(gray: np.ndarray) -> str:
    """
    Classify image into: clean_document, dark_document, photo_of_doc, stone_colour, stone_bw
    """
    h, w = gray.shape
    bw = min(max(1, w // 20), max(0, w // 4 - 1))
    bh = min(max(1, h // 20), max(0, h // 4 - 1))

    border_px = np.concatenate([
        gray[:max(1, bh), :].ravel(),
        gray[-max(1, bh):, :].ravel(),
        gray[:, :max(1, bw)].ravel(),
        gray[:, -max(1, bw):].ravel(),
    ])

    bg_med = float(np.median(border_px)) if border_px.size > 0 else float(np.median(gray))
    interior = gray[bh:-bh, bw:-bw] if (h - 2 * bh > 2 and w - 2 * bw > 2) else gray

    if interior.size == 0 or interior.shape[0] < 3 or interior.shape[1] < 3:
        interior = gray

    int_mean    = float(interior.mean())
    int_std     = float(interior.std())
    lap_var     = float(cv2.Laplacian(interior, cv2.CV_64F).var())

    # Texture: absdiff between raw and blurred
    blurred_t   = cv2.GaussianBlur(interior, (5, 5), 0)
    texture_val = float(cv2.absdiff(interior, blurred_t).mean())

    log.debug(f"[SEG] type-detect: bg={bg_med:.1f} int_mean={int_mean:.1f} "
          f"int_std={int_std:.1f} lap={lap_var:.0f} tex={texture_val:.1f}")

    # --- Rules (ordered from most specific to least) ---

    # 1. Phone photo of clean document (dark vignette border, bright centre)
    if bg_med < 60 and int_mean > 150:
        return "photo_of_doc"

    # 2. Clean white-paper document (very bright bg, moderate std)
    if bg_med > 200 and int_std > 15:
        return "clean_document"

    # 3. Dark/inverted document
    if bg_med < 60 and int_mean < 100:
        return "dark_document"

    # 4. Black & white inscription scan / high-contrast document
    #    (mid-bright bg, low texture but high contrast between black strokes & white bg)
    if int_std > 60 and texture_val < 8 and bg_med > 100:
        return "bw_inscription"

    # 5. Colour stone slab (any other mid-gray/orange image with significant texture)
    return "stone_colour"


# ---------------------------------------------
#  Preprocessing strategies
# ---------------------------------------------

def _strategy_otsu(gray: np.ndarray) -> np.ndarray:
    """Simple Otsu – best for clean high-contrast images."""
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return binary


def _strategy_adaptive(gray: np.ndarray, block: int, C: int) -> np.ndarray:
    """Adaptive Gaussian threshold."""
    block = block | 1           # must be odd
    block = max(block, 11)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    return cv2.adaptiveThreshold(
        blurred, 255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        blockSize=block, C=C
    )


def _strategy_clahe_adaptive(gray: np.ndarray, clip: float, tile: int,
                              block: int, C: int) -> np.ndarray:
    """CLAHE normalisation -> adaptive threshold."""
    clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(tile, tile))
    enhanced = clahe.apply(gray)
    block = block | 1
    block = max(block, 11)
    return cv2.adaptiveThreshold(
        enhanced, 255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        blockSize=block, C=C
    )


def _strategy_blackhat(gray: np.ndarray, kernel_size: int) -> np.ndarray:
    """
    Black-hat morphology: extracts dark carved grooves from stone background.
    black_hat = morphological_close(img) - img
    Then Otsu on that.
    """
    kernel_size = kernel_size | 1
    kernel_size = max(kernel_size, 15)
    k = cv2.getStructuringElement(cv2.MORPH_RECT, (kernel_size, kernel_size))
    blackhat = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, k)
    # Boost contrast
    blackhat = cv2.normalize(blackhat, None, 0, 255, cv2.NORM_MINMAX)
    _, binary = cv2.threshold(blackhat, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return binary


def _strategy_canny_fill(gray: np.ndarray) -> np.ndarray:
    """Canny edges -> dilate -> fill contours -> threshold. Good for faint grooves."""
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 20, 60)
    k = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    dilated_edges = cv2.dilate(edges, k, iterations=1)
    return dilated_edges


def _apply_open(binary: np.ndarray, ksize: int = 2) -> np.ndarray:
    """Small morphological open to remove isolated single-pixel noise."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))
    return cv2.morphologyEx(binary, cv2.MORPH_OPEN, k, iterations=1)


def _score_binary(binary: np.ndarray, min_area: int, max_area: int,
                  min_w: int, min_h: int, max_w: int, max_h: int) -> int:
    """
    Score a binary mask by counting plausible character-sized contours.
    Higher = better binary for character segmentation.
    """
    cnts, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    count = 0
    for c in cnts:
        x, y, w, h = cv2.boundingRect(c)
        area = w * h
        if area < min_area or area > max_area:
            continue
        if w < min_w or h < min_h:
            continue
        if w > max_w or h > max_h:
            continue
        asp = w / h if h > 0 else 999
        if asp > 7.0 or asp < 0.14:
            continue
        count += 1
    return count


# ---------------------------------------------
#  Master preprocessing dispatcher
# ---------------------------------------------

def _best_binary(gray: np.ndarray, img_type: str, img_w: int, img_h: int) -> np.ndarray:
    """
    Run multiple preprocessing strategies. Score each by plausible character count.
    Return the binary that yields the most characters.
    Guaranteed to always return something (falls back to Otsu).
    """

    char_w_est = max(15, img_w // 30)
    char_h_est = max(15, img_h // 10)

    # Scoring parameters (loose -- just to rank strategies, strict filter happens later)
    score_params = dict(
        min_area = max(30,  char_w_est * char_h_est // 12),
        max_area = int(img_w * img_h * 0.08),
        min_w    = max(5,   char_w_est // 4),
        min_h    = max(5,   char_h_est // 4),
        max_w    = int(img_w * 0.35),
        max_h    = int(img_h * 0.55),
    )

    denoised_mild   = cv2.GaussianBlur(gray, (3, 3), 0)
    denoised_strong = cv2.bilateralFilter(gray, d=9, sigmaColor=75, sigmaSpace=75)

    k_open2 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2, 2))

    candidates: List[Tuple[str, np.ndarray]] = []

    if img_type == "clean_document":
        candidates.append(("otsu",         _apply_open(_strategy_otsu(gray), 2)))
        candidates.append(("adapt_31_8",   _apply_open(_strategy_adaptive(gray, 31, 8), 2)))
        candidates.append(("adapt_51_10",  _apply_open(_strategy_adaptive(gray, 51, 10), 2)))

    elif img_type == "photo_of_doc":
        candidates.append(("clahe_adapt",  _apply_open(_strategy_clahe_adaptive(gray, 3.0, 8, 31, 8), 2)))
        candidates.append(("otsu",         _apply_open(_strategy_otsu(gray), 2)))
        b1 = _strategy_adaptive(denoised_mild, 31, 10)
        b2 = _strategy_otsu(denoised_mild)
        candidates.append(("or_adapt_otsu", _apply_open(cv2.bitwise_or(b1, b2), 2)))

    elif img_type == "dark_document":
        inv = cv2.bitwise_not(gray)
        candidates.append(("inv_otsu",     _apply_open(_strategy_otsu(inv), 2)))
        candidates.append(("inv_adapt",    _apply_open(_strategy_adaptive(inv, 31, 8), 2)))

    elif img_type == "bw_inscription":
        # B&W scan: Otsu is usually perfect
        candidates.append(("otsu",         _apply_open(_strategy_otsu(gray), 2)))
        candidates.append(("adapt_lrg_4",  _apply_open(_strategy_adaptive(gray, char_w_est * 3, 4), 2)))
        candidates.append(("clahe4_adapt", _apply_open(_strategy_clahe_adaptive(gray, 4.0, 4, char_w_est * 3, 4), 2)))

    else:
        # stone_colour -- most complex case
        # Bilateral denoise first to preserve carved groove edges
        bil = denoised_strong

        # CLAHE variants (different tile sizes)
        for clip, tile, blk_mult, C in [
            (3.0, 16, 2.5, 5),
            (3.0, 16, 2.0, 4),
            (4.0,  8, 2.5, 6),
            (5.0,  4, 3.0, 8),
            (3.0, 16, 3.0, 7),
        ]:
            block = int(char_w_est * blk_mult) | 1
            b = _apply_open(_strategy_clahe_adaptive(bil, clip, tile, block, C), 2)
            candidates.append((f"clahe{clip}_{tile}_{C}", b))

        # Black-hat variants
        for bh_mult in [0.7, 1.0, 1.4]:
            bh_k = int(char_w_est * bh_mult)
            clahe_img = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(16, 16)).apply(bil)
            blackhat_b = _apply_open(_strategy_blackhat(clahe_img, bh_k), 2)
            candidates.append((f"blackhat_{bh_mult}", blackhat_b))

        # OR of CLAHE-adaptive + blackhat  (catches both faint and deep grooves)
        clahe_img2 = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(16, 16)).apply(bil)
        bh_base   = _strategy_blackhat(clahe_img2, int(char_w_est * 0.9))
        blk2      = int(char_w_est * 2.5) | 1
        adapt_base = _strategy_clahe_adaptive(bil, 3.0, 16, blk2, 5)
        combo      = cv2.bitwise_or(bh_base, adapt_base)
        candidates.append(("bh_or_adapt", _apply_open(combo, 2)))

        # Canny edges fallback
        candidates.append(("canny", _apply_open(_strategy_canny_fill(bil), 2)))

    # -- Score all candidates and pick the best ----------------------------
    best_name   = None
    best_binary = None
    best_score  = -1

    for name, binary in candidates:
        score = _score_binary(binary, **score_params)
        fg_pct = cv2.countNonZero(binary) / binary.size
        log.debug(f"[SEG]   strategy={name:<24} score={score:>4}  fg={fg_pct:.1%}")
        if score > best_score:
            best_score  = score
            best_binary = binary
            best_name   = name

    log.debug(f"[SEG] Best strategy: {best_name}  score={best_score}")

    if best_binary is None:
        # Ultimate fallback
        _, best_binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    _save_debug("03_best_binary.jpg", best_binary)
    return best_binary


# ---------------------------------------------
#  Overlap removal
# ---------------------------------------------

def _remove_overlaps(regions: List[Dict], overlap_thresh: float = 0.75) -> List[Dict]:
    """Remove duplicate boxes using true Intersection-over-Union (IoU), prioritizing character-sized boxes."""
    if not regions:
        return []
    
    # Sort regions by closeness to median character area so standard character boxes are evaluated first
    areas = [r["w"] * r["h"] for r in regions]
    median_area = float(np.median(areas)) if areas else 100.0
    sorted_r = sorted(regions, key=lambda r: abs((r["w"] * r["h"]) - median_area))
    
    keep: List[Dict] = []
    for r in sorted_r:
        rx1, ry1 = r["x"], r["y"]
        rx2, ry2 = rx1 + r["w"], ry1 + r["h"]
        area_r = r["w"] * r["h"]
        
        dominated = False
        for k in keep:
            kx1, ky1 = k["x"], k["y"]
            kx2, ky2 = kx1 + k["w"], ky1 + k["h"]
            area_k = k["w"] * k["h"]
            
            ix = max(0, min(rx2, kx2) - max(rx1, kx1))
            iy = max(0, min(ry2, ky2) - max(ry1, ky1))
            inter = ix * iy
            
            if inter > 0:
                union = area_r + area_k - inter
                iou = inter / union if union > 0 else 0.0
                if iou > overlap_thresh:
                    dominated = True
                    break
        if not dominated:
            keep.append(r)
    return keep


def _merge_nearby_boxes(regions: List[Dict], merge_x: int, merge_y: int,
                        max_w: int, max_h: int) -> List[Dict]:
    """
    Merge bounding boxes that are spatially close (within merge_x px horizontally
    and merge_y px vertically). This groups disconnected strokes of the same
    Tamil character into one bounding box.

    Uses an iterative union approach: expand each box by the merge margin,
    check for overlap with neighbouring expanded boxes, and union them.
    Repeats until no more merges happen.

    Boxes whose merged result exceeds max_w or max_h are NOT merged (they
    would span multiple characters).
    """
    if not regions:
        return regions

    # Work with x1,y1,x2,y2 form for speed
    boxes = [[r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]] for r in regions]

    changed = True
    while changed:
        changed = False
        n = len(boxes)
        merged = [False] * n
        new_boxes = []

        for i in range(n):
            if merged[i]:
                continue
            x1, y1, x2, y2 = boxes[i]
            # Expand by merge margin to check proximity
            ex1, ey1, ex2, ey2 = x1 - merge_x, y1 - merge_y, x2 + merge_x, y2 + merge_y

            for j in range(i + 1, n):
                if merged[j]:
                    continue
                jx1, jy1, jx2, jy2 = boxes[j]

                # Check if j's expanded box overlaps i's expanded box
                if jx1 - merge_x > ex2 or jx2 + merge_x < ex1:
                    continue
                if jy1 - merge_y > ey2 or jy2 + merge_y < ey1:
                    continue

                # Would the merged box be too large?
                mx1 = min(x1, jx1)
                my1 = min(y1, jy1)
                mx2 = max(x2, jx2)
                my2 = max(y2, jy2)
                if (mx2 - mx1) > max_w or (my2 - my1) > max_h:
                    continue

                # Merge j into i
                x1, y1, x2, y2 = mx1, my1, mx2, my2
                ex1 = x1 - merge_x
                ey1 = y1 - merge_y
                ex2 = x2 + merge_x
                ey2 = y2 + merge_y
                merged[j] = True
                changed = True

            new_boxes.append([x1, y1, x2, y2])

        boxes = new_boxes

    return [{"x": b[0], "y": b[1], "w": b[2] - b[0], "h": b[3] - b[1], "line": 0}
            for b in boxes]


# ---------------------------------------------
#  Adaptive contour filter parameters
# ---------------------------------------------

def _filter_params(img_w: int, img_h: int, img_type: str) -> dict:
    char_w_est = max(15, img_w // 30)
    char_h_est = max(15, img_h // 10)

    if img_type in ("clean_document", "photo_of_doc"):
        k_w, k_h = 1, 1   # Printed text doesn't need dilation; it merges close characters
        min_w  = max(5,  img_w // 80)
        min_h  = max(5,  img_h // 40)
        min_area = min_w * min_h
        max_w  = int(img_w * 0.15)
        max_h  = int(img_h * 0.20)
        border = max(4, int(min(img_w, img_h) * 0.005))
        line_gap = max(10, int(char_h_est * 0.4))

    elif img_type == "bw_inscription":
        k_w, k_h = 1, 1   # No dilation to prevent chaining adjacent characters
        min_w  = max(8,  img_w // 60)
        min_h  = max(8,  img_h // 30)
        min_area = min_w * min_h
        max_w  = int(img_w * 0.20)
        max_h  = int(img_h * 0.35)
        border = max(5, int(min(img_w, img_h) * 0.008))
        line_gap = max(10, int(char_h_est * 0.40))

    else:
        # stone_colour and fallbacks
        # NOTE: keep k_w/k_h SMALL -- large dilation merges adjacent characters!
        k_w = 2
        k_h = 2
        min_w  = max(18, img_w // 45)
        min_h  = max(20, img_h // 22)
        min_area = int(min_w * min_h * 0.8)
        max_w  = int(img_w * 0.30)
        max_h  = int(img_h * 0.50)
        border = max(4, int(min(img_w, img_h) * 0.003))
        line_gap = max(12, int(char_h_est * 0.42))

    return dict(
        k_w=k_w, k_h=k_h,
        min_w=min_w, min_h=min_h, min_area=min_area,
        max_w=max_w, max_h=max_h,
        border=border, line_gap=line_gap,
    )


def _is_stone_crack_or_blank(crop_gray: np.ndarray) -> bool:
    """
    Analyzes a candidate region crop to determine if it is a blank stone crop
    or a vertical stone crack / scratch with no real character strokes.
    """
    if crop_gray is None or crop_gray.size == 0:
        return True
        
    ch, cw = crop_gray.shape[:2]
    if ch < 8 or cw < 8:
        return True

    # 0. Check intensity standard deviation (only reject completely flat featureless crops)
    std_dev = float(np.std(crop_gray))
    if std_dev < 5.0:
        log.debug(f"[SEG] Rejecting blank stone crop with flat contrast: std_dev={std_dev:.2f}")
        return True

    # 1. Binarize using CLAHE + Adaptive
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4))
    enhanced = clahe.apply(crop_gray)
    blurred = cv2.GaussianBlur(enhanced, (3, 3), 0)
    
    thresh = cv2.adaptiveThreshold(
        blurred, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 11, 2
    )
    
    # Calculate stroke pixel density ratio
    stroke_pixels = cv2.countNonZero(thresh)
    stroke_density = stroke_pixels / (cw * ch)
    
    # If stroke density is extremely low (< 4.0% of crop area), it's empty stone / crack
    if stroke_density < 0.020:
        log.debug(f"[SEG] Rejecting box with low stroke density (crack/blank stone): density={stroke_density:.3f}")
        return True
        
    # 2. Check maximum horizontal contour width inside crop
    cnts, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    max_contour_w = max((cv2.boundingRect(c)[2] for c in cnts), default=0)
    
    # If the largest contour inside the box is skinnier than 35% of crop width, it's just a vertical crack line!
    if max_contour_w < int(cw * 0.15) and cw < int(ch * 0.75):
        log.debug(f"[SEG] Rejecting box with no horizontal character structure (vertical crack): max_w={max_contour_w}, crop_w={cw}")
        return True
        
    return False


def _recover_unsegmented_gaps(regions: List[Dict], gray: np.ndarray, char_w_est: int, char_h_est: int) -> List[Dict]:
    """
    Scans left margin, inter-box gaps, and right margin.
    If any gap is wider than 50% of median character width, performs multi-strategy
    contour extraction in that gap to recover any missing / unsegmented character!
    """
    if len(regions) < 1:
        return regions

    sorted_regs = sorted(regions, key=lambda r: r["x"])
    recovered = []
    
    img_h, img_w = gray.shape[:2]
    gaps_to_check = []
    
    # 1. Left margin gap (check if character like ம is in left margin)
    first_x = sorted_regs[0]["x"]
    if first_x > max(12, int(char_w_est * 0.25)):
        gaps_to_check.append((0, first_x, sorted_regs[0]["y"], sorted_regs[0]["h"]))
        
    # 2. Inter-box gaps
    for i in range(len(sorted_regs) - 1):
        r1 = sorted_regs[i]
        r2 = sorted_regs[i + 1]
        r1_right = r1["x"] + r1["w"]
        r2_left = r2["x"]
        gap_w = r2_left - r1_right
        if gap_w > max(12, int(char_w_est * 0.35)):
            avg_y = min(r1["y"], r2["y"])
            avg_h = max(r1["y"] + r1["h"], r2["y"] + r2["h"]) - avg_y
            gaps_to_check.append((r1_right, r2_left, avg_y, avg_h))
            
    # 3. Right margin gap (check if character like ர் or ல் is on right margin)
    last_right = sorted_regs[-1]["x"] + sorted_regs[-1]["w"]
    if (img_w - last_right) > max(8, int(char_w_est * 0.20)):
        gaps_to_check.append((last_right, img_w, sorted_regs[-1]["y"], sorted_regs[-1]["h"]))

    # Scan each gap interval for unsegmented character contours
    for gx1_raw, gx2_raw, ref_y, ref_h in gaps_to_check:
        gx1 = max(0, gx1_raw - 2)
        gx2 = min(img_w, gx2_raw + 2)
        gy1 = max(0, ref_y - 4)
        gy2 = min(img_h, ref_y + ref_h + 4)
        
        if (gx2 - gx1) > 6 and (gy2 - gy1) > 6:
            gap_crop = gray[gy1:gy2, gx1:gx2]
            blurred = cv2.GaussianBlur(gap_crop, (3, 3), 0)
            thresh = cv2.adaptiveThreshold(
                blurred, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 11, 2
            )
            
            cnts, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            best_cnt_box = None
            max_cnt_area = 0
            
            for c in cnts:
                cx, cy, cw, ch = cv2.boundingRect(c)
                c_area = cw * ch
                # Require minimum width (25% of char_w_est) to recover margin characters
                if cw >= max(8, int(char_w_est * 0.25)) and ch >= int(char_h_est * 0.35) and c_area > max_cnt_area:
                    asp = cw / ch
                    if 0.25 <= asp <= 3.8:
                        candidate_crop = gap_crop[cy:cy+ch, cx:cx+cw]
                        if not _is_stone_crack_or_blank(candidate_crop):
                            max_cnt_area = c_area
                            best_cnt_box = (gx1 + cx, gy1 + cy, cw, ch)
                        
            if best_cnt_box:
                bx, by, bw, bh = best_cnt_box
                log.debug(f"[SEG] Recovered missing margin/gap character: x={bx}, y={by}, w={bw}, h={bh}")
                recovered.append({"x": bx, "y": by, "w": bw, "h": bh, "line": 0})

    if recovered:
        log.debug(f"[SEG] End-to-End Gap Recovery engine successfully restored {len(recovered)} missed characters.")
        
    return regions + recovered


# ---------------------------------------------
#  Per-Line Band Detection Helper
# ---------------------------------------------

def _find_line_bands(image_bgr: np.ndarray, min_band_h: int = 30) -> List[Tuple[int, int]]:
    """
    Use horizontal projection profiling to find Y-boundaries between inscription lines.

    Returns a list of (y_start, y_end) tuples — one per detected line band —
    in top-to-bottom order.  Fast: runs in <10ms on a 2000px-wide image.

    Strategy
    --------
    1. Convert to grayscale & apply CLAHE enhancement for stone contrast.
    2. Try BOTH Otsu polarities (BINARY_INV and BINARY) — stone images
       can have either light-on-dark or dark-on-light carving depending
       on lighting conditions. Pick whichever polarity yields more line bands.
    3. Compute the per-row sum of foreground pixels (horizontal projection).
    4. Smooth the projection to remove noise.
    5. Classify rows as "text" (sum > threshold) or "gap" (sum <= threshold).
    6. Merge consecutive text rows into bands; merge bands that are very close.
    """
    h, w = image_bgr.shape[:2]
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)

    # CLAHE enhancement: equalizes contrast on stone textures without blowing out highlights
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)
    blurred = cv2.GaussianBlur(enhanced, (5, 5), 0)

    # Smoothing kernel for projection profiles
    kernel_size = max(3, h // 60)
    if kernel_size % 2 == 0:
        kernel_size += 1
    ink_thresh = max(2.0, w * 0.03)

    def _compute_bands_from_binary(binary: np.ndarray) -> List[Tuple[int, int]]:
        """Extract text bands from a binary image via horizontal projection."""
        row_sums = np.sum(binary > 0, axis=1).astype(np.float32)
        row_sums_smooth = cv2.GaussianBlur(
            row_sums.reshape(-1, 1), (1, kernel_size), 0
        ).flatten()
        is_text_row = row_sums_smooth > ink_thresh

        bands_local: List[Tuple[int, int]] = []
        in_band = False
        band_start = 0
        for row_idx in range(h):
            if is_text_row[row_idx] and not in_band:
                in_band = True
                band_start = row_idx
            elif not is_text_row[row_idx] and in_band:
                in_band = False
                band_end = row_idx
                if (band_end - band_start) >= min_band_h:
                    bands_local.append((band_start, band_end))
        if in_band:
            band_end = h
            if (band_end - band_start) >= min_band_h:
                bands_local.append((band_start, band_end))
        return bands_local

    # Try BOTH polarities — critical for stone images where Otsu may guess wrong
    best_bands: List[Tuple[int, int]] = []
    best_polarity = "none"
    for polarity_name, thresh_type in [("INV", cv2.THRESH_BINARY_INV), ("NORMAL", cv2.THRESH_BINARY)]:
        _, binary = cv2.threshold(blurred, 0, 255, thresh_type + cv2.THRESH_OTSU)
        candidate_bands = _compute_bands_from_binary(binary)
        if len(candidate_bands) > len(best_bands):
            best_bands = candidate_bands
            best_polarity = polarity_name

    log.debug(f"[SEG-LINES] Polarity scan: best={best_polarity} with {len(best_bands)} raw bands.")
    bands = best_bands

    if not bands:
        # No clear bands found — treat the whole image as one band
        return [(0, h)]

    # Merge bands that are very close together (gap < 15% of average band height)
    avg_band_h = sum(b[1] - b[0] for b in bands) / len(bands)
    min_gap = max(8, int(avg_band_h * 0.15))
    merged: List[Tuple[int, int]] = [bands[0]]
    for y_start, y_end in bands[1:]:
        prev_start, prev_end = merged[-1]
        if (y_start - prev_end) <= min_gap:
            merged[-1] = (prev_start, y_end)
        else:
            merged.append((y_start, y_end))

    log.debug(f"[SEG-LINES] Detected {len(merged)} inscription line bands via dual-polarity projection profiling.")
    return merged


# ---------------------------------------------
#  Intelligent Line Detector & Single-Line Engine
# ---------------------------------------------

def _segment_single_line(strip: np.ndarray, mode: str = "smart", merge_gap_x: int = 4) -> List[Dict]:
    """
    Segment a single-line inscription strip with maximum precision.
    The line is never read in one piece: a long line (w > 1000px, aspect > 3) in
    overlapping pieces about four letters high wide, any other line wider than
    2.5× its height in two overlapping halves; the pieces are then joined, a
    letter cut at a join replaced by its whole reading from the next piece.
    """
    orig_h, orig_w = strip.shape[:2]
    aspect = orig_w / float(max(1, orig_h))
    windows = []
    if orig_w > 1000 and aspect > 3.0:
        # a long line: overlapping pieces about four letters high wide
        strip_width = min(1100, max(600, int(orig_h * 4.2)))
        overlap_w = int(strip_width * 0.40)
        step_w = max(100, strip_width - overlap_w)
        for x_start in range(0, orig_w, step_w):
            x_end = min(orig_w, x_start + strip_width)
            if (x_end - x_start) < int(orig_h * 1.2) and x_start > 0:
                break
            windows.append((x_start, x_end))
            if x_end >= orig_w:
                break
    elif aspect >= 2.5:
        # any other line is read in two halves, overlapping by about a letter so
        # that the letter at the join is whole in one of them
        ov = max(int(orig_h * 0.9), int(orig_w * 0.08))
        mid = orig_w // 2
        windows = [(0, min(orig_w, mid + ov)), (max(0, mid - ov), orig_w)]

    if len(windows) >= 2:
        all_strip_regions = []
        for x_start, x_end in windows:
            sub_strip = strip[:, x_start:x_end]
            sub_regions = _segment_words_core(sub_strip, mode=mode, merge_gap_x=merge_gap_x)
            
            # A box touching an inner chunk boundary is probably a character cut in half
            # by the chunking; a neighbouring chunk sees that character whole.
            edge_px = max(3, int(orig_h * 0.04))
            for r in sub_regions:
                r_copy = dict(r)
                cut_left = x_start > 0 and r["x"] <= edge_px
                cut_right = x_end < orig_w and (r["x"] + r["w"]) >= (x_end - x_start) - edge_px
                r_copy["_edge_cut"] = cut_left or cut_right
                r_copy["x"] += x_start
                all_strip_regions.append(r_copy)

        # Remap IDs & Merge overlapping character regions using Spatial IoU NMS
        merged_strip_regions = []
        all_strip_regions.sort(key=lambda r: r["x"])
        for r in all_strip_regions:
            rx, ry, rw, rh = r["x"], r["y"], r["w"], r["h"]
            duplicate = False
            for k_idx, kept in enumerate(merged_strip_regions):
                kx, ky, kw, kh = kept["x"], kept["y"], kept["w"], kept["h"]
                ix1, iy1 = max(rx, kx), max(ry, ky)
                ix2, iy2 = min(rx + rw, kx + kw), min(ry + rh, ky + kh)
                if ix1 < ix2 and iy1 < iy2:
                    inter = (ix2 - ix1) * (iy2 - iy1)
                    min_area = min(rw * rh, kw * kh)
                    if inter > 0.50 * min_area:
                        duplicate = True
                        # Keep the whole character, not the half cut at a chunk boundary
                        if kept.get("_edge_cut") and not r.get("_edge_cut"):
                            merged_strip_regions[k_idx] = r
                        break
            if not duplicate:
                merged_strip_regions.append(r)

        merged_strip_regions.sort(key=lambda r: r["x"])
        for r in merged_strip_regions:
            r.pop("_edge_cut", None)
        return merged_strip_regions
    else:
        return _segment_words_core(strip, mode=mode, merge_gap_x=merge_gap_x)


def _find_lines_intelligent(image_bgr: np.ndarray) -> List[Tuple[int, int]]:
    """
    Discovers text lines across stone inscriptions by clustering character Y-centers.
    Works robustly on textured stone where horizontal projection profiling fails.
    Returns (y_start, y_end) tuples for every individual text line.
    """
    H, W = image_bgr.shape[:2]
    if H < 130:
        return [(0, H)]
        
    if _YOLO_MODEL is not None:
        try:
            with torch.inference_mode():
                res = _YOLO_MODEL(image_bgr, conf=0.15, verbose=False)
            boxes = res[0].boxes.xyxy.cpu().numpy()
            if len(boxes) >= 6:
                b_heights = [b[3] - b[1] for b in boxes]
                median_char_h = float(np.median(b_heights)) if b_heights else 70.0
                y_centers = sorted([(b[1] + b[3]) / 2 for b in boxes])
                
                # Group Y-centers into lines (gap > 60% char height indicates next line)
                raw_lines = []
                for yc in y_centers:
                    if not raw_lines or (yc - raw_lines[-1][-1]) > (median_char_h * 0.60):
                        raw_lines.append([yc])
                    else:
                        raw_lines[-1].append(yc)
                        
                # Keep valid lines with at least 3 detected characters
                valid_lines = [l for l in raw_lines if len(l) >= 3]
                if len(valid_lines) >= 2:
                    line_centers = [float(np.median(l)) for l in valid_lines]
                    line_bands = []
                    for i, yc in enumerate(line_centers):
                        half_h = median_char_h * 0.70
                        if i > 0:
                            prev_yc = line_centers[i - 1]
                            top = max(0, int((prev_yc + yc) / 2))
                        else:
                            top = max(0, int(yc - half_h))
                            
                        if i < len(line_centers) - 1:
                            next_yc = line_centers[i + 1]
                            bot = min(H, int((yc + next_yc) / 2))
                        else:
                            bot = min(H, int(yc + half_h))
                            
                        line_bands.append((top, bot))
                    log.debug(f"[SEG-LINES] Intelligent line detector identified {len(line_bands)} text lines.")
                    return line_bands
        except Exception as e:
            log.debug(f"[SEG-LINES] Intelligent line detector fallback: {e}")
            
    # Fallback to projection profiling
    return _find_line_bands(image_bgr, min_band_h=max(20, H // 20))


# ---------------------------------------------
#  Public API (100% Uniform Multi-Line Architecture)
# ---------------------------------------------

_USE_LINE_FINDER = True
_LINE_MARGIN = 1.3   # how much room the strip gives a line's letters beyond their usual reach
_LINE_KEEP = 0.9      # a character belongs to the line if its centre is this close to the course
# Letters whose strokes run far above or below the line (a long tail, a high
# loop) touch the strip's edge and come out cut, and the classifier then sees
# only part of them (about 1 letter in 15 on the test photos, read with a
# confidence of 0.74 instead of 0.87). Such a letter is made whole again: from
# the line's own boxes, found in the whole image by line_finder (no extra
# work), or, when the line came without its boxes, by finding the letter again
# in a taller cut of the line around it.
# On 31 photos (3,047 letters) the boxes made 182 cut letters whole for 3% more
# time: their confidence rose from 0.81 to 0.87 (34 clearly better, 4 worse).
# Trying the taller cut as well for the few left over added 12% more time for
# 6 more letters that read no better, so by default it runs only without boxes.
_RECOVER_CUT = True
_LINE_REACH = 2.1     # the taller cut, in the same units as _LINE_MARGIN
_TALL_ALWAYS = False  # also try the taller cut on letters the line's boxes did not cover


def _cut_by_strip(strip, kept):
    """Indices of the kept letters that touch the strip's top or bottom edge."""
    sh = strip.shape[0]
    edge = max(2, int(round(sh * 0.012)))
    return [i for i, r in enumerate(kept) if r["y"] <= edge or r["y"] + r["h"] >= sh - edge]


def _whole_from_line(L, box, med_h):
    """The letter `box` (x, y, w, h in the image, cut by its strip) made whole
    from the line's boxes as found in the whole image, or None."""
    x, y, w, h = box
    best, best_ov = None, 0.0
    for bx, by, bw, bh in L.get("boxes") or ():
        ov = min(x + w, bx + bw) - max(x, bx)
        if ov < 0.6 * min(w, bw):
            continue  # not the same letter
        if by >= y + h or by + bh <= y:
            continue
        if bh < 0.98 * h or bh > 2.6 * med_h:
            continue  # no taller, or two lines' letters run together
        if ov > best_ov:
            best, best_ov = (bx, by, bw, bh), ov
    if best is None:
        return None
    bx, by, bw, bh = best
    top, bot = min(y, by), max(y + h, by + bh)
    # its full height; its full width too, unless that box ran into a neighbour
    if bw <= 1.5 * w:
        left, right = min(x, bx), max(x + w, bx + bw)
    else:
        left, right = x, x + w
    return int(round(left)), int(round(top)), int(round(right - left)), int(round(bot - top))


def _whole_letters(image_bgr, L, strip, course_y, kept, lo, hi, mode, merge_gap_x, cut):
    """
    `kept` are the line's letters in `strip` (cut with _LINE_MARGIN), `cut` the
    indices of those cut by its edge. Returns {index: (box in the tall strip,
    to_image of the tall strip)} for those whose whole letter was found again.
    """
    if not cut:
        return {}
    tall, to_image_t, course_t = line_finder.cut_line(image_bgr, L, margin=_LINE_REACH)
    if tall is None or tall.size == 0:
        return {}
    dy = course_t - course_y  # the same x in both strips; y moves by dy
    th, tw = tall.shape[:2]
    line_h = max(8.0, float(L["up"] + L["down"]))
    heights = sorted(r["h"] for r in kept)
    med_h = heights[len(heights) // 2]
    # the stretches of the tall strip around the cut letters, joined where they meet
    pad = int(line_h * 1.1)
    spans = []
    for i in sorted(cut, key=lambda i: kept[i]["x"]):
        a, b = max(0, kept[i]["x"] - pad), min(tw, kept[i]["x"] + kept[i]["w"] + pad)
        if spans and a <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], b)
            spans[-1][2].append(i)
        else:
            spans.append([a, b, [i]])
    found = {}
    for a, b, idx in spans:
        regs = _segment_single_line(tall[:, a:b], mode=mode, merge_gap_x=merge_gap_x)
        for i in idx:
            r = kept[i]
            best, best_ov = None, 0.0
            for g in regs:
                gx = g["x"] + a
                ov = min(r["x"] + r["w"], gx + g["w"]) - max(r["x"], gx)
                if ov < 0.6 * min(r["w"], g["w"]):
                    continue  # not the same letter
                gc = g["y"] + g["h"] / 2.0 - dy
                if not (lo <= gc <= hi):
                    continue  # a letter of the line above or below
                if g["h"] < r["h"] * 0.98 or g["h"] > 2.4 * med_h:
                    continue  # no taller, or two lines' letters run together
                if ov > best_ov:
                    best, best_ov = {**g, "x": gx}, ov
            if best is not None:
                found[i] = (best, to_image_t)
    return found


def segment_lines(image_bgr: np.ndarray, lines: List[Dict], mode: str = "smart", merge_gap_x: int = 4,
                  first_line: int = 1) -> List[Dict]:
    """
    Reads the given lines (from line_finder.find_lines, or chosen by the visitor)
    one at a time, in order: each is cut out as a level strip, read in halves,
    and its characters are mapped back onto the image and numbered as one line.
    Letters cut by the strip's edge are taken whole from a taller cut.
    """
    out: List[Dict] = []
    for k, L in enumerate(lines):
        strip, to_image, course_y = line_finder.cut_line(image_bgr, L, margin=_LINE_MARGIN)
        if strip is None or strip.size == 0 or min(strip.shape[:2]) < 6:
            continue
        found = _segment_single_line(strip, mode=mode, merge_gap_x=merge_gap_x)
        lo, hi = course_y - _LINE_KEEP * L["up"], course_y + _LINE_KEEP * L["down"]
        # a letter belongs to the line if its centre is near the course; the
        # tips of letters on the lines above and below are left out
        kept = [r for r in sorted(found, key=lambda r: r["x"]) if lo <= r["y"] + r["h"] / 2.0 <= hi]
        boxes = [to_image(r["x"], r["y"], r["w"], r["h"]) for r in kept]
        n_line = n_tall = 0
        if _RECOVER_CUT and kept:
            cut = _cut_by_strip(strip, kept)
            if cut:
                med_h = sorted(b[3] for b in boxes)[len(boxes) // 2]
                rest = []
                for i in cut:
                    whole = _whole_from_line(L, boxes[i], med_h)
                    if whole:
                        boxes[i] = whole
                        n_line += 1
                    else:
                        rest.append(i)
                if rest and (_TALL_ALWAYS or not L.get("boxes")):
                    try:
                        tall = _whole_letters(image_bgr, L, strip, course_y, kept, lo, hi, mode, merge_gap_x, rest)
                    except Exception as e:  # never lose the line for want of the taller cut
                        log.debug(f"[SEG-LINES] Line {first_line + k}: taller cut failed: {e}")
                        tall = {}
                    for i, (g, to_image_t) in tall.items():
                        boxes[i] = to_image_t(g["x"], g["y"], g["w"], g["h"])
                    n_tall = len(tall)
        for r, (x, y, w, h) in zip(kept, boxes):
            out.append({**{k2: v for k2, v in r.items() if k2 not in ("x", "y", "w", "h", "crop")},
                        "x": x, "y": y, "w": w, "h": h, "line": first_line + k})
        extra = f", {n_line} made whole from the line's boxes, {n_tall} from a taller cut" if n_line or n_tall else ""
        log.debug(f"[SEG-LINES] Line {first_line + k}: {len(kept)} characters{extra}")
    for i, r in enumerate(out):
        r["id"] = i + 1
    return out


def segment_words(image_bgr: np.ndarray, mode: str = "smart", merge_gap_x: int = 4) -> List[Dict]:
    """
    Universal Inscription Segmentation Engine.
    Guarantees 100% UNIFORM character bounding boxes regardless of whether
    the image is cropped as 1 line, 2 lines, 3 lines, or uploaded as a full image.

    Strategy:
      1. Detect text line bands using intelligent Y-center clustering.
      2. If multi-line (>= 2 lines): Decompose into individual 1-line strips.
      3. Process EACH line strip through the exact single-line engine (proven 1-line precision).
      4. Stitch lines together with exact coordinates.
    """
    if image_bgr is None or image_bgr.size == 0:
        return []
    if len(image_bgr.shape) == 3 and image_bgr.shape[2] == 4:
        image_bgr = cv2.cvtColor(image_bgr, cv2.COLOR_BGRA2BGR)
    if len(image_bgr.shape) == 2:
        image_bgr = cv2.cvtColor(image_bgr, cv2.COLOR_GRAY2BGR)

    # The lines as a reader follows them (slant allowed); each is read on its own
    lines = line_finder.find_lines(_YOLO_MODEL, image_bgr) if _USE_LINE_FINDER else []
    if lines:
        log.debug(f"[SEG-LINES] {len(lines)} lines found; reading each in halves.")
        return segment_lines(image_bgr, lines, mode=mode, merge_gap_x=merge_gap_x)

    # Detect distinct text lines
    line_bands = _find_lines_intelligent(image_bgr)
    
    # If image contains 2 or more lines: decompose into individual 1-line strips!
    if len(line_bands) >= 2:
        log.debug(f"[SEG-UNIFORM] Multi-line inscription detected ({len(line_bands)} lines). Decomposing into single-line strips for 100% uniform segmentation...")
        all_assembled = []
        for line_idx, (y_start, y_end) in enumerate(line_bands):
            strip = image_bgr[y_start:y_end, :]
            strip_res = _segment_single_line(strip, mode=mode, merge_gap_x=merge_gap_x)
            log.debug(f"[SEG-UNIFORM] Line {line_idx + 1} ({y_start}..{y_end}px): {len(strip_res)} uniform character boxes")
            for r in strip_res:
                r_copy = dict(r)
                r_copy["y"] += y_start
                r_copy["line"] = line_idx + 1
                all_assembled.append(r_copy)
                
        for idx, r in enumerate(all_assembled):
            r["id"] = idx + 1
            
        log.debug(f"[SEG-UNIFORM] Successfully assembled {len(all_assembled)} characters with 1-line precision across {len(line_bands)} lines.")
        return all_assembled
    else:
        # Single-line inscription or crop
        single_res = _segment_single_line(image_bgr, mode=mode, merge_gap_x=merge_gap_x)
        for idx, r in enumerate(single_res):
            r["id"] = idx + 1
        return single_res


def _segment_words_core(image_bgr: np.ndarray, mode: str = "smart", merge_gap_x: int = 4) -> List[Dict]:
    orig      = image_bgr
    orig_h, orig_w = orig.shape[:2]
    log.debug(f"[SEG] Input: {orig_w}×{orig_h}")

    # -- STEP 1: Uniform High-Resolution Height Scaling -----------------------
    # Guarantee working image line height is ALWAYS >= 450px so characters are
    # crisp, high-resolution (~220px tall), with clear separation gaps between letters!
    MIN_WORK_H = 450
    if orig_h < MIN_WORK_H:
        scale_up = MIN_WORK_H / float(max(1, orig_h))
        work_h = MIN_WORK_H
        work_w = int(orig_w * scale_up)
        if work_w > 2800:
            scale_down = 2800.0 / work_w
            work_w = 2800
            work_h = int(work_h * scale_down)
        work = cv2.resize(orig, (work_w, work_h), interpolation=cv2.INTER_CUBIC)
    else:
        MAX_W = 2000
        work = _resize_to_max(orig, MAX_W)
        work_h, work_w = work.shape[:2]

    sx = orig_w / float(work_w)
    sy = orig_h / float(work_h)
    _save_debug("01_resized.jpg", work)

    # -- STEP 2: Grayscale -----------------------------------------------------
    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    _save_debug("02_gray.jpg", gray)

    # -- STEP 3: Image type detection ------------------------------------------
    img_type = _detect_image_type(gray)
    log.debug(f"[SEG] Image type: {img_type}")

    params = _filter_params(work_w, work_h, img_type)
    log.debug(f"[SEG] Filter params: {params}")

    # =========================================================================
    # SMART HYBRID MODE (YOLO + OpenCV Precision)
    # =========================================================================
    if mode == "smart" and _YOLO_MODEL is not None:
        log.debug("[SEG] Running SMART HYBRID mode (YOLO Tiled Inference)")
        
        h, w = image_bgr.shape[:2]
        yolo_boxes = []
        yolo_scores = []
        
        # TILE_SIZE = 640 matches YOLO's trained imgsz=640 exactly.
        # Running inference at the same resolution the model was trained on
        # ensures anchor boxes and receptive fields align with learned features.
        TILE_SIZE = 640
        # For wide horizontal crops, use dense 75% overlap so every character
        # appears near the center of at least 2–3 separate tiles.
        if w > 1200 or (w / max(1, h)) > 4.0:
            OVERLAP = int(TILE_SIZE * 0.75)   # 480px overlap, 160px step
            log.debug(f"[SEG] Wide crop detected ({w}x{h}). Using Dense 75% Sliding Window (OVERLAP={OVERLAP}px)...")
        else:
            OVERLAP = int(TILE_SIZE * 0.50)   # 320px overlap, 320px step

        # Sliced Inference (just like training data!)
        log.debug(f"[SEG] Slicing {w}x{h} image into {TILE_SIZE}x{TILE_SIZE} tiles with {OVERLAP}px overlap...")
        for y in range(0, max(1, h), max(1, TILE_SIZE - OVERLAP)):
            for x in range(0, max(1, w), max(1, TILE_SIZE - OVERLAP)):
                y2 = min(y + TILE_SIZE, h)
                x2 = min(x + TILE_SIZE, w)
                y1 = max(0, y2 - TILE_SIZE)
                x1 = max(0, x2 - TILE_SIZE)
                
                if y1 >= y2 or x1 >= x2:
                    continue
                    
                tile = image_bgr[y1:y2, x1:x2]
                with torch.inference_mode():
                    # Confidence Cascade: use extremely low conf=0.08 to catch faint/eroded characters.
                    # False positives are eliminated downstream by the 247-class classifier
                    # verification + stone crack/blank elimination filters.
                    results = _YOLO_MODEL(tile, conf=0.08, iou=0.55, augment=False, verbose=False)
                boxes = results[0].boxes.xyxy.cpu().numpy()
                confs = results[0].boxes.conf.cpu().numpy()
                
                for i in range(len(boxes)):
                    box = boxes[i]
                    bx = int(box[0] + x1)
                    by = int(box[1] + y1)
                    bw = int(box[2] - box[0])
                    bh = int(box[3] - box[1])
                    yolo_boxes.append([bx, by, bw, bh])
                    yolo_scores.append(float(confs[i]))
                
                if x2 >= w: break
            if y2 >= h: break

        # Apply NMS to remove duplicates across overlapping slices
        # Adaptive NMS: dense inscriptions (many small chars) → tighter NMS
        #               sparse inscriptions → looser NMS to preserve compounds
        if len(yolo_boxes) > 0:
            char_density = len(yolo_boxes) / max(1, (w * h)) * 1e6
            if char_density > 50:
                adaptive_nms = 0.55   # Dense: tighter NMS prevents merges
            elif char_density > 20:
                adaptive_nms = 0.65   # Medium density
            else:
                adaptive_nms = 0.75   # Sparse: preserve compound glyphs
            log.debug(f"[SEG] Adaptive NMS: density={char_density:.1f} chars/Mpx → nms_thresh={adaptive_nms}")
            indices = cv2.dnn.NMSBoxes(yolo_boxes, yolo_scores, score_threshold=0.15, nms_threshold=adaptive_nms)
            if len(indices) > 0:
                indices = indices.flatten()
                
                # ── Apply Containment / High Overlap Filter (prioritizing larger boxes to preserve full characters) ──
                boxes_with_scores = [(yolo_boxes[i], yolo_scores[i]) for i in indices]
                # Sort by area descending (bw * bh) so full characters consume their high-confidence partial fragments
                boxes_with_scores.sort(key=lambda x: (x[0][2] * x[0][3], x[1]), reverse=True)
                
                final_yolo_boxes = []
                for box, score in boxes_with_scores:
                    bx, by, bw, bh = box
                    x1_a, y1_a = bx, by
                    x2_a, y2_a = bx + bw, by + bh
                    area_a = bw * bh
                    
                    is_contained = False
                    for kept_box in final_yolo_boxes:
                        x1_b, y1_b, x2_b, y2_b = kept_box
                        area_b = (x2_b - x1_b) * (y2_b - y1_b)
                        
                        ix1 = max(x1_a, x1_b)
                        iy1 = max(y1_a, y1_b)
                        ix2 = min(x2_a, x2_b)
                        iy2 = min(y2_a, y2_b)
                        
                        if ix1 < ix2 and iy1 < iy2:
                            inter_area = (ix2 - ix1) * (iy2 - iy1)
                            # If intersection is >88% of the smaller box, they are essentially the same region
                            if inter_area > 0.88 * min(area_a, area_b):
                                is_contained = True
                                break
                                
                    if not is_contained:
                        final_yolo_boxes.append([x1_a, y1_a, x2_a, y2_a])
                        
                yolo_boxes = final_yolo_boxes
            else:
                yolo_boxes = []

        # If YOLO found nothing, fallback to classic
        if len(yolo_boxes) == 0:
            log.debug("[SEG] YOLO found no boxes, falling back to Classic mode.")
        else:
            log.debug(f"[SEG] Found {len(yolo_boxes)} total raw YOLO boxes. Mapping to work resolution.")
            regions = []
            for box in yolo_boxes:
                # YOLO boxes are in original resolution. We need them in work resolution.
                x1_orig, y1_orig, x2_orig, y2_orig = [int(v) for v in box]
                x1_work = int(x1_orig / sx)
                y1_work = int(y1_orig / sy)
                x2_work = int(x2_orig / sx)
                y2_work = int(y2_orig / sy)
                
                w_work = x2_work - x1_work
                h_work = y2_work - y1_work
                
                # Reject impossibly small boxes (like noise specks)
                if w_work < 3 or h_work < 5:
                    continue
                    
                # Reject extreme aspect ratios (cracks and scratches in the stone)
                aspect_ratio = w_work / h_work
                if aspect_ratio > 8.0 or aspect_ratio < 0.05:
                    log.debug(f"[SEG] Rejecting YOLO box with extreme aspect ratio (crack): w={w_work}, h={h_work}, ar={aspect_ratio:.2f}")
                    continue
                
                # YOLO already perfectly bounds the whole character
                regions.append({"x": x1_work, "y": y1_work, "w": w_work, "h": h_work, "line": 0})
                
            if len(regions) > 0:
                widths = sorted([r["w"] for r in regions])
                heights = sorted([r["h"] for r in regions])
                char_w_est = widths[len(widths) // 2]
                char_h_est = heights[len(heights) // 2]
                
                # Filter out partial characters from adjacent lines (caught at top/bottom edges of crop)
                filtered_regions = []
                top_edge_thresh = max(30, int(work_h * 0.12))
                bottom_edge_thresh = work_h - top_edge_thresh
                left_edge_thresh = max(25, int(work_w * 0.05))
                right_edge_thresh = work_w - left_edge_thresh

                for r in regions:
                    # A box is a partial cut-off stroke if it starts near the top or ends near the bottom AND is abnormally short
                    is_top = r["y"] <= (top_edge_thresh // 2)
                    is_bottom = (r["y"] + r["h"]) >= (work_h - (top_edge_thresh // 2))
                    
                    if (is_top or is_bottom) and r["h"] < (char_h_est * 0.30):
                        log.debug(f"[SEG] Rejecting partial top/bottom edge character: y={r['y']}, h={r['h']} (median_h={char_h_est})")
                        continue

                    # Touches the extreme left or right boundary of the image frame
                    is_left = r["x"] <= 2
                    is_right = (r["x"] + r["w"]) >= (work_w - 2)
                    
                    # Only reject if it is an impossibly thin partial sliver (< 10% of median width)
                    if (is_left or is_right) and r["w"] < (char_w_est * 0.10):
                        log.debug(f"[SEG] Rejecting partial left/right edge sliver: x={r['x']}, w={r['w']} (median_w={char_w_est})")
                        continue

                    # Stone Crack / Fissure Suppressor:
                    # Only reject extremely thin vertical cracks (w < 10% of median character width AND aspect ratio < 0.05)
                    asp = r["w"] / r["h"] if r["h"] > 0 else 1.0
                    if asp < 0.05 and r["w"] < (char_w_est * 0.10):
                        log.debug(f"[SEG] Rejecting vertical stone crack: w={r['w']}, h={r['h']}, ar={asp:.2f} (median_w={char_w_est})")
                        continue

                    # Physical Stroke & Contour Density Verification:
                    # Rejects blank stone crops, cracks, and scratches with no horizontal character structure
                    crop_gray = gray[r["y"]:r["y"]+r["h"], r["x"]:r["x"]+r["w"]]
                    if _is_stone_crack_or_blank(crop_gray):
                        log.debug(f"[SEG] Rejecting crack/blank box at x={r['x']}, y={r['y']}")
                        continue

                    # Reject top margin hallucination boxes near extreme top edge (y <= 5px or y <= 5% height)
                    is_top_margin = r["y"] <= max(6, int(work_h * 0.05))
                    if is_top_margin and r["h"] < (char_h_est * 0.70):
                        log.debug(f"[SEG] Rejecting top margin hallucination box: y={r['y']}, h={r['h']} (median_h={char_h_est})")
                        continue

                    # Absolute noise check
                    if r["h"] < 8 or r["w"] < 3:
                        log.debug(f"[SEG] Rejecting tiny noise speck: w={r['w']}, h={r['h']}")
                        continue
                        
                    filtered_regions.append(r)
                regions = filtered_regions
            else:
                char_w_est = max(15, work_w // 30)
                char_h_est = max(15, work_h // 10)
            
            pass



    border   = params["border"]
    min_w    = params["min_w"]
    min_h    = params["min_h"]
    min_area = params["min_area"]
    max_w    = params["max_w"]
    max_h    = params["max_h"]

    # =========================================================================
    # CLASSIC MODE (OpenCV Only) - OR FALLBACK
    # =========================================================================
    if mode != "smart" or _YOLO_MODEL is None or len(yolo_boxes) == 0:
        log.debug("[SEG] Running CLASSIC mode (OpenCV)")
        # -- STEP 4: Best binary mask via multi-strategy scoring -------------------
        binary = _best_binary(gray, img_type, work_w, work_h)
        _save_debug("04_binary.jpg", binary)

        # -- STEP 6: Strip border region -------------------------------------------
        binary[:border, :]  = 0
        binary[-border:, :] = 0
        binary[:, :border]  = 0
        binary[:, -border:] = 0


        def _extract_regions(mask: np.ndarray) -> List[Dict]:
            """Find contours from mask and apply size/aspect filters."""
            cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            result = []
            for cnt in cnts:
                x, y, w, h = cv2.boundingRect(cnt)
                area = w * h
                if x < border or y < border:
                    continue
                if (x + w) > (work_w - border):
                    continue
                if (y + h) > (work_h - border):
                    continue
                if w > max_w or h > max_h:
                    continue
                if w < min_w or h < min_h:
                    continue
                if area < min_area:
                    continue
                asp = w / h if h > 0 else 999
                if asp > 8.0 or asp < 0.12:
                    continue
                result.append({"x": x, "y": y, "w": w, "h": h, "line": 0})
            return result

        # -- STEP 7: Try raw binary first, then with dilation, keep the better one --
        regions_raw = _extract_regions(binary)
        log.debug(f"[SEG] Raw binary -> {len(regions_raw)} regions")

        if params["k_w"] > 1 or params["k_h"] > 1:
            k_word  = cv2.getStructuringElement(cv2.MORPH_RECT, (params["k_w"], params["k_h"]))
            dilated = cv2.dilate(binary, k_word, iterations=1)
            _save_debug("05_dilated.jpg", dilated)
            regions_dil = _extract_regions(dilated)
            log.debug(f"[SEG] Dilated ({params['k_w']}x{params['k_h']}) -> {len(regions_dil)} regions")

            # Pick whichever gives more surviving regions
            if len(regions_raw) >= len(regions_dil):
                regions = regions_raw
                log.debug("[SEG] Using raw binary (more regions)")
            else:
                regions = regions_dil
                log.debug("[SEG] Using dilated binary (more regions)")
        else:
            regions = regions_raw
            _save_debug("05_dilated.jpg", binary)
            log.debug("[SEG] Skipping dilation (k_w=1, k_h=1)")


    log.debug(f"[SEG] After size filter / generation: {len(regions)}")

    # -- STEP 8: Remove noise fragments (median-area filter) ----------------------
    # Proximity merge is INTENTIONALLY disabled for all types:
    #   - Stone images: chaining merges adjacent characters even at 3px margin
    #   - B&W images: dilation (2x1) already connects strokes within a character;
    #     proximity merge would additionally merge adjacent characters that touch.
    # Instead: remove blobs much smaller than the median character area (noise/dust).

    used_yolo = mode == "smart" and _YOLO_MODEL is not None and len(yolo_boxes) > 0

    # YOLO mode measured the real median character size from its boxes; only fall
    # back to a guess from the image width when there is no measurement.
    if not used_yolo or "char_w_est" not in locals():
        char_w_est = max(15, work_w // 30)
        char_h_est = max(15, work_h // 10)

    if mode != "smart" and regions:
        areas = sorted([r["w"] * r["h"] for r in regions])
        median_area = areas[len(areas) // 2]
        # Keep blobs >= 18% of median area (removes isolated dust/cracks/serifs)
        min_keep_area = max(params["min_area"], int(median_area * 0.18))
        before = len(regions)
        regions = [r for r in regions if r["w"] * r["h"] >= min_keep_area]
        log.debug(f"[SEG] Noise filter (min_area={min_keep_area}, median={median_area}): {before} -> {len(regions)}")


    # -- STEP 9: Overlap removal -----------------------------------------------
    thresh = 0.50
    regions = _remove_overlaps(regions, overlap_thresh=thresh)
    log.debug(f"[SEG] After overlap removal: {len(regions)}")

    # ── STEP 9.5: Final Physical Stroke & Crack Elimination Pass ─────────────
    # Run _is_stone_crack_or_blank on all regions to guarantee no crack/blank box escapes
    final_regions = []
    for r in regions:
        crop_gray = gray[r["y"]:r["y"]+r["h"], r["x"]:r["x"]+r["w"]]
        if not _is_stone_crack_or_blank(crop_gray):
            final_regions.append(r)
        else:
            log.debug(f"[SEG] Final Pass: Successfully eliminated stone crack/blank box at x={r['x']}, y={r['y']}")
    if final_regions:
        regions = final_regions

    if not regions:
        log.debug("[SEG] WARNING: No regions detected. Returning empty list.")
        return []

    # -- STEP 10: Cluster into lines -------------------------------------------
    # For Tamil script, characters can have tall ascenders or long descenders.
    # We sort by center Y and use a large line_gap tolerance (90% of median height)
    # to keep slightly staggered characters on the same line.
    for r in regions:
        r["yc"] = r["y"] + r["h"] / 2

    regions.sort(key=lambda r: r["yc"])

    # Use median box height to compute a robust line gap threshold
    heights = sorted([r["h"] for r in regions])
    median_h = heights[len(heights) // 2] if heights else char_h_est
    line_gap = max(params["line_gap"], int(median_h * 0.9)) # Increased to 0.9 for robustness
    if len(regions) < 10:
        line_gap = max(line_gap, work_h // 8)
    log.debug(f"[SEG] Line gap: {line_gap}px  (median_h={median_h}px)")

    line_num = 1
    cur_yc = regions[0]["yc"]
    for r in regions:
        yc = r["yc"]
        if yc - cur_yc > line_gap:
            line_num += 1
            cur_yc = yc
        r["line"] = line_num

    log.debug(f"[SEG] Lines detected: {line_num}")

    # -- STEP 10.5: Filter out ghost lines containing only partial stroke fragments --
    line_groups = {}
    for r in regions:
        l = r["line"]
        if l not in line_groups:
            line_groups[l] = []
        line_groups[l].append(r)

    max_line_boxes = max((len(boxes) for boxes in line_groups.values()), default=1)
    surviving_regions = []
    for l, boxes in line_groups.items():
        avg_h = sum(b["h"] for b in boxes) / len(boxes)
        if len(boxes) <= 3 and len(boxes) < (max_line_boxes * 0.4) and avg_h < (median_h * 0.60):
            log.debug(f"[SEG] Suppressing ghost line {l} with {len(boxes)} boxes and avg_h={avg_h:.1f} (median_h={median_h})")
            continue
        surviving_regions.extend(boxes)

    if surviving_regions:
        regions = surviving_regions

    # -- STEP 11: Sort by line then x + Merge adjacent touching compound glyphs ──
    regions.sort(key=lambda r: (r["line"], r["x"]))

    # Recompute the typical character width from the surviving boxes themselves.
    if regions:
        _ws = sorted(r["w"] for r in regions)
        char_w_est = max(8, _ws[len(_ws) // 2])

    def _should_merge(a: Dict, b: Dict) -> bool:
        """Decide whether two neighbouring boxes on a line are one character."""
        a_right = a["x"] + a["w"]
        gap = b["x"] - a_right                     # negative = overlap
        merged_w = max(a_right, b["x"] + b["w"]) - min(a["x"], b["x"])
        if not used_yolo:
            # Classic OpenCV contours yield stroke fragments: merge touching pieces.
            return gap <= max(4, merge_gap_x) and merged_w <= int(char_w_est * 2.2)
        # YOLO already boxes whole characters, so two full-size boxes that merely
        # touch are two separate letters and must stay apart. Merge only when
        #  (1) the boxes overlap so much they are the same character detected twice, or
        #  (2) one box is a narrow detached piece (a vowel sign such as ெ ே ா or a
        #      broken stroke) sitting right next to its character.
        overlap = max(0, -gap)
        narrow = min(a["w"], b["w"])
        if overlap >= 0.60 * narrow:
            return merged_w <= int(char_w_est * 1.8)
        is_fragment = narrow < 0.45 * char_w_est
        if is_fragment and gap <= max(4, merge_gap_x) and merged_w <= int(char_w_est * 2.0):
            return True
        return False

    # Merge adjacent touching or overlapping boxes on the same line (e.g., kombu + consonant + aravu = single compound letter)
    merged_regions = []
    i = 0
    while i < len(regions):
        curr = regions[i]
        while i < len(regions) - 1:
            nxt = regions[i + 1]
            if curr.get("line", 1) == nxt.get("line", 1) and _should_merge(curr, nxt):
                mx1 = min(curr["x"], nxt["x"])
                my1 = min(curr["y"], nxt["y"])
                mx2 = max(curr["x"] + curr["w"], nxt["x"] + nxt["w"])
                my2 = max(curr["y"] + curr["h"], nxt["y"] + nxt["h"])
                curr = {"x": mx1, "y": my1, "w": mx2 - mx1, "h": my2 - my1, "line": curr.get("line", 1)}
                i += 1
                log.debug(f"[SEG] Merged adjacent compound Tamil glyphs into single box: w={mx2 - mx1}")
                continue
            break
        merged_regions.append(curr)
        i += 1

    regions = merged_regions

    for i, r in enumerate(regions):
        r["_id"] = i + 1

    # -- STEP 12: Build output + debug visualisation ---------------------------
    LINE_COLORS = [
        (0,   0,   255), (0,   200,   0), (255,   0,   0),
        (0,   200, 200), (200,   0, 200), (0,   165, 255),
        (128,   0, 128), (0,   128, 128), (255, 165,   0),
        (0,   255, 165),
    ]

    output: List[Dict] = []
    debug_vis = orig.copy()

    for r in regions:
        rx, ry, rw, rh = r["x"], r["y"], r["w"], r["h"]
        rid   = r["_id"]
        color = LINE_COLORS[(r["line"] - 1) % len(LINE_COLORS)]

        ox = int(rx * sx)
        oy = int(ry * sy)
        ow = int(rw * sx)
        oh = int(rh * sy)

        x1 = max(0, ox)
        y1 = max(0, oy)
        x2 = min(orig_w, ox + ow)
        y2 = min(orig_h, oy + oh)
        crop = orig[y1:y2, x1:x2]

        output.append({
            "id":   rid,
            "x":    ox,
            "y":    oy,
            "w":    ow,
            "h":    oh,
            "line": r["line"],
            "crop": crop,
        })

        cv2.rectangle(debug_vis, (x1, y1), (x2, y2), color, 2)
        cv2.putText(
            debug_vis, str(rid),
            (x1, max(y1 - 3, 10)),
            cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1, cv2.LINE_AA,
        )

    _save_debug("06_result.jpg", debug_vis)
    log.debug(f"[SEG] Final regions: {len(output)}")
    return output
