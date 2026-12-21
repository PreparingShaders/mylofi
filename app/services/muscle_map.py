"""Single source of truth for the workout body map anatomy.

The module maps the 13 catalog muscle groups, 11 body groups rendered by the
SVG body map, canonical anatomical regions exposed by the API, and the geometry
region slugs embedded in ``body-front.svg`` / ``body-back.svg``.

It stays dependency-free (stdlib only) so the SVG generator and the contract
tests can inspect the same data without importing the web application.
"""

from __future__ import annotations

from typing import Dict, Tuple

MUSCLE_REGISTRY_VERSION = 2

# Old single-region chest slug from registry v1. Kept only for backward
# compatibility with persisted snapshots and legacy API clients; new data must
# use the three pectoralis-major heads below.
LEGACY_REGION_ALIASES: Dict[str, str] = {"chest_pectoral": "chest_sternocostal"}


def normalize_region_key(region: str | None) -> str | None:
    if not region:
        return region
    return LEGACY_REGION_ALIASES.get(region, region)

# Catalog groups: 11 body areas + full_body + cardio.
MUSCLE_GROUPS: Dict[str, str] = {
    "quadriceps": "Квадрицепсы",
    "hamstrings": "Бицепсы бедра",
    "glutes": "Ягодицы",
    "calves": "Икры",
    "chest": "Грудь",
    "back": "Спина",
    "shoulders": "Плечи",
    "biceps": "Бицепсы",
    "triceps": "Трицепсы",
    "abs": "Пресс",
    "forearms": "Предплечья",
    "full_body": "Полное тело",
    "cardio": "Кардио",
}

MUSCLE_GROUP_ORDER: Tuple[str, ...] = (
    "chest",
    "back",
    "shoulders",
    "biceps",
    "triceps",
    "forearms",
    "abs",
    "quadriceps",
    "hamstrings",
    "glutes",
    "calves",
    "full_body",
    "cardio",
)

BODY_MUSCLE_GROUPS: Tuple[str, ...] = (
    "chest",
    "back",
    "shoulders",
    "biceps",
    "triceps",
    "forearms",
    "abs",
    "quadriceps",
    "hamstrings",
    "glutes",
    "calves",
)

CATALOG_MUSCLE_GROUPS: Dict[str, str] = dict(MUSCLE_GROUPS)

ROLE_STIMULUS_WEIGHT: Dict[str, float] = {"primary": 1.0, "secondary": 0.5}
LOAD_LEVEL_THRESHOLDS: Tuple[float, float, float] = (4.0, 8.0, 12.0)

# Cardio has no stimulus sets: its weekly load is completed cardio minutes.
# The 0..4 scale and 120-180 min weekly target are configurable product
# heuristics (moderate cardio), not a medical prescription.
CARDIO_LOAD_LEVEL_MINUTES: Tuple[float, float, float] = (60.0, 120.0, 180.0)
CARDIO_WEEKLY_TARGET_MINUTES: Tuple[float, float] = (120.0, 180.0)

# Mini body-map zone previews (silhouette + highlighted group/region) generated
# by scripts/generate_body_map_svg.py into
# static/images/body-map/muscles/{groups,regions}/<slug>.svg.
MUSCLE_ICON_DIR = "/static/images/body-map/muscles"
MUSCLE_ICON_DIR_FEMALE = "/static/images/body-map/muscles/female"

# Views from which each standalone icon is cut. Dual-view groups/regions pick
# the view where the muscle is most recognisable.
GROUP_ICON_VIEW: Dict[str, str] = {
    "chest": "front",
    "back": "back",
    "shoulders": "front",
    "biceps": "front",
    "triceps": "back",
    "forearms": "front",
    "abs": "front",
    "quadriceps": "front",
    "hamstrings": "back",
    "glutes": "back",
    "calves": "back",
}

