#!/usr/bin/env python3
"""Generate the standalone SVG assets for the workout muscle-load body map.

Two views (`front` / `back`) share one coordinate system (viewBox 0 0 600 1000)
and expose every muscle group as <g data-muscle="..."> with data-region paths.
The geometry is traced from the reference art and stored in
`body_map_geometry.json` (right half only; the left half is mirrored with
transform="translate(600 0) scale(-1 1)").  Colouring stays at the level of the
app's muscle groups: all paths inside a group take the parent's data-level.

Run from the app directory (`mylofi/`):
    python3 scripts/generate_body_map_svg.py
"""
from __future__ import annotations

import importlib.util
import json
import math
from pathlib import Path
from xml.sax.saxutils import escape

WIDTH, HEIGHT = 600, 1000
HERE = Path(__file__).resolve().parent
OUT_DIR = HERE.parent / "static" / "images" / "body-map"
GEOMETRY = json.loads((HERE / "body_map_geometry.json").read_text(encoding="utf-8"))
GEOMETRY_FEMALE = json.loads(
    (HERE / "body_map_geometry_female.json").read_text(encoding="utf-8")
)
GEOMETRIES = {"male": GEOMETRY, "female": GEOMETRY_FEMALE}


def _geometry(gender: str = "male") -> dict:
    return GEOMETRIES[gender]


