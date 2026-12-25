"""Exercise muscle targets: validation, snapshots, seeding and legacy resolution."""

from __future__ import annotations

import json
from typing import Iterable, List, Optional, Sequence

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import ExerciseCatalog, ExerciseMuscleTarget
from app.services import exercise_modes
from app.services.muscle_map import MUSCLE_REGIONS, is_body_group, normalize_region_key

SNAPSHOT_VERSION = 1
VALID_ROLES = ("primary", "secondary")


def normalize_exercise_name(name: str | None) -> str:
    """Case-fold and collapse whitespace; no fuzzy matching is intended."""
    return " ".join(str(name or "").casefold().split())


def _field(target, key, default=None):
    if isinstance(target, dict):
        return target.get(key, default)
    return getattr(target, key, default)


def validate_targets(raw_targets: Iterable, *, muscle_group: Optional[str] = None) -> List[dict]:
    """Validate and normalise target objects/dicts into plain dictionaries.

    Parent-group/region mismatches and duplicates are rejected here and again by
    the Pydantic schemas and the service layer that calls this helper.
    """
    result: List[dict] = []
    seen = set()
    for raw in raw_targets or []:
        role = _field(raw, "role", "primary") or "primary"
        if role not in VALID_ROLES:
            raise ValueError("Роль цели мышцы должна быть primary или secondary")
        raw_group = _field(raw, "muscle_group")
        region = normalize_region_key(_field(raw, "region") or None)
        if region:
            entry = MUSCLE_REGIONS.get(region)
            if entry is None:
                raise ValueError(f"Неизвестный регион мышцы: {region}")
            if raw_group and raw_group != entry["group"]:
                raise ValueError("Регион не принадлежит указанной группе мышц")
            group = entry["group"]
        else:
            if not is_body_group(raw_group):
                raise ValueError("Цель должна относиться к известной группе мышц тела")
            group = raw_group

        key = ("region", region) if region else ("group", group)
        if key in seen:
            raise ValueError("Повторяющаяся цель мышцы")
        seen.add(key)
        result.append({"muscle_group": group, "region": region, "role": role})

    if result:
        if muscle_group == "cardio":
            raise ValueError("Для кардио цели мышц не задаются")
        if not any(item["role"] == "primary" for item in result):
            raise ValueError("Нужна хотя бы одна основная цель мышцы")
        if muscle_group == "full_body":
            groups = {item["muscle_group"] for item in result}
            if len(groups) < 2:
                raise ValueError("Для полного тела нужны цели минимум в двух группах мышц")
    return result


def default_targets_for_group(muscle_group: str) -> List[dict]:
    """Compatibility default for old clients creating a body-group exercise."""
    if is_body_group(muscle_group):
        return [{"muscle_group": muscle_group, "region": None, "role": "primary"}]
    return []


def targets_from_orm(exercise: ExerciseCatalog | None) -> List[dict]:
    if exercise is None:
        return []
    raw = getattr(exercise, "muscle_targets", None) or []
    result: List[dict] = []
    for target in raw:
        group = getattr(target, "muscle_group", None)
        region = normalize_region_key(getattr(target, "region", None))
        role = getattr(target, "role", None)
        if not is_body_group(group):
            continue
        if region and region not in MUSCLE_REGIONS:
            continue
        if role not in VALID_ROLES:
            continue
        result.append({"muscle_group": group, "region": region, "role": role})
    return result


def set_exercise_targets(exercise: ExerciseCatalog, target_dicts: Sequence[dict]) -> None:
    exercise.muscle_targets = [
        ExerciseMuscleTarget(
            muscle_group=item["muscle_group"],
            region=item.get("region"),
            role=item["role"],
        )
        for item in target_dicts
    ]


def serialize_targets_json(targets: Iterable) -> Optional[str]:
    """Serialise a versioned immutable snapshot; empty targets produce NULL."""
    normalized: List[dict] = []
    for raw in targets or []:
        group = _field(raw, "muscle_group")
        region = normalize_region_key(_field(raw, "region") or None)
        role = _field(raw, "role")
        if not is_body_group(group) or role not in VALID_ROLES:
            continue
        if region and (region not in MUSCLE_REGIONS or MUSCLE_REGIONS[region]["group"] != group):
            continue
        normalized.append({"muscle_group": group, "region": region, "role": role})
    if not normalized:
        return None
    # Deduplicate defensively, keeping the strongest role.
    dedup: dict[tuple, dict] = {}
    for item in normalized:
        key = ("region", item["region"]) if item["region"] else ("group", item["muscle_group"])
        current = dedup.get(key)
        if current is None or (current["role"] != "primary" and item["role"] == "primary"):
            dedup[key] = item
    payload = {"version": SNAPSHOT_VERSION, "targets": list(dedup.values())}
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def parse_targets_snapshot(raw: Optional[str]) -> Optional[List[dict]]:
    """Return a validated snapshot target list, or ``None`` when unusable."""
    if not raw:
        return None
    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict) or payload.get("version") != SNAPSHOT_VERSION:
        return None
    targets = payload.get("targets")
    if not isinstance(targets, list) or not targets:
        return None
    result: List[dict] = []
    seen = set()
    for item in targets:
        if not isinstance(item, dict):
            return None
        group = item.get("muscle_group")
        region = normalize_region_key(item.get("region") or None)
        role = item.get("role")
        if not is_body_group(group) or role not in VALID_ROLES:
            return None
        if region:
            entry = MUSCLE_REGIONS.get(region)
            if entry is None or entry["group"] != group:
                return None
        key = ("region", region) if region else ("group", group)
        if key in seen:
            return None
        seen.add(key)
        result.append({"muscle_group": group, "region": region, "role": role})
    return result


