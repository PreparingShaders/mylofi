from typing import Dict, List

from app.services.muscle_map import (  # noqa: F401 - re-exported for existing imports
    MUSCLE_GROUP_ORDER as _MUSCLE_GROUP_ORDER,
    MUSCLE_GROUPS,
)

# Display order for the grouped exercise picker. Upper body first, then legs,
# then full body; cardio is the last section and is registered in PR-4.
MUSCLE_GROUP_ORDER: List[str] = list(_MUSCLE_GROUP_ORDER)

EQUIPMENT: Dict[str, str] = {
    "barbell": "Штанга",
    "dumbbell": "Гантели",
    "machine": "Тренажёр",
    "cable": "Кабель",
    "bodyweight": "Собственный вес",
    "kettlebell": "Гиря",
    "resistance_band": "Резинка",
    "smith_machine": "Смит",
    "ez_bar": "Изогнутая штанга",
    "hammer": "Хаммер",
    "weight": "Вес",
    "treadmill": "Дорожка",
    "bike": "Велотренажёр",
    "elliptical": "Эллипс",
    "rower": "Гребной тренажёр",
    "stair_climber": "Степпер",
    "jump_rope": "Скакалка",
    "outdoor": "Улица",
    "plate_loaded": "Тренажёр с блинами",
    "assisted_machine": "Гравитрон",
    "ab_wheel": "Ролик для пресса",
    "suspension": "Подвесные петли",
    "air_bike": "Аэробайк",
    "ski_erg": "Лыжный тренажёр",
    "skillmill": "Инерционная дорожка",
}