def _load_muscle_map():
    """Load the dependency-free registry module without importing the app."""
    path = HERE.parent / "app" / "services" / "muscle_map.py"
    spec = importlib.util.spec_from_file_location("_mylofi_muscle_map", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


MUSCLE_MAP = _load_muscle_map()

MUSCLE_LABELS = {
    slug: MUSCLE_MAP.MUSCLE_GROUPS[slug] for slug in MUSCLE_MAP.BODY_MUSCLE_GROUPS
}

# Sample loads for the preview sheet only.
DEMO_LEVELS = {
    "chest": 4,
    "shoulders": 3,
    "biceps": 2,
    "forearms": 1,
    "abs": 3,
    "quadriceps": 2,
    "calves": 1,
    "back": 2,
    "triceps": 4,
    "glutes": 1,
    "hamstrings": 2,
}

STYLE = """
    .body-map {
      --bm-base: var(--bm-base-color, #25272b);
      --bm-outline: var(--bm-outline-color, #363b42);
      --bm-soft: var(--bm-soft-color, #383c43);
      --bm-hair: var(--bm-hair-color, #31353b);
      --bm-detail: var(--bm-detail-color, #14161a);
      --bm-line: var(--bm-line-color, #b9bfc9);
      --bm-level-0: var(--bm-level-0-color, #3f4348);
      --bm-level-1: var(--bm-level-1-color, #1f5045);
      --bm-level-2: var(--bm-level-2-color, #2c7c59);
      --bm-level-3: var(--bm-level-3-color, #60b34f);
      --bm-level-4: var(--bm-level-4-color, #b4ed4d);
      --bm-state-ready: var(--bm-state-ready-color, #2c7c59);
      --bm-state-recovering: var(--bm-state-recovering-color, #7c7a2c);
      --bm-state-fatigued: var(--bm-state-fatigued-color, #b26a2c);
      --bm-state-high_fatigue: var(--bm-state-high-fatigue-color, #b23b3b);
      --bm-state-no_data: var(--bm-state-no-data-color, #3f4348);
      --bm-state-below_target: var(--bm-state-below-target-color, #b48a2c);
      --bm-state-within_target: var(--bm-state-within-target-color, #2c7c59);
      --bm-state-above_target: var(--bm-state-above-target-color, #7c5cc4);
      --bm-state-insufficient_data: var(--bm-state-insufficient-data-color, #5a5f68);
      --bm-path-opacity: var(--bm-stroke-opacity, .2);
      --bm-line-opacity: var(--bm-detail-opacity, .2);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .body-map__base {
      fill: var(--bm-base);
      stroke: var(--bm-outline);
      stroke-width: 1;
      stroke-linejoin: round;
    }
    .body-map__hair {
      fill: var(--bm-hair);
      stroke: var(--bm-outline);
      stroke-width: .8;
      stroke-linejoin: round;
    }
    .body-map__soft {
      fill: var(--bm-soft);
      stroke: var(--bm-line);
      stroke-opacity: var(--bm-path-opacity);
      stroke-width: .72;
      stroke-linejoin: round;
    }
    .body-map__line {
      fill: none;
      stroke: var(--bm-line);
      stroke-width: .55;
      stroke-linecap: round;
      stroke-linejoin: round;
      opacity: var(--bm-line-opacity);
    }
    .body-map__group {
      cursor: pointer;
      outline: none;
    }
    .body-map__group path {
      fill: var(--bm-level-0);
      stroke: var(--bm-line);
      stroke-opacity: var(--bm-path-opacity);
      stroke-width: .8;
      stroke-linejoin: round;
      transition: fill .25s ease;
    }
    .body-map__group[data-level="1"] path,
    .body-map__group path[data-level="1"] { fill: var(--bm-level-1); }
    .body-map__group[data-level="2"] path,
    .body-map__group path[data-level="2"] { fill: var(--bm-level-2); }
    .body-map__group[data-level="3"] path,
    .body-map__group path[data-level="3"] { fill: var(--bm-level-3); }
    .body-map__group[data-level="4"] path,
    .body-map__group path[data-level="4"] { fill: var(--bm-level-4); }
    .body-map__group path[data-state="ready"] { fill: var(--bm-state-ready); }
    .body-map__group path[data-state="recovering"] { fill: var(--bm-state-recovering); }
    .body-map__group path[data-state="fatigued"] { fill: var(--bm-state-fatigued); }
    .body-map__group path[data-state="high_fatigue"] { fill: var(--bm-state-high_fatigue); }
    .body-map__group path[data-state="no_data"] { fill: var(--bm-state-no_data); }
    .body-map__group path[data-state="below_target"] { fill: var(--bm-state-below_target); }
    .body-map__group path[data-state="within_target"] { fill: var(--bm-state-within_target); }
    .body-map__group path[data-state="above_target"] { fill: var(--bm-state-above_target); }
    .body-map__group path[data-state="insufficient_data"] { fill: var(--bm-state-insufficient_data); }
    .body-map__group path[data-state="below_target"],
    .body-map__group path[data-state="high_fatigue"] {
      stroke-dasharray: 2 2;
    }
    .body-map__group path[data-region="glute_medius"],
    .body-map__group path[data-region="trapezius"],
    .body-map__group path[data-region="trapezius_front"],
    .body-map__group path[data-region="erectors"] { filter: brightness(.94); }
    .body-map__group:focus-visible path,
    .body-map__group:focus path {
      outline: none;
    }
    .body-map__group:focus-visible {
      outline: none;
    }
    .body-map__group:focus-visible path:first-child,
    .body-map__group:focus path:first-child {
      stroke: var(--bm-select-color, #f4f4f5);
      stroke-opacity: .9;
      stroke-width: 1.4;
      vector-effect: non-scaling-stroke;
    }
    .body-map__group path.is-selected,
    .body-map__group path[data-selected="true"] {
      stroke: var(--bm-select-color, #a3e635);
      stroke-opacity: 1;
      stroke-width: 1.8;
      vector-effect: non-scaling-stroke;
    }
    .body-map__group path.is-selected[data-state="below_target"],
    .body-map__group path.is-selected[data-state="high_fatigue"],
    .body-map__group path[data-selected="true"][data-state="below_target"],
    .body-map__group path[data-selected="true"][data-state="high_fatigue"] {
      stroke-dasharray: 2 2;
    }
    .body-map__title { fill: #e4e4e7; font-size: 15px; font-weight: 600; }
    .body-map__caption { fill: #a1a1aa; font-size: 11px; }
    .body-map__legend-text { fill: #a1a1aa; font-size: 11px; }
    @media (prefers-reduced-motion: reduce) {
      .body-map__group path { transition: none; }
    }
"""

FRONT_ORDER = ["calves", "quadriceps", "abs", "back", "chest", "shoulders", "biceps", "forearms"]
BACK_ORDER = ["calves", "hamstrings", "back", "glutes", "shoulders", "triceps", "forearms"]

MIRROR = ' transform="translate(600 0) scale(-1 1)"'


# ---------------------------------------------------------------------------
# Smooth closed outlines (centripetal Catmull-Rom -> cubic Bezier)
# ---------------------------------------------------------------------------

def _fmt(v: float) -> str:
    return f"{v:.1f}".removesuffix(".0")


def smooth_closed_path(pts: list[list[float]]) -> str:
    """Convert a closed polygon into a smooth closed cubic Bezier path."""
    n = len(pts)
    if n < 3:
        return ""
    # Drop duplicate closing point and near-duplicate neighbours.
    cleaned: list[tuple[float, float]] = []
    for x, y in pts:
        if not cleaned or math.hypot(x - cleaned[-1][0], y - cleaned[-1][1]) > 0.3:
            cleaned.append((float(x), float(y)))
    if len(cleaned) > 1 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) <= 0.3:
        cleaned.pop()
    n = len(cleaned)
    if n < 3:
        return ""

    def dist(a, b):
        return max(math.hypot(a[0] - b[0], a[1] - b[1]), 0.01)

    parts = [f"M{_fmt(cleaned[0][0])} {_fmt(cleaned[0][1])}"]
    for i in range(n):
        p0 = cleaned[(i - 1) % n]
        p1 = cleaned[i]
        p2 = cleaned[(i + 1) % n]
        p3 = cleaned[(i + 2) % n]
        t01 = math.sqrt(dist(p0, p1))
        t12 = math.sqrt(dist(p1, p2))
        t23 = math.sqrt(dist(p2, p3))
        k1 = t12 / (3.0 * (t01 + t12))
        k2 = t12 / (3.0 * (t12 + t23))
        c1x = p1[0] + (p2[0] - p0[0]) * k1
        c1y = p1[1] + (p2[1] - p0[1]) * k1
        c2x = p2[0] - (p3[0] - p1[0]) * k2
        c2y = p2[1] - (p3[1] - p1[1]) * k2
        parts.append(
            f"C{_fmt(c1x)} {_fmt(c1y)} {_fmt(c2x)} {_fmt(c2y)} {_fmt(p2[0])} {_fmt(p2[1])}"
        )
    parts.append("Z")
    return "".join(parts)