async def collect_catalog_rows(db: AsyncSession, user_id: int) -> List[ExerciseCatalog]:
    """All catalog rows visible to a user, with targets eagerly loaded."""
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            )
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
        .order_by(ExerciseCatalog.user_id.is_(None), ExerciseCatalog.id)
    )
    return result.scalars().all()


def resolve_name_candidates(
    rows: Sequence[ExerciseCatalog], name: str | None, user_id: int
) -> tuple[Optional[ExerciseCatalog], Optional[str]]:
    """Strict exact-name resolver.

    Returns ``(row, None)`` on a unique match, otherwise ``(None, status)`` where
    status is ``"ambiguous"`` when several rows match inside one ownership space
    and ``"unmapped"`` when nothing matches. Personal matches take precedence
    only when there is exactly one of them.
    """
    needle = normalize_exercise_name(name)
    if not needle:
        return None, "unmapped"
    personal = [
        row
        for row in rows
        if row.user_id == user_id and normalize_exercise_name(row.name) == needle
    ]
    if len(personal) > 1:
        return None, "ambiguous"
    if len(personal) == 1:
        return personal[0], None
    global_rows = [
        row
        for row in rows
        if row.user_id is None and normalize_exercise_name(row.name) == needle
    ]
    if len(global_rows) > 1:
        return None, "ambiguous"
    if len(global_rows) == 1:
        return global_rows[0], None
    return None, "unmapped"


async def get_catalog_row_for_user(
    db: AsyncSession, user_id: int, catalog_id: int
) -> Optional[ExerciseCatalog]:
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id == catalog_id,
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    return result.scalar_one_or_none()


async def resolve_session_catalog_row(
    db: AsyncSession,
    user_id: int,
    catalog_id: Optional[int],
    name: Optional[str],
) -> Optional[ExerciseCatalog]:
    """Resolve the catalog row for a new/updated session exercise.

    An explicit ``catalog_id`` must be accessible to the caller (global or the
    user's own row); a foreign id raises ``ValueError``. Without an id, the
    strict unique exact-name resolver is used and ambiguity yields ``None``.
    """
    if catalog_id is not None:
        row = await get_catalog_row_for_user(db, user_id, catalog_id)
        if row is None:
            raise ValueError("Упражнение каталога не найдено или недоступно")
        return row
    rows = await collect_catalog_rows(db, user_id)
    match, _status = resolve_name_candidates(rows, name, user_id)
    return match


def snapshot_for_catalog_row(
    row: ExerciseCatalog | None,
    exercise_type: Optional[str] = None,
) -> Optional[str]:
    if row is None:
        return None
    targets = exercise_modes.mode_targets_for_row(row, exercise_type)
    return serialize_targets_json(targets)


def assign_session_snapshot(
    exercise,
    row: ExerciseCatalog | None,
    exercise_type: Optional[str] = None,
) -> None:
    """Apply the server-owned catalog link and immutable target snapshot.

    ``exercise_type`` is the mode the exercise is actually logged in: a hybrid
    rowing-machine row logged as strength snapshots the machine's strength
    targets, while its cardio mode keeps an empty target snapshot.
    """
    if row is None:
        exercise.catalog_id = None
        exercise.muscle_targets_json = None
        return
    exercise.catalog_id = row.id
    effective_type = (
        exercise_type
        or getattr(exercise, "exercise_type", None)
        or getattr(row, "exercise_type", None)
    )
    exercise.muscle_targets_json = snapshot_for_catalog_row(row, effective_type)


# ---------------------------------------------------------------------------
# Curated seed targets
# ---------------------------------------------------------------------------

def _t(region: str, role: str = "primary") -> dict:
    """Build a target dict for a canonical region (group derived from registry)."""
    entry = MUSCLE_REGIONS.get(region)
    if entry is None:
        raise ValueError(f"Unknown region in exercise seed overrides: {region}")
    return {"muscle_group": entry["group"], "region": region, "role": role}


