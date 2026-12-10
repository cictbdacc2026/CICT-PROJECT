"""
line_finder.py -- the lines of an inscription, as a reader would follow them.

Temple inscriptions are cut in long horizontal lines that run the length of a
wall; a photograph holds a stretch of several of them, often a little slanted.
This module finds those lines from the character detector's boxes:

  1  detect characters over the whole image in overlapping 640 px tiles
  2  chain them left to right into lines, each box joining the line whose
     course (fitted through its last few characters) passes nearest to it
  3  join the pieces of a line broken by a crack or a worn patch
  4  describe each line by its course y = a + b·x, its extent from x0 to x1 and
     how far its letters rise above (up) and fall below (down) that course

and cuts a line out of the image as a straight strip (turned level if it is
slanted), so it can be read on its own, and maps boxes found in the strip back
to the image.
"""

from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
import torch

WORK_MAX = 1600     # the image is searched at most this wide
TILE = 640          # the detector's training size


def _detect_boxes(model, image: np.ndarray, conf: float = 0.2) -> Tuple[np.ndarray, float]:
    """Character boxes [x0, y0, x1, y1] in image pixels, and the scale used."""
    h, w = image.shape[:2]
    scale = min(1.0, WORK_MAX / float(max(w, h)))
    work = cv2.resize(image, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1 else image
    H, W = work.shape[:2]
    step = TILE // 2
    boxes, scores = [], []
    ys = list(range(0, max(1, H - TILE) + 1, step)) or [0]
    xs = list(range(0, max(1, W - TILE) + 1, step)) or [0]
    if ys[-1] + TILE < H:
        ys.append(H - TILE)
    if xs[-1] + TILE < W:
        xs.append(W - TILE)
    for y in ys:
        for x in xs:
            y0, x0 = max(0, y), max(0, x)
            tile = work[y0:y0 + TILE, x0:x0 + TILE]
            with torch.inference_mode():
                res = model(tile, conf=conf, iou=0.5, verbose=False)
            for b, s in zip(res[0].boxes.xyxy.cpu().numpy(), res[0].boxes.conf.cpu().numpy()):
                boxes.append([b[0] + x0, b[1] + y0, b[2] - b[0], b[3] - b[1]])
                scores.append(float(s))
    if not boxes:
        return np.zeros((0, 4)), scale
    keep = cv2.dnn.NMSBoxes([list(map(float, b)) for b in boxes], scores, conf, 0.45)
    keep = np.array(keep).flatten() if len(keep) else []
    out = np.array([[boxes[i][0], boxes[i][1], boxes[i][0] + boxes[i][2], boxes[i][1] + boxes[i][3]] for i in keep])
    return out / scale, scale


class _Line:
    def __init__(self, box):
        self.boxes = [box]

    @property
    def last_x1(self):
        return max(b[2] for b in self.boxes[-3:])

    def course_at(self, x: float) -> float:
        """The line's height at x, from its last few characters."""
        pts = self.boxes[-10:]
        cx = np.array([(b[0] + b[2]) / 2 for b in pts])
        cy = np.array([(b[1] + b[3]) / 2 for b in pts])
        if len(pts) >= 4 and np.ptp(cx) > 1:
            k, c = np.polyfit(cx, cy, 1)
            k = max(-0.15, min(0.15, k))  # no inscription line climbs steeper than ~8°
            return float(c + k * x)
        return float(np.median(cy))


def _fit(boxes: List[np.ndarray], slope: Optional[float] = None) -> Tuple[float, float]:
    """The course c + k·x through the boxes' centres. A short piece takes the
    slope of the photograph's long lines (`slope`), which it cannot judge itself."""
    cx = np.array([(b[0] + b[2]) / 2 for b in boxes])
    cy = np.array([(b[1] + b[3]) / 2 for b in boxes])
    if slope is not None and len(boxes) < 8:
        return float(np.median(cy - slope * cx)), float(slope)
    if len(boxes) < 3 or np.ptp(cx) < 1:
        return float(np.median(cy)), 0.0
    k, c = np.polyfit(cx, cy, 1)
    # one pass of trimming: refit without the characters furthest off the course
    res = np.abs(cy - (c + k * cx))
    ok = res <= max(np.percentile(res, 80), 1.0)
    if ok.sum() >= 3:
        k, c = np.polyfit(cx[ok], cy[ok], 1)
    k = float(max(-0.15, min(0.15, k)))
    return float(c), k


def _chain(boxes: np.ndarray, h_med: float) -> List[List[np.ndarray]]:
    order = np.argsort((boxes[:, 0] + boxes[:, 2]) / 2)
    lines: List[_Line] = []
    for i in order:
        b = boxes[i]
        cy = (b[1] + b[3]) / 2
        cx = (b[0] + b[2]) / 2
        best, best_d = None, 0.5 * h_med
        for L in lines:
            gap = b[0] - L.last_x1
            if gap > 4.0 * h_med or gap < -0.8 * h_med:
                continue
            d = abs(cy - L.course_at(cx))
            if d < best_d:
                best, best_d = L, d
        if best is None:
            lines.append(_Line(b))
        else:
            best.boxes.append(b)
    return [L.boxes for L in lines]


def _common_slope(groups: List[List[np.ndarray]]) -> float:
    """The slope the photograph's lines share (they are cut parallel)."""
    ks = [(_fit(g)[1], len(g)) for g in groups if len(g) >= 8]
    if not ks:
        return 0.0
    ks.sort()
    total, acc = sum(n for _, n in ks), 0
    for k, n in ks:
        acc += n
        if acc >= total / 2:
            return k
    return ks[-1][0]


def _join(groups: List[List[np.ndarray]], h_med: float) -> List[List[np.ndarray]]:
    """Joins the pieces of one line that a crack or worn patch has broken."""
    slope = _common_slope(groups)
    changed = True
    while changed:
        changed = False
        groups.sort(key=lambda g: min(b[0] for b in g))
        for i in range(len(groups)):
            a = groups[i]
            ca, ka = _fit(a, slope)
            a_x1 = max(b[2] for b in a)
            a_x0 = min(b[0] for b in a)
            for j in range(len(groups)):
                if i == j:
                    continue
                g = groups[j]
                g_x0 = min(b[0] for b in g)
                g_x1 = max(b[2] for b in g)
                overlap = min(a_x1, g_x1) - max(a_x0, g_x0)
                cg, kg = _fit(g, slope)
                if overlap > 1.2 * h_med:
                    # side by side over a stretch: two lines, unless they run
                    # together (a line whose letters were chained in two strands)
                    xm = (max(a_x0, g_x0) + min(a_x1, g_x1)) / 2
                    same = abs((ca + ka * xm) - (cg + kg * xm)) < 0.4 * h_med
                else:
                    xm = (a_x1 + g_x0) / 2 if g_x0 >= a_x1 else (g_x1 + a_x0) / 2
                    same = abs((ca + ka * xm) - (cg + kg * xm)) < 0.42 * h_med
                if same:
                    groups[i] = a + g
                    del groups[j]
                    changed = True
                    break
            if changed:
                break
    return groups


def find_lines(model, image: np.ndarray) -> List[Dict]:
    """
    The inscription's lines, top to bottom. Each is a dict:
      a, b   its course: y = a + b·x (image pixels)
      x0, x1 where it starts and ends
      up, down  how far its letters reach above and below the course
      chars  how many characters were found on it
      boxes  those characters, [x, y, w, h] in image pixels
      pts    its outline, four [x, y] corners (for drawing)
    Empty if no characters are found or the detector is unavailable.
    """
    if model is None or image is None or image.size == 0:
        return []
    H, W = image.shape[:2]
    boxes, _ = _detect_boxes(model, image)
    if len(boxes) < 3:
        return []
    hs = boxes[:, 3] - boxes[:, 1]
    h_med = float(np.median(hs))
    boxes = boxes[(hs >= 0.45 * h_med) & (hs <= 2.6 * h_med)]
    if len(boxes) < 3:
        return []
    h_med = float(np.median(boxes[:, 3] - boxes[:, 1]))

    groups = _join(_chain(boxes, h_med), h_med)
    # a line needs a few characters; stray boxes are dropped
    groups = [g for g in groups if len(g) >= 3]
    if not groups:
        return []

    slope = _common_slope(groups)
    lines = []
    for g in groups:
        a, k = _fit(g, slope)
        cx = np.array([(b[0] + b[2]) / 2 for b in g])
        course = a + k * cx
        ups = course - np.array([b[1] for b in g])
        downs = np.array([b[3] for b in g]) - course
        lines.append({
            "a": a, "b": k,
            "x0": float(max(0, min(b[0] for b in g))), "x1": float(min(W, max(b[2] for b in g))),
            "up": float(np.percentile(ups, 85)), "down": float(np.percentile(downs, 85)),
            "chars": len(g),
            # its letters as found in the whole image, each whole however far
            # its strokes reach: segment_lines takes a letter's full height
            # from these when its strip cuts the letter off
            "boxes": [[int(round(b[0])), int(round(b[1])), int(round(b[2] - b[0])), int(round(b[3] - b[1]))]
                      for b in sorted(g, key=lambda b: b[0])],
        })
    # top to bottom, by the course's height at the middle of the image
    lines.sort(key=lambda L: L["a"] + L["b"] * W / 2)

    # neighbouring lines must not reach into each other: each keeps to its side
    # of the midway course between them (with a small allowance)
    for i, L in enumerate(lines):
        mid = lambda M: M["a"] + M["b"] * (L["x0"] + L["x1"]) / 2
        y = mid(L)
        if i > 0:
            gap = y - mid(lines[i - 1])
            if gap > 0:
                L["up"] = min(L["up"], gap * 0.62)
        if i < len(lines) - 1:
            gap = mid(lines[i + 1]) - y
            if gap > 0:
                L["down"] = min(L["down"], gap * 0.62)
        L["up"] = max(L["up"], 0.35 * h_med)
        L["down"] = max(L["down"], 0.35 * h_med)

    pad = 0.25 * h_med
    for L in lines:
        L["x0"] = max(0.0, L["x0"] - pad)
        L["x1"] = min(float(W), L["x1"] + pad)
        L["pts"] = line_outline(L)
    return lines


def line_outline(L: Dict) -> List[List[float]]:
    y = lambda x: L["a"] + L["b"] * x
    return [[L["x0"], y(L["x0"]) - L["up"]], [L["x1"], y(L["x1"]) - L["up"]],
            [L["x1"], y(L["x1"]) + L["down"]], [L["x0"], y(L["x0"]) + L["down"]]]


def clean_line(raw: Dict, W: int, H: int) -> Optional[Dict]:
    """A line as sent back by the browser, checked and clamped to the image."""
    try:
        L = {k: float(raw[k]) for k in ("a", "b", "x0", "x1", "up", "down")}
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(v) for v in L.values()):
        return None
    L["b"] = max(-0.15, min(0.15, L["b"]))
    L["x0"], L["x1"] = max(0.0, min(L["x0"], L["x1"])), min(float(W), max(L["x0"], L["x1"]))
    L["up"] = max(4.0, min(L["up"], H / 2.0))
    L["down"] = max(4.0, min(L["down"], H / 2.0))
    if L["x1"] - L["x0"] < 8:
        return None
    # the line's letters as /detect-lines found them (optional)
    boxes = []
    for bx in (raw.get("boxes") or [])[:600] if isinstance(raw.get("boxes"), list) else []:
        try:
            x, y, w, h = (float(v) for v in bx[:4])
        except (TypeError, ValueError):
            continue
        if all(math.isfinite(v) for v in (x, y, w, h)) and w >= 2 and h >= 2 and 0 <= x < W and 0 <= y < H:
            boxes.append([x, y, min(w, W - x), min(h, H - y)])
    if boxes:
        L["boxes"] = boxes
    return L