def open_path(pts: list[list[float]]) -> str:
    """Open smooth polyline (no closing segment)."""
    n = len(pts)
    if n < 2:
        return ""
    pts = [(float(x), float(y)) for x, y in pts]
    if n == 2:
        return f"M{_fmt(pts[0][0])} {_fmt(pts[0][1])}L{_fmt(pts[1][0])} {_fmt(pts[1][1])}"
    ext = [(2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1])] + pts + [
        (2 * pts[-1][0] - pts[-2][0], 2 * pts[-1][1] - pts[-2][1])
    ]
    parts = [f"M{_fmt(pts[0][0])} {_fmt(pts[0][1])}"]
    for i in range(1, n):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        t01 = math.sqrt(max(math.hypot(p0[0] - p1[0], p0[1] - p1[1]), 0.01))
        t12 = math.sqrt(max(math.hypot(p1[0] - p2[0], p1[1] - p2[1]), 0.01))
        t23 = math.sqrt(max(math.hypot(p2[0] - p3[0], p2[1] - p3[1]), 0.01))
        k1 = t12 / (3.0 * (t01 + t12))
        k2 = t12 / (3.0 * (t12 + t23))
        c1x = p1[0] + (p2[0] - p0[0]) * k1
        c1y = p1[1] + (p2[1] - p0[1]) * k1
        c2x = p2[0] - (p3[0] - p1[0]) * k2
        c2y = p2[1] - (p3[1] - p1[1]) * k2
        parts.append(
            f"C{_fmt(c1x)} {_fmt(c1y)} {_fmt(c2x)} {_fmt(c2y)} {_fmt(p2[0])} {_fmt(p2[1])}"
        )
    return "".join(parts)


# ---------------------------------------------------------------------------
# Neutral head / hair / face / limb details (right side unless noted)
# ---------------------------------------------------------------------------

HAIR_FRONT = [
    (253.5, 84), (253.5, 68), (255, 54), (260, 42), (270, 31), (284, 23),
    (300, 20), (316, 23), (332, 32), (342, 44), (346, 56), (346.5, 68),
    (345, 84), (343, 89), (339, 89), (339, 80), (337, 70), (335, 64),
    (328, 58), (318, 55), (308, 54), (300, 54), (292, 54), (282, 55),
    (272, 58), (267, 64), (263, 72), (261, 80), (260, 89), (255, 89),
]
HAIR_BACK = [
    (253, 72), (253, 56), (260, 42), (270, 31), (284, 23), (300, 20),
    (316, 23), (332, 32), (342, 44), (346, 56), (346.5, 68), (345, 84),
    (342, 96), (340, 110), (338, 124), (332, 130), (322, 131),
    (310, 129), (300, 127), (290, 129), (278, 131), (268, 130), (262, 124),
    (260, 110), (258, 96), (255.5, 86),
]