# Reusable target presets shared by the DDX catalog expansion below.
_CHEST_FLAT = [
    ("chest_sternocostal", "primary"),
    ("chest_clavicular", "secondary"),
    ("chest_abdominal", "secondary"),
    ("deltoid_anterior", "secondary"),
    ("triceps_lateral", "secondary"),
]
_CHEST_INCLINE = [
    ("chest_clavicular", "primary"),
    ("chest_sternocostal", "secondary"),
    ("deltoid_anterior", "secondary"),
    ("triceps_lateral", "secondary"),
]
_CHEST_DECLINE = [
    ("chest_abdominal", "primary"),
    ("chest_sternocostal", "secondary"),
    ("deltoid_anterior", "secondary"),
    ("triceps_lateral", "secondary"),
]
_CHEST_FLY = [
    ("chest_sternocostal", "primary"),
    ("chest_clavicular", "secondary"),
    ("chest_abdominal", "secondary"),
]
_CHEST_FLY_UPPER = [
    ("chest_clavicular", "primary"),
    ("chest_sternocostal", "secondary"),
]
_CHEST_FLY_LOWER = [
    ("chest_abdominal", "primary"),
    ("chest_sternocostal", "secondary"),
]
_CHEST_PRESS = _CHEST_FLAT
_PUSH_UP = _CHEST_FLAT + [("serratus", "secondary")]
_PUSH_UP_INCLINE = _CHEST_INCLINE + [("serratus", "secondary")]
_PUSH_UP_DECLINE = _CHEST_DECLINE + [("serratus", "secondary")]
_DIPS = _CHEST_DECLINE + [("serratus", "secondary")]
_LAT_PULL = [
    ("lats", "primary"),
    ("teres_major", "secondary"),
    ("biceps", "secondary"),
    ("trapezius", "secondary"),
]
_ROW = [
    ("lats", "primary"),
    ("teres_major", "secondary"),
    ("trapezius", "secondary"),
    ("biceps", "secondary"),
]
_SHOULDER_PRESS = [
    ("deltoid_anterior", "primary"),
    ("deltoid_lateral", "secondary"),
    ("triceps_long", "secondary"),
    ("serratus", "secondary"),
]
_REAR_DELT = [
    ("deltoid_posterior", "primary"),
    ("teres_major", "secondary"),
    ("trapezius", "secondary"),
]
_TRICEPS_EXTENSION = [
    ("triceps_lateral", "primary"),
    ("triceps_long", "secondary"),
]
_QUAD_COMPOUND = [
    ("quadriceps_rectus", "primary"),
    ("quadriceps_lateralis", "primary"),
    ("glute_maximus", "secondary"),
]
# Deadlift family: the posterior chain is the prime mover, but the lift is
# also a full-body brace — lats/traps stabilize the bar, quads/adductors move
# it off the floor, core and grip work isometrically. Keep the synergist list
# explicit so the active-workout body map represents the real stimulus.
_DEADLIFT_CONVENTIONAL = [
    ("glute_maximus", "primary"),
    ("hamstrings_mid", "primary"),
    ("erectors", "primary"),
    ("quadriceps_rectus", "primary"),
    ("lats", "secondary"),
    ("trapezius", "secondary"),
    ("obliques", "secondary"),
    ("rectus_abdominis", "secondary"),
    ("forearm_flexors", "secondary"),
    ("adductors", "secondary"),
    ("glute_medius", "secondary"),
    ("soleus", "secondary"),
]
_DEADLIFT_SUMO = [
    ("glute_maximus", "primary"),
    ("hamstrings_mid", "primary"),
    ("erectors", "primary"),
    ("quadriceps_rectus", "primary"),
    ("quadriceps_lateralis", "primary"),
    ("quadriceps_medialis", "primary"),
    ("adductors", "primary"),
    ("lats", "secondary"),
    ("trapezius", "secondary"),
    ("obliques", "secondary"),
    ("rectus_abdominis", "secondary"),
    ("forearm_flexors", "secondary"),
    ("glute_medius", "secondary"),
    ("soleus", "secondary"),
]
_DEADLIFT_STRAIGHT_LEG = [
    ("hamstrings_mid", "primary"),
    ("glute_maximus", "primary"),
    ("erectors", "secondary"),
    ("quadriceps_rectus", "secondary"),
    ("adductors", "secondary"),
    ("lats", "secondary"),
    ("trapezius", "secondary"),
    ("obliques", "secondary"),
    ("rectus_abdominis", "secondary"),
    ("forearm_flexors", "secondary"),
    ("glute_medius", "secondary"),
    ("soleus", "secondary"),
]

