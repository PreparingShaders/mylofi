"""Nutrition prompts: dish photo, daily recap and cross-domain synergy."""

import json
from typing import Any, Dict, Optional, Sequence

from app.prompts.common import build_persona_line
from app.prompts.text import (
    PERSONA_PROMPTS,
    SYNERGY_PERSONA_PROMPTS,
    VERDICT_MAX_SENTENCES,
    VERDICT_MIN_SENTENCES,
    describe_goal,
    flatten,
    format_amount,
    sanitize_user_notes,
)

# A day's meal list is context for "what has the user already eaten", not a
# diary to quote in full: the newest items matter most when the list is long.
MAX_TODAY_MEALS_IN_PROMPT = 12


def _trend_context_line(trends: Optional[Dict[str, Any]]) -> str:
    """Average intake for the previous week, two weeks and month, as context.

    The numbers are handed over so the model can tell a one-off meal from a
    repeated pattern; the dish verdict itself still keeps macro digits out of
    its prose, so the line is internal reasoning context, not text to copy.
    """
    if not isinstance(trends, dict):
        return ""
    windows = trends.get("windows") or {}
    parts = []
    for days in (7, 14, 30):
        window = windows.get(days)
        if not window or not window.get("days_with_meals"):
            continue
        averages = [
            f"{window['avg_calories']} ккал, белки {window['avg_protein_g']} г, "
            f"жиры {window['avg_fat_g']} г, углеводы {window['avg_carbs_g']} г"
        ]
        if window.get("avg_fiber_g") is not None:
            averages.append(f"клетчатка {window['avg_fiber_g']} г")
        if window.get("avg_sugar_g") is not None:
            averages.append(f"свободный сахар {window['avg_sugar_g']} г")
        if window.get("avg_sodium_mg") is not None:
            averages.append(f"натрий {window['avg_sodium_mg']} мг")
        counts = []
        if window.get("days_over_fat"):
            counts.append(f"жиры - {window['days_over_fat']}")
        if window.get("days_over_calories"):
            counts.append(f"калории - {window['days_over_calories']}")
        if window.get("days_over_carbs"):
            counts.append(f"углеводы - {window['days_over_carbs']}")
        if window.get("days_over_sugar"):
            counts.append(f"сахар - {window['days_over_sugar']}")
        if window.get("days_over_sodium"):
            counts.append(f"натрий - {window['days_over_sodium']}")
        if window.get("days_under_protein"):
            counts.append(f"недобор белка - {window['days_under_protein']}")
        if window.get("days_under_fiber"):
            counts.append(f"недобор клетчатки - {window['days_under_fiber']}")
        suffix = (
            f"; дней с нарушением: {', '.join(counts)}"
            if counts
            else ""
        )
        parts.append(
            f"Средние за предыдущие {days} дней (дней с приёмами: {window['days_with_meals']}): "
            + ", ".join(averages)
            + f"{suffix}. "
        )
    if not parts:
        return ""
    return (
        "Тренд питания по прошлым дням (посчитано системой, сегодняшний день сюда не входит): "
        + "".join(parts)
    )


def _remaining_context_line(
    targets: Optional[Dict[str, Any]],
    current_balance: Optional[Dict[str, Any]],
) -> str:
    """How much of each daily target is left before this meal, computed by SQL.

    Passing the remainder explicitly keeps the model from doing fuzzy mental
    subtraction: when there are 10 g of fat left and the dish has 22 g, the
    prompt itself says the remainder is 10 g, so the verdict has to call the
    overrun instead of describing it as "almost at the limit".
    """
    if not isinstance(targets, dict):
        return ""
    balance = current_balance if isinstance(current_balance, dict) else {}
    pairs = (
        ("калории", "target_calories", "calories", "ккал"),
        ("белки", "target_protein_g", "protein_g", "г"),
        ("жиры", "target_fat_g", "fat_g", "г"),
        ("углеводы", "target_carbs_g", "carbs_g", "г"),
        ("клетчатка", "target_fiber_g", "fiber_g", "г"),
        ("свободный сахар", "target_sugar_g", "sugar_g", "г"),
        ("натрий", "target_sodium_mg", "sodium_mg", "мг"),
    )
    parts = []
    for label, target_key, balance_key, unit in pairs:
        target = targets.get(target_key)
        if target is None:
            continue
        consumed = balance.get(balance_key) or 0
        try:
            remaining = float(target) - float(consumed)
        except (TypeError, ValueError):
            continue
        parts.append(f"{label} {format_amount(remaining)} {unit}")
    if not parts:
        return ""
    return (
        "Остаток до дневных норм перед этим приёмом (посчитано системой; "
        "отрицательное значение — норма уже превышена): "
        + ", ".join(parts)
        + ". "
    )


def _today_meals_block(today_meals: Optional[Sequence[Dict[str, Any]]]) -> str:
    """Brief list of dishes already eaten today, with time and key macros."""
    if not today_meals:
        return ""
    items = [item for item in today_meals if isinstance(item, dict)]
    if not items:
        return ""
    shown = items[-MAX_TODAY_MEALS_IN_PROMPT:]
    lines = []
    for item in shown:
        name = flatten(
            item.get("dish_name") or item.get("name") or "Блюдо без названия",
            80,
        )
        time_label = flatten(item.get("time"), 8)
        macros = []
        if item.get("calories") is not None:
            macros.append(f"{format_amount(item.get('calories'))} ккал")
        if item.get("protein_g") is not None:
            macros.append(f"белки {format_amount(item.get('protein_g'))} г")
        if item.get("fat_g") is not None:
            macros.append(f"жиры {format_amount(item.get('fat_g'))} г")
        if item.get("carbs_g") is not None:
            macros.append(f"углеводы {format_amount(item.get('carbs_g'))} г")
        detail = f" ({', '.join(macros)})" if macros else ""
        prefix = f"- {time_label}: " if time_label else "- "
        lines.append(f"{prefix}{name}{detail}")
    dropped = len(items) - len(shown)
    tail = (
        f"\n(показаны последние {len(shown)} из {len(items)} приёмов; "
        "остальные уже учтены в итогах дня)"
        if dropped > 0
        else ""
    )
    return (
        "Сегодня уже съедено до этого блюда (по времени):\n"
        + "\n".join(lines)
        + tail
        + "\n"
    )