HAIR_LINES = [
    [(264, 40), (276, 30), (292, 25)],
    [(270, 48), (282, 38), (298, 32)],
    [(336, 48), (326, 38), (310, 32)],
    [(276, 44), (288, 36), (302, 33)],
]

# Finger / palm creases on the right hand (front view / back view).
HAND_FRONT = [
    [(439, 508), (441, 520), (443, 534)],
    [(453, 552), (459, 544), (463, 535)],
    [(447, 561), (450, 566)],
    [(437, 538), (436, 545)],
]
HAND_BACK = [
    [(436, 512), (438, 526), (437, 542)],
    [(447, 556), (455, 549), (460, 540)],
    [(442, 563), (445, 570)],
]
FOOT_FRONT = [
    [(344, 928), (354, 935), (366, 937), (378, 933)],
    [(352, 960), (353, 968), (355, 975)],
    [(365, 962), (366, 971), (368, 977)],
    [(375, 960), (377, 969), (379, 975)],
    [(386, 960), (388, 967), (390, 973)],
]
FOOT_BACK = [
    [(342, 922), (352, 930), (364, 930)],
    [(347, 940), (358, 944), (370, 941)],
    [(360, 956), (366, 968), (368, 974)],
]


def mirrored_attr(side: str) -> str:
    return MIRROR if side == "left" else ""


def path_tag(d: str, region: str, side: str, indent: str = "      ") -> str:
    return (
        f'{indent}<path data-region="{region}" data-side="{side}" '
        f'd="{d}"{mirrored_attr(side)}/>'
    )


def base_detail_right(view: str, gender: str = "male") -> list[str]:
    lines: list[str] = []
    if gender == "female":
        # The traced female art has its own hands/feet/hairline; the male
        # decorative crease strokes don't line up with the female figure.
        return lines
    # The mannequin face is intentionally featureless: stylised eyes, brows
    # and lips read as uncanny at map scale, so the head relies on the clean
    # silhouette and hair shape only.
    if view == "front":
        hand = HAND_FRONT
        foot = FOOT_FRONT
    else:
        hand = HAND_BACK
        foot = FOOT_BACK
    for pts in HAIR_LINES:
        d = open_path(pts)
        lines.append(f'    <path class="body-map__line" d="{d}"/>')
        lines.append(f'    <path class="body-map__line" d="{d}"{MIRROR}/>')
    for pts in hand + foot:
        d = open_path(pts)
        lines.append(f'    <path class="body-map__line" d="{d}"/>')
        lines.append(f'    <path class="body-map__line" d="{d}"{MIRROR}/>')
    return lines


def build_base(view: str, gender: str = "male") -> str:
    data = _geometry(gender)[view]
    parts = [
        '  <g class="body-map__base-layer" aria-hidden="true">',
        f'    <path class="body-map__base" d="{smooth_closed_path(data["silhouette"])}"/>',
    ]
    hair = data.get("hair") or (HAIR_FRONT if view == "front" else HAIR_BACK)
    parts.append(f'    <path class="body-map__hair" d="{smooth_closed_path(hair)}"/>')
    parts.extend(base_detail_right(view, gender=gender))
    for region, polys in data["soft"]:
        for pts in polys:
            d = smooth_closed_path(pts)
            parts.append(f'    <path class="body-map__soft" data-region="{region}" d="{d}"/>')
            parts.append(f'    <path class="body-map__soft" data-region="{region}" d="{d}"{MIRROR}/>')
    parts.append("  </g>")
    return "\n".join(parts)