_CUSTOM_TARGET_REGIONS: dict[str, list[tuple[str, str]]] = {
    # Chest compounds
    "Жим штанги лежа": _CHEST_FLAT,
    "Жим гантелей лежа": _CHEST_FLAT,
    "Жим гантелей на наклонной скамье": _CHEST_INCLINE,
    "Жим в тренажере на грудь": _CHEST_FLAT,
    "Жим в Хаммере на грудь": _CHEST_FLAT,
    "Жим в Хаммере на наклонной скамье (вверх)": _CHEST_INCLINE,
    "Жим лежа в Смите": _CHEST_FLAT,
    "Жим штанги на наклонной скамье": _CHEST_INCLINE,
    "Отжимания от пола": _PUSH_UP,
    "Отжимания на брусьях": _DIPS,
    "Отжимания от скамьи с акцентом на грудь": _PUSH_UP_INCLINE,
    "Горизонтальный жим в тренажере": _CHEST_FLAT,
    "Жим в рычажном тренажере на грудь": _CHEST_FLAT,
    "Сведение рук в тренажере «Пек-дек»": _CHEST_FLY,
    "Кроссовер (сведение рук на блоке)": _CHEST_FLY,
    "Разведение гантели лежа": _CHEST_FLY,
    # Full body
    "Бёрпи": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("chest_sternocostal", "secondary"), ("deltoid_anterior", "secondary")],
    "Трастеры с гантелями": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Мах гирей": [("glute_maximus", "primary"), ("hamstrings_mid", "primary"), ("deltoid_anterior", "secondary"), ("forearm_flexors", "secondary")],
    "Фермерская прогулка с гантелями": [("forearm_flexors", "primary"), ("trapezius", "primary"), ("erectors", "secondary")],
    "Манмейкеры": [("quadriceps_rectus", "primary")] + _CHEST_FLAT,
    "Трастеры со штангой": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("deltoid_anterior", "secondary")],
    "Турецкий подъём": [("obliques", "primary"), ("deltoid_anterior", "primary"), ("glute_maximus", "primary")],
    # Back
    "Подтягивания": [("lats", "primary"), ("teres_major", "secondary"), ("biceps", "secondary"), ("forearm_flexors", "secondary"), ("deltoid_posterior", "secondary")],
    "Подтягивания обратным хватом": [("lats", "primary"), ("teres_major", "secondary"), ("biceps", "secondary"), ("forearm_flexors", "secondary")],
    "Тяга верхнего блока к груди": _LAT_PULL,
    "Тяга вертикальная в тренажере": _LAT_PULL,
    "Тяга горизонтального блока к поясу": _ROW,
    "Тяга штанги в наклоне": _ROW,
    "Тяга гантели одной рукой": _ROW,
    "Тяга в тренажере с упором в грудь": _ROW,
    "Тяга рычажная в Хаммере": _ROW,
    "Тяга Т-грифа с упором в грудь": _ROW,
    "Австралийские подтягивания (тяга в наклоне на перекладине)": _ROW,
    "Пуловер на верхнем блоке": [("lats", "primary"), ("teres_major", "secondary"), ("serratus", "secondary"), ("chest_sternocostal", "secondary")],
    "Гиперэкстензия": [("erectors", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Становая тяга с гирей": _DEADLIFT_CONVENTIONAL,
    "Становая тяга со штангой": _DEADLIFT_CONVENTIONAL,
    "Становая тяга сумо со штангой": _DEADLIFT_SUMO,
    "Тяга резинки в наклоне": _ROW,
    # Legs
    "Приседания со штангой": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("quadriceps_medialis", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Приседания в Смите": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Фронтальные приседания со штангой": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("quadriceps_medialis", "primary"), ("glute_maximus", "secondary")],
    "Приседания с гирей у груди": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Кубковые приседания с гантелью": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Приседания с резинкой": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary")],
    "Приседания с собственным весом": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Жим ногами в тренажере": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Жим одной ногой в тренажере": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("glute_maximus", "secondary")],
    "Жим ногами с высокой постановкой стоп (на ягодицы)": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary"), ("quadriceps_rectus", "secondary")],
    "Гакк-приседания": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "primary"), ("quadriceps_medialis", "primary")],
    "Разгибание ног сидя в тренажере": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "secondary"), ("quadriceps_medialis", "secondary")],
    "Разгибания ног одной ногой в тренажере": [("quadriceps_rectus", "primary"), ("quadriceps_lateralis", "secondary"), ("quadriceps_medialis", "secondary")],
    "Выпады с гантелями": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Выпады в ходьбе с гантелями": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Болгарские сплит-приседания": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Зашагивания на платформу с гантелями": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary")],
    "Обратные выпады без веса": [("quadriceps_rectus", "primary"), ("glute_maximus", "secondary")],
    "Сгибание ног лежа в тренажере": [("hamstrings_medial", "primary"), ("hamstrings_lateral", "primary")],
    "Сгибания ног сидя в тренажере": [("hamstrings_medial", "primary"), ("hamstrings_lateral", "primary")],
    "Сгибания ног стоя поочередно в тренажере": [("hamstrings_medial", "primary"), ("hamstrings_lateral", "primary")],
    "Румынская тяга со штангой": _DEADLIFT_STRAIGHT_LEG,
    "Румынская тяга с гантелями": _DEADLIFT_STRAIGHT_LEG,
    "Румынская тяга с гирей": _DEADLIFT_STRAIGHT_LEG,
    "Румынская тяга в тренажере Смита": _DEADLIFT_STRAIGHT_LEG,
    "Наклоны вперёд со штангой": [("hamstrings_mid", "primary"), ("glute_maximus", "secondary"), ("erectors", "secondary")],
    "Ягодичный мостик со штангой": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary")],
    "Ягодичный мостик в Смите": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary")],
    "Ягодичный мостик с гантелями": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary")],
    "Ягодичный мостик одной ногой": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary")],
    "Ягодичный мостик без веса": [("glute_maximus", "primary"), ("hamstrings_mid", "secondary")],
    "Сведение ног в тренажере": [("adductors", "primary")],
    "Разведение ног в тренажере": [("glute_medius", "primary")],
    "Отведение бедра с резинкой": [("glute_medius", "primary")],
    "Махи ногой назад на нижнем блоке": [("glute_maximus", "primary")],
    "Отведение бедра в кроссовере в сторону": [("glute_medius", "primary")],
    "Подъемы на носки стоя в тренажере": [("calves_medialis", "primary"), ("calves_lateralis", "primary"), ("soleus", "secondary")],
    "Подъемы на носки в Смите": [("calves_medialis", "primary"), ("calves_lateralis", "primary"), ("soleus", "secondary")],
    "Подъемы на носки сидя в тренажере": [("soleus", "primary"), ("calves_medialis", "secondary")],
    "Подъемы на носки с гантелями": [("calves_medialis", "primary"), ("calves_lateralis", "primary"), ("soleus", "secondary")],
    # Shoulders
    "Армейский жим стоя": _SHOULDER_PRESS,
    "Жим гантелей сидя": _SHOULDER_PRESS,
    "Жим в Хаммере на плечи": _SHOULDER_PRESS,
    "Жим Арнольда с гантелями": _SHOULDER_PRESS,
    "Махи гантелями в стороны": [("deltoid_lateral", "primary")],
    "Махи в кроссовере в стороны": [("deltoid_lateral", "primary")],
    "Махи гантелями в наклоне (задняя дельта)": [("deltoid_posterior", "primary")],
    "Обратный пек-дек (на заднюю дельту) в тренажере": _REAR_DELT,
    "Тяга к лицу на верхнем блоке": [("deltoid_posterior", "primary"), ("teres_major", "secondary"), ("deltoid_lateral", "secondary"), ("trapezius", "secondary")],
    "Тяга резинки к лицу": [("deltoid_posterior", "primary"), ("teres_major", "secondary"), ("deltoid_lateral", "secondary"), ("trapezius", "secondary")],
    "Протяжка со штангой к подбородку": [("deltoid_lateral", "primary"), ("trapezius", "secondary")],
    "Шраги с гантелями стоя": [("trapezius", "primary")],
    "Шраги со штангой стоя": [("trapezius", "primary")],
    # Arms
    "Сгибания рук со штангой на бицепс": [("biceps", "primary")],
    "Сгибания рук с гантелями стоя": [("biceps", "primary")],
    "Сгибания рук «Молот» с гантелями": [("biceps", "primary"), ("brachioradialis", "secondary")],
    "Сгибания рук на бицепс на нижнем блоке": [("biceps", "primary")],
    "Сгибания рук на скамье Скотта с изогнутым грифом": [("biceps", "primary")],
    "Сгибания рук в тренажере с упором в грудь": [("biceps", "primary")],
    "Разгибания рук с канатом на верхнем блоке": [("triceps_lateral", "primary"), ("triceps_long", "secondary")],
    "Французский жим со штангой лежа": [("triceps_long", "primary"), ("triceps_lateral", "secondary")],
    "Французский жим с изогнутым грифом": [("triceps_long", "primary"), ("triceps_lateral", "secondary")],
    "Разгибания рук из-за головы с гантелью": [("triceps_long", "primary"), ("triceps_lateral", "secondary")],
    "Жим лежа узким хватом": [("triceps_lateral", "primary"), ("triceps_long", "secondary"), ("chest_sternocostal", "secondary")],
    "Разгибания рук с прямым грифом на верхнем блоке": [("triceps_lateral", "primary"), ("triceps_long", "secondary")],
    "Отжимания на брусьях с акцентом на трицепс": [("triceps_lateral", "primary"), ("triceps_long", "secondary"), ("chest_abdominal", "secondary")],
    "Сгибания запястий со штангой сидя (предплечья)": [("forearm_flexors", "primary")],
    "Разгибания запястий со штангой сидя (предплечья)": [("forearm_extensors", "primary")],
    # Abs / core
    "Скручивания на полу": [("rectus_abdominis", "primary")],
    "Подъем ног в висе": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Скручивания на блоке «Молитва»": [("rectus_abdominis", "primary")],
    "Планка": [("rectus_abdominis", "primary"), ("obliques", "secondary"), ("serratus", "secondary")],
    "Боковая планка": [("obliques", "primary"), ("rectus_abdominis", "secondary"), ("serratus", "secondary")],
    "Подъем коленей в висе на перекладине": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Русский твист с блином": [("obliques", "primary"), ("rectus_abdominis", "secondary")],
    "Подъем прямых ног лежа на полу": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Подъем ног лежа на скамье": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Скручивания с отягощением": [("rectus_abdominis", "primary")],
    "Подъем таза вертикальный": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Мёртвый жук": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Подъём противоположной руки и ноги": [("erectors", "primary"), ("rectus_abdominis", "secondary"), ("glute_maximus", "secondary")],
    "Лодочка": [("erectors", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Скалолаз": [("rectus_abdominis", "primary"), ("obliques", "secondary"), ("quadriceps_rectus", "secondary")],
    # Archived global rows that still appear in old history
    "Боковые скручивания на полу": [("obliques", "primary"), ("rectus_abdominis", "secondary")],
    "Жим Свена (сдавливание блина перед грудью)": _CHEST_FLY,
    "Махи гантелями перед собой": [("deltoid_anterior", "primary")],
    "Подъем передней дельты в наклоне с гантелями": [("deltoid_posterior", "primary")],
    "Подъем рук перед собой в кроссовере": [("deltoid_anterior", "primary")],
    "Подъем рук вперед на тренажере Смита": [("deltoid_anterior", "primary")],
    "Махи лежа на наклонной скамье на заднюю дельту": [("deltoid_posterior", "primary")],
    "Махи в кроссовере одной рукой в стороны": [("deltoid_lateral", "primary")],
    "Шраги в Смите": [("trapezius", "primary")],
    "Шраги с гантелями сидя": [("trapezius", "primary")],
    "Пуловер на верхнем блоке с прямой рукоятью": [("lats", "primary"), ("chest_sternocostal", "secondary")],
    "Пуловер на нижнем блоке": [("lats", "primary"), ("chest_sternocostal", "secondary")],
    "Пуловер с гантелью лежа на скамье": [("lats", "primary"), ("chest_sternocostal", "secondary")],
    "Обратная гиперэкстензия": [("erectors", "primary"), ("glute_maximus", "secondary")],
    "Мертвая тяга со штангой": _DEADLIFT_STRAIGHT_LEG,
    "Становая тяга на прямых ногах": _DEADLIFT_STRAIGHT_LEG,
    "Жим гири одной рукой": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим гантели одной рукой стоя": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Смите сидя на плечи": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Смите сидя с обратным хватом": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Хаммере с обратным хватом": [("deltoid_posterior", "primary"), ("deltoid_lateral", "secondary")],
    "Подъем туловища на римском стуле": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Ножницы на полу": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Скручивания на наклонной скамье": [("rectus_abdominis", "primary")],
    "Сведение рук в кроссовере стоя": _CHEST_FLY,
    "Сведение рук в тренажере «Баттерфляй»": _CHEST_FLY,
    "Сведения в кроссовере сверху вниз (на низ груди)": _CHEST_FLY_LOWER,
    "Сведения в кроссовере снизу вверх (на верх груди)": _CHEST_FLY_UPPER,
    "Разведение гантели на наклонной скамье": _CHEST_FLY_UPPER,
    "Разведение рук с резинкой": _CHEST_FLY,
    "Отжимания на брусьях широким хватом с акцентом на грудь": _CHEST_DECLINE,
    "Жим гантелей на горизонтальной скамье с нейтральным хватом": _CHEST_FLAT,
    "Жим на наклонной скамье в Смите": _CHEST_INCLINE,
    "Жим в тренажере наклонный": _CHEST_INCLINE,
    "Тяга Т-грифа в тренажере": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга вертикальная в Хаммере": [("lats", "primary"), ("biceps", "secondary"), ("trapezius", "secondary")],
    "Тяга верхнего блока обратным хватом": [("lats", "primary"), ("biceps", "secondary")],
    "Тяга верхнего блока узким хватом": [("lats", "primary"), ("biceps", "secondary")],
    "Тяга нижнего блока узким параллельным хватом": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга одной рукой в кроссовере с верхнего блока": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга одной рукой в кроссовере с нижнего блока": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Горизонтальная тяга в кроссовере": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Горизонтальная тяга в тренажере": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
}


# DDX Fitness expansion shipped in migration 037. Kept separate from the
# legacy overrides so the curated batch is easy to audit and extend.
_DDX_TARGET_REGIONS: dict[str, list[tuple[str, str]]] = {
    # Chest
    "Жим от груди в тренажёре с независимыми рычагами": _CHEST_FLAT,
    "Жим лёжа в тренажёре с независимыми рычагами": _CHEST_FLAT,
    "Жим сидя в тренажёре «Широкая грудь»": _CHEST_FLAT,
    "Отжимания на брусьях в гравитроне": _DIPS,
    "Отжимания с ногами на скамье": _PUSH_UP_DECLINE,
    "Жим гантелей на наклонной скамье обратным хватом": _CHEST_INCLINE,
    # Back
    "Вертикальная тяга в тренажере": _LAT_PULL,
    "Тяга верхнего блока в тренажёре с независимыми рычагами": _LAT_PULL,
    "Гребная тяга в тренажёре с независимыми рычагами": _ROW,
    "Тяга Т-грифа в рычажном тренажёре с упором в грудь": _ROW,
    "Тяга на верхнюю часть спины в тренажёре с упором в грудь": _ROW,
    "Подтягивания в гравитроне": [
        ("lats", "primary"),
        ("teres_major", "secondary"),
        ("biceps", "secondary"),
        ("forearm_flexors", "secondary"),
        ("trapezius", "secondary"),
    ],
    "Тяга верхнего блока за голову": _LAT_PULL,
    "Тяга к лицу широким хватом на верхнем блоке": [
        ("teres_major", "primary"),
        ("lats", "primary"),
        ("deltoid_posterior", "secondary"),
        ("trapezius", "secondary"),
    ],
    "Пуловер в кроссовере стоя": [
        ("lats", "primary"),
        ("teres_major", "secondary"),
        ("serratus", "secondary"),
        ("chest_sternocostal", "secondary"),
    ],
    "Гиперэкстензия на скамье ГХД": [
        ("erectors", "primary"),
        ("glute_maximus", "secondary"),
        ("hamstrings_mid", "secondary"),
    ],
    # Shoulders
    "Жим от плеч в тренажёре": _SHOULDER_PRESS,
    "Жим в тренажёре с независимыми рычагами на плечи": _SHOULDER_PRESS,
    "Махи в тренажёре «Дельта-машина»": [("deltoid_lateral", "primary")],
    "Разведения рук в тренажёре «Баттерфляй» на заднюю дельту": _REAR_DELT,
    "Армейский жим сидя со штангой": _SHOULDER_PRESS + [("trapezius", "secondary")],
    "Махи гантелями в стороны сидя": [("deltoid_lateral", "primary")],
    "Обратные разведения в кроссовере": _REAR_DELT,
    # Biceps
    "Сгибания рук в тренажёре «Бицепс сидя»": [("biceps", "primary")],
    "Сгибания рук в кроссовере с нижнего блока": [("biceps", "primary")],
    "Сгибания рук с канатом «Молот» на нижнем блоке": [
        ("biceps", "primary"),
        ("brachioradialis", "secondary"),
    ],
    "Сгибания рук с гантелями сидя на наклонной скамье": [
        ("biceps", "primary"),
        ("brachioradialis", "secondary"),
    ],
    # Triceps
    "Отжимания в тренажёре «Отжимания сидя»": [
        ("triceps_lateral", "primary"),
        ("triceps_long", "secondary"),
        ("chest_sternocostal", "secondary"),
    ],
    "Разгибания рук в тренажёре «Разгибание предплечья»": _TRICEPS_EXTENSION,
    "Разгибания рук в тренажёре «Разгибание рук»": _TRICEPS_EXTENSION,
    "Разгибания рук из-за головы с канатом на верхнем блоке": [
        ("triceps_long", "primary"),
        ("triceps_lateral", "secondary"),
    ],
    "Отжимания от скамьи сзади": [
        ("triceps_lateral", "primary"),
        ("triceps_long", "secondary"),
        ("chest_abdominal", "secondary"),
    ],
    "Разгибания рук в наклоне с гантелью": _TRICEPS_EXTENSION,
    # Forearms
    "Обратные сгибания рук со штангой": [
        ("brachioradialis", "primary"),
        ("biceps", "secondary"),
        ("forearm_extensors", "secondary"),
    ],
    "Обратные сгибания рук с гантелями": [
        ("brachioradialis", "primary"),
        ("biceps", "secondary"),
        ("forearm_extensors", "secondary"),
    ],
    "Сгибания рук обратным хватом на скамье Скотта": [
        ("brachioradialis", "primary"),
        ("biceps", "secondary"),
        ("forearm_flexors", "secondary"),
    ],
    "Сгибания запястий с гантелями сидя на скамье": [
        ("forearm_flexors", "primary"),
        ("brachioradialis", "secondary"),
    ],
    "Разгибания запястий с гантелями сидя на скамье": [("forearm_extensors", "primary")],
    "Сгибания запястий на нижнем блоке": [("forearm_flexors", "primary")],
    "Разгибания запястий на нижнем блоке": [("forearm_extensors", "primary")],
    "Удержание гантелей стоя": [
        ("forearm_flexors", "primary"),
        ("brachioradialis", "secondary"),
    ],
    # Abs / core
    "Скручивания в тренажёре «Пресс-машина»": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
    ],
    "Скручивания на регулируемой скамье для пресса": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
    ],
    "Подъём коленей в упоре на тренажёре": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
    ],
    "Скручивания на ролике для пресса": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
        ("serratus", "secondary"),
    ],
    "Отжимания с протракцией лопаток": [
        ("serratus", "primary"),
        ("chest_sternocostal", "secondary"),
        ("triceps_lateral", "secondary"),
    ],
    "Планка с протракцией лопаток": [
        ("serratus", "primary"),
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
    ],
    "Жим Паллофа на блоке": [
        ("obliques", "primary"),
        ("rectus_abdominis", "secondary"),
        ("serratus", "secondary"),
    ],
    "Дровосек на блоке": [
        ("obliques", "primary"),
        ("rectus_abdominis", "secondary"),
        ("deltoid_anterior", "secondary"),
    ],
    "Планка в подвесных петлях": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
        ("serratus", "secondary"),
    ],
    "Подъём ног в висе на брусьях": [
        ("rectus_abdominis", "primary"),
        ("obliques", "secondary"),
    ],
    # Quadriceps
    "Приседания в машине для приседаний": [
        ("quadriceps_rectus", "primary"),
        ("quadriceps_lateralis", "primary"),
        ("quadriceps_medialis", "primary"),
        ("glute_maximus", "secondary"),
    ],
    "Жим ногами в тренажёре с независимыми рычагами": _QUAD_COMPOUND,
    # Hamstrings
    "Румынская тяга на одной ноге с гантелью": _DEADLIFT_STRAIGHT_LEG,
    "Сгибание ног лёжа одной ногой в тренажёре": [
        ("hamstrings_medial", "primary"),
        ("hamstrings_lateral", "primary"),
        ("hamstrings_mid", "secondary"),
    ],
    # Glutes
    "Ягодичный мост в тренажёре": [
        ("glute_maximus", "primary"),
        ("hamstrings_mid", "secondary"),
        ("quadriceps_rectus", "secondary"),
    ],
    "Разгибание бедра стоя в тренажёре": [
        ("glute_maximus", "primary"),
        ("hamstrings_mid", "secondary"),
    ],
    "Отведение бедра назад в тренажёре": [
        ("glute_maximus", "primary"),
        ("hamstrings_mid", "secondary"),
    ],
    "Мах ногой назад в универсальном тренажёре для бёдер": [
        ("glute_maximus", "primary"),
        ("glute_medius", "secondary"),
        ("hamstrings_mid", "secondary"),
    ],
    "Отведение ноги в сторону в универсальном тренажёре для бёдер": [
        ("glute_medius", "primary"),
        ("glute_maximus", "secondary"),
    ],
    "Махи ногой в сторону на нижнем блоке": [("glute_medius", "primary")],
    "Обратная гиперэкстензия на скамье ГХД": [
        ("glute_maximus", "primary"),
        ("hamstrings_mid", "primary"),
        ("erectors", "secondary"),
    ],
    "Ягодичный мостик с резинкой": [
        ("glute_maximus", "primary"),
        ("glute_medius", "secondary"),
    ],
    # Calves
    "Подъёмы на носки с разведёнными наружу носками": [
        ("calves_lateralis", "primary"),
        ("fibularis", "secondary"),
        ("soleus", "secondary"),
    ],
    "Подъёмы на носки с носками внутрь": [
        ("calves_medialis", "primary"),
        ("soleus", "secondary"),
    ],
    "Подъёмы на носки одной ногой с гантелью": [
        ("calves_medialis", "primary"),
        ("calves_lateralis", "secondary"),
        ("soleus", "secondary"),
    ],
    "Жим ногами носками": [
        ("calves_medialis", "primary"),
        ("soleus", "secondary"),
    ],
    "Разведение стоп с резинкой наружу": [("fibularis", "primary")],
    "Подъёмы на носки сидя с отягощением": [("soleus", "primary")],
    # Full body
    "Бёрпи с гантелями": [
        ("quadriceps_rectus", "primary"),
        ("glute_maximus", "primary"),
        ("chest_sternocostal", "secondary"),
        ("deltoid_anterior", "secondary"),
    ],
    "Трастеры с гирей": [
        ("quadriceps_rectus", "primary"),
        ("glute_maximus", "primary"),
        ("deltoid_anterior", "secondary"),
        ("triceps_lateral", "secondary"),
    ],
    "Выпады с гантелями и жимом над головой": [
        ("quadriceps_rectus", "primary"),
        ("glute_maximus", "primary"),
        ("deltoid_anterior", "secondary"),
        ("triceps_long", "secondary"),
    ],
    "Медвежья походка": [
        ("quadriceps_rectus", "primary"),
        ("deltoid_anterior", "primary"),
        ("rectus_abdominis", "secondary"),
        ("serratus", "secondary"),
    ],
    "Фермерская прогулка с гирями": [
        ("forearm_flexors", "primary"),
        ("trapezius", "primary"),
        ("erectors", "secondary"),
    ],
}


