#!/usr/bin/env python3
"""Vectorise the anatomical heart reference art into a colourless SVG.

The source JPEG (`static/images/body-map/Gemini_Generated_Image-2.jpeg`) is a
dark, low-contrast illustration.  We turn its silhouette and three tonal bands
into smooth SVG paths that use CSS custom properties for colouring:

    --heart-base     main silhouette (set by the cardio load level in the app)
    --heart-shadow   dark crevices, translucent black
    --heart-light    soft highlights, translucent white
    --heart-detail   brighter anatomical lines, translucent white

Run from the app directory (`mylofi/`):
    python3 scripts/generate_heart_svg.py
"""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SOURCE = ROOT / "static" / "images" / "body-map" / "Gemini_Generated_Image-2.jpeg"
OUTPUT = ROOT / "static" / "images" / "body-map" / "heart.svg"


def _smooth_path(points: np.ndarray, *, closed: bool = True) -> str:
    """Convert a polygon to a compact quadratic-smoothed SVG path."""
    pts = [(float(x), float(y)) for x, y in points]
    if len(pts) < 3:
        return ""
    if closed:
        prev = pts[-1]
        first_mid = ((prev[0] + pts[0][0]) / 2.0, (prev[1] + pts[0][1]) / 2.0)
        parts = [f"M{first_mid[0]:.1f} {first_mid[1]:.1f}"]
        n = len(pts)
        for i in range(n):
            current = pts[i]
            nxt = pts[(i + 1) % n]
            mid = ((current[0] + nxt[0]) / 2.0, (current[1] + nxt[1]) / 2.0)
            parts.append(
                f"Q{current[0]:.1f} {current[1]:.1f} {mid[0]:.1f} {mid[1]:.1f}"
            )
        parts.append("Z")
        return "".join(parts)
    parts = [f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"]
    for x, y in pts[1:]:
        parts.append(f"L{x:.1f} {y:.1f}")
    parts.append("Z")
    return "".join(parts)


def _mask_paths(
    mask: np.ndarray,
    *,
    min_area: float,
    min_hole_area: float,
    epsilon: float,
) -> str:
    """Trace a binary mask into even-odd SVG subpaths (holes preserved)."""
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    chunks: list[str] = []
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] < min_area:
            continue
        component = (labels == label).astype(np.uint8)
        contours, hierarchy = cv2.findContours(
            component, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE
        )
        if hierarchy is None:
            continue
        for index, contour in enumerate(contours):
            is_hole = hierarchy[0][index][3] != -1
            area = abs(cv2.contourArea(contour))
            if is_hole and area < min_hole_area:
                continue
            if not is_hole and area < min_area:
                continue
            approx = cv2.approxPolyDP(contour, epsilon, True).reshape(-1, 2)
            if len(approx) < 3:
                continue
            path = _smooth_path(approx, closed=True)
            if path:
                chunks.append(path)
    return " ".join(chunks)


def build_heart_svg() -> str:
    image = cv2.imread(str(SOURCE), cv2.IMREAD_GRAYSCALE)
    if image is None:
        raise SystemExit(f"Could not read {SOURCE}")

    blurred = cv2.GaussianBlur(image, (7, 7), 1.9)

    # Outer silhouette: the largest bright connected shape (background is ~18).
    silhouette = (blurred > 25).astype(np.uint8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    silhouette = cv2.morphologyEx(silhouette, cv2.MORPH_OPEN, kernel)
    silhouette = cv2.morphologyEx(
        silhouette, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    )
    count, labels, stats, _ = cv2.connectedComponentsWithStats(silhouette, 8)
    if count <= 1:
        raise SystemExit("No heart silhouette found in the source image")
    largest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    silhouette = (labels == largest).astype(np.uint8)
    contours, _ = cv2.findContours(silhouette, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    silhouette_filled = np.zeros_like(silhouette)
    cv2.drawContours(silhouette_filled, contours, -1, 1, -1)

    # Crop closely around the heart, keeping a small breathing margin.
    ys, xs = np.where(silhouette_filled > 0)
    pad = 24
    x0, x1 = max(0, int(xs.min()) - pad), min(image.shape[1], int(xs.max()) + pad + 1)
    y0, y1 = max(0, int(ys.min()) - pad), min(image.shape[0], int(ys.max()) + pad + 1)
    width, height = x1 - x0, y1 - y0

    def cropped(mask: np.ndarray) -> np.ndarray:
        return mask[y0:y1, x0:x1]

    sil = cropped(silhouette_filled)
    blurred_crop = cropped(blurred)
    inside = sil.astype(bool)
    detail_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))

    def clean(mask: np.ndarray) -> np.ndarray:
        return cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, detail_kernel)

    base = _mask_paths(sil, min_area=500, min_hole_area=200, epsilon=1.4)
    shadow = clean(((blurred_crop < 35) & inside).astype(np.uint8))
    light = clean(((blurred_crop >= 53) & inside).astype(np.uint8))
    detail = clean(((blurred_crop >= 64) & inside).astype(np.uint8))

    shadow_path = _mask_paths(shadow, min_area=110, min_hole_area=40, epsilon=1.0)
    light_path = _mask_paths(light, min_area=110, min_hole_area=40, epsilon=0.9)
    detail_path = _mask_paths(detail, min_area=70, min_hole_area=25, epsilon=0.8)

    style = """
    .heart__base { fill: var(--heart-base, #383c43); stroke: var(--heart-shadow, #0b0d11); stroke-opacity: .35; stroke-width: 2; stroke-linejoin: round; }
    .heart__shadow { fill: var(--heart-shadow, #0b0d11); fill-rule: evenodd; fill-opacity: .56; }
    .heart__light { fill: var(--heart-light, #f4f4f5); fill-rule: evenodd; fill-opacity: .12; }
    .heart__detail { fill: var(--heart-detail, #fafafa); fill-rule: evenodd; fill-opacity: .24; }
    """.strip()

    return f"""<svg xmlns="http://www.w3.org/2000/svg" class="heart" viewBox="0 0 {width} {height}" role="img" aria-label="Сердце — кардио-нагрузка">
  <style>
{indent(style, 4)}
  </style>
  <path class="heart__base" d="{base}"/>
  <path class="heart__shadow" d="{shadow_path}"/>
  <path class="heart__light" d="{light_path}"/>
  <path class="heart__detail" d="{detail_path}"/>
</svg>
"""


def indent(text: str, spaces: int) -> str:
    prefix = " " * spaces
    return "\n".join(prefix + line if line else line for line in text.splitlines())


def main() -> None:
    svg = build_heart_svg()
    OUTPUT.write_text(svg, encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(ROOT)} ({len(svg):,} bytes)")


if __name__ == "__main__":
    main()