EXERCISE_SEED: List[dict] = [
    # Грудь
    {"name": "Жим штанги лежа", "muscle_group": "chest", "equipment": "barbell", "is_compound": True},

    # Полное тело (full_body)
    {"name": "Бёрпи", "muscle_group": "full_body", "equipment": "bodyweight", "is_compound": True},
    {"name": "Трастеры с гантелями", "muscle_group": "full_body", "equipment": "dumbbell", "is_compound": True},
    {"name": "Трастеры со штангой", "muscle_group": "full_body", "equipment": "barbell", "is_compound": True},
    {"name": "Манмейкеры", "muscle_group": "full_body", "equipment": "dumbbell", "is_compound": True},

    # Гиря (kettlebell)
    {"name": "Мах гирей", "muscle_group": "full_body", "equipment": "kettlebell", "is_compound": True},
    {"name": "Турецкий подъём", "muscle_group": "full_body", "equipment": "kettlebell", "is_compound": True},
    {"name": "Приседания с гирей у груди", "muscle_group": "quadriceps", "equipment": "kettlebell", "is_compound": True},
    {"name": "Жим гири одной рукой", "muscle_group": "shoulders", "equipment": "kettlebell", "is_compound": True},
    {"name": "Становая тяга с гирей", "muscle_group": "back", "equipment": "kettlebell", "is_compound": True},
    {"name": "Румынская тяга с гирей", "muscle_group": "hamstrings", "equipment": "kettlebell", "is_compound": True},

    # Резинка (resistance_band)
    {"name": "Тяга резинки к лицу", "muscle_group": "shoulders", "equipment": "resistance_band", "is_compound": False},
    {"name": "Разведение рук с резинкой", "muscle_group": "chest", "equipment": "resistance_band", "is_compound": False},
    {"name": "Тяга резинки в наклоне", "muscle_group": "back", "equipment": "resistance_band", "is_compound": True},
    {"name": "Приседания с резинкой", "muscle_group": "quadriceps", "equipment": "resistance_band", "is_compound": True},
    {"name": "Махи ногой назад с резинкой", "muscle_group": "glutes", "equipment": "resistance_band", "is_compound": False},
    {"name": "Отведение бедра с резинкой", "muscle_group": "glutes", "equipment": "resistance_band", "is_compound": False},
    {"name": "Жим гантелей лежа", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": True},
    {"name": "Жим гантелей на наклонной скамье", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": True},
    {"name": "Жим в тренажере на грудь", "muscle_group": "chest", "equipment": "machine", "is_compound": True},
    {"name": "Жим в Хаммере на грудь", "muscle_group": "chest", "equipment": "hammer", "is_compound": True},
    {"name": "Жим в Хаммере на наклонной скамье (вверх)", "muscle_group": "chest", "equipment": "hammer", "is_compound": True},
    {"name": "Жим лежа в Смите", "muscle_group": "chest", "equipment": "smith_machine", "is_compound": True},
    {"name": "Жим на наклонной скамье в Смите", "muscle_group": "chest", "equipment": "smith_machine", "is_compound": True},
    {"name": "Сведение рук в тренажере «Пек-дек»", "muscle_group": "chest", "equipment": "machine", "is_compound": False},
    {"name": "Кроссовер (сведение рук на блоке)", "muscle_group": "chest", "equipment": "cable", "is_compound": False},
    {"name": "Отжимания на брусьях", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True},
    {"name": "Отжимания от пола", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True},

    # Спина
    {"name": "Подтягивания", "muscle_group": "back", "equipment": "bodyweight", "is_compound": True},
    {"name": "Тяга верхнего блока к груди", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга горизонтального блока к поясу", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга штанги в наклоне", "muscle_group": "back", "equipment": "barbell", "is_compound": True},
    {"name": "Тяга гантели одной рукой", "muscle_group": "back", "equipment": "dumbbell", "is_compound": True},
    {"name": "Тяга в тренажере с упором в грудь", "muscle_group": "back", "equipment": "machine", "is_compound": True},
    {"name": "Тяга рычажная в Хаммере", "muscle_group": "back", "equipment": "hammer", "is_compound": True},
    {"name": "Тяга вертикальная в Хаммере", "muscle_group": "back", "equipment": "hammer", "is_compound": True},
    {"name": "Пуловер на верхнем блоке", "muscle_group": "back", "equipment": "cable", "is_compound": False},
    {"name": "Гиперэкстензия", "muscle_group": "back", "equipment": "machine", "is_compound": False},
    {"name": "Становая тяга со штангой", "muscle_group": "back", "equipment": "barbell", "is_compound": True},

    # Ноги (Квадрицепсы, Бицепс бедра, Ягодицы, Икры)
    {"name": "Приседания со штангой", "muscle_group": "quadriceps", "equipment": "barbell", "is_compound": True},
    {"name": "Приседания в Смите", "muscle_group": "quadriceps", "equipment": "smith_machine", "is_compound": True},
    {"name": "Жим ногами в тренажере", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": True},
    {"name": "Гакк-приседания", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": True},
    {"name": "Разгибание ног сидя в тренажере", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": False},
    {"name": "Сгибание ног лежа в тренажере", "muscle_group": "hamstrings", "equipment": "machine", "is_compound": False},
    {"name": "Румынская тяга со штангой", "muscle_group": "hamstrings", "equipment": "barbell", "is_compound": True},
    {"name": "Румынская тяга с гантелями", "muscle_group": "hamstrings", "equipment": "dumbbell", "is_compound": True},
    {"name": "Ягодичный мостик со штангой (Hip Thrust)", "muscle_group": "glutes", "equipment": "barbell", "is_compound": True},
    {"name": "Ягодичный мостик в Смите", "muscle_group": "glutes", "equipment": "smith_machine", "is_compound": True},
    {"name": "Сведение ног в тренажере", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Разведение ног в тренажере", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Выпады с гантелями", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    {"name": "Выпады в Смите", "muscle_group": "quadriceps", "equipment": "smith_machine", "is_compound": True},
    {"name": "Болгарские сплит-приседания", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    {"name": "Подъемы на носки стоя в тренажере", "muscle_group": "calves", "equipment": "machine", "is_compound": False},
    {"name": "Подъемы на носки в Смите", "muscle_group": "calves", "equipment": "smith_machine", "is_compound": False},

    # Плечи
    {"name": "Армейский жим стоя", "muscle_group": "shoulders", "equipment": "barbell", "is_compound": True},
    {"name": "Жим гантелей сидя", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": True},
    {"name": "Жим в Смите сидя на плечи", "muscle_group": "shoulders", "equipment": "smith_machine", "is_compound": True},
    {"name": "Жим в Хаммере на плечи", "muscle_group": "shoulders", "equipment": "hammer", "is_compound": True},
    {"name": "Махи гантелями в стороны", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Махи гантелями в наклоне (задняя дельта)", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Махи в кроссовере в стороны", "muscle_group": "shoulders", "equipment": "cable", "is_compound": False},
    {"name": "Протяжка со штангой к подбородку", "muscle_group": "shoulders", "equipment": "barbell", "is_compound": True},
    {"name": "Шраги в Смите", "muscle_group": "shoulders", "equipment": "smith_machine", "is_compound": False},

    # Руки (Бицепс, Трицепс)
    {"name": "Сгибания рук со штангой на бицепс", "muscle_group": "biceps", "equipment": "barbell", "is_compound": False},
    {"name": "Сгибания рук с гантелями стоя", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сгибания рук «Молот» с гантелями", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сгибания рук на бицепс на нижнем блоке", "muscle_group": "biceps", "equipment": "cable", "is_compound": False},
    {"name": "Разгибания рук с канатом на верхнем блоке", "muscle_group": "triceps", "equipment": "cable", "is_compound": False},
    {"name": "Французский жим со штангой лежа", "muscle_group": "triceps", "equipment": "barbell", "is_compound": False},
    {"name": "Французский жим с EZ-грифом", "muscle_group": "triceps", "equipment": "ez_bar", "is_compound": False},
    {"name": "Разгибания рук из-за головы с гантелью", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Жим лежа узким хватом", "muscle_group": "triceps", "equipment": "barbell", "is_compound": True},

    # Пресс и Кор
    {"name": "Скручивания на полу", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъем ног в висе", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": True},
    {"name": "Скручивания на блоке «Молитва»", "muscle_group": "abs", "equipment": "cable", "is_compound": False},
    {"name": "Планка", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    # ДDX Fitness / TechnoGym additions — Грудь
    {"name": "Жим в тренажере TechnoGym Selection наклонный", "muscle_group": "chest", "equipment": "machine", "is_compound": True},
    {"name": "Жим в тренажере TechnoGym Pure Strength горизонтальный", "muscle_group": "chest", "equipment": "machine", "is_compound": True},
    {"name": "Жим в тренажере Artis Chest Press", "muscle_group": "chest", "equipment": "machine", "is_compound": True},
    {"name": "Сведения в кроссовере снизу вверх (на верх груди)", "muscle_group": "chest", "equipment": "cable", "is_compound": False},
    {"name": "Сведения в кроссовере сверху вниз (на низ груди)", "muscle_group": "chest", "equipment": "cable", "is_compound": False},
    {"name": "Жим гантелей на горизонтальной скамье с нейтральным хватом", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": True},
    {"name": "Пуловер с гантелью лежа на скамье", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": False},
    {"name": "Отжимания от скамьи с акцентом на грудь", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True},
    {"name": "Жим Свена (сдавливание блина перед грудью)", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": False},
    # ДDX Fitness / TechnoGym additions — Спина
    {"name": "Тяга нижнего блока узким параллельным хватом", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга верхнего блока обратным хватом", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга Т-грифа с упором в грудь", "muscle_group": "back", "equipment": "barbell", "is_compound": True},
    {"name": "Тяга Т-грифа в тренажере", "muscle_group": "back", "equipment": "machine", "is_compound": True},
    {"name": "Пуловер на верхнем блоке с прямой рукоятью", "muscle_group": "back", "equipment": "cable", "is_compound": False},
    {"name": "Вертикальная тяга в тренажере TechnoGym Selection", "muscle_group": "back", "equipment": "machine", "is_compound": True},
    {"name": "Горизонтальная тяга в тренажере TechnoGym Selection", "muscle_group": "back", "equipment": "machine", "is_compound": True},
    {"name": "Тяга одной рукой в кроссовере с нижнего блока", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Обратная гиперэкстензия", "muscle_group": "back", "equipment": "machine", "is_compound": False},
    {"name": "Становая тяга сумо со штангой", "muscle_group": "back", "equipment": "barbell", "is_compound": True},
    # ДDX Fitness / TechnoGym additions — Плечи (шраги)
    {"name": "Шраги с гантелями стоя", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Шраги со штангой стоя", "muscle_group": "shoulders", "equipment": "barbell", "is_compound": False},
    # ДDX Fitness / TechnoGym additions — Ноги
    {"name": "Жим одной ногой в тренажере", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": True},
    {"name": "Жим ногами с высокой постановкой стоп (на ягодицы)", "muscle_group": "glutes", "equipment": "machine", "is_compound": True},
    {"name": "Разгибания ног одной ногой в тренажере", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": False},
    {"name": "Сгибания ног сидя в тренажере TechnoGym", "muscle_group": "hamstrings", "equipment": "machine", "is_compound": False},
    {"name": "Сгибания ног стоя поочередно в тренажере", "muscle_group": "hamstrings", "equipment": "machine", "is_compound": False},
    {"name": "Румынская тяга в тренажере Смита", "muscle_group": "hamstrings", "equipment": "smith_machine", "is_compound": True},
    {"name": "Болгарские сплит-приседания в тренажере Смита", "muscle_group": "quadriceps", "equipment": "smith_machine", "is_compound": True},
    {"name": "Выпады в ходьбе с гантелями", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    {"name": "Махи ногой назад на нижнем блоке", "muscle_group": "glutes", "equipment": "cable", "is_compound": False},
    {"name": "Отведение бедра в кроссовере в сторону", "muscle_group": "glutes", "equipment": "cable", "is_compound": False},
    {"name": "Приведение бедра в кроссовере", "muscle_group": "quadriceps", "equipment": "cable", "is_compound": False},
    {"name": "Подъемы на носки сидя в тренажере TechnoGym", "muscle_group": "calves", "equipment": "machine", "is_compound": False},
    {"name": "Подъемы на носки в тренажере для жима ногами", "muscle_group": "calves", "equipment": "machine", "is_compound": False},
    {"name": "Кубковые приседания (Goblet Squat) с гантелью", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    # ДDX Fitness / TechnoGym additions — Плечи
    {"name": "Жим Арнольда с гантелями", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": True},
    {"name": "Махи гантелями перед собой", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Подъем рук перед собой в кроссовере", "muscle_group": "shoulders", "equipment": "cable", "is_compound": False},
    {"name": "Махи в кроссовере одной рукой в стороны", "muscle_group": "shoulders", "equipment": "cable", "is_compound": False},
    {"name": "Тяга к лицу (Face Pull) на верхнем блоке", "muscle_group": "shoulders", "equipment": "cable", "is_compound": False},
    {"name": "Жим в Хаммере с обратным хватом", "muscle_group": "shoulders", "equipment": "hammer", "is_compound": True},
    {"name": "Обратный пек-дек (на заднюю дельту) в тренажере", "muscle_group": "shoulders", "equipment": "machine", "is_compound": False},
    {"name": "Махи лежа на наклонной скамье на заднюю дельту", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    # ДDX Fitness / TechnoGym additions — Руки
    {"name": "Сгибания рук на скамье Скотта с EZ-грифом", "muscle_group": "biceps", "equipment": "ez_bar", "is_compound": False},
    {"name": "Сгибания рук на скамье Скотта с гантелями", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Концентрированные сгибания на бицепс с гантелью", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сгибания «Зоттмана» с гантелями", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разгибания рук с канатом обратным хватом на верхнем блоке", "muscle_group": "triceps", "equipment": "cable", "is_compound": False},
    {"name": "Разгибания рук с прямым грифом на верхнем блоке", "muscle_group": "triceps", "equipment": "cable", "is_compound": False},
    {"name": "Отжимания на брусьях с акцентом на трицепс", "muscle_group": "triceps", "equipment": "bodyweight", "is_compound": True},
    {"name": "Разгибания одной руки с гантелью из-за головы сидя", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Французский жим со штангой сидя", "muscle_group": "triceps", "equipment": "barbell", "is_compound": False},
    {"name": "Сгибания запястий со штангой сидя (предплечья)", "muscle_group": "forearms", "equipment": "barbell", "is_compound": False},
    {"name": "Разгибания запястий со штангой сидя (предплечья)", "muscle_group": "forearms", "equipment": "barbell", "is_compound": False},
    # ДDX Fitness / TechnoGym additions — Пресс и Кор
    {"name": "Подъем коленей в висе на перекладине", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": True},
    {"name": "Боковые скручивания на полу", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Боковая планка", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Русский твист с блином", "muscle_group": "abs", "equipment": "weight", "is_compound": False},
    {"name": "Скручивания на наклонной скамье", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъем прямых ног лежа на полу", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": True},
    # Comprehensive Catalog Expansion — Грудь
    {"name": "Разведение гантели лежа", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разведение гантели на наклонной скамье", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сведение рук в тренажере «Баттерфляй»", "muscle_group": "chest", "equipment": "machine", "is_compound": False},
    {"name": "Сведение рук в кроссовере стоя", "muscle_group": "chest", "equipment": "cable", "is_compound": False},
    {"name": "Отжимания на брусьях широким хватом с акцентом на грудь", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True},
    # Comprehensive Catalog Expansion — Плечи
    {"name": "Жим гантели одной рукой стоя", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": True},
    {"name": "Подъем рук вперед на тренажере Смита", "muscle_group": "shoulders", "equipment": "smith_machine", "is_compound": False},
    {"name": "Шраги с гантелями сидя", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Подъем передней дельты в наклоне с гантелями", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Жим в Смите сидя с обратным хватом", "muscle_group": "shoulders", "equipment": "smith_machine", "is_compound": True},
    # Comprehensive Catalog Expansion — Спина
    {"name": "Горизонтальная тяга в кроссовере", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Пуловер на нижнем блоке", "muscle_group": "back", "equipment": "cable", "is_compound": False},
    {"name": "Тяга верхнего блока узким хватом", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга одной рукой в кроссовере с верхнего блока", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Становая тяга на прямых ногах", "muscle_group": "back", "equipment": "barbell", "is_compound": True},
    # Comprehensive Catalog Expansion — Бицепс
    {"name": "Сгибания рук с EZ-грифом стоя", "muscle_group": "biceps", "equipment": "ez_bar", "is_compound": False},
    {"name": "Сгибания рук с гантелями из-за головы сидя", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разгибания рук обратным хватом на нижнем блоке", "muscle_group": "biceps", "equipment": "cable", "is_compound": False},
    {"name": "Сгибания рук в тренажере с упором в грудь", "muscle_group": "biceps", "equipment": "machine", "is_compound": False},
    # Comprehensive Catalog Expansion — Трицепс
    {"name": "Французский жим с гантелями лежа", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разгибания рук с канатом на нижнем блоке", "muscle_group": "triceps", "equipment": "cable", "is_compound": False},
    {"name": "Разгибания рук одной рукой из-за головы стоя", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    {"name": "Французский жим с гантелями стоя", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    # Comprehensive Catalog Expansion — Ноги и ягодицы
    {"name": "Мертвая тяга со штангой", "muscle_group": "hamstrings", "equipment": "barbell", "is_compound": True},
    {"name": "Подъемы на носки с гантелями", "muscle_group": "calves", "equipment": "dumbbell", "is_compound": False},
    {"name": "Ягодичный мостик с гантелями", "muscle_group": "glutes", "equipment": "dumbbell", "is_compound": True},
    {"name": "Сгибание ног лежа с гантелями", "muscle_group": "hamstrings", "equipment": "dumbbell", "is_compound": False},
    {"name": "Приседания с гантелями по бокам", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    {"name": "Выпады с гантелями назад", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    # Comprehensive Catalog Expansion — Пресс и корпус
    {"name": "Подъем туловища на римском стуле", "muscle_group": "abs", "equipment": "machine", "is_compound": False},
    {"name": "Ножницы на полу", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъем ног лежа на скамье", "muscle_group": "abs", "equipment": "machine", "is_compound": False},
    {"name": "Скручивания с отягощением", "muscle_group": "abs", "equipment": "weight", "is_compound": False},
    {"name": "Подъем таза вертикальный", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    # Comprehensive Catalog Expansion — Предплечья
    {"name": "Сгибания запястий с гантелями сидя", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разгибания запястий с гантелями сидя", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
]


# --- Curated catalog (PR-1) -------------------------------------------------
# Kept exactly as seeded since migration 020; the two TechnoGym rows are
# renamed here so the catalog does not depend on the vendor line.
DEPRECATED_EXERCISES: List[str] = [
    "Боковые скручивания на полу",
    "Болгарские сплит-приседания в тренажере Смита",
    "Выпады в Смите",
    "Выпады с гантелями назад",
    "Горизонтальная тяга в кроссовере",
    "Горизонтальная тяга в тренажере TechnoGym Selection",
    "Жим Свена (сдавливание блина перед грудью)",
    "Жим в Смите сидя на плечи",
    "Жим в Смите сидя с обратным хватом",
    "Жим в Хаммере с обратным хватом",
    "Жим в тренажере TechnoGym Selection наклонный",
    "Жим гантелей на горизонтальной скамье с нейтральным хватом",
    "Жим гантели одной рукой стоя",
    "Жим гири одной рукой",
    "Жим на наклонной скамье в Смите",
    "Концентрированные сгибания на бицепс с гантелью",
    "Манмейкеры",
    "Махи в кроссовере одной рукой в стороны",
    "Махи гантелями перед собой",
    "Махи лежа на наклонной скамье на заднюю дельту",
    "Махи ногой назад с резинкой",
    "Мертвая тяга со штангой",
    "Ножницы на полу",
    "Обратная гиперэкстензия",
    "Отжимания на брусьях широким хватом с акцентом на грудь",
    "Подъем передней дельты в наклоне с гантелями",
    "Подъем рук вперед на тренажере Смита",
    "Подъем рук перед собой в кроссовере",
    "Подъем туловища на римском стуле",
    "Подъемы на носки в тренажере для жима ногами",
    "Приведение бедра в кроссовере",
    "Приседания с гантелями по бокам",
    "Пуловер на верхнем блоке с прямой рукоятью",
    "Пуловер на нижнем блоке",
    "Пуловер с гантелью лежа на скамье",
    "Разведение гантели на наклонной скамье",
    "Разведение рук с резинкой",
    "Разгибания запястий с гантелями сидя",
    "Разгибания одной руки с гантелью из-за головы сидя",
    "Разгибания рук обратным хватом на нижнем блоке",
    "Разгибания рук одной рукой из-за головы стоя",
    "Разгибания рук с канатом на нижнем блоке",
    "Разгибания рук с канатом обратным хватом на верхнем блоке",
    "Сведение рук в кроссовере стоя",
    "Сведение рук в тренажере «Баттерфляй»",
    "Сведения в кроссовере сверху вниз (на низ груди)",
    "Сведения в кроссовере снизу вверх (на верх груди)",
    "Сгибание ног лежа с гантелями",
    "Сгибания «Зоттмана» с гантелями",
    "Сгибания запястий с гантелями сидя",
    "Сгибания рук на скамье Скотта с гантелями",
    "Сгибания рук с EZ-грифом стоя",
    "Сгибания рук с гантелями из-за головы сидя",
    "Скручивания на наклонной скамье",
    "Становая тяга на прямых ногах",
    "Трастеры со штангой",
    "Турецкий подъём",
    "Тяга Т-грифа в тренажере",
    "Тяга вертикальная в Хаммере",
    "Тяга верхнего блока обратным хватом",
    "Тяга верхнего блока узким хватом",
    "Тяга нижнего блока узким параллельным хватом",
    "Тяга одной рукой в кроссовере с верхнего блока",
    "Тяга одной рукой в кроссовере с нижнего блока",
    "Французский жим с гантелями лежа",
    "Французский жим с гантелями стоя",
    "Французский жим со штангой сидя",
    "Шраги в Смите",
    "Шраги с гантелями сидя",
]

RENAMED_EXERCISES: Dict[str, str] = {
    "Подъемы на носки сидя в тренажере TechnoGym": "Подъемы на носки сидя в тренажере",
    "Сгибания ног сидя в тренажере TechnoGym": "Сгибания ног сидя в тренажере",
}

# Vendor words and English movement names left in the catalog. The catalog and
# the user's saved sessions/templates are renamed together by migration 027 so
# the history keeps resolving muscle groups by name.
RUSSIAN_RENAMES: Dict[str, str] = {
    "Bird dog": "Подъём противоположной руки и ноги",
    "Dead bug": "Мёртвый жук",
    "Good morning со штангой": "Наклоны вперёд со штангой",
    "Hollow body hold (лодочка)": "Лодочка",
    "Mountain climbers": "Скалолаз",
    "Вертикальная тяга в тренажере TechnoGym Selection": "Вертикальная тяга в тренажере",
    "Горизонтальная тяга в тренажере TechnoGym Selection": "Горизонтальная тяга в тренажере",
    "Жим в тренажере Artis Chest Press": "Жим в рычажном тренажере на грудь",
    "Жим в тренажере TechnoGym Pure Strength горизонтальный": "Горизонтальный жим в тренажере",
    "Жим в тренажере TechnoGym Selection наклонный": "Жим в тренажере наклонный",
    "Кубковые приседания (Goblet Squat) с гантелью": "Кубковые приседания с гантелью",
    "Подтягивания обратным хватом (chin-up)": "Подтягивания обратным хватом",
    "Сгибания рук на скамье Скотта с EZ-грифом": "Сгибания рук на скамье Скотта с изогнутым грифом",
    "Сгибания рук с EZ-грифом стоя": "Сгибания рук с изогнутым грифом стоя",
    "Тяга к лицу (Face Pull) на верхнем блоке": "Тяга к лицу на верхнем блоке",
    "Французский жим с EZ-грифом": "Французский жим с изогнутым грифом",
    "Ягодичный мостик со штангой (Hip Thrust)": "Ягодичный мостик со штангой",
}

# Everything the runtime seed and migration 027 rename. Migration 026 keeps
# importing RENAMED_EXERCISES directly and must not change its behaviour.
ALL_RENAMES: Dict[str, str] = {**RENAMED_EXERCISES, **RUSSIAN_RENAMES}

# Basic movements the DDX catalog was missing; cardio rows arrive in PR-4.
NEW_BASE_EXERCISES: List[dict] = [
    {"name": "Жим штанги на наклонной скамье", "muscle_group": "chest", "equipment": "barbell", "is_compound": True},
    {"name": "Подтягивания обратным хватом", "muscle_group": "back", "equipment": "bodyweight", "is_compound": True},
    {"name": "Австралийские подтягивания (тяга в наклоне на перекладине)", "muscle_group": "back", "equipment": "bodyweight", "is_compound": True},
    {"name": "Фронтальные приседания со штангой", "muscle_group": "quadriceps", "equipment": "barbell", "is_compound": True},
    {"name": "Зашагивания на платформу с гантелями", "muscle_group": "quadriceps", "equipment": "dumbbell", "is_compound": True},
    {"name": "Приседания с собственным весом", "muscle_group": "quadriceps", "equipment": "bodyweight", "is_compound": True},
    {"name": "Обратные выпады без веса", "muscle_group": "quadriceps", "equipment": "bodyweight", "is_compound": True},
    {"name": "Наклоны вперёд со штангой", "muscle_group": "hamstrings", "equipment": "barbell", "is_compound": True},
    {"name": "Ягодичный мостик одной ногой", "muscle_group": "glutes", "equipment": "bodyweight", "is_compound": False},
    {"name": "Ягодичный мостик без веса", "muscle_group": "glutes", "equipment": "bodyweight", "is_compound": False},
    {"name": "Мёртвый жук", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъём противоположной руки и ноги", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Лодочка", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Скалолаз", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": True},
    {"name": "Фермерская прогулка с гантелями", "muscle_group": "full_body", "equipment": "dumbbell", "is_compound": True},
]

# Movements measured in time rather than weight x reps. Planks were already in
# the global catalog; their type is applied by the runtime seed and migration
# 028 without touching the frozen EXERCISE_SEED.
DURATION_ONLY_EXERCISES: List[str] = ["Планка", "Боковая планка"]

# Cardio rows shipped with migration 028. Frozen here because that migration
# imports this list directly; later DDX cardio additions live in
# ``DDX_CARDIO_EXERCISES`` below.
CARDIO_EXERCISES: List[dict] = [
    {"name": "Бег на дорожке", "muscle_group": "cardio", "equipment": "treadmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Ходьба на дорожке", "muscle_group": "cardio", "equipment": "treadmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Ходьба в горку на дорожке", "muscle_group": "cardio", "equipment": "treadmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервальный бег на дорожке", "muscle_group": "cardio", "equipment": "treadmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Езда на велотренажёре", "muscle_group": "cardio", "equipment": "bike", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на велотренажёре", "muscle_group": "cardio", "equipment": "bike", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Эллиптический тренажёр", "muscle_group": "cardio", "equipment": "elliptical", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Гребной тренажёр", "muscle_group": "cardio", "equipment": "rower", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на гребном тренажёре", "muscle_group": "cardio", "equipment": "rower", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Степпер (лестничный тренажёр)", "muscle_group": "cardio", "equipment": "stair_climber", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Скакалка", "muscle_group": "cardio", "equipment": "jump_rope", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Прыжки с разведением рук и ног", "muscle_group": "cardio", "equipment": "bodyweight", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Бег на улице", "muscle_group": "cardio", "equipment": "outdoor", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Быстрая ходьба на улице", "muscle_group": "cardio", "equipment": "outdoor", "is_compound": False, "exercise_type": "duration_distance"},
]


# --- DDX Fitness expansion (migration 037) ---------------------------------
# Equipment and stations present in DDX clubs: the Technogym/Matrix strength
# lines, plate-loaded "independent levers", cable stations, free-weight racks
# and benches, the functional zone (TRX, kettlebells, plyo boxes, GHD), plus
# the cardio Skill line (Skillmill, air bike, SkiErg) and horizontal bike.
#
# Names stay vendor-neutral (Russian only) so the catalog does not date itself
# with a single equipment generation. Targets live in exercise_muscles.py.
DDX_STRENGTH_EXERCISES: List[dict] = [
    # Грудь
    {"name": "Жим от груди в тренажёре с независимыми рычагами", "muscle_group": "chest", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Жим лёжа в тренажёре с независимыми рычагами", "muscle_group": "chest", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Жим сидя в тренажёре «Широкая грудь»", "muscle_group": "chest", "equipment": "machine", "is_compound": True},
    {"name": "Отжимания на брусьях в гравитроне", "muscle_group": "chest", "equipment": "assisted_machine", "is_compound": True},
    {"name": "Отжимания с ногами на скамье", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True},
    {"name": "Жим гантелей на наклонной скамье обратным хватом", "muscle_group": "chest", "equipment": "dumbbell", "is_compound": True},
    # Спина
    {"name": "Тяга верхнего блока в тренажёре с независимыми рычагами", "muscle_group": "back", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Гребная тяга в тренажёре с независимыми рычагами", "muscle_group": "back", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Тяга Т-грифа в рычажном тренажёре с упором в грудь", "muscle_group": "back", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Тяга на верхнюю часть спины в тренажёре с упором в грудь", "muscle_group": "back", "equipment": "machine", "is_compound": True},
    {"name": "Подтягивания в гравитроне", "muscle_group": "back", "equipment": "assisted_machine", "is_compound": True},
    {"name": "Тяга верхнего блока за голову", "muscle_group": "back", "equipment": "cable", "is_compound": True},
    {"name": "Тяга к лицу широким хватом на верхнем блоке", "muscle_group": "back", "equipment": "cable", "is_compound": False},
    {"name": "Пуловер в кроссовере стоя", "muscle_group": "back", "equipment": "cable", "is_compound": False},
    {"name": "Гиперэкстензия на скамье ГХД", "muscle_group": "back", "equipment": "bodyweight", "is_compound": False},
    # Плечи
    {"name": "Жим от плеч в тренажёре", "muscle_group": "shoulders", "equipment": "machine", "is_compound": True},
    {"name": "Жим в тренажёре с независимыми рычагами на плечи", "muscle_group": "shoulders", "equipment": "plate_loaded", "is_compound": True},
    {"name": "Махи в тренажёре «Дельта-машина»", "muscle_group": "shoulders", "equipment": "machine", "is_compound": False},
    {"name": "Разведения рук в тренажёре «Баттерфляй» на заднюю дельту", "muscle_group": "shoulders", "equipment": "machine", "is_compound": False},
    {"name": "Армейский жим сидя со штангой", "muscle_group": "shoulders", "equipment": "barbell", "is_compound": True},
    {"name": "Махи гантелями в стороны сидя", "muscle_group": "shoulders", "equipment": "dumbbell", "is_compound": False},
    {"name": "Обратные разведения в кроссовере", "muscle_group": "shoulders", "equipment": "cable", "is_compound": False},
    # Бицепс
    {"name": "Сгибания рук в тренажёре «Бицепс сидя»", "muscle_group": "biceps", "equipment": "machine", "is_compound": False},
    {"name": "Сгибания рук в кроссовере с нижнего блока", "muscle_group": "biceps", "equipment": "cable", "is_compound": False},
    {"name": "Сгибания рук с канатом «Молот» на нижнем блоке", "muscle_group": "biceps", "equipment": "cable", "is_compound": False},
    {"name": "Сгибания рук с гантелями сидя на наклонной скамье", "muscle_group": "biceps", "equipment": "dumbbell", "is_compound": False},
    # Трицепс
    {"name": "Отжимания в тренажёре «Отжимания сидя»", "muscle_group": "triceps", "equipment": "machine", "is_compound": True},
    {"name": "Разгибания рук в тренажёре «Разгибание предплечья»", "muscle_group": "triceps", "equipment": "machine", "is_compound": False},
    {"name": "Разгибания рук в тренажёре «Разгибание рук»", "muscle_group": "triceps", "equipment": "machine", "is_compound": False},
    {"name": "Разгибания рук из-за головы с канатом на верхнем блоке", "muscle_group": "triceps", "equipment": "cable", "is_compound": False},
    {"name": "Отжимания от скамьи сзади", "muscle_group": "triceps", "equipment": "bodyweight", "is_compound": True},
    {"name": "Разгибания рук в наклоне с гантелью", "muscle_group": "triceps", "equipment": "dumbbell", "is_compound": False},
    # Предплечья
    {"name": "Обратные сгибания рук со штангой", "muscle_group": "forearms", "equipment": "barbell", "is_compound": False},
    {"name": "Обратные сгибания рук с гантелями", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сгибания рук обратным хватом на скамье Скотта", "muscle_group": "forearms", "equipment": "ez_bar", "is_compound": False},
    {"name": "Сгибания запястий с гантелями сидя на скамье", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
    {"name": "Разгибания запястий с гантелями сидя на скамье", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
    {"name": "Сгибания запястий на нижнем блоке", "muscle_group": "forearms", "equipment": "cable", "is_compound": False},
    {"name": "Разгибания запястий на нижнем блоке", "muscle_group": "forearms", "equipment": "cable", "is_compound": False},
    {"name": "Удержание гантелей стоя", "muscle_group": "forearms", "equipment": "dumbbell", "is_compound": False},
    # Пресс и кор
    {"name": "Скручивания в тренажёре «Пресс-машина»", "muscle_group": "abs", "equipment": "machine", "is_compound": False},
    {"name": "Скручивания на регулируемой скамье для пресса", "muscle_group": "abs", "equipment": "machine", "is_compound": False},
    {"name": "Подъём коленей в упоре на тренажёре", "muscle_group": "abs", "equipment": "machine", "is_compound": True},
    {"name": "Скручивания на ролике для пресса", "muscle_group": "abs", "equipment": "ab_wheel", "is_compound": False},
    {"name": "Отжимания с протракцией лопаток", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False},
    {"name": "Планка с протракцией лопаток", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Жим Паллофа на блоке", "muscle_group": "abs", "equipment": "cable", "is_compound": False},
    {"name": "Дровосек на блоке", "muscle_group": "abs", "equipment": "cable", "is_compound": False},
    {"name": "Планка в подвесных петлях", "muscle_group": "abs", "equipment": "suspension", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Подъём ног в висе на брусьях", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": True},
    # Квадрицепсы
    {"name": "Приседания в машине для приседаний", "muscle_group": "quadriceps", "equipment": "machine", "is_compound": True},
    {"name": "Жим ногами в тренажёре с независимыми рычагами", "muscle_group": "quadriceps", "equipment": "plate_loaded", "is_compound": True},
    # Бицепс бедра
    {"name": "Румынская тяга на одной ноге с гантелью", "muscle_group": "hamstrings", "equipment": "dumbbell", "is_compound": True},
    {"name": "Сгибание ног лёжа одной ногой в тренажёре", "muscle_group": "hamstrings", "equipment": "machine", "is_compound": False},
    # Ягодицы
    {"name": "Ягодичный мост в тренажёре", "muscle_group": "glutes", "equipment": "machine", "is_compound": True},
    {"name": "Разгибание бедра стоя в тренажёре", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Отведение бедра назад в тренажёре", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Мах ногой назад в универсальном тренажёре для бёдер", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Отведение ноги в сторону в универсальном тренажёре для бёдер", "muscle_group": "glutes", "equipment": "machine", "is_compound": False},
    {"name": "Махи ногой в сторону на нижнем блоке", "muscle_group": "glutes", "equipment": "cable", "is_compound": False},
    {"name": "Обратная гиперэкстензия на скамье ГХД", "muscle_group": "glutes", "equipment": "bodyweight", "is_compound": False},
    {"name": "Ягодичный мостик с резинкой", "muscle_group": "glutes", "equipment": "resistance_band", "is_compound": False},
    # Икры
    {"name": "Подъёмы на носки с разведёнными наружу носками", "muscle_group": "calves", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъёмы на носки с носками внутрь", "muscle_group": "calves", "equipment": "bodyweight", "is_compound": False},
    {"name": "Подъёмы на носки одной ногой с гантелью", "muscle_group": "calves", "equipment": "dumbbell", "is_compound": False},
    {"name": "Жим ногами носками", "muscle_group": "calves", "equipment": "machine", "is_compound": False},
    {"name": "Разведение стоп с резинкой наружу", "muscle_group": "calves", "equipment": "resistance_band", "is_compound": False},
    {"name": "Подъёмы на носки сидя с отягощением", "muscle_group": "calves", "equipment": "weight", "is_compound": False},
    # Полное тело
    {"name": "Бёрпи с гантелями", "muscle_group": "full_body", "equipment": "dumbbell", "is_compound": True},
    {"name": "Трастеры с гирей", "muscle_group": "full_body", "equipment": "kettlebell", "is_compound": True},
    {"name": "Выпады с гантелями и жимом над головой", "muscle_group": "full_body", "equipment": "dumbbell", "is_compound": True},
    {"name": "Медвежья походка", "muscle_group": "full_body", "equipment": "bodyweight", "is_compound": True},
    {"name": "Фермерская прогулка с гирями", "muscle_group": "full_body", "equipment": "kettlebell", "is_compound": True},
]

# Cardio equipment from the DDX cardio zone and Skill line. Distance-capable
# machines use duration_distance; step mill intervals and ladder work are
# duration_only like the original cardio block.
DDX_CARDIO_EXERCISES: List[dict] = [
    {"name": "Интервалы на инерционной дорожке", "muscle_group": "cardio", "equipment": "skillmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Ходьба в горку на инерционной дорожке", "muscle_group": "cardio", "equipment": "skillmill", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Лыжный тренажёр", "muscle_group": "cardio", "equipment": "ski_erg", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на лыжном тренажёре", "muscle_group": "cardio", "equipment": "ski_erg", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Езда на аэробайке", "muscle_group": "cardio", "equipment": "air_bike", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на аэробайке", "muscle_group": "cardio", "equipment": "air_bike", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Езда на горизонтальном велотренажёре", "muscle_group": "cardio", "equipment": "bike", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на эллиптическом тренажёре", "muscle_group": "cardio", "equipment": "elliptical", "is_compound": False, "exercise_type": "duration_distance"},
    {"name": "Интервалы на степпере", "muscle_group": "cardio", "equipment": "stair_climber", "is_compound": False, "exercise_type": "duration_only"},
    {"name": "Ходьба по лестнице на степпере", "muscle_group": "cardio", "equipment": "stair_climber", "is_compound": False, "exercise_type": "duration_only"},
]


def _with_exercise_type(item: dict) -> dict:
    if item.get("exercise_type"):
        return item
    exercise_type = "duration_only" if item["name"] in DURATION_ONLY_EXERCISES else "weight_reps"
    return {**item, "exercise_type": exercise_type}


# What the runtime seed and the UI consider active. EXERCISE_SEED stays
# untouched because migrations 019/020 import it; CARDIO_EXERCISES stays
# untouched for migration 028.
CURATED_EXERCISE_SEED: List[dict] = (
    [
        _with_exercise_type({**item, "name": ALL_RENAMES.get(item["name"], item["name"])})
        for item in EXERCISE_SEED
        if item["name"] not in DEPRECATED_EXERCISES
    ]
    + [_with_exercise_type(item) for item in NEW_BASE_EXERCISES]
    + CARDIO_EXERCISES
    + [_with_exercise_type(item) for item in DDX_STRENGTH_EXERCISES]
    + DDX_CARDIO_EXERCISES
)