REGION_ICON_VIEW: Dict[str, str] = {
    "chest_clavicular": "front",
    "chest_sternocostal": "front",
    "chest_abdominal": "front",
    "trapezius": "back",
    "lats": "back",
    "erectors": "back",
    "teres_major": "back",
    "deltoid_anterior": "front",
    "deltoid_lateral": "front",
    "deltoid_posterior": "back",
    "biceps": "front",
    "triceps_lateral": "back",
    "triceps_long": "back",
    "forearm_flexors": "front",
    "forearm_extensors": "front",
    "brachioradialis": "front",
    "rectus_abdominis": "front",
    "obliques": "front",
    "serratus": "front",
    "quadriceps_rectus": "front",
    "quadriceps_medialis": "front",
    "quadriceps_lateralis": "front",
    "adductors": "front",
    "hamstrings_medial": "back",
    "hamstrings_mid": "back",
    "hamstrings_lateral": "back",
    "glute_maximus": "back",
    "glute_medius": "back",
    "calves_medialis": "back",
    "calves_lateralis": "back",
    "soleus": "back",
    "fibularis": "front",
}

# Canonical anatomical regions. A canonical region belongs to exactly one body
# group and may combine several geometric SVG paths (e.g. four ab segments).
MUSCLE_REGIONS: Dict[str, dict] = {
    # Chest — pectoralis major split into clavicular, sternocostal and
    # abdominal heads (upper / middle / lower).
    "chest_clavicular": {
        "group": "chest",
        "label": "Верхний пучок груди (ключичный)",
        "svg_regions": ("chest_clavicular",),
        "balance_tracked": False,
    },
    "chest_sternocostal": {
        "group": "chest",
        "label": "Средний пучок груди (грудино-рёберный)",
        "svg_regions": ("chest_sternocostal",),
        "balance_tracked": False,
    },
    "chest_abdominal": {
        "group": "chest",
        "label": "Нижний пучок груди (брюшной)",
        "svg_regions": ("chest_abdominal",),
        "balance_tracked": False,
    },
    # Back
    "trapezius": {
        "group": "back",
        "label": "Трапеция",
        "svg_regions": ("trapezius", "trapezius_front"),
        "balance_tracked": False,
    },
    "lats": {
        "group": "back",
        "label": "Широчайшие мышцы",
        "svg_regions": ("lats",),
        "balance_tracked": False,
    },
    "erectors": {
        "group": "back",
        "label": "Разгибатели спины",
        "svg_regions": ("erectors",),
        "balance_tracked": False,
    },
    "teres_major": {
        "group": "back",
        "label": "Большая круглая мышца",
        "svg_regions": ("teres_major",),
        "balance_tracked": False,
    },
    # Shoulders
    "deltoid_anterior": {
        "group": "shoulders",
        "label": "Передняя дельта",
        "svg_regions": ("deltoid_anterior",),
        "balance_tracked": True,
    },
    "deltoid_lateral": {
        "group": "shoulders",
        "label": "Средняя дельта",
        "svg_regions": ("deltoid_lateral",),
        "balance_tracked": True,
    },
    "deltoid_posterior": {
        "group": "shoulders",
        "label": "Задняя дельта",
        "svg_regions": ("deltoid_posterior",),
        "balance_tracked": True,
    },
    # Biceps / triceps
    "biceps": {
        "group": "biceps",
        "label": "Бицепс",
        "svg_regions": ("biceps", "brachialis"),
        "balance_tracked": False,
    },
    "triceps_lateral": {
        "group": "triceps",
        "label": "Трицепс (латеральная головка)",
        "svg_regions": ("triceps_lateral",),
        "balance_tracked": False,
    },
    "triceps_long": {
        "group": "triceps",
        "label": "Трицепс (длинная головка)",
        "svg_regions": ("triceps_long",),
        "balance_tracked": False,
    },
    # Forearms
    "forearm_flexors": {
        "group": "forearms",
        "label": "Сгибатели предплечья",
        "svg_regions": (
            "forearm_flexors",
            "forearm_flexor_ulnaris",
            "forearm_flexors_back",
            "forearm_flexors_deep_back",
            "forearm_ulnaris_back",
        ),
        "balance_tracked": False,
    },
    "forearm_extensors": {
        "group": "forearms",
        "label": "Разгибатели предплечья",
        "svg_regions": (
            "forearm_extensors",
            "forearm_extensors_back",
            "forearm_extensors_outer_back",
        ),
        "balance_tracked": False,
    },
    "brachioradialis": {
        "group": "forearms",
        "label": "Плечелучевая мышца",
        "svg_regions": ("forearm_brachioradialis", "forearm_brachioradialis_back"),
        "balance_tracked": False,
    },
    # Abs / core
    "rectus_abdominis": {
        "group": "abs",
        "label": "Прямая мышца пресса",
        "svg_regions": (
            "abs_segment_1",
            "abs_segment_2",
            "abs_segment_3",
            "abs_segment_4",
        ),
        "balance_tracked": True,
    },
    "obliques": {
        "group": "abs",
        "label": "Косые мышцы пресса",
        "svg_regions": ("obliques",),
        "balance_tracked": True,
    },
    "serratus": {
        "group": "abs",
        "label": "Зубчатая мышца",
        "svg_regions": ("serratus_1", "serratus_2", "serratus_3"),
        "balance_tracked": False,
    },
    # Quadriceps
    "quadriceps_rectus": {
        "group": "quadriceps",
        "label": "Прямая мышца бедра",
        "svg_regions": ("quadriceps_rectus",),
        "balance_tracked": False,
    },
    "quadriceps_medialis": {
        "group": "quadriceps",
        "label": "Медиальная широкая мышца",
        "svg_regions": ("quadriceps_medialis",),
        "balance_tracked": False,
    },
    "quadriceps_lateralis": {
        "group": "quadriceps",
        "label": "Латеральная широкая мышца",
        "svg_regions": ("quadriceps_lateralis",),
        "balance_tracked": False,
    },
    "adductors": {
        "group": "quadriceps",
        "label": "Приводящие мышцы",
        "svg_regions": ("adductors",),
        "balance_tracked": False,
    },
    # Hamstrings
    "hamstrings_medial": {
        "group": "hamstrings",
        "label": "Бицепс бедра (медиальная часть)",
        "svg_regions": ("hamstrings_medial",),
        "balance_tracked": False,
    },
    "hamstrings_mid": {
        "group": "hamstrings",
        "label": "Бицепс бедра (средняя часть)",
        "svg_regions": ("hamstrings_mid",),
        "balance_tracked": False,
    },
    "hamstrings_lateral": {
        "group": "hamstrings",
        "label": "Бицепс бедра (латеральная часть)",
        "svg_regions": ("hamstrings_lateral",),
        "balance_tracked": False,
    },
    # Glutes
    "glute_maximus": {
        "group": "glutes",
        "label": "Большая ягодичная",
        "svg_regions": ("glute_maximus", "glute_maximus_lower"),
        "balance_tracked": False,
    },
    "glute_medius": {
        "group": "glutes",
        "label": "Средняя ягодичная",
        "svg_regions": ("glute_medius",),
        "balance_tracked": False,
    },
    # Calves
    "calves_medialis": {
        "group": "calves",
        "label": "Икроножная (медиальная головка)",
        "svg_regions": ("calves_medialis", "gastrocnemius_medialis"),
        "balance_tracked": False,
    },
    "calves_lateralis": {
        "group": "calves",
        "label": "Икроножная (латеральная головка)",
        "svg_regions": ("calves_lateralis", "gastrocnemius_lateralis"),
        "balance_tracked": False,
    },
    "soleus": {
        "group": "calves",
        "label": "Камбаловидная",
        "svg_regions": ("soleus",),
        "balance_tracked": False,
    },
    "fibularis": {
        "group": "calves",
        "label": "Малоберцовая",
        "svg_regions": ("fibularis",),
        "balance_tracked": False,
    },
}