def build_muscles(
    view: str,
    levels: dict[str, int] | None = None,
    gender: str = "male",
) -> str:
    data = _geometry(gender)[view]
    order = FRONT_ORDER if view == "front" else BACK_ORDER
    level_map = levels or {}
    lines = ['  <g class="body-map__muscles">']
    for slug in order:
        regions_list = data["groups"][slug]
        level = int(level_map.get(slug, 0))
        label = escape(MUSCLE_LABELS[slug])
        lines.append(
            f'    <g class="body-map__group" data-muscle="{slug}" '
            f'data-level="{level}" tabindex="0" role="button" '
            f'aria-label="{label}" data-label="{label}">'
        )
        lines.append(f"      <title>{label}</title>")
        for region, polys in regions_list:
            for pts in polys:
                d = smooth_closed_path(pts)
                lines.append(path_tag(d, region, "right"))
                lines.append(path_tag(d, region, "left"))
        lines.append("    </g>")
    lines.append("  </g>")
    return "\n".join(lines)


def build_svg(
    view: str,
    levels: dict[str, int] | None = None,
    gender: str = "male",
) -> str:
    if gender == "female":
        label = "Женское тело спереди" if view == "front" else "Женское тело сзади"
        classes = f"body-map body-map--{view} body-map--female"
    else:
        label = "Тело спереди" if view == "front" else "Тело сзади"
        classes = f"body-map body-map--{view}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" class="{classes}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}" role="group" aria-labelledby="title-{view} desc-{view}">\n'
        f'  <title id="title-{view}">Карта нагрузки мышц — {label.lower()}</title>\n'
        f'  <desc id="desc-{view}">Интерактивная схема тела: {label.lower()}. '
        "Области мышц окрашиваются по уровню нагрузки от 0 до 4.</desc>\n"
        "  <style>\n"
        + STYLE
        + "  </style>\n"
        + build_base(view, gender=gender)
        + "\n"
        + build_muscles(view, levels, gender=gender)
        + "\n</svg>\n"
    )


def build_preview(gender: str = "male") -> str:
    legend_items = [
        (0, "Нет нагрузки"),
        (1, "Мало"),
        (2, "Средне"),
        (3, "Много"),
        (4, "Очень много"),
    ]
    legend = []
    for i, (level, text) in enumerate(legend_items):
        x = 46 + i * 150
        legend.append(
            f'    <rect x="{x}" y="1062" width="14" height="14" rx="4" '
            f'class="body-map__swatch" data-level="{level}"/>'
        )
        legend.append(
            f'    <text x="{x + 22}" y="1074" class="body-map__legend-text">{escape(text)}</text>'
        )
    front_inner = build_base("front", gender=gender) + "\n" + build_muscles(
        "front", DEMO_LEVELS, gender=gender
    )
    back_inner = build_base("back", gender=gender) + "\n" + build_muscles(
        "back", DEMO_LEVELS, gender=gender
    )
    extra_css = """
    .body-map__paper { fill: #0d0e10; }
    .body-map__swatch { fill: var(--bm-level-0); stroke: var(--bm-line); stroke-opacity: .25; stroke-width: 1; }
    .body-map__swatch[data-level="1"] { fill: var(--bm-level-1); }
    .body-map__swatch[data-level="2"] { fill: var(--bm-level-2); }
    .body-map__swatch[data-level="3"] { fill: var(--bm-level-3); }
    .body-map__swatch[data-level="4"] { fill: var(--bm-level-4); }
"""
    if gender == "female":
        svg_class = "body-map body-map--preview body-map--female"
        preview_title = "Карта нагрузки мышц — женское превью"
        preview_heading = "Карта нагрузки мышц — женское превью"
    else:
        svg_class = "body-map body-map--preview"
        preview_title = "Карта нагрузки мышц — превью спереди и сзади"
        preview_heading = "Карта нагрузки мышц — превью"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" class="{svg_class}" '
        'viewBox="0 0 1200 1100" role="img" aria-labelledby="preview-title">\n'
        f'  <title id="preview-title">{preview_title}</title>\n'
        "  <style>\n"
        + STYLE
        + extra_css
        + "  </style>\n"
        '  <rect class="body-map__paper" x="0" y="0" width="1200" height="1100"/>\n'
        f'  <text x="46" y="38" class="body-map__title">{preview_heading}</text>\n'
        '  <text x="46" y="58" class="body-map__caption">Слева — вид спереди, справа — вид сзади. Цвет задаётся через data-level на группе data-muscle.</text>\n'
        '  <g class="body-map__figure body-map__figure--front" transform="translate(0 68)">\n'
        + front_inner
        + "\n  </g>\n"
        '  <g class="body-map__figure body-map__figure--back" transform="translate(600 68)">\n'
        + back_inner
        + "\n  </g>\n"
        '  <text x="46" y="1052" class="body-map__caption">Вид спереди</text>\n'
        '  <text x="646" y="1052" class="body-map__caption">Вид сзади</text>\n'
        + "\n".join(legend)
        + "\n</svg>\n"
    )


