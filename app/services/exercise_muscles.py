"""Exercise muscle targets: validation, snapshots, seeding and legacy resolution."""

from __future__ import annotations

import json
from typing import Iterable, List, Optional, Sequence

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import ExerciseCatalog, ExerciseMuscleTarget
from app.services.muscle_map import MUSCLE_REGIONS, is_body_group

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
        region = _field(raw, "region") or None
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
        region = getattr(target, "region", None)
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
        region = _field(raw, "region") or None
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
        region = item.get("region") or None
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


def snapshot_for_catalog_row(row: ExerciseCatalog | None) -> Optional[str]:
    if row is None:
        return None
    return serialize_targets_json(targets_from_orm(row))


def assign_session_snapshot(exercise, row: ExerciseCatalog | None) -> None:
    """Apply the server-owned catalog link and immutable target snapshot."""
    if row is None:
        exercise.catalog_id = None
        exercise.muscle_targets_json = None
        return
    exercise.catalog_id = row.id
    exercise.muscle_targets_json = snapshot_for_catalog_row(row)


# ---------------------------------------------------------------------------
# Curated seed targets
# ---------------------------------------------------------------------------

def _t(region: str, role: str = "primary") -> dict:
    """Build a target dict for a canonical region (group derived from registry)."""
    entry = MUSCLE_REGIONS.get(region)
    if entry is None:
        raise ValueError(f"Unknown region in exercise seed overrides: {region}")
    return {"muscle_group": entry["group"], "region": region, "role": role}