def cut_line(image: np.ndarray, L: Dict, margin: float = 1.12):
    """
    The line as a level strip. Returns (strip, to_image, course_y): to_image maps
    a box (x, y, w, h) in the strip back to an axis-aligned box in the image, and
    course_y is the height of the line's course in the strip.
    """
    H, W = image.shape[:2]
    x0, x1 = L["x0"], L["x1"]
    ang = math.atan(L["b"])
    up, down = L["up"] * margin, L["down"] * margin
    if abs(ang) < math.radians(0.4):
        yc = L["a"] + L["b"] * (x0 + x1) / 2
        top, bot = int(max(0, yc - up)), int(min(H, yc + down))
        left, right = int(x0), int(math.ceil(x1))
        strip = image[top:bot, left:right]

        def to_image(x, y, w, h):
            return int(x + left), int(y + top), int(w), int(h)
        return strip, to_image, yc - top

    # turn the image about the line's start so that the line runs level
    px, py = x0, L["a"] + L["b"] * x0
    length = (x1 - x0) / math.cos(ang)
    M = cv2.getRotationMatrix2D((px, py), math.degrees(ang), 1.0)
    # after the turn, the line runs from (px, py) to (px + length, py)
    M[0, 2] -= px
    M[1, 2] -= py - up
    out_w, out_h = int(math.ceil(length)), int(math.ceil(up + down))
    strip = cv2.warpAffine(image, M, (max(1, out_w), max(1, out_h)), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    inv = cv2.invertAffineTransform(M)

    def to_image(x, y, w, h):
        corners = np.array([[x, y, 1], [x + w, y, 1], [x + w, y + h, 1], [x, y + h, 1]], dtype=np.float64)
        pts = corners @ inv.T
        xa, ya = pts[:, 0].min(), pts[:, 1].min()
        xb, yb = pts[:, 0].max(), pts[:, 1].max()
        xa, ya = max(0, xa), max(0, ya)
        xb, yb = min(W, xb), min(H, yb)
        return int(round(xa)), int(round(ya)), int(round(max(1, xb - xa))), int(round(max(1, yb - ya)))
    return strip, to_image, up