_DEFAULT_TARGET_REGIONS: dict[str, list[tuple[str, str]]] = {
    "chest": _CHEST_FLY,
    "back": [("lats", "primary")],
    "shoulders": [("deltoid_anterior", "primary")],
    "biceps": [("biceps", "primary")],
    "triceps": [("triceps_lateral", "primary")],
    "forearms": [("forearm_flexors", "primary")],
    "abs": [("rectus_abdominis", "primary")],
    "quadriceps": [("quadriceps_rectus", "primary")],
    "hamstrings": [("hamstrings_mid", "primary")],
    "glutes": [("glute_maximus", "primary")],
    "calves": [("calves_medialis", "primary")],
}


def _build_exercise_overrides() -> dict[str, list[dict]]:
    from app.services.exercise_data import ALL_RENAMES, CURATED_EXERCISE_SEED, EXERCISE_SEED

    known_groups: dict[str, str] = {}
    for item in EXERCISE_SEED:
        canonical_name = ALL_RENAMES.get(item["name"], item["name"])
        known_groups[canonical_name] = item["muscle_group"]
    for item in CURATED_EXERCISE_SEED:
        known_groups[item["name"]] = item["muscle_group"]

    overrides: dict[str, list[dict]] = {}
    for name, group in known_groups.items():
        if group == "cardio":
            continue
        regions = (
            _DDX_TARGET_REGIONS.get(name)
            or _CUSTOM_TARGET_REGIONS.get(name)
            or _DEFAULT_TARGET_REGIONS.get(group)
        )
        if not regions:
            continue
        overrides[name] = [_t(region, role) for region, role in regions]
    return overrides


