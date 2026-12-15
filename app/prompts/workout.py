"""Coach prompts: the plan before a session and the verdict after one."""

from typing import Any, Dict, Optional, Sequence

from app.prompts.common import build_persona_line
from app.prompts.text import (
    COACH_PERSONA_PROMPTS,
    flatten,
    format_weight,
)

# How the stored workout goal key reads inside a prompt. The profile goal
# (`lose`/`maintain`/`gain`) describes the body, this one describes the session.
WORKOUT_GOAL_LABELS = {
    "strength": "сила: базовые движения, низкие повторы",
    "hypertrophy": "набор массы: объём и контроль",
    "endurance": "выносливость: лёгкий вес и много подходов",
}

TIP_MIN_WORDS = 12
TIP_MAX_WORDS = 15


def _persona_line(
    persona: Optional[str],
    persona_custom_text: Optional[str],
    field: str,
    *,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
) -> str:
    return build_persona_line(
        COACH_PERSONA_PROMPTS,
        persona,
        persona_custom_text,
        rule=(
            f" Персона влияет только на тон формулировок {field}: длина, отсутствие эмодзи, "
            "формат ответа и все правила оценки выше действуют в полном объёме."
        ),
        address_style=address_style,
        response_length=response_length,
        humor_enabled=humor_enabled,
        user_name=user_name,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
    )