_CUSTOM_TARGET_REGIONS: dict[str, list[tuple[str, str]]] = {
    # Chest compounds
    "Жим штанги лежа": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим гантелей лежа": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим гантелей на наклонной скамье": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим в тренажере на грудь": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим в Хаммере на грудь": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим в Хаммере на наклонной скамье (вверх)": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим лежа в Смите": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим штанги на наклонной скамье": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Отжимания от пола": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Отжимания на брусьях": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Отжимания от скамьи с акцентом на грудь": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Горизонтальный жим в тренажере": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим в рычажном тренажере на грудь": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Сведение рук в тренажере «Пек-дек»": [("chest_pectoral", "primary")],
    "Кроссовер (сведение рук на блоке)": [("chest_pectoral", "primary")],
    "Разведение гантели лежа": [("chest_pectoral", "primary")],
    # Full body
    "Бёрпи": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("chest_pectoral", "secondary"), ("deltoid_anterior", "secondary")],
    "Трастеры с гантелями": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Мах гирей": [("glute_maximus", "primary"), ("hamstrings_mid", "primary"), ("deltoid_anterior", "secondary"), ("forearm_flexors", "secondary")],
    "Фермерская прогулка с гантелями": [("forearm_flexors", "primary"), ("trapezius", "primary"), ("erectors", "secondary")],
    "Манмейкеры": [("quadriceps_rectus", "primary"), ("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Трастеры со штангой": [("quadriceps_rectus", "primary"), ("glute_maximus", "primary"), ("deltoid_anterior", "secondary")],
    "Турецкий подъём": [("obliques", "primary"), ("deltoid_anterior", "primary"), ("glute_maximus", "primary")],
    # Back
    "Подтягивания": [("lats", "primary"), ("biceps", "secondary"), ("forearm_flexors", "secondary"), ("deltoid_posterior", "secondary")],
    "Подтягивания обратным хватом": [("lats", "primary"), ("biceps", "secondary"), ("forearm_flexors", "secondary")],
    "Тяга верхнего блока к груди": [("lats", "primary"), ("biceps", "secondary"), ("trapezius", "secondary")],
    "Тяга вертикальная в тренажере": [("lats", "primary"), ("biceps", "secondary"), ("trapezius", "secondary")],
    "Тяга горизонтального блока к поясу": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга штанги в наклоне": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга гантели одной рукой": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга в тренажере с упором в грудь": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга рычажная в Хаммере": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Тяга Т-грифа с упором в грудь": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Австралийские подтягивания (тяга в наклоне на перекладине)": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
    "Пуловер на верхнем блоке": [("lats", "primary"), ("chest_pectoral", "secondary")],
    "Гиперэкстензия": [("erectors", "primary"), ("glute_maximus", "secondary"), ("hamstrings_mid", "secondary")],
    "Становая тяга с гирей": [("glute_maximus", "primary"), ("hamstrings_mid", "primary"), ("erectors", "primary"), ("lats", "secondary"), ("forearm_flexors", "secondary")],
    "Становая тяга со штангой": [("glute_maximus", "primary"), ("hamstrings_mid", "primary"), ("erectors", "primary"), ("lats", "secondary"), ("forearm_flexors", "secondary")],
    "Становая тяга сумо со штангой": [("glute_maximus", "primary"), ("hamstrings_mid", "primary"), ("erectors", "primary"), ("lats", "secondary"), ("forearm_flexors", "secondary")],
    "Тяга резинки в наклоне": [("lats", "primary"), ("trapezius", "secondary"), ("biceps", "secondary")],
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
    "Румынская тяга со штангой": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
    "Румынская тяга с гантелями": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
    "Румынская тяга с гирей": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
    "Румынская тяга в тренажере Смита": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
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
    "Подъемы на носки стоя в тренажере": [("calves_medialis", "primary"), ("soleus", "secondary")],
    "Подъемы на носки в Смите": [("calves_medialis", "primary"), ("soleus", "secondary")],
    "Подъемы на носки сидя в тренажере": [("soleus", "primary")],
    "Подъемы на носки с гантелями": [("calves_medialis", "primary"), ("calves_lateralis", "primary")],
    # Shoulders
    "Армейский жим стоя": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим гантелей сидя": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Хаммере на плечи": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим Арнольда с гантелями": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Махи гантелями в стороны": [("deltoid_lateral", "primary")],
    "Махи в кроссовере в стороны": [("deltoid_lateral", "primary")],
    "Махи гантелями в наклоне (задняя дельта)": [("deltoid_posterior", "primary")],
    "Обратный пек-дек (на заднюю дельту) в тренажере": [("deltoid_posterior", "primary")],
    "Тяга к лицу на верхнем блоке": [("deltoid_posterior", "primary"), ("deltoid_lateral", "secondary"), ("trapezius", "secondary")],
    "Тяга резинки к лицу": [("deltoid_posterior", "primary"), ("deltoid_lateral", "secondary"), ("trapezius", "secondary")],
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
    "Жим лежа узким хватом": [("triceps_lateral", "primary"), ("triceps_long", "secondary"), ("chest_pectoral", "secondary")],
    "Разгибания рук с прямым грифом на верхнем блоке": [("triceps_lateral", "primary"), ("triceps_long", "secondary")],
    "Отжимания на брусьях с акцентом на трицепс": [("triceps_lateral", "primary"), ("triceps_long", "secondary"), ("chest_pectoral", "secondary")],
    "Сгибания запястий со штангой сидя (предплечья)": [("forearm_flexors", "primary")],
    "Разгибания запястий со штангой сидя (предплечья)": [("forearm_extensors", "primary")],
    # Abs / core
    "Скручивания на полу": [("rectus_abdominis", "primary")],
    "Подъем ног в висе": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Скручивания на блоке «Молитва»": [("rectus_abdominis", "primary")],
    "Планка": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Боковая планка": [("obliques", "primary"), ("rectus_abdominis", "secondary")],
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
    "Жим Свена (сдавливание блина перед грудью)": [("chest_pectoral", "primary")],
    "Махи гантелями перед собой": [("deltoid_anterior", "primary")],
    "Подъем передней дельты в наклоне с гантелями": [("deltoid_posterior", "primary")],
    "Подъем рук перед собой в кроссовере": [("deltoid_anterior", "primary")],
    "Подъем рук вперед на тренажере Смита": [("deltoid_anterior", "primary")],
    "Махи лежа на наклонной скамье на заднюю дельту": [("deltoid_posterior", "primary")],
    "Махи в кроссовере одной рукой в стороны": [("deltoid_lateral", "primary")],
    "Шраги в Смите": [("trapezius", "primary")],
    "Шраги с гантелями сидя": [("trapezius", "primary")],
    "Пуловер на верхнем блоке с прямой рукоятью": [("lats", "primary"), ("chest_pectoral", "secondary")],
    "Пуловер на нижнем блоке": [("lats", "primary"), ("chest_pectoral", "secondary")],
    "Пуловер с гантелью лежа на скамье": [("lats", "primary"), ("chest_pectoral", "secondary")],
    "Обратная гиперэкстензия": [("erectors", "primary"), ("glute_maximus", "secondary")],
    "Мертвая тяга со штангой": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
    "Становая тяга на прямых ногах": [("hamstrings_mid", "primary"), ("glute_maximus", "primary"), ("erectors", "secondary")],
    "Жим гири одной рукой": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим гантели одной рукой стоя": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Смите сидя на плечи": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Смите сидя с обратным хватом": [("deltoid_anterior", "primary"), ("deltoid_lateral", "secondary"), ("triceps_long", "secondary")],
    "Жим в Хаммере с обратным хватом": [("deltoid_posterior", "primary"), ("deltoid_lateral", "secondary")],
    "Подъем туловища на римском стуле": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Ножницы на полу": [("rectus_abdominis", "primary"), ("obliques", "secondary")],
    "Скручивания на наклонной скамье": [("rectus_abdominis", "primary")],
    "Сведение рук в кроссовере стоя": [("chest_pectoral", "primary")],
    "Сведение рук в тренажере «Баттерфляй»": [("chest_pectoral", "primary")],
    "Сведения в кроссовере сверху вниз (на низ груди)": [("chest_pectoral", "primary")],
    "Сведения в кроссовере снизу вверх (на верх груди)": [("chest_pectoral", "primary")],
    "Разведение гантели на наклонной скамье": [("chest_pectoral", "primary")],
    "Разведение рук с резинкой": [("chest_pectoral", "primary")],
    "Отжимания на брусьях широким хватом с акцентом на грудь": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим гантелей на горизонтальной скамье с нейтральным хватом": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим на наклонной скамье в Смите": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
    "Жим в тренажере наклонный": [("chest_pectoral", "primary"), ("deltoid_anterior", "secondary"), ("triceps_lateral", "secondary")],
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


_DEFAULT_TARGET_REGIONS: dict[str, list[tuple[str, str]]] = {
    "chest": [("chest_pectoral", "primary")],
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
        regions = _CUSTOM_TARGET_REGIONS.get(name) or _DEFAULT_TARGET_REGIONS.get(group)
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