# Seed-only map: exact canoncial global exercise name -> explicit targets.
# Runtime history resolution never consults this dictionary; it relies on
# snapshots/catalog_id and the strict name resolver over persisted catalog rows.
EXERCISE_MUSCLE_OVERRIDES: dict[str, list[dict]] = _build_exercise_overrides()


def sync_global_exercise_targets(exercise: ExerciseCatalog) -> None:
    """Replace global curated targets in place, preserving personal rows."""
    desired = EXERCISE_MUSCLE_OVERRIDES.get(exercise.name)
    if desired is None:
        return
    desired_by_key = {
        (("region", item["region"]) if item["region"] else ("group", item["muscle_group"])): item
        for item in desired
    }
    existing_by_key = {}
    for target in list(exercise.muscle_targets or []):
        key = ("region", target.region) if target.region else ("group", target.muscle_group)
        existing_by_key[key] = target

    for key, target in list(existing_by_key.items()):
        wanted = desired_by_key.get(key)
        if wanted is None:
            exercise.muscle_targets.remove(target)
        else:
            target.muscle_group = wanted["muscle_group"]
            target.role = wanted["role"]
    for key, wanted in desired_by_key.items():
        if key not in existing_by_key:
            exercise.muscle_targets.append(
                ExerciseMuscleTarget(
                    muscle_group=wanted["muscle_group"],
                    region=wanted["region"],
                    role=wanted["role"],
                )
            )