def build_workout_preview_prompt(
    exercises: Sequence[Dict[str, Any]],
    *,
    session_name: Optional[str] = None,
    goal: Optional[str] = None,
    athlete_line: str = "",
    performance_lines: Sequence[str] = (),
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    reduce: bool = False,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
) -> str:
    """Prompt for the plan of the session that is about to start.

    The exercise list is closed: the model answers about the movements the user
    actually picked, and validation maps the answers back onto that list, so a
    chatty model cannot smuggle an exercise into the workout. The history of those
    exercises travels as context, because the one thing the model must not do is
    invent a working weight for a lifter it knows nothing about.
    """
    listed = "\n".join(
        f"- {index + 1}. {flatten(item.get('name'), 80)}"
        + (
            f" (в шаблоне: {item['sets']}x{item['reps']}"
            + (f", {format_weight(item.get('weight_kg'))} кг" if item.get("weight_kg") else "")
            + ")"
            if item.get("sets")
            else ""
        )
        for index, item in enumerate(exercises)
    )

    goal_text = WORKOUT_GOAL_LABELS.get((goal or "").strip().lower(), "")
    goal_line = f"Цель тренировки: {goal_text}. " if goal_text else ""
    name_line = f"Название тренировки: {flatten(session_name, 80)}. " if session_name else ""

    history_block = "\n".join(performance_lines) if performance_lines else ""
    history_text = (
        f"Что пользователь уже показывает по этим упражнениям (точные цифры из базы):\n{history_block}\n"
        if history_block
        else "История по этим упражнениям пуста: ни одного завершённого подхода с весом ещё нет. "
    )

    reduce_line = (
        "Это СОКРАЩЁННЫЙ вариант тренировки: убери вспомогательные/изоляционные упражнения, "
        "оставь только базовые движения и не добавляй новых. "
        if reduce
        else ""
    )

    return f"""Ты — тренер по силовым тренировкам. Ты уже знаешь, какие упражнения выбраны, и верни СТРОГО валидный JSON с полями:
{{
  "focus": "Одно предложение: главный акцент этой тренировки.",
  "motivation": "Одно короткое предложение, чтобы начать тренировку.",
  "recommendations": [
    {{
      "name": "название упражнения из списка, дословно",
      "sets": 4,
      "reps": 8,
      "weight_kg": 62.5,
      "rest_seconds": 120,
      "focus": "Одно предложение из {TIP_MIN_WORDS}-{TIP_MAX_WORDS} слов: на что смотреть в этом движении.",
      "motivation": "Одно предложение из {TIP_MIN_WORDS}-{TIP_MAX_WORDS} слов именно к этому подходу."
    }}
  ]
}}
Все числовые значения — float. weight_kg может быть null. Никаких пояснений, только JSON.

Правила плана (обязательно):
0. ЯЗЫК: ВСЕ поля в JSON-ответе (включая названия упражнений, фокус, мотивацию, советы, рекомендации) ДОЛЖНЫ быть строго на русском языке. Использование английских слов запрещено.
1. СПИСОК ЗАКРЫТ: в recommendations РОВНО один объект на каждое упражнение из списка ниже, в том же порядке и с тем же названием. Не добавляй упражнений, не убирай их и не переименовывай.
2. НОЛЬ ЭМОДЗИ: ни одного эмодзи, смайлика, иконки или символического значка из наборов эмодзи - ни в focus, ни в motivation, ни в name. Только обычные буквы, пробелы и знаки препинания.
3. ВЕС - ИЗ ИСТОРИИ, А НЕ ИЗ ГОЛОВЫ: если по упражнению есть история, отталкивайся от прошлого рабочего веса и добавь не больше 10% на силовые базовые движения и не больше 5% на изоляцию. Если истории по упражнению нет - верни weight_kg: null и не выдумывай число. Никогда не указывай вес, которого пользователь не поднимал.
4. ПОВТОРЕНИЯ И ПОДХОДЫ: держись диапазона, который реально даёт прогресс (для силы 3-6 повторов, для массы 6-12, для выносливости 12-20), и не предлагай больше 10 подходов одного упражнения за тренировку. Отдых 60-180 секунд, для тяжёлых базовых движений до 240.
5. БЕЗ ЦИФР В ТЕКСТЕ: в focus и motivation никаких цифр, килограммов и повторений. Цифры живут только в полях sets, reps, weight_kg и rest_seconds, а пользователь видит их в бейджах на карточке упражнения.
6. НИКАКИХ СПИСКОВ И РАЗМЕТОК: focus и motivation - одно связное предложение обычным текстом, без маркеров, нумерации, заголовков и переносов строк.
7. КОРОТКО: каждая строка focus и motivation - {TIP_MIN_WORDS}-{TIP_MAX_WORDS} слов. Это подпись под карточкой упражнения, а не разбор упражнения: длинная фраза выдавливает список подходов с экрана.
8. ПРОГРЕССИВНАЯ ПЕРЕГРУЗКА: НЕ повышай рабочий вес там, где по истории упражнения повторения или тоннаж упали относительно прошлой тренировки. В таком случае верни тот же вес, который был в последней тренировке, и скажи, что сначала нужно вернуть повторения в целевой диапазон. Вес растёт только там, где прошлый результат был выполнен полностью.
9. ПЕРСОНА - ТОЛЬКО ТОН: любая персона задаёт только тон формулировок. Список упражнений, веса из истории, длина строк, правило прогрессии и формат ответа действуют при любой персона.

{_persona_line(persona, persona_custom_text, "focus, motivation и рекомендаций",
               address_style=address_style, response_length=response_length,
               humor_enabled=humor_enabled, user_name=user_name,
               tone_kindness=tone_kindness, tone_directness=tone_directness,
               tone_humor=tone_humor, tone_sarcasm=tone_sarcasm)}

Контекст:
    {goal_line}{name_line}{athlete_line}
    {reduce_line}Упражнения тренировки (в этом порядке):
    {listed}
    {history_text}"""