# ---------------------------------------------------------------------------
# Standalone muscle-zone previews: cropped body context + glowing target zone
# ---------------------------------------------------------------------------

ZONE_STYLE = """
    .muscle-zone .muscle-zone__target path {
      fill: var(--mz-zone, #b5ed4f);
      stroke: var(--mz-zone-stroke, #f2ffd9);
      stroke-opacity: .92;
      stroke-width: 1.2;
      stroke-linejoin: round;
      vector-effect: non-scaling-stroke;
      filter: drop-shadow(0 0 10px rgba(180, 237, 77, .72))
              drop-shadow(0 0 24px rgba(150, 230, 75, .42));
    }
"""


def _group_shapes(
    view: str, slug: str, gender: str = "male"
) -> list[tuple[str, list[list[float]]]]:
    shapes: list[tuple[str, list[list[float]]]] = []
    for region, polys in _geometry(gender)[view]["groups"].get(slug, []):
        for pts in polys:
            shapes.append((region, pts))
    return shapes


def _region_shapes(
    view: str, region: str, gender: str = "male"
) -> list[tuple[str, list[list[float]]]]:
    entry = MUSCLE_MAP.MUSCLE_REGIONS[region]
    allowed = set(entry["svg_regions"])
    shapes: list[tuple[str, list[list[float]]]] = []
    for geom_region, polys in _geometry(gender)[view]["groups"].get(entry["group"], []):
        if geom_region not in allowed:
            continue
        for pts in polys:
            shapes.append((geom_region, pts))
    return shapes


# Zone previews crop to the body area around the targeted muscle and keep that
# target centered in the frame. The crop zooms in as far as possible while the
# silhouette inside the frame stays fully within its horizontal bounds (arms and
# hands are never clipped) and the frame stays inside the body vertically. The
# frame aspect matches the portrait preview boxes so the crop fills the
# thumbnail without letterboxing.
ZONE_VIEW_ASPECT = 0.725  # width / height; matches the enlarged preview boxes
ZONE_H_PADDING = 15.0
ZONE_CONTEXT_SCALE = 1.7  # minimum frame height relative to target height


def _shapes_bbox(
    shapes: list[tuple[str, list[list[float]]]],
) -> tuple[float, float, float, float]:
    """Bounding box of the right-side shapes plus their mirrored left copies."""
    xs: list[float] = []
    ys: list[float] = []
    for _region, pts in shapes:
        for point in pts:
            x, y = float(point[0]), float(point[1])
            xs.extend((x, WIDTH - x))
            ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)


def _scanline_x_range(
    poly: list[list[float]], y: float
) -> tuple[float, float] | None:
    xs: list[float] = []
    count = len(poly)
    for index in range(count):
        x1, y1 = poly[index]
        x2, y2 = poly[(index + 1) % count]
        if (y1 <= y < y2) or (y2 <= y < y1):
            t = (y - y1) / (y2 - y1)
            xs.append(x1 + t * (x2 - x1))
    if not xs:
        return None
    return min(xs), max(xs)