# Geometry regions that describe non-target detail (neck/scapula surfaces) are
# deliberately group-only: they still belong to a body group in the SVG, but are
# not offered as a canonical training target.
GROUP_ONLY_SVG_REGIONS: Dict[str, dict] = {
    "sternocleidomastoid": {"group": "back", "region": None, "group_only": True},
    "sternocleidomastoid_medial": {"group": "back", "region": None, "group_only": True},
    "scapula_superior": {"group": "back", "region": None, "group_only": True},
    "scapula_spine": {"group": "back", "region": None, "group_only": True},
    "scapula_inferior": {"group": "back", "region": None, "group_only": True},
}

_VIEWS_FOR_CANONICAL: Dict[str, Tuple[str, ...]] = {}


def _build_svg_bindings() -> Dict[str, dict]:
    bindings: Dict[str, dict] = {}
    for region_key, entry in MUSCLE_REGIONS.items():
        for slug in entry["svg_regions"]:
            bindings[slug] = {
                "group": entry["group"],
                "region": region_key,
                "group_only": False,
            }
    # Group-only entries must not overwrite a real canonical binding.
    for slug, entry in GROUP_ONLY_SVG_REGIONS.items():
        bindings.setdefault(slug, dict(entry))
    return bindings


SVG_REGION_BINDINGS: Dict[str, dict] = _build_svg_bindings()