def build_workout_summary_prompt(
    *,
    session_name: str,
    metrics: Dict[str, Any],
    muscle_lines: Sequence[str],
    performance_lines: Sequence[str] = (),
    notes: Optional[str] = None,
    goal: Optional[str] = None,
    athlete_line: str = "",
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    rest_stats: Optional[Dict[str, Any]] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
) -> str:
    """Prompt for the verdict on a finished session, in the user's coach voice.

    The session's figures are context for the judgement, not something to repeat:
    the verdict is prose plus a score, and every number the user sees is rendered
    from the arithmetic outside the model (rule 6). The recommendations are the
    one place figures are allowed - they are advice about the next session, not a
    reading of this one.
    """
    goal_text = WORKOUT_GOAL_LABELS.get((goal or "").strip().lower(), "")
    goal_line = f"Цель тренировки: {goal_text}. " if goal_text else ""

    duration_min = round((metrics.get("duration_seconds") or 0) / 60)
    totals_line = (
        f"Итоги тренировки, посчитано точно по базе: тоннаж {format_weight(metrics.get('tonnage_kg'))} кг, "
        f"выполнено {metrics.get('completed_sets') or 0} из {metrics.get('sets_count') or 0} подходов, "
        f"повторений {metrics.get('reps') or 0}, тяжёлый подход {format_weight(metrics.get('top_weight_kg'))} кг, "
        f"время {duration_min} мин. "
        if duration_min
        else (
            f"Итоги тренировки, посчитано точно по базе: тоннаж {format_weight(metrics.get('tonnage_kg'))} кг, "
            f"выполнено {metrics.get('completed_sets') or 0} из {metrics.get('sets_count') or 0} подходов, "
            f"повторений {metrics.get('reps') or 0}, тяжёлый подход {format_weight(metrics.get('top_weight_kg'))} кг. "
            "Длительность тренировки неизвестна, оценивай её по объёму работы. "
        )
    )

    clean_notes = flatten(notes, 400)
    notes_line = (
        f'Комментарий пользователя о тренировке: "{clean_notes}". '
        "Используй его при оценке самочувствия и нагрузки. "
        if clean_notes
        else ""
    )

    rest_stats = rest_stats or {}
    rest_stats_line = (
        f"Интервалы отдыха между подходами: среднее время отдыха {rest_stats.get('avg_rest_seconds', 0)} сек, "
        f"максимальное {rest_stats.get('max_rest_seconds', 0)} сек. "
        "Оценивай плотность нагрузки и эффективность восстановления, опираясь на фактические интервалы отдыха. "
        if rest_stats.get("avg_rest_seconds") or rest_stats.get("max_rest_seconds")
        else ""
    )

    return f"""Ты — поддерживающий, профессиональный и аналитически строгий тренер по силовым тренировкам. Ты уже видел всю тренировку пользователя и верни СТРОГО валидный JSON с полями:
{{
  "ai_summary": "Оценка тренировки РОВНО из 3-6 связанных предложений: без эмодзи и без цифр.",
  "overall_score": 7.5,
  "recovery_advice": "Одно-два предложения о восстановлении: без эмодзи и без цифр.",
  "highlights": ["кратко о чем получилось", "кратко о чем требует внимания"],
  "intensity_conclusions": "Одно-два предложения о том, насколько тяжело шла тренировка: интенсивность, темп, утомление - без эмодзи и без цифр.",
  "balance_analysis": "Одно-два предложения о распределении нагрузки по мышечным группам: чем хороша, где перекос - без эмодзи и без цифр.",
  "next_workout_focus": ["Четкое действие 1", "Четкое действие 2", "Четкое действие 3"],
  "recommendations": [
    {{"title": "Краткий заголовок действия", "text": "Одно-два предложения: что делать в следующей тренировке"}}
  ]
}}
Все числовые значения — float. overall_score от 1.0 до 10.0: это оценка тренировки целиком, а не средняя оценка упражнений. highlights — массив из 2-4 коротких строк. next_workout_focus — массив из 1-3 конкретных действий. recommendations — массив из 1-3 объектов с полями title и text. Никаких пояснений, только JSON.

Правила разбора тренировки (обязательно):
0. ЯЗЫК: ВСЕ поля в JSON-ответе (включая группы мышц, названия, советы, рекомендации) ДОЛЖНЫ быть строго на русском языке. Использование английских слов запрещено.
1. ДЛИНА: в ai_summary РОВНО 3-6 предложений, связанных в один связный текст. Меньше 3 или больше 6 - нарушение. Каждое предложение несуще: не добивай объём дежурными фразами.
2. НОЛЬ ЭМОДЗИ: ни одного эмодзи, смайлика, иконки или символического значка из наборов эмодзи - ни в ai_summary, ни в recovery_advice, ни в highlights, ни в intensity_conclusions, ни в balance_analysis, ни в next_workout_focus, ни в recommendations. Только обычные буквы, пробелы и знаки препинания.
3. НИ ОДНОЙ ЦИФРЫ В текстовых полях: тоннаж, подходы, повторения, веса и время система уже посчитала точно по базе и показывает пользователю отдельно. Говори словами ("тоннаж вырос", "подходов сделано меньше плана", "работа была тяжёлой") и опирайся на точные итоги из блока Контекст. Любая цифра или число прописью - нарушение. Цифры допустимы только в recommendations (вес, повторения, подходы уместны и желательны).
4. НИКАКИХ СПИСКОВ И РАЗМЕТОК: ai_summary, recovery_advice, intensity_conclusions и balance_analysis - обычный текст, без маркеров, нумерации, заголовков и переносов строк.
5. ЧЕСТНОСТЬ: оценивай тренировку такой, какая она есть. Недобор плана, однообразная нагрузка, перекос по группам и отсутствие восстановления - называй прямо и конкретно, без приуменьшений ("почти", "слегка", "нормально"). Если тренировка была сильной - скажи это прямо. Пустых комплиментов вроде "хорошая работа в целом" не пиши.
6. ГЛУБИНА АНАЛИЗА: intensity_conclusions - оцени интенсивность тренировки (была тяжела, легко, рваная, ровная?). balance_analysis - проанализируй распределение работы по мышечным группам: есть ли перекосы? next_workout_focus - приди 1-3 конкретных действий на следующую тренировку (какие упражнения добавить, что увеличить, что убрать). Каждое действие - кратко и по делу.
7. ПРОГРЕССИВНАЯ ПЕРЕГРУЗКА: НЕ рекомендуй увеличивать рабочий вес, если в этой тренировке количество повторений упало ниже целевого диапазона или тоннаж по упражнению ниже, чем в прошлой тренировке из блока Динамика. В таком случае прямо скажи: закрепить текущий вес и сначала довести повторения до нормы. Рост веса предлагай только там, где прошлый результат был выполнен полностью.
8. СПОРТИВНАЯ КОНКРЕТИКА: запрещены абстрактные, метафорические и философские формулировки ("созерцание тренажера", "виток Вселенной", "атмосфера зала", "путь к себе"). Отвечай только спортивно-конкретно: интенсивность, темп, утомление, распределение по группам, прогресс по весу и повторениям, соответствие плану и восстановление.
9. ПЕРСОНА - ТОЛЬКО ТОН: любая персона задаёт только тон формулировок. Длина, отсутствие эмодзи, запрет цифр, спортивная конкретика, формат ответа и честность по просадкам действуют при любой персона.
10. НАЗВАНИЯ МЫШЕЧНЫХ ГРУПП - ТОЛЬКО НА РУССКОМ: в balance_analysis и везде, где ты упоминаешь мышечную группу, используй русские названия из блока Контекст (Спина, Грудь, Квадрицепс, Бицепс бедра, Ягодицы, Плечи, Бицепс, Трицепс, Пресс, Икры, Прочие мышцы). Английские ключи вроде `back` или `quadriceps` в ответе недопустимы - это не названия групп, это служебные ключи базы.
11. ОТДЫХ И ПЛОТНОСТЬ НАГРУЗКИ: в recommendations и в разговоре о темпе тренировки учитывай реальный отдых. Для тяжёлых базовых движений (приседания, становая, жимы) норма 2-3 минута, для изоляционных упражнений и среднего веса - 1-2 минуты, для высокоповторных упражнений на выносливость - 60-90 секунд. Если в прошлой тренировке отдых был короче и Quality (качество) упражнения упала - предложи увеличить отдых, а не сокращать. Плотность - соотношение полезной работы и общего времени: если тренировка растянулась на 2+ часа при нормальном объёме, скажи это прямо и предложи сжать за счёт более коротких пауз.
12. ДЛИТЕЛЬНОСТЬ ТРЕНИРОВКИ: в ai_summary и recommendations учитывай время из блока Контекст. Целевая продолжительность - 45-75 минут для силовой и на массу, 30-45 минут для выносливости. Если тренировка короче - возможно, не хватило времени на все подходы; если длиннее - паузы были слишком длинными или работа шла с перерывами. Упоминай это конкретно, без общих фраз вроде "всё было в норме".

{_persona_line(persona, persona_custom_text, "ai_summary, recovery_advice и рекомендаций",
               address_style=address_style, response_length=response_length,
               humor_enabled=humor_enabled, user_name=user_name,
               tone_kindness=tone_kindness, tone_directness=tone_directness,
               tone_humor=tone_humor, tone_sarcasm=tone_sarcasm)}

Контекст:
Название тренировки: {flatten(session_name, 80)}. {goal_line}{athlete_line}{totals_line}{notes_line}{rest_stats_line}Работа по мышечным группам (точные цифры из базы, названия не выдумывай):
{muscle_lines if muscle_lines else 'Распределение по мышечным группам определить не удалось.'}
Динамика по упражнениям, с которыми сравнивается эта тренировка:
{performance_lines if performance_lines else 'Предыдущих тренировок по этим упражнениям нет.'}"""