def _silhouette_x_bounds(
    view: str, gender: str, y0: float, y1: float
) -> tuple[float, float]:
    poly = _geometry(gender)[view]["silhouette"]
    xs: list[float] = []
    for _x, y in poly:
        if y0 <= y <= y1:
            xs.append(_x)
    for y in range(math.floor(y0), math.ceil(y1) + 1, 2):
        rng = _scanline_x_range(poly, float(y))
        if rng:
            xs.extend(rng)
    if not xs:
        return 0.0, float(WIDTH)
    return min(xs), max(xs)


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _zone_viewbox_values(
    shapes: list[tuple[str, list[list[float]]]],
    *,
    slug: str,
    view: str,
    gender: str = "male",
) -> tuple[float, float, float, float]:
    """Crop around the target with the target centered and body context intact.

    The frame is centered on the target bounding box. It grows only until the
    silhouette across the framed band fits horizontally (with padding) and the
    frame stays inside the body's vertical bounds, so the target ends up as
    large and centered as possible without clipping the person left/right.
    """
    _ = slug
    min_x, min_y, max_x, max_y = _shapes_bbox(shapes)
    target_cx = (min_x + max_x) / 2.0
    target_cy = (min_y + max_y) / 2.0
    target_h = max(max_y - min_y, 1.0)

    height = min(
        float(HEIGHT),
        max(target_h * ZONE_CONTEXT_SCALE, (target_h + 2.0 * ZONE_H_PADDING) / ZONE_VIEW_ASPECT),
    )
    top = 0.0
    xmin, xmax = 0.0, float(WIDTH)
    for _ in range(12):
        top = _clamp(target_cy - height / 2.0, 0.0, float(HEIGHT) - height)
        xmin, xmax = _silhouette_x_bounds(view, gender, top, top + height)
        needed_w = (xmax - xmin) + 2.0 * ZONE_H_PADDING
        needed_h = needed_w / ZONE_VIEW_ASPECT
        if needed_h <= height + 0.25:
            break
        height = min(float(HEIGHT), needed_h)

    width = height * ZONE_VIEW_ASPECT
    # Center horizontally on the target when possible, then nudge only as far
    # as needed so the framed silhouette keeps its horizontal padding.
    left = target_cx - width / 2.0
    min_left = max(0.0, xmax + ZONE_H_PADDING - width)
    max_left = min(float(WIDTH) - width, xmin - ZONE_H_PADDING)
    if min_left <= max_left:
        left = _clamp(left, min_left, max_left)
    else:
        left = _clamp(left, 0.0, float(WIDTH) - width)
    return left, top, width, height


def _bbox_intersects(
    bbox: tuple[float, float, float, float],
    view_box: tuple[float, float, float, float],
) -> bool:
    min_x, min_y, max_x, max_y = bbox
    view_x, view_y, view_w, view_h = view_box
    return (
        min_x < view_x + view_w
        and max_x > view_x
        and min_y < view_y + view_h
        and max_y > view_y
    )


def _group_visible(
    view: str,
    slug: str,
    view_box: tuple[float, float, float, float],
    gender: str = "male",
) -> bool:
    shapes = _group_shapes(view, slug, gender=gender)
    if not shapes:
        return False
    return _bbox_intersects(_shapes_bbox(shapes), view_box)


def build_zone_muscles(
    *,
    view: str,
    kind: str,
    slug: str,
    target_regions: set[str],
    view_box: tuple[float, float, float, float],
    gender: str = "male",
) -> str:
    """Full-detail muscle layer cropped to the zone.

    The original body map is reused so the preview keeps the real silhouette,
    muscle contours and neighbouring detail instead of a simplified mannequin.
    Groups fully outside the crop are omitted to keep the generated asset small.
    """
    data = _geometry(gender)[view]
    order = FRONT_ORDER if view == "front" else BACK_ORDER
    lines = ['  <g class="body-map__muscles">']
    for group_slug in order:
        is_target_group = kind == "group" and group_slug == slug
        if not is_target_group and not _group_visible(
            view, group_slug, view_box, gender=gender
        ):
            continue
        regions_list = data["groups"][group_slug]
        label = escape(MUSCLE_LABELS[group_slug])
        lines.append(
            f'    <g class="body-map__group" data-muscle="{group_slug}" '
            f'data-level="0" aria-label="{label}" data-label="{label}">'
        )
        lines.append(f"      <title>{label}</title>")
        target_paths: list[str] = []
        other_paths: list[str] = []
        for region, polys in regions_list:
            is_target = is_target_group or (
                kind == "region" and region in target_regions
            )
            for pts in polys:
                d = smooth_closed_path(pts)
                if not d:
                    continue
                for side in ("right", "left"):
                    tag = path_tag(d, region, side)
                    if is_target:
                        target_paths.append(tag)
                    else:
                        other_paths.append(tag)
        lines.extend(other_paths)
        if target_paths:
            scope_attr = "data-muscle" if kind == "group" else "data-region"
            lines.append(
                f'      <g class="muscle-zone__target" {scope_attr}="{slug}">'
            )
            lines.extend(target_paths)
            lines.append("      </g>")
        lines.append("    </g>")
    lines.append("  </g>")
    return "\n".join(lines)