def canonical_regions_for_group(group: str) -> Tuple[str, ...]:
    return tuple(key for key, entry in MUSCLE_REGIONS.items() if entry["group"] == group)


def region_group(region: str) -> str | None:
    entry = MUSCLE_REGIONS.get(region)
    return entry["group"] if entry else None


def is_body_group(group: str | None) -> bool:
    return bool(group and group in BODY_MUSCLE_GROUPS)


def cardio_load_level(minutes: float) -> int:
    """Map weekly cardio minutes onto the shared 0..4 visual scale.

    0 = no cardio, 1 = under 60 min, 2 = 60-120 min, 3 = 120-180 min,
    4 = 180+ min. Thresholds are configurable product heuristics.
    """
    value = max(0.0, float(minutes or 0))
    if value <= 0:
        return 0
    low, mid, high = CARDIO_LOAD_LEVEL_MINUTES
    if value < low:
        return 1
    if value < mid:
        return 2
    if value < high:
        return 3
    return 4


def cardio_volume_status(minutes: float) -> str:
    """Below / within / above the weekly cardio minute target."""
    value = max(0.0, float(minutes or 0))
    low, high = CARDIO_WEEKLY_TARGET_MINUTES
    if value < low:
        return "below_target"
    if value >= high:
        return "above_target"
    return "within_target"


def load_level(stimulus_sets: float) -> int:
    """Map weekly stimulus sets onto the absolute 0..4 visual scale."""
    value = float(stimulus_sets or 0)
    if value <= 0:
        return 0
    low, mid, high = LOAD_LEVEL_THRESHOLDS
    if value <= low:
        return 1
    if value <= mid:
        return 2
    if value <= high:
        return 3
    return 4


def _icon_base_dir(gender: str = "male") -> str:
    return MUSCLE_ICON_DIR_FEMALE if gender == "female" else MUSCLE_ICON_DIR


def group_icon_src(slug: str, gender: str = "male") -> str:
    return f"{_icon_base_dir(gender)}/groups/{slug}.svg"


def region_icon_src(slug: str, gender: str = "male") -> str:
    return f"{_icon_base_dir(gender)}/regions/{slug}.svg"


def muscle_icons_payload(gender: str = "male") -> dict:
    """Mini body-map zone previews for the exercise UI."""
    return {
        "groups": {
            slug: {
                "label": MUSCLE_GROUPS[slug],
                "group": slug,
                "region": None,
                "src": group_icon_src(slug, gender=gender),
                "view": GROUP_ICON_VIEW[slug],
                "kind": "group",
            }
            for slug in BODY_MUSCLE_GROUPS
        },
        "regions": {
            key: {
                "label": entry["label"],
                "group": entry["group"],
                "region": key,
                "src": region_icon_src(key, gender=gender),
                "view": REGION_ICON_VIEW[key],
                "kind": "region",
            }
            for key, entry in MUSCLE_REGIONS.items()
        },
    }


def registry_payload() -> dict:
    """Serialisable registry payload served through the exercises meta endpoint."""
    return {
        "muscle_groups": dict(MUSCLE_GROUPS),
        "muscle_group_order": list(MUSCLE_GROUP_ORDER),
        "body_muscle_groups": list(BODY_MUSCLE_GROUPS),
        "muscle_regions": {
            key: {
                "group": entry["group"],
                "label": entry["label"],
                "svg_regions": list(entry["svg_regions"]),
                "balance_tracked": entry["balance_tracked"],
            }
            for key, entry in MUSCLE_REGIONS.items()
        },
        "svg_region_bindings": {
            slug: dict(entry) for slug, entry in SVG_REGION_BINDINGS.items()
        },
        "muscle_icons": muscle_icons_payload(),
        "muscle_icons_female": muscle_icons_payload("female"),
        "registry_version": MUSCLE_REGISTRY_VERSION,
    }