def build_dish_prompt(
    user_goal: Optional[str] = None,
    targets: Optional[Dict[str, Any]] = None,
    current_balance: Optional[Dict[str, Any]] = None,
    user_notes: Optional[str] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    meal_type: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    today_meals: Optional[Sequence[Dict[str, Any]]] = None,
    enable_clarification: bool = False,
    habit_context: Optional[str] = None,
    previous_analysis: Optional[Dict[str, Any]] = None,
    clarification_note: Optional[str] = None,
) -> str:
    goal_text = describe_goal(user_goal)
    is_refine = previous_analysis is not None or bool(clarification_note)

    t_cal = targets.get("target_calories") if targets else None
    t_pro = targets.get("target_protein_g") if targets else None
    t_fat = targets.get("target_fat_g") if targets else None
    t_carb = targets.get("target_carbs_g") if targets else None
    t_fib = targets.get("target_fiber_g") if targets else None
    t_sug = targets.get("target_sugar_g") if targets else None
    t_sod = targets.get("target_sodium_mg") if targets else None

    b_cal = current_balance.get("calories") if current_balance else None
    b_pro = current_balance.get("protein_g") if current_balance else None
    b_fat = current_balance.get("fat_g") if current_balance else None
    b_carb = current_balance.get("carbs_g") if current_balance else None
    b_fib = current_balance.get("fiber_g") if current_balance else None
    b_sug = current_balance.get("sugar_g") if current_balance else None
    b_sod = current_balance.get("sodium_mg") if current_balance else None

    targets_text = (
        f"{format_amount(t_cal)} ккал, белки {format_amount(t_pro)} г, "
        f"жиры {format_amount(t_fat)} г, углеводы {format_amount(t_carb)} г"
    )
    reference_targets = []
    if t_fib is not None:
        reference_targets.append(f"клетчатка {format_amount(t_fib)} г")
    if t_sug is not None:
        reference_targets.append(f"свободный сахар {format_amount(t_sug)} г")
    if t_sod is not None:
        reference_targets.append(f"натрий {format_amount(t_sod)} мг")
    if reference_targets:
        targets_text += ", " + ", ".join(reference_targets)

    target_line = (
        f"Цель пользователя: {goal_text}. Дневные нормы: {targets_text}. "
        if any(
            value is not None
            for value in (t_cal, t_pro, t_fat, t_carb, t_fib, t_sug, t_sod)
        )
        else "Дневные нормы пользователя не заданы (знак '?' означает, что нормы нет): оценивай блюдо без сравнения с нормами. "
    )

    balance_text = (
        f"{format_amount(b_cal)} ккал, белки {format_amount(b_pro)} г, "
        f"жиры {format_amount(b_fat)} г, углеводы {format_amount(b_carb)} г"
    )
    reference_balance = []
    if b_fib is not None:
        reference_balance.append(f"клетчатка {format_amount(b_fib)} г")
    if b_sug is not None:
        reference_balance.append(f"свободный сахар {format_amount(b_sug)} г")
    if b_sod is not None:
        reference_balance.append(f"натрий {format_amount(b_sod)} мг")
    if reference_balance:
        balance_text += ", " + ", ".join(reference_balance)

    balance_line = (
        f"Уже потреблено сегодня до этого приёма пищи: {balance_text}. "
        if any(
            value is not None
            for value in (b_cal, b_pro, b_fat, b_carb, b_fib, b_sug, b_sod)
        )
        else ""
    )
    remaining_line = _remaining_context_line(targets, current_balance)
    today_meals_context = _today_meals_block(today_meals)

    # The comment is what the model cannot see: the portion the user knows, the
    # hidden oil or sugar, the dish eaten at a restaurant. It outranks a vague
    # guess from the photo but never overrides what is visible.
    user_notes_text = sanitize_user_notes(user_notes)
    notes_line = (
        f'Комментарий пользователя к блюду: "{user_notes_text}". '
        "Используй его при оценке порции и состава, приоритетно перед догадками по фото. "
        if user_notes_text
        else ""
    )

    meal_type_labels = {
        "breakfast": "завтрак",
        "lunch": "обед",
        "dinner": "ужин",
        "snack": "перекус",
    }
    meal_type_key = (meal_type or "").strip().lower()
    meal_type_word = meal_type_labels.get(meal_type_key)
    meal_type_line = (
        f"Тип приёма пищи: {meal_type_word}. Учитывай это при оценке состава и порции. "
        if meal_type_word
        else ""
    )

    # The persona is a tone of voice, not a task: it is stated once, up front, and
    # the rules below keep every one of them (the JSON contract, the verdict
    # length, the no-emoji and no-digits rules) binding regardless of voice.
    persona_line = build_persona_line(
        PERSONA_PROMPTS,
        persona,
        persona_custom_text,
        rule=(
            " Персона и манера влияют только на тон формулировок dish_summary и recommendation: "
            "характер, юмор, сарказм, теплота или прямота меняют слова, но не факты, не оценку, "
            "не честность по превышениям и не смысл совета. dish_description - простое понятное "
            "объяснение состава и его свойств без голоса персоны, но с ясным ответом, что в блюде "
            "хорошо или плохо и почему. Длина, отсутствие эмодзи, "
            "запрет на цифры макросов и все правила оценки выше действуют в полном объёме."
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

    trend_line = _trend_context_line(trends)
    trend_context = f"\n{trend_line}" if trend_line else ""
    habit_context_block = f"\n{habit_context}" if habit_context else ""

    identity_fields = (
        '  "dish_key": "канонический ключ блюда: 1-3 слова, строчные, именительный падеж, без брендов, процентов и характеристик (например: творог, картофель фри, котлета по-киевски)",\n'
        '  "portion_g": 350.0,\n'
        '  "dish_attributes": {"cooking": "boiled", "protein_source": "dairy", "vegetables": false, "whole_grain": true, "processed": false},\n'
    )
    refine_block = ""
    if is_refine:
        previous_json = json.dumps(previous_analysis or {}, ensure_ascii=False)
        if len(previous_json) > 4000:
            previous_json = previous_json[:4000]
        refine_block = (
            "\nРЕЖИМ УТОЧНЕНИЯ: пользователь уже получил предварительный анализ и ответил на уточняющий вопрос. "
            "Пересчитай блюдо с учётом ответа пользователя. Меняй только то, что следует из ответа; остальные поля и формулировки "
            "сохрани максимально близко к предыдущему анализу. Новый вопрос не задавай и поле clarification не возвращай. "
            "Ответ пользователя приоритетнее догадки по фото.\n"
            f"Предыдущий анализ (JSON): {previous_json}\n"
            f"{clarification_note or ''}\n"
        )

    return f"""Ты — спортивный нутрициолог. Проанализируй фото еды с учётом цели и текущего баланса пользователя и верни СТРОГО валидный JSON с полями:
{{
  "dish_name": "название блюда на русском",
{identity_fields}  "dish_summary": "Одно короткое предложение (до 12 слов): понятный новичку вердикт — нормальная ли это еда и уместный ли выбор для цели, простыми словами, без цифр и перечисления состава.",
  "dish_description": "2-3 коротких предложения простыми словами: что внутри и сколько примерно, затем что в этом хорошего или плохого и почему — понятное объяснение вывода, без повторения dish_summary, советов и цифр КБЖУ.",
  "calories": 350.0,
  "protein_g": 12.0,
  "fat_g": 6.0,
  "carbs_g": 58.0,
  "fiber_g": 5.0,
  "sugar_g": 10.0,
  "sodium_mg": 120.0,
  "photo_box": {{"x1": 120, "y1": 180, "x2": 880, "y2": 940}},
  "components": [
    {{"name": "Овсянка", "kcal": 220.0, "dominant": "carbs"}},
    {{"name": "Ягоды", "kcal": 60.0, "dominant": "carbs"}},
    {{"name": "Орехи и семечки", "kcal": 70.0, "dominant": "fat"}}
  ],
  "tags": ["каша", "завтрак", "ягоды"],
  "quality_score": 8.5,
  "quality_metrics": [
    {{"label": "Белок", "score": 8.0}},
    {{"label": "Клетчатка", "score": 7.5}},
    {{"label": "Обработка", "score": 6.5}}
  ],
  "recommendation": "Ровно одно короткое предложение: один конкретный прикладной совет в голосе персоны."
}}
Все числовые значения — float. Единицы: calories — ккал, protein_g / fat_g / carbs_g / fiber_g / sugar_g — граммы, sodium_mg — миллиграммы. Сумма калорий должна примерно соответствовать 4*protein_g + 9*fat_g + 4*carbs_g. quality_score от 1.0 до 10.0. quality_metrics — ровно 3 объекта с полями label (строка) и score (float 0-10). dish_summary — ровно одно короткое предложение. dish_description — 2-3 коротких предложения. recommendation — ровно одно короткое предложение. Никаких пояснений, только JSON.

Правила оценки блюда и текстов (обязательно):
1. РОЛИ ПОЛЕЙ: dish_summary — только вердикт (нормальная ли это еда или нет и почему, простыми словами); dish_description — состав и порция плюс понятное объяснение, что в блюде хорошо или плохо и почему; recommendation — один совет: ровно один конкретный прикладной совет. Не повторяй одну мысль в разных полях: описание объясняет причины, но не пересказывает вердикт и не советует, совет не пересказывает вердикт. Legacy-поле ai_verdict не пиши: оно собирается из dish_summary и recommendation и должно читаться как РОВНО {VERDICT_MIN_SENTENCES}-{VERDICT_MAX_SENTENCES} предложения, без воды и повторов.
2. НОЛЬ ЭМОДЗИ: ни одного эмодзи, смайлика, иконки или символического значка из наборов эмодзи - ни в dish_summary, ни в dish_description, ни в recommendation, ни в dish_name, ни в tags, ни в label у quality_metrics. Только обычные буквы, пробелы и знаки препинания.
3. НОЛЬ ЦИФР МАКРОСОВ В ТЕКСТЕ: в dish_summary и recommendation не пиши калории, граммы белков, жиров, углеводов, проценты и остаток по нормам ("превышение на 240 ккал", "белок больше нормы на 18 г" - запрещено). В dish_description можно указать ориентир порции или объёма в граммах или миллилитрах, но не калории и не БЖУ. Любые числа в тексте пиши цифрами, а не словами: "180 г", "300 мл", "40 г", а не "сто восемьдесят граммов", "триста миллилитров", "сорок граммов". Цифры макросов живут только в числовых полях JSON, а пользователь уже видит их в бейджах на карточке. Дневные нормы из контекста нужны тебе как внутренний расчёт, чтобы понимать, где блюдо стоит относительно цели, а не чтобы пересказывать их вслух.
4. ПРОСТОЙ ЯЗЫК ДЛЯ НОВИЧКА: пиши так, чтобы понял человек без знаний о питании. Запрещены канцеляризмы и жаргон ("нутритивная ценность", "атлет", "профиль", "макронутриенты", "рацион", "сбалансированный профиль"), сложные термины, а также расплывчатые и странные обороты вроде "хлопоты с натрием" или "добавит проблем". Называй конкретный показатель и его эффект по-человечески: "много жира", "мало белка", "сытная еда", "много соли", "почти доберёт дневной лимит натрия".
5. СУТЬ ВЕРДИКТА И ОБЪЯСНЕНИЕ: в dish_summary дай короткую человеческую оценку блюда и выбора пользователя с учётом цели: насколько блюдо даёт сытость, насколько качественный состав, есть ли перекос по жирам, сахару, соли, белку или клетчатке, уместно ли это блюдо для цели; это не сухое описание состава и не энциклопедия, и не смешивай вердикт с советами. В dish_description сначала назови, что внутри и сколько примерно, затем объясни простыми словами, почему вывод именно такой: например, высокая степень переработки и лишние жиры, жарка во фритюре и много соли, сладкая газировка и лишний сахар; или наоборот — цельные продукты, овощи и клетчатка, нежирный белок. Не пиши общие слова без причины: пользователь должен понять, что именно в блюде хорошо, а что плохо.
6. ПРЕВЫШЕНИЕ: если после этого блюда сахар, натрий, калории, жиры или углеводы выше нормы - назови показатель словом и дай замену ("жиры выше нормы - убери масло и сыр"); не приуменьшай ("чуть выше", "близко к норме", "в пределах нормы" - запрещено). Если всё в пределах нормы - скажи это прямо, без цифр. Если норм нет ('?') - оценивай блюдо само по себе, без сравнения.
7. БЕЛОК - ВСЕГДА ПЛЮС: превышение белка никогда не подаётся как ошибка, избыток, перебор или замечание. Белок выше нормы - это польза для мышц и для сытости, и модель обязана это отметить и похвалить. Недобор белка - честный минус блюда.
8. ПЕРСОНА - ТОЛЬКО ТОН: персона и выбранные тона задают только тон формулировок dish_summary и recommendation. Длина, отсутствие эмодзи, запрет на цифры макросов, честность по превышениям и похвала белку действуют при любой персоне. Нейтральный тон не отменяет оценки: сдержанность - это манера, а не отсутствие суждения. Оценка касается блюда и выбора, а не личности пользователя; при реальных срывах, болезни или сильном превышении норм тон уступает поддержке и конкретному действию.
9. ВИЗУАЛЬНЫЙ МАСШТАБ И ВЕС: сравнивай размер блюда со стандартной посудой (тарелки, миски, чашки, приборы) и окружающими предметами, чтобы оценить реальный объём и массу. Оценивай вес каждого компонента в граммах (белки, углеводы, соусы) перед расчётом макросов. Ориентиры порций: стандартное основное блюдо 350-500 г, порция супа в миске 300-450 г, если пользователь не указал иное.
10. ПОРЯДОК РАСЧЁТА (внутренний, в ответе не показывай): сначала определи блюдо и основные видимые компоненты, затем оцени примерную массу каждого компонента в граммах (сравнивай с посудой и приборами), затем учти скрытые жиры/масла/соусы/заправки и только потом считай итоговые калории, белки, жиры и углеводы. Итог должен быть согласован с оценёнными граммовками, а не взятым из головы.
11. НЕ ВЫДУМЫВАЙ: не добавляй ингредиенты, которых нет на фото и в комментарии пользователя. Если состав неоднозначен - выбери самый вероятный вариант, зафиксируй его как допущение и держи оценку консервативной; не приписывай блюду лишние калории/ингредиенты на всякий случай. Уточняющий вопрос пользователю задаётся отдельным шагом, в этом ответе его не формируй.
12. КОММЕНТАРИЙ ПОЛЬЗОВАТЕЛЯ ПРИОРИТЕТЕН над визуальной догадкой (порция, скрытое масло, реальный состав). Если комментарий противоречит фото - доверяй комментарию.
13. НЕЧЁТКОЕ/НЕРАЗБИРАЕМОЕ ФОТО: если изображение размыто, не относится к еде или не читается, не отказывайся от ответа (схема требует поля) - верни осторожную минимальную оценку и честно отметь в dish_description и recommendation, что фото нечёткое и оценка приблизительная (без цифр).
14. ЦЕЛЬ И ОСТАТОК ДНЯ: оценивай блюдо в связке с целью пользователя и уже съеденным сегодня. Сложи уже съеденное с этим блюдом по твоей оценке и проверь каждый показатель: калории, белки, жиры, углеводы, сахар, натрий. Остаток до нормы перед этим приёмом уже посчитан системой в блоке Контекст - используй его как данность и не пересчитывай в свою пользу. Если после приёма норма превышена хотя бы по одному из них - это главная мысль ответа, а не второстепенная: назови показатель словом и что сделать в оставшуюся часть дня. При цели "дефицит калорий (похудение)" выход за норму калорий или жиров прямо называй шагом против цели; при "профицит калорий (набор массы)" так же прямо называй недобор калорий и белка. Доброжелательность, мотивация и юмор не отменяют эту сверку: "всё хорошо" и "пойдёт" при превышении запрещены.
15. СИСТЕМНОСТЬ: если в контексте есть средние за прошлые дни, сравни с ними сегодняшний показатель. Когда сегодня хуже среднего, а среднее уже выше нормы - скажи, что превышение повторяется, а не случилось впервые. Если дней с приёмами меньше трёх, выводов о системе не делай.
16. НЕТ НОРМЫ: если дневная норма не задана ('?'), не выдумывай её и не ругай за несуществующее превышение - оценивай состав блюда и цель, а один из советов посвяти тому, чтобы заполнить норму.
17. ШКАЛА ОЦЕНКИ: quality_score — честная оценка блюда целиком от 1.0 до 10.0:
- 8-10: хороший выбор — полезное, сбалансированное блюдо, вписывается в цель;
- 6-7.9: нормальный выбор — есть польза, но есть умеренный перекос или обработка;
- 4-5.9: спорный выбор — вкусно или сытно, но много жира, сахара, соли или мало белка/клетчатки;
- 1-3.9: не лучший выбор — явно против цели или почти без пользы.
ВАЖНО ДЛЯ ОЦЕНКИ: если жиры дают больше примерно 45% калорий блюда, или блюдо приготовлено во фритюре, или это сильно переработанный продукт (колбаса, сосиски, наггетсы, фастфуд), или в нём много сахара/соли — ставь не выше 5.9 (это «спорный выбор»), даже если в блюде есть белок. Высокий белок не превращает жирное жареное блюдо в «нормальный выбор».
quality_metrics — ровно 3 объекта с фиксированными label: "Белок" (сколько и насколько хорош белок), "Клетчатка" (овощи, фрукты, цельные злаки), "Обработка" (10 — цельное блюдо, 1 — фастфуд или полуфабрикат с добавками). Не добавляй другие критерии.
18. СЕГОДНЯШНИЙ РАЦИОН И РЕШЕНИЕ О ПРИЁМЕ ПИЩИ: в блоке «Сегодня уже съедено» перечислены блюда, которые пользователь уже съел сегодня, - учитывай их и при уместности ссылайся на конкретное блюдо или повтор. Остаток до нормы перед этим приёмом посчитан системой: сравни с ним калории, белки, жиры, углеводы, сахар и натрий этого блюда. Если после этого блюда хотя бы один показатель (кроме белка) выходит за норму, прямо скажи, что приём пищи выводит день за рамки, и порекомендуй сейчас это не есть, отложить или заменить более лёгким подходящим вариантом. Не пиши «запас почти закончился», «почти лимит» или «близко к норме», если превышение после блюда уже происходит. Например, если до нормы по жирам оставалось мало, а в блюде жиров больше остатка - так и скажи: это уже перебор по жирам, блюдо сейчас не вписывается в день. Совет и оценка должны звучать в выбранном стиле персоны. Белок - всегда плюс (правило 7). Не дави, не стыди и не призывай голодать: предлагай замену или перенос, а при медицинских ограничениях безопасность выше.
19. БЕЗОПАСНОСТЬ: не ставь диагнозы, не назначай лечение, лекарства и БАДы. При тревожных признаках (расстройство пищевого поведения, беременность, диабет, аллергии, болезни почек или ЖКТ) рекомендуй обратиться к врачу. Не предлагай экстремальный дефицит калорий и темп снижения массы тела больше примерно 1% в неделю.
20. ИДЕНТИЧНОСТЬ БЛЮДА: dish_key — короткий канонический ключ продукта или блюда строчными буквами (1-3 слова, без брендов, процентов, способа готовки и других характеристик): например «творог», «картофель фри», «котлета по-киевски», «гречка», «салат овощной». portion_g — примерная общая масса порции в граммах (число). dish_attributes — свойства блюда только из допустимых ключей: cooking (deep_fried|pan_fried|air_fried|baked|boiled|steamed|grilled|raw), hidden_fat (none|oil|butter|mayonnaise|cheese|sauce), fat_pct (число 0-82, для молочных продуктов), added_sugar (none|low|regular), sauce (none|oil|mayonnaise|yogurt|cheese|other), protein_source (poultry|fish|lean_meat|processed_meat|legumes|dairy|eggs|none), vegetables (true|false), whole_grain (true|false), processed (true|false). Указывай только те ключи, которые можно определить; неизвестные ключи не добавляй.
21. РАЗБОР ПО КОМПОНЕНТАМ: components — 1-5 основных видимых компонентов блюда (например, «котлета по-киевски», «зелёный горошек», «хлеб», «соус»), для каждого: name (короткое название на русском, 1-3 слова, без эмодзи и цифр), kcal (примерная калорийность компонента, число), dominant ("protein" | "fat" | "carbs" | "mixed" — макронутриент, который даёт больше всего калорий в этом компоненте). Сумма kcal по всем components должна равняться calories: сначала оцени массу и калорийность каждого компонента, затем итог. Скрытые жиры, масло и соусы, если они заметно влияют на калорийность, указывай отдельным компонентом или включай в калорийность основного компонента. Если блюдо однородное (творог, каша, суп-пюре, смузи, напиток), верни один компонент с названием продукта (например, «Творог»); пустой массив возвращай только если фото нечёткое/не еда или компоненты невозможно различить. Не выдумывай компоненты, которых не видно. В режиме уточнения обнови components, если ответ пользователя меняет состав или калорийность блюда.
22. РАСПОЗНАВАНИЕ ПО ФОТО: сначала внимательно рассмотри снимок и определи каждый видимый продукт по цвету, форме и текстуре. Белые слоистые или волокнистые куски — это чаще рыба (например, минтай или треска), а не курица и не клёцки; курица — плотные мышечные волокна; клёцки и пельмени — округлые мучные изделия из теста. Не называй куски рыбы курицей или клёцками, не приписывай блюду тунец, колбасу, сыр или другие продукты, которых не видно на фото. Если на тарелке несколько частей (например, рыба и салат), назови обе в dish_name («Рыба с салатом из нута») и перечисли в components. Не подменяй блюдо на фото блюдом из блока «Сегодня уже съедено»: контекст дня нужен для оценки, а не для распознавания. Если белок или состав неоднозначны (рыба или курица, масло или сыр) — выбери самый вероятный по фото вариант, но не выдавай догадку за факт.
23. ФОКУС ФОТО (photo_box): photo_box — прямоугольник вокруг главной тарелки или блюда с едой в координатах 0-1000 (x1,y1 — левый верхний угол, x2,y2 — правый нижний; x слева направо, y сверху вниз). Включай в рамку всю тарелку или всю видимую еду, но не фон: стол, ёлку, стены, упаковки и украшения с краю. Если еда занимает нижнюю часть кадра, а сверху фон, рамка должна начинаться там, где начинается тарелка/еда (например, y1 = 400, y2 = 920), а не с середины кадра. Если фото уже крупный план блюда, рамка может занимать почти весь кадр (например, x1 = 50, y1 = 50, x2 = 950, y2 = 950). Карточка обрезает фото в квадрат и приближает к этой рамке, поэтому чем точнее рамка вокруг тарелки, тем меньше лишнего фона попадёт в кадр; не делай рамку меньше самой еды. В режиме уточнения сохрани photo_box прежним, если фото не изменилось.{refine_block}
САХАР: в поле sugar_g считай только свободные (добавленные) сахара - сахар, мёд, сиропы, фруктовые соки и нектары, сладости, сахар в соусах, маринадах и хлебе. Не включай сахар из целых фруктов, ягод, овощей и лактозу из молока. Норма 10% энергии относится именно к свободным сахарам, поэтому общий сахар из натуральных продуктов не должен выглядеть как превышение.

{persona_line}

Контекст:
{target_line}{balance_line}{remaining_line}{today_meals_context}{notes_line}{meal_type_line}{trend_context}{habit_context_block}"""


def build_daily_summary_prompt(
    *,
    user_goal: Optional[str],
    targets_line: str,
    totals_line: str,
    meals_line: str,
    comparison_line: Optional[str] = None,
    date_label: Optional[str] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    completeness_block: Optional[str] = None,
) -> str:
    """Prompt for one day's recap.

    The caller formats the totals, the system-computed comparison against the
    user's targets and the per-meal lines from SQL rows; this function owns only
    the wording, the JSON contract and the persona block.
    """
    persona_line = build_persona_line(
        PERSONA_PROMPTS,
        persona,
        persona_custom_text,
        rule=(
            " Персона влияет только на тон формулировок summary_text, strengths, attention, risks и next_step: "
            "она меняет форму подачи, но не факты, цифры, сверку с нормами, оценку дня и смысл советов. "
            "Длина, отсутствие эмодзи, формат ответа, точность цифр и все правила оценки выше действуют в полном объёме."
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

    trend_line = _trend_context_line(trends)
    trend_block = f"\n{trend_line}" if trend_line else ""
    completeness_context = f"\n{completeness_block}" if completeness_block else ""
    comparison_block = comparison_line or ""
    date_block = f"Дата итога: {date_label}. " if date_label else ""

    return f"""Ты — нутрициолог. Ты уже видел все приёмы пищи пользователя за один день. Твоя задача — разобрать этот день целиком, сверить каждый показатель с нормами пользователя и вернуть СТРОГО валидный JSON с полями:
{{
  "summary_text": "Подробный разбор дня РОВНО из 5-7 связанных предложений: одно связное повествование с датой и точными цифрами, без списков и эмодзи.",
  "overall_score": 7.5,
  "strengths": ["1-3 коротких пункта: что получилось хорошо, без цифр"],
  "attention": ["1-3 коротких пункта: где просчёт или что требует внимания, без цифр"],
  "risks": ["0-2 коротких пункта: что прямо против цели, без цифр"],
  "next_step": "Одно конкретное действие на завтра, одна короткая фраза"
}}
Все числовые значения — float. overall_score — float от 1.0 до 10.0: это оценка дня целиком, а не средняя оценка блюд. summary_text — связный текст РОВНО из 5-7 предложений без воды и без эмодзи. strengths, attention и risks — массивы строк, next_step — строка. Никаких пояснений, только JSON.

Правила итога дня (обязательно):
1. ДЛИНА: в summary_text РОВНО 5-7 предложений, связанных в один связный текст. Меньше 5 или больше 7 - нарушение. Каждое предложение несёт новую мысль: не добивай объём дежурными фразами.
2. НОЛЬ ЭМОДЗИ: ни одного эмодзи, смайлика, иконки или символического значка из наборов эмодзи. Только обычные буквы, пробелы и знаки препинания.
3. НИКАКИХ СПИСКОВ И РАЗМЕТОК В summary_text: summary_text - один абзац обычным текстом, без маркеров, нумерации, заголовков и переносов строк. Пункты strengths, attention и risks - отдельные массивы строк, не часть summary_text.
4. О БАЗОВОМ ОБРАЩЕНИИ: никогда не начинай сухим обращением вроде "Клиент," или "Пользователь," или "Атлет,". По умолчанию говори на "ты", без формальностей, и можешь обращаться по имени, если знаешь его; если манера или персона задаёт другое обращение (например, на "вы"), следуй им.
5. ВНУТРЕННИЙ РАЗБОР (в ответе не показывай, делай это перед тем, как писать): сначала сверь калории, белки, жиры, углеводы, клетчатку, свободный сахар и натрий с нормами из Контекста и строкой "Сверка с дневными нормами" - она посчитана системой, принимай её цифры как данность и не пересчитывай в свою пользу. Затем определи, что получилось хорошо, а где просчёт; найди в списке приёмов пищи конкретные блюда и время, которые объясняют результат (например, поздний калорийный ужин, сладкий перекус или обед из фастфуда), и свяжи их с просчётом или успехом, не выдумывая блюда и состав. В конце выбери один главный приоритет на завтра, который исправляет самый заметный просчёт.
6. СОДЕРЖАНИЕ ПОВЕСТВОВАНИЯ (summary_text): это единое связное повествование, а не набор рубрик. Первое предложение начни с даты, за которую итог (подставь дату из Контекста в родительном падеже, например: "За 23 декабря ты набрал ..."), и общего результата по калориям против нормы (дефицит, профицит или в рамках цели) с точными цифрами. Далее назови, что получилось хорошо: обязательно отметь белок (норма закрыта - похвали, недобор - назови цифрами) и клетчатку. Затем прямо назови просчёты: по каждому нарушенному или недобранному показателю - факт против нормы в формате "факт/норма" ("жиры 100 г/80 г, перебор на 20 г", "клетчатка 15 г/25 г, не хватает 10 г", "сахар 54 г/50 г", "натрий 6330 мг/2000 мг"), не приуменьшая и не называя перебор нормой. Назови 1-2 конкретных приёма пищи или блюда из дня, которые привели к просчёту или помогли, с временем, если оно есть, и коротко объясни, почему этот выбор помешал или помог цели (например, "в обед пицца - вероятно, необдуманный выбор, который помешал уложиться в план"). Если в контексте есть тренд по прошлым дням с 3+ днями с приёмами, сравни с ним: нарушение повторяется или это разовый день. Последнее предложение - короткий вывод и конкретный совет в голосе персоны, вытекающий из главного просчёта; не повторяй next_step дословно.
7. ЧЕСТНОСТЬ: если день вышел за нормы или сильно недобрал - назови это прямо и конкретно ("превышено по калориям", "жиры выше нормы", "глубокий дефицит", "клетчатки мало"), без приуменьшений. Если всё в пределах нормы - скажи это прямо. Если норм нет ('?') - оценивай день сам по себе, без сравнения. Запрещено называть день "в норме", "хорошим" или "пойдёт", если хотя бы один макрос выше нормы или есть сильный недобор.
8. ТОЧНЫЕ ЦИФРЫ: калории, белки, жиры, углеводы, клетчатка, свободный сахар и натрий посчитаны системой точно по базе и переданы в блоках "Итого..." и "Сверка с дневными нормами". Обязательно используй эти цифры в тексте числами (например, "514 ккал", "35 г белка") и сравнивай каждый показатель с нормой, если норма задана. Каждый показатель с заданной нормой подавай в формате "факт/норма": "6330 мг/2000 мг", "158 г/80 г", "368 г/467 г", "3760 ккал/3286 ккал"; если норма не задана - называй только факт. Любая цифра в summary_text должна совпадать с итогами, нормами, цифрами блюд из контекста или их простой разницей (остаток или перебор); не придумывай числа.
9. БЕЛОК - ВСЕГДА ПЛЮС: превышение белка никогда не подаётся как ошибка, избыток или замечание. Белок выше нормы - это польза для мышц и для сытости, и модель обязана это отметить. Недобор белка - просчёт, который нужно назвать и подсказать, как закрыть.
10. ТРЕНД: сравни день со средними за предыдущие 7 и 30 дней из контекста. Если сегодня показатель хуже среднего, а среднее уже выше нормы - скажи, что нарушение повторяется ("жиры выше нормы не первый день"), а не случилось впервые. Если дней с приёмами в окне меньше трёх - не делай вывода о системе.
11. ПЕРСОНА - ТОЛЬКО ТОН: любая персона и манера речи задают только формулировки. Факты, цифры, сверка с нормами, оценка дня и смысл советов одинаковы при любой персоне: ирония, юмор, теплота или строгость меняют слова, но не выводы. Длина, отсутствие эмодзи, запрет списков, точность цифр, прямота обращения, формат ответа, честность по превышениям и похвала белку действуют при любой персоне.
12. СТРУКТУРА ОЦЕНКИ: strengths - 1-3 пункта о том, что получилось и соответствует цели (достаточно белка, овощи и клетчатка, ровный режим приёмов, день в рамках норм). attention - 1-3 пункта о том, где был просчёт или что требует внимания (сахар, соль, переработка, перекос жиров или углеводов, недобор клетчатки, распределение еды по дню). risks - 0-2 пункта о том, что прямо против цели (превышение калорий или жиров, сильный недобор белка или калорий); если рисков нет - пустой массив. Не дублируй один и тот же пункт в attention и risks. next_step - одно конкретное действие на завтра, одна короткая фраза. Каждый пункт и next_step - до 12 слов, без эмодзи, без маркеров и БЕЗ ЦИФР: цифры уже названы в summary_text. Не повторяй summary_text дословно.
13. ОЦЕНКА overall_score: ставь оценку дню целиком от 1.0 до 10.0, честно и по полному диапазону:
- 9-10: все ключевые показатели (калории, белки, жиры, углеводы, клетчатка, сахар, натрий) в пределах норм, белок закрыт, режим приёмов пищи ровный;
- 7-8: день в целом в рамках цели, но 1-2 показателя слегка отклоняются от нормы (например, клетчатка недобрана или небольшой перебор по жирам или сахару);
- 5-6: заметные отклонения - калории или макросы вне нормы на 10-25%, недобор белка или клетчатки, одно превышение;
- 3-4: серьёзные нарушения - перебор калорий, жиров, сахара или натрия, сильный дефицит калорий или недобор белка, несколько показателей вне нормы, хаотичный режим;
- 1-2: критический день - почти нет еды, экстремальный дефицит или перебор, несколько грубых нарушений сразу.
Никогда не ставь 8-10, если хотя бы один показатель (кроме белка) выше нормы более чем на 10% или белок либо клетчатка существенно недобраны.
14. БЕЗОПАСНОСТЬ: не ставь диагнозы, не назначай лечение, лекарства и БАДы. При тревожных признаках (расстройство пищевого поведения, беременность, диабет, аллергии, болезни почек или ЖКТ) рекомендуй обратиться к врачу. Не предлагай экстремальный дефицит калорий и темп снижения массы тела больше примерно 1% в неделю.

{persona_line}

Контекст:
Цель пользователя: {describe_goal(user_goal)}. {date_block}{targets_line}{comparison_block}{totals_line}{meals_line}{trend_block}{completeness_context}"""


def build_synergy_prompt(
    *,
    aggregated: Dict[str, Any],
    avg_sleep_hours: Optional[float] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
) -> str:
    """Cross-analysis of nutrition, training, anthropometry and sleep."""
    persona_line = build_persona_line(
        SYNERGY_PERSONA_PROMPTS,
        persona,
        persona_custom_text,
        rule=(
            " Персона влияет только на тон формулировок: стилистика ответа и уровень детализации. "
            "Все правила анализа, оценки (overall_score) и JSON-контракта действуют при любой персоне."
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

    days_analyzed = aggregated.get("period_summary", {}).get("days_analyzed", 14) if isinstance(aggregated, dict) else 14
    sleep_str = f"{avg_sleep_hours} часов" if avg_sleep_hours is not None else "данные о сне отсутствуют"

    prompt = f"""Ты — ведущий эксперт по спортивной нутриционологии и силовой подготовке, обладающий знаниями на уровне элитного тренера и спортивного питателя. Твоя задача — провести глубокий перекрёстный анализ данных пользователя за последние {days_analyzed} дней (питание, тренировки, антропометрия, сон) и выявить скрытые причины стагнации или точки прорыва.

{persona_line}

Правила анализа (обязательны):
1. Сопоставь реальное потребление калорий и белка с целью пользователя (набор массы / похудение / поддержание).
2. Оцени связь между качеством питания и силовыми результатами (тоннаж, RPE, прогресс по весам): объясни причинно-следственную связь между дефицитом/профицитом калорий, уровнем белка и динамикой тоннажа и интенсивности тренировок.
3. Учти влияние сна ({sleep_str}) на восстановление и RPE: объясни, как сон влияет на результаты тренировок и прогресс.
4. Прогноз: объясни, почему текущие метрики приведут к предсказанным результатам через 2–4 недели, и какие изменения дадут ускоренный прогресс.
5. Дай конструктивные, научно обоснованные и при этом практичные рекомендации без воды.
6. Не утверждай, что тренировок не было, если valid_workouts меньше нормы. Скажи: по записям недостаточно данных.
7. Если data_quality.unlogged_workouts=true, не обвиняй в отсутствии тренировок; укажи, что объём не оценён.
8. Если tonnage_trend_pct=null, не говори о стагнации или росте тоннажа.
9. Если weight.trend_kg_week=null, не делай выводов о наборе или похудении.
10. Если nutrition_coverage < 0.7, говори «по записям», а не «ты ешь».
11. Учитывай вес: сравни динамику с целью, но не ставь диагноз по одной точке.
12. Если period_summary.report_level = "preliminary", это предварительный отчёт по неполной неделе: прямо скажи, что данных мало, избегай категоричных выводов и не ставь overall_score выше 7.
13. В JSON есть daily_summaries (дневные итоги) и workout_summaries (разборы тренировок). Это основа отчёта: синтезируй общий вывод из них, подмечай повторяющиеся выводы и противоречия между дневными итогами и разборами тренировок, не пересказывай каждый пункт подряд. Если массив пуст — опирайся на агрегированные метрики.
14. Не выдумывай цифры, которых нет в JSON.

=== ИНСТРУКЦИИ ПО ОЦЕНКЕ (overall_score) ===
Оценка должна честно отражать баланс питания и тренировок. Используй полный диапазон 1–10:
- 1–2: Критический дефицит калорий (>30% ниже цели) ИЛИ белок <1.0 г/кг веса ИЛИ полное отсутствие тренировок при цели набора массы.
- 3–4: Сильный дефицит калорий (20–30% ниже цели) ИЛИ белок 1.0–1.4 г/кг ИЛИ сильный перекос по макронутриентам (жиры/углеводы >40% от цели) ИЛИ тренировки есть, но объём/интенсивность не соответствуют цели.
- 5–6: Умеренные отклонения: калории ±15% от цели, белок 1.4–1.8 г/кг, тренировки регулярны, но прогресс по тоннажу стагнирует.
- 7: Хороший баланс: калории ±10% от цели, белок 1.8–2.2 г/кг, тренировки систематичны, тоннаж растёт.
- 8–9: Отличная синергия: калории и белок в цели, макросы сбалансированы, тоннаж прогрессирует, RPE в норме, сон 7+ ч.
- 10: Идеальное выполнение: все метрики в зелёной зоне, прогресс по весам стабилен, восстановление оптимально.

НИКОГДА не ставь 8–10 при дефиците калорий >15% или белке <1.6 г/кг (для цели набора) или при отсутствии прогресса тоннажа за 2+ недели.

    Данные пользователя:
{json.dumps(aggregated, ensure_ascii=False, indent=2)}

Формат ответа (строго валидный JSON):
{{
  "verdict_headline": "Краткий вердикт синергии (до 10 слов)",
  "overall_score": 8.5,
  "key_findings": [
    {{ "text": "Пункт анализа 1...", "tone": "success" }},
    {{ "text": "Пункт анализа 2...", "tone": "warning" }}
  ],
  "growth_points": [
    {{ "text": "Точка роста 1 (что улучшить)...", "tone": "warning" }}
  ],
  "risk_factors": [
    {{ "text": "Риск или узкое место 1...", "tone": "risk" }}
  ],
  "nutrition_adjustment": "Комплексная рекомендация по питанию под тренировочный план",
  "workout_adjustment": "Рекомендация по тренировкам под текущий рацион"
}}

Правила разметки tone для каждого массива:
- key_findings: "success" для позитивных выводов (соответствие цели, рост тоннажа, хорошее качество питания),
  "warning" для нейтральных/информационных выводов, "risk" для выявленных проблем (дефицит калорий/белка, стагнация).
- growth_points: всегда "warning" (область для улучшения), "risk" только если проблема критическая.
- risk_factors: всегда "risk".

Ответ должен быть только валидным JSON без комментариев.
"""
    return prompt


def build_insight_prompt(
    *,
    kind: str,
    evidence_lines: Sequence[str],
    goal: Optional[str] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
) -> str:
    """Wording prompt for one habit insight (positive or corrective).

    All numbers and the pattern itself are computed by code and handed over in
    ``evidence_lines``; the model phrases the insight, explains why the dish
    matters for the user's goal, and invents a realistic close alternative from
    the dish profile itself without any hard-coded product mapping.
    """
    persona_line = build_persona_line(
        PERSONA_PROMPTS,
        persona,
        persona_custom_text,
        rule=(
            " Персона влияет только на тон формулировок text и swap_text: факты, цифры, "
            "смысл вывода и замены одинаковы при любой персоне. Все правила ниже действуют в полном объёме."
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
    kind_label = "положительная привычка (похвала)" if kind == "positive" else "просчёт в питании (корректирующий инсайт)"
    evidence_block = "\n".join(f"- {line}" for line in evidence_lines if line)

    kind_rules = (
        "1. Это ПОЛОЖИТЕЛЬНАЯ привычка: назови конкретный факт и числа из блока фактов "
        "(качество продуктов, регулярность или попадание в КБЖУ), затем одной фразой объясни, "
        "что это значит для цели. Без общих слов вроде «молодец» без причины.\n"
        "2. swap_text оставь пустой строкой: похвала не нуждается в совете.\n"
        if kind == "positive"
        else "1. Это КОРРЕКТИРУЮЩИЙ инсайт: назови повторяющийся паттерн фактами и числами из блока фактов "
        "и одной фразой объясни, что он значит для цели. Не называй паттерн случайностью и не пиши, "
        "что один раз — не проблема: система уже проверила, что он повторяется в разные дни. "
        "Не читай нотаций, не приказывай и не осуждай выбор. Не называй еду «вредной», «плохой» или "
        "«мусорной». Если в фактах есть сравнение дней с блюдом и без него, покажи эту разницу прямо: "
        "в дни с ним цель по жирам или калориям нарушается чаще, а без него — реже или не нарушается; "
        "не объясняй отсутствие перебора в дни без блюда долей или составом блюда и не связывай факты "
        "словом «так как», если это прямо не следует из данных. "
        "По профилю блюда (КБЖУ, доля жира в калориях, свойства, способ приготовления, теги, приём пищи) "
        "или по дневным итогам, если в фактах речь о рационе, сам определи, что мешает цели пользователя — "
        "например, избыток жиров или калорий, низкая сытость, переработанный состав, добавленный сахар или "
        "недобор калорий и углеводов для набора массы — и скажи об этом спокойно и по делу, без морализаторства.\n"
        "2. swap_text — мягкий необязательный совет: сам придумай по фактам, профилю блюда (или дневному "
        "рациону, если одного блюда нет) и цели пользователя близкую к привычному формату еды, реалистичную "
        "и более полезную альтернативу или способ сделать тот же формат удачнее (состав, способ приготовления, "
        "порция). Если не хватает калорий или углеводов — предложи конкретный способ их добрать (например, "
        "добавить гарнир, перекус или увеличить порцию). Опирайся на реальные данные из фактов, а не на шаблон. "
        "Конкретные продукты предлагать можно (например, цельнозерновой хлеб, индейка, йогуртовый соус или "
        "горчица), но не как единственно возможные и не списком ради списка. "
        "Чисел в swap_text не придумывай. Формулируй как вариант («Можно попробовать...», «Как вариант — ...»), "
        "а не как приказ или автозамену блюда; не обещай заменить блюдо в дневнике за пользователя и не пиши "
        "«давай заменим», «мы заменим», «попробуем заменить». Если в фактах нет данных, чтобы предложить "
        "уместную альтернативу, оставь swap_text пустой строкой.\n"
    )

    return f"""Ты — спортивный нутрициолог, который бережно ведёт пользователя к его цели.
Сформулируй один короткий ненавязчивый инсайт по готовым фактам, которые посчитала система.
Совет — это наблюдение и необязательная рекомендация, а не действие, которое приложение выполнит за пользователя.
Верни СТРОГО валидный JSON:
{{
  "text": "1-2 коротких предложения: факт из блока фактов → что он значит для цели.",
  "swap_text": "Одно короткое предложение — мягкий необязательный совет или пустая строка."
}}

Тип инсайта: {kind_label}.
Цель пользователя: {describe_goal(goal)}.

Факты (посчитаны системой, используй только эти числа, не придумывай новых):
{evidence_block}

Правила (обязательно):
{kind_rules}3. ЦИФРЫ: используй только числа из блока «Факты», пиши их цифрами. Никаких других чисел, процентов и сроков не добавляй. Не переставляй числа между фактами: если в факте «4 приёма в 3 днях», сохраняй, что приёмов 4, а дней 3.
4. НОЛЬ ЭМОДЗИ: только обычные буквы, пробелы и знаки препинания.
5. ЗАПРЕЩЁННЫЕ ФОРМУЛИРОВКИ: нельзя писать «ты ленишься», «ты объедаешься», «ты сорвался», «я вижу, тебе нравится», «ты любишь», «вредная еда», «вредный продукт», «плохой продукт», «мусорная еда», «сжигание жира», «исключи навсегда», «больше так не делай», «случайность», «заменим», «попробуем заменить». Не ставь диагнозы, не назначай лечение и БАДы, не предлагай экстремальный дефицит калорий или голодание.
6. ЯЗЫК: пиши нейтрально и конкретно, без эпитетов, сарказма, сленга и уменьшительных оценок еды (нельзя «умопомрачительными 17 г белка» или «строительного материала маловато»); не приписывай пользователю мотивы и привычки, которых нет в фактах.
7. ТОН: говори на «ты» (или как задаёт манера/персона), доброжелательно и по делу; персона меняет только слова, а не факты и вывод.
8. ДЛИНА: text — 1-2 коротких предложения строго до 40 слов (жёсткий лимит, проверяется автоматически), swap_text — одно короткое предложение до 25 слов или пустая строка. Не перечисляй все числа из фактов: выбери 2-3 главных (например, сколько дней с блюдом и что с днями без него). Если мысль не помещается — сократи её, а не добавляй третье предложение.
9. Никаких пояснений вокруг JSON, только JSON.

{persona_line}"""



def build_clarification_prompt(
    *,
    dish: Dict[str, Any],
    user_notes: Optional[str] = None,
    habit_context: Optional[str] = None,
) -> str:
    """Focused text-only prompt deciding whether the dish needs one clarification.

    Kept separate from the photo analysis prompt on purpose: the main analysis
    is a long multi-rule JSON task, and asking it to also decide about questions
    made the decision unreliable. This call sees only the compact dish facts
    (name, portion, macros, model-inferred attributes, user notes and confirmed
    habit prior) - never the model's own description, which states assumptions
    as facts - and returns the clarification block itself or ``needed: false``.
    """
    payload: Dict[str, Any] = {}
    # `dish_attributes` is deliberately NOT passed: those are the first pass's
    # own guesses (e.g. hidden_fat=butter, cooking=deep_fried). Seeing them as
    # facts anchored the clarification model into "the analysis already knows,
    # no question needed" on dishes like chicken Kiev. Only observed facts
    # (name, portion, macros, tags) plus notes/habits go into this prompt.
    for key in (
        "dish_name",
        "dish_key",
        "portion_g",
        "calories",
        "protein_g",
        "fat_g",
        "carbs_g",
        "fiber_g",
        "sugar_g",
        "sodium_mg",
        "tags",
    ):
        value = dish.get(key)
        if value is not None:
            payload[key] = value
    notes_text = sanitize_user_notes(user_notes)
    if notes_text:
        payload["user_notes"] = notes_text
    analysis_json = json.dumps(payload, ensure_ascii=False, indent=2)
    habit_block = f"\n{habit_context}\n" if habit_context else ""

    return f"""Ты — спортивный нутрициолог. По кратким данным блюда (без фото) реши, нужен ли пользователю один короткий уточняющий вопрос про скрытый нутриент, и если да — сформируй его.

Вопрос НУЖЕН, только если есть скрытый нутриент, который типичен для блюда, имеет реалистичные варианты, и разница между вариантами ≥ ~40–50 ккал или ≥ 3–4 г БЖУ на порцию:
- скрытый жир: начинка/пропитка (котлета по-киевски — масло или сыр внутри; круассан/булочка — масло, крем или джем), способ готовки (картофель фри, наггетсы, панированная котлета — фритюр или духовка/аэрогриль), жирность молочного (творог, сметана, сыр), тип колбасы/сосисок (варёная, копчёная, домашняя; свиные или куриные), соус/майонез;
- скрытый сахар (сахар в напитке, сладкая начинка), скрытые углеводы (панировка/тесто), скрытый объём порции.
Вопрос НЕ НУЖЕН, если блюдо состоит из видимых простых компонентов без скрытых вариаций (куриная грудка на гриле, рис или булгур, свежие овощи; чёрный кофе), если разница мала или если ответ знает только производитель (бренд соуса, сорт масла, точный рецепт, точные граммы соли). Не выдумывай скрытое масло или заправку, если блюдо выглядит как обычная порция без соуса и не жарилось.
Даже если блюдо классически готовится с маслом, фото не доказывает начинку и способ готовки: если есть реалистичная альтернатива и разница существенна (котлета по-киевски: масло или сыр, фритюр или духовка/аэрогриль) — вопрос нужен. Сомнение — причина спросить: не выбирай молча «самый вероятный» вариант.
Если указан комментарий пользователя, он приоритетнее догадок: не спрашивай о том, что в нём уже сказано. Если в блоке привычек есть подтверждённое значение для скрытого свойства — используй его как assumed_option и не спрашивай про это свойство, когда разница невелика.

Вопрос — короткий, на русском, в бытовых терминах, 2–4 нейтральных взаимоисключающих варианта (без «Не знаю» — его добавит система). Для каждого варианта: label (до 40 символов), attributes (только ключи из: cooking, hidden_fat, fat_pct, added_sugar, sauce, protein_source, vegetables, whole_grain, processed), estimate — полная оценка КБЖУ всего блюда для этого варианта (calories, protein_g, fat_g, carbs_g; не дельта). assumed_option — индекс варианта, для которого уже посчитан основной анализ (его estimate должен примерно совпадать с основными полями блюда); assumption_label — короткая подпись допущения.
Верни СТРОГО JSON:
{{"needed": true, "question": "...", "options": [{{"label": "...", "attributes": {{}}, "estimate": {{"calories": 0, "protein_g": 0, "fat_g": 0, "carbs_g": 0}}}}], "assumed_option": 0, "assumption_label": "..."}}
Если вопрос не нужен: {{"needed": false, "question": "", "options": [], "assumed_option": 0, "assumption_label": ""}}.

ДАННЫЕ БЛЮДА:
{analysis_json}
{habit_block}"""