def build_muscle_zone_svg(
    *,
    slug: str,
    label: str,
    kind: str,
    view: str,
    shapes: list[tuple[str, list[list[float]]]],
    gender: str = "male",
) -> str:
    """Body-map preview cropped to one highlighted group/region."""
    if not shapes:
        raise ValueError(f"no geometry for {kind} zone: {slug} ({view})")

    title_id = f"muscle-zone-{kind}-{slug}"
    scope_attr = "data-muscle" if kind == "group" else "data-region"
    view_box = _zone_viewbox_values(
        shapes, slug=slug, view=view, gender=gender
    )
    target_regions = {region for region, _pts in shapes}
    view_box_text = " ".join(_fmt(value) for value in view_box)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" '
        f'class="body-map body-map--{view} muscle-zone muscle-zone--{kind}" '
        f'viewBox="{view_box_text}" '
        f'data-kind="{kind}" data-view="{view}" {scope_attr}="{slug}" '
        f'role="img" aria-labelledby="{title_id}">\n'
        f'  <title id="{title_id}">{escape(label)}</title>\n'
        "  <style>\n"
        + STYLE
        + ZONE_STYLE
        + "  </style>\n"
        + build_base(view, gender=gender)
        + "\n"
        + build_zone_muscles(
            view=view,
            kind=kind,
            slug=slug,
            target_regions=target_regions,
            view_box=view_box,
            gender=gender,
        )
        + "\n</svg>\n"
    )


def write_muscle_zones(gender: str = "male") -> list[Path]:
    base_dir = OUT_DIR / "muscles"
    if gender == "female":
        base_dir = base_dir / "female"
    groups_dir = base_dir / "groups"
    regions_dir = base_dir / "regions"
    groups_dir.mkdir(parents=True, exist_ok=True)
    regions_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    expected_groups: set[str] = set()
    expected_regions: set[str] = set()

    for slug in MUSCLE_MAP.BODY_MUSCLE_GROUPS:
        view = MUSCLE_MAP.GROUP_ICON_VIEW[slug]
        svg = build_muscle_zone_svg(
            slug=slug,
            label=MUSCLE_LABELS[slug],
            kind="group",
            view=view,
            shapes=_group_shapes(view, slug, gender=gender),
            gender=gender,
        )
        path = groups_dir / f"{slug}.svg"
        path.write_text(svg, encoding="utf-8")
        written.append(path)
        expected_groups.add(path.name)

    for region, entry in MUSCLE_MAP.MUSCLE_REGIONS.items():
        view = MUSCLE_MAP.REGION_ICON_VIEW[region]
        svg = build_muscle_zone_svg(
            slug=region,
            label=entry["label"],
            kind="region",
            view=view,
            shapes=_region_shapes(view, region, gender=gender),
            gender=gender,
        )
        path = regions_dir / f"{region}.svg"
        path.write_text(svg, encoding="utf-8")
        written.append(path)
        expected_regions.add(path.name)

    # Drop files for removed groups/regions so the folder always mirrors the registry.
    for directory, expected in ((groups_dir, expected_groups), (regions_dir, expected_regions)):
        for existing in directory.glob("*.svg"):
            if existing.name not in expected:
                existing.unlink()

    return written

def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    generated = {
        "body-front.svg": build_svg("front"),
        "body-back.svg": build_svg("back"),
        "body-map-preview.svg": build_preview(),
        "body-front-female.svg": build_svg("front", gender="female"),
        "body-back-female.svg": build_svg("back", gender="female"),
        "body-map-preview-female.svg": build_preview(gender="female"),
    }
    for name, content in generated.items():
        (OUT_DIR / name).write_text(content, encoding="utf-8")
    for name in generated:
        path = OUT_DIR / name
        print(f"wrote {path} ({path.stat().st_size} bytes)")
    zones = write_muscle_zones()
    zones_female = write_muscle_zones(gender="female")
    groups_count = len(MUSCLE_MAP.BODY_MUSCLE_GROUPS)
    regions_count = len(MUSCLE_MAP.MUSCLE_REGIONS)
    print(
        f"wrote {len(zones)} male and {len(zones_female)} female muscle zone previews "
        f"({groups_count} groups, {regions_count} regions)"
    )


if __name__ == "__main__":
    main()
