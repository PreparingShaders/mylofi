# План: привычки питания, ненавязчивые уточнения и полнота дневника

> **Дата:** 2026-12-26
> **База:** Alembic head `050_reference_nutrient_targets`
> **Статус:** реализовано 2026-12-26 (фазы 0–5), тесты и живая проверка пройдены
> **Связанные документы:** `ai-coach-prompts-plan.md`, `ai-prompts-changelog.md`, `ai-style-plan.md`

## 0. Коротко

Цель: помочь пользователю дойти до его цели (`goal`), мягко указывая на просчёты, хваля реальные хорошие привычки и честно показывая, где данных дневника не хватает для точной картины. Всё — без стыда, без «надзирателя», без лишних попапов.

| № | Работа | Результат | Приоритет | Оценка |
|---|---|---|---|---|
| 0 | Каркас данных и контракт блюда | миграции 051–052, `meal_type`/`dish_key`/атрибуты в `Meal`, флаги, версия промпта | P0 | 1–2 дня |
| 1 | Ненавязчивые уточнения | вопрос в карточке, ответ одним тапом, второй проход, fail-soft, телеметрия | P0 | 3–4 дня |
| 2 | Сбор привычек | `user_food_habits`, агрегация с затуханием, приор в промпте, просмотр/очистка | P0 | 2–3 дня |
| 3 | Полнота дневника | детектор неполных дней, `nutrition_day_marks`, мягкие напоминания, учёт в трендах и саммари | P0 | 2–3 дня |
| 4 | Инсайты и похвала | детектор паттернов (хорошие/плохие), карточка «Привычки», кулдауны, ack/dismiss | P1 | 3–4 дня |
| 5 | Метрики, админка, eval, раскатка | события, дашборд, snapshot-тесты, поэтапное включение флагов | P1 | 2–3 дня |

Итого: **13–19 дней**. Порядок важен: сначала контракт и данные, потом уточнения, потом привычки, потом полнота, потом инсайты.

### Зафиксированные решения по умолчанию

1. **`MealStatus` не меняем.** Уточнение — это надстройка над `COMPLETED`-блюдом: предварительные цифры уже сохранены и участвуют в итогах; ответ пользователя их уточняет. Новый статус не нужен (на `COMPLETED` завязано 17 запросов: баланс, итоги, саммари, синергия).
2. **Уточнение бесплатное.** Второй проход не списывает дневную квоту фото и не увеличивает `total_ai_requests` (это одна генерация блюда); действует только общий AI-rate-limit на эндпоинт. `ai_call_logs` второй вызов пишет как обычно.
3. **Один вопрос на блюдо**, 2–4 варианта от модели + серверный вариант «Не знаю». Без цепочек вопросов в v1.
4. **Вопрос показываем в карточке блюда** (чип + шит по тапу), не модалкой поверх экрана. Карточка не блокируется.
5. **Привычки учатся только на подтверждённых пользователем данных** (ответы на уточнения, ручные правки). Предположения модели в привычки не пишутся.
6. **Подозрительно неполные дни** не считаются фактом: это гипотеза. Пользователь может подтвердить «всё так и было» (день идёт в статистику) или «не всё записал» (день исключается из средних). Подозрительные дни исключаются из средних и дневных паттернов, но не удаляются из истории и не блокируют саммари.
7. **Новые флаги** в `app_settings`: `food_clarification_enabled`, `food_habits_enabled`, `food_completeness_enabled`, `food_insights_enabled` — по умолчанию `0`.
8. **Похвала — только за измеримые вещи** (белок, клетчатка, овощи, регулярность, цельные продукты, попадание в нормы). Хвалить за «мало калорий»/сильный дефицит запрещено (правило безопасности).
9. **Язык v1 — русский** (как и весь продукт).

---

## 1. Что есть сейчас

### 1.1. Карта затрагиваемых мест

| Что | Где | Как используется |
|---|---|---|
| Блюдо по фото | `app/services/ai_vision.py: analyze_meal_photo` → `_validate_analysis`; промпт `app/prompts/nutrition.py: build_dish_prompt` | Возвращает строгий JSON (КБЖУ, `dish_summary/description/recommendation`, `quality_score`, `tags`); сохраняется в `process_meal_photo_task` (`app/services/nutrition.py:1236`) |
| Промпт-контракт | `app/prompts/nutrition.py`, версия `DISH_PROMPT_VERSION = "dish-2026-12-24.4"` (`app/prompts/versions.py`) | Snapshot-тесты `tests/test_prompt_registry.py` + `tests/snapshots/dish_*.txt` |
| Модель `Meal` | `app/models/__init__.py:254` | Нет `meal_type`, `dish_key`, атрибутов, уточнений |
| `meal_type` | Передаётся только в payload джобы `meal_photo` и в промпт | **Не сохраняется** в `Meal` → «завтрак/ужин» в аналитике недоступны |
| Джобы | `app/services/job_queue.py: _dispatch` | Виды: `meal_photo`, `workout_program`, `workout_preview`, `workout_analysis`, `daily_summary` |
| Квоты | `app/services/limits.py` (`can_use_meal_ai`, `reserve_meal_ai`, `claim_meal_ai_reservation`, `release_meal_ai`, `lock_user_for_quota`) | Резерв при загрузке, фиксация после успеха, возврат при сбое |
| Тренды | `app/services/nutrition.py: load_nutrition_trends` | Средние и счётчики дней за 7/14/30 дней по SQL-агрегатам (без учёта полноты дней) |
| Дневное саммари | `app/services/ai_summary.py`, `build_daily_summary_prompt` | Видит блюда дня, время, нормы, тренды; генерируется раз в день |
| Ручная правка | `app/services/nutrition.py: update_meal` (`PATCH /nutrition/meals/{id}`), UI `static/js/nutrition/editMeal.js` | Меняет поля и инвалидирует дневные саммари |
| Телеметрия | `AICallLog` (`ai_call_logs`), `ErrorLog`, `collect_ai_metrics` (`app/services/admin_metrics.py`), `GET /admin/ai-metrics`, `/admin/analytics` | AI-вызовы и ошибки; продуктовых событий по питанию нет |
| Флаги | `app/services/features.py` (`new_year_enabled`), `GET/PATCH /admin/features/new-year` | Только один флаг; расширяемо |
| Фронт дня | `static/js/nutrition/{newMeal,meals,summary,editMeal,render}.js`, `static/js/mealCard.js`, `static/js/baseSheet.js` | Карточки блюд, шиты, опрос статуса, WS-обновления |
| Часовой пояс | `tz_offset` приходит с клиента; `local_day_of`, `day_bounds_utc` | Дни считаются в локальном дне пользователя |

### 1.2. Разрывы

1. Промпт правила 11 заставляет модель **молча** выбирать вероятный вариант при неоднозначности — пользователь не видит допущения и не может его поправить одним тапом.
2. Нет канонического идентификатора блюда/продукта: `dish_name` — свободный текст, поэтому невозможна история «творог у тебя обычно 5%».
3. Нет хранения `meal_type` — нельзя надёжно говорить «завтрак».
4. Нет профиля привычек и детектора паттернов: саммари видит только «жиры выше нормы не первый день», но не «6 завтраков из 10 — колбаса с хлебом».
5. Нет детектора неполных дней: суббота с одним тортом выглядит как «отличный дефицит 1400 ккал» и портит средние/тренды/оценку дня.
6. Нет продуктовой телеметрии по питанию: нельзя измерить, сколько вопросов задано, сколько на них ответили, как часто допущение не совпало, сколько дней подтверждено как неполные.

---

## 2. Принципы продукта и тона

1. **Задача — помочь дойти до цели**, а не выставить оценку. Каждый инсайт отвечает на вопрос «что это значит для моей цели и что можно сделать».
2. **Не навязчиво.** Уточнение — один вопрос и только когда ответ реально меняет КБЖУ/вердикт. Инсайт — максимум один в день и один корректирующий в неделю. Никаких пушей «ты опять съел колбасу».
3. **Не стыдить и не угадывать чувства.** Запрещены формулировки «ты ленишься», «ты объедаешься», «я вижу, тебе нравится», «вредный/плохой продукт». Говорим фактами из системы: «6 из 10 завтраков за две недели…», «в 5 из 6 дней жиры выше нормы».
4. **Не выдумывать данные.** Все цифры инсайта считает Python/SQL; LLM только формулирует текст по готовым числам. Никаких «примерно», если число есть, и никаких чисел, которых нет в блоке.
5. **Честно про неполные данные.** Если записан только торт — не делаем вид, что это весь день, и не хвалим за дефицит; мягко показываем, что без остальных приёмов картина неполная.
6. **Хвалить конкретно и по делу.** «Курица на пару + гречка + салат на ужин 4 раза за две недели — белок и клетчатка закрыты, это работает на цель» лучше, чем «молодец».
7. **Безопасность выше тона.** Никаких рекомендаций экстремального дефицита, похвалы за недоедание, диагнозов; при тревожных признаках — advise обратиться к врачу (правило 19 промпта блюда сохраняется).
8. **Пользователь главнее привычек.** Приоритет в промпте: фото > комментарий пользователя > привычки. Привычки — только допущение по умолчанию для скрытых атрибутов (жирность, способ готовки, сахар), но никогда не для спора с очевидным фото и не для навязывания порции.

---

## 3. Данные и миграции

### 3.1. Канонический ключ и атрибуты блюда

Новые поля в JSON-ответе модели (блок «идентичность»):

```json
{
  "portion_g": 320.0,
  "dish_key": "котлета по-киевски",
  "dish_attributes": {
    "cooking": "pan_fried",
    "hidden_fat": "butter",
    "protein_source": "poultry",
    "vegetables": false,
    "whole_grain": false,
    "processed": false
  },
  "clarification": { "...": "см. §5.1" }
}
```

Правила для `dish_key`:

- 1–3 слова, строчные, именительный падеж, единственное число, без брендов, процентов и модификаторов-атрибутов: `творог`, `картофель фри`, `котлета по-киевски`, `гречка`, `салат овощной`.
- Валидация: `^[а-яё][а-яё0-9 -]{1,48}$` после схлопывания пробелов; если не прошло — fallback-нормализация из `dish_name` (`normalize_dish_name`: lowercase, пунктуация → пробел, обрезка до 48 символов). Пустой ключ → `None` (блюдо не участвует в привычках).
- Атрибуты — только из whitelist; неизвестные ключи/невалидные значения отбрасываются по одному (не роняя весь анализ).

**Whitelist атрибутов v1** (`dish_attributes`):

| Ключ | Значения | Зачем |
|---|---|---|
| `cooking` | `deep_fried`, `pan_fried`, `air_fried`, `baked`, `boiled`, `steamed`, `grilled`, `raw` | вопрос про фритюр/аэрогриль, паттерны «часто жареное» |
| `hidden_fat` | `none`, `oil`, `butter`, `mayonnaise`, `cheese`, `sauce` | котлета по-киевски, соусы, майонез |
| `fat_pct` | число 0–82 | творог/молоко/сметана/сыр |
| `added_sugar` | `none`, `low`, `regular` | кофе/чай/напитки/десерты |
| `sauce` | `none`, `oil`, `mayonnaise`, `yogurt`, `cheese`, `other` | салаты, гарниры |
| `protein_source` | `poultry`, `fish`, `lean_meat`, `processed_meat`, `legumes`, `dairy`, `eggs`, `none` | паттерны белка, замена колбасы |
| `vegetables` | bool | клетчатка/овощи, похвала |
| `whole_grain` | bool | цельные злаки, похвала |
| `processed` | bool | степень переработки |

Расширение whitelist — только через `app/services/food_habits.py: ATTRIBUTE_SCHEMA` + тест.

### 3.2. Изменения `meals` (миграция `051_meal_identity_and_clarification`)

```sql
ALTER TABLE meals ADD COLUMN meal_type VARCHAR(16);            -- breakfast/lunch/dinner/snack
ALTER TABLE meals ADD COLUMN dish_key VARCHAR(64);             -- канонический ключ продукта/блюда
ALTER TABLE meals ADD COLUMN dish_attributes_json TEXT;        -- {"model": {...}, "confirmed": {...}}
ALTER TABLE meals ADD COLUMN clarification_json TEXT;          -- состояние уточнения (см. §5.3)
CREATE INDEX ix_meals_user_dish_key ON meals (user_id, dish_key);
CREATE INDEX ix_meals_user_meal_type ON meals (user_id, meal_type);
```

- `meal_type` заполняется при загрузке фото (уже приходит в `POST /nutrition/photos`, нормализуем к 4 значениям; для старых строк — `NULL`, при паттернах выводим по локальному времени: 05–11 завтрак, 11–16 обед, 16–22 ужин, иначе перекус).
- `dish_key` пишется после каждого анализа (включая refine).
- `dish_attributes_json`: `model` — что вывела модель; `confirmed` — что подтвердил пользователь (ответ на уточнение / ручная правка). Итоговые атрибуты = `model`, перекрытые `confirmed`.
- `clarification_json` — см. §5.3.

### 3.3. Таблица привычек `user_food_habits` (миграция `052_food_habits_and_insights`)

Строка на продукт, а не JSON-блоб на пользователя: upsert без гонок, чистка и запросы простые.

```sql
CREATE TABLE user_food_habits (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_key VARCHAR(64) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  seen_count INTEGER NOT NULL DEFAULT 0,
  decayed_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  first_seen_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  recent_json TEXT NOT NULL DEFAULT '[]',     -- до 7 последних наблюдений: {portion_g, calories, protein_g, fat_g, carbs_g}
  attributes_json TEXT NOT NULL DEFAULT '{}', -- {"fat_pct": {"value": 5, "confirmations": 3, "last_confirmed_at": "...", "source": "clarification"}}
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_food_habits_user_key UNIQUE (user_id, dish_key)
);
CREATE INDEX ix_user_food_habits_user_score ON user_food_habits (user_id, decayed_score);
```

### 3.4. Отметки полноты дня `nutrition_day_marks`

```sql
CREATE TABLE nutrition_day_marks (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL, -- complete_confirmed | partial_confirmed
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nutrition_day_marks_user_date UNIQUE (user_id, local_date)
);
```

Смысл статусов:
- `complete_confirmed` — «всё так и было»: день считается полным, даже если выглядит пустым; идёт в статистику, напоминаний нет.
- `partial_confirmed` — «не всё записал»: день исключается из средних, трендов, дневных паттернов; напоминаний нет.

### 3.5. Инсайты и события

```sql
CREATE TABLE nutrition_habit_insights (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pattern_key VARCHAR(96) NOT NULL,         -- nutrition:dinner_lean_protein / nutrition:dish_overage_source и т.п.
  kind VARCHAR(16) NOT NULL,                -- positive | corrective | completeness
  status VARCHAR(16) NOT NULL DEFAULT 'new',-- new | shown | acted | dismissed | snoozed | expired
  evidence_json TEXT NOT NULL DEFAULT '{}', -- цифры, на которых построен вывод
  text TEXT,
  swap_text TEXT,
  prompt_version VARCHAR(32),
  shown_count INTEGER NOT NULL DEFAULT 0,
  cooldown_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX ix_nutrition_habit_insights_user_status ON nutrition_habit_insights (user_id, status);

CREATE TABLE habit_events (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(48) NOT NULL,
  meal_id INTEGER,
  local_date DATE,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_habit_events_type_created ON habit_events (event_type, created_at);
CREATE INDEX ix_habit_events_user_created ON habit_events (user_id, created_at);
```

`habit_events` — единый журнал продуктовых событий (см. §8): `clarification_asked`, `clarification_answered`, `clarification_skipped`, `clarification_refined`, `clarification_failed`, `habit_learned`, `habit_attribute_confirmed`, `day_partial_suspected`, `day_marked_complete`, `day_marked_partial`, `insight_shown`, `insight_acted`, `insight_dismissed`, `insight_snoozed`, `insight_ignored`.

### 3.6. Флаги в `app_settings`

Расширяем `app/services/features.py`:

```python
DEFAULTS = {
    "new_year_enabled": True,
    "food_clarification_enabled": False,
    "food_habits_enabled": False,
    "food_completeness_enabled": False,
    "food_insights_enabled": False,
}
```

- `get_feature_flags()` возвращает все ключи; `set_feature_flag(key, enabled)` — общий сеттер.
- Схема `FeatureFlags` в `app/schemas/__init__.py`, `GET /admin/features`, `PATCH /admin/features/{key}` (старый `PATCH /admin/features/new-year` оставить как алиас для совместимости).
- Флаги проверяются и в API (скрыть/не задавать), и в фоновых задачах (не задавать вопрос, не строить инсайты), и в промптах (не добавлять блоки — старые snapshot-тесты остаются байт-в-байт).

---

## 4. Сбор привычек: алгоритм

### 4.1. Что и когда записываем

| Источник | Что обновляем | Подтверждённость |
|---|---|---|
| Блюдо стало `COMPLETED` (первичный анализ) | `seen_count`, `decayed_score`, `last_seen_at`, `recent_json` (медиана порции/КБЖУ), `display_name` | Частотная привычка; **атрибуты не учим** |
| Ответ на уточнение (выбран вариант ≠ «Не знаю») | `attributes_json` из `option.attributes`, `recent_json` при необходимости | **Подтверждено пользователем** (`source: "clarification"`) |
| Ручная правка блюда (`update_meal`) | если менялись КБЖУ/порция — добавить наблюдение в `recent_json`, пометить `source: "manual_edit"`; семантические атрибуты из правок в v1 не выводим | Подтверждено (для типичных значений) |
| Удаление блюда | ничего не пересчитываем — затухание само уберёт хвост; `rebuild_user_food_habits()` доступна для ручного/ночного пересчёта | — |
| Предположения модели (`clarification.assumed_option`, `dish_attributes.model`) | **никогда** не пишутся в `attributes_json` | — |

Почему так: если учить атрибуты из предположений модели, получится самоподтверждающийся цикл (угадала 5% → записали → в следующий раз «знает» 5% → уверенно повторяет). Подтверждённые пользователем значения — единственный безопасный источник для приора.

### 4.2. Формула частоты (затухающий счёт)

Храним `decayed_score` и `last_seen_at`. При каждом новом наблюдении:

```
score_new = decayed_score * 0.5 ** (Δдней / HALF_LIFE_DAYS) + 1.0
```

где `HALF_LIFE_DAYS = 45`, `Δдней = (now - last_seen_at) / 86400`.

Эффективный счёт «сейчас» (для сортировки и порогов):

```
effective_score = decayed_score * 0.5 ** ((now - last_seen_at) / HALF_LIFE_DAYS)
```

Свойства: счёт растёт с каждыми повторами, старые привычки вымываются за ~1.5–3 месяца (смена рациона при переходе с похудения на поддержание работает сама), формула обновляется одним upsert без хранения истории.

### 4.3. Типичные значения

- `recent_json` — кольцевой буфер до 7 последних наблюдений `{portion_g, calories, protein_g, fat_g, carbs_g}` (порция — из `portion_g`, если модель его вернула, иначе `null`).
- Типичная порция/КБЖУ = **медиана** по `recent_json`, а не среднее (устойчиво к выбросам вроде «однажды съел 500 г»). Вычисляется на чтение/в промпт и в инсайты; в БД можно не хранить.
- Атрибуты: значение = самое частое среди последних подтверждений; `confirmations` = число подтверждений этого значения; при противоречии («5%», «5%», «9%») побеждает более частое, при равенстве — более свежее; старые подтверждения старше 180 дней не учитываются в confidence.

### 4.4. Порог «это привычка» и кап

- Привычка для промпта/инсайтов: `effective_score >= 1.5` (≈ 2 недавних повтора) и `seen_count >= 2`.
- Сильная привычка (можно пропускать вопрос): атрибут подтверждён `confirmations >= 2`, последнее подтверждение не старше 120 дней, и значение не противоречит последнему подтверждению.
- В промпт уходит **top-10** по `effective_score` (с атрибутами — обычно 5–8 строк, ≤ 350 токенов).
- В БД храним до 20–25 строк на пользователя; еженедельная фоновая джоба `habit_compaction` (или при каждом обновлении, если строк > 30) удаляет записи с `effective_score < 0.5` и `last_seen_at` старше 120 дней.

### 4.5. Сервис и точки вызова

Новый `app/services/food_habits.py`:

```python
async def record_meal_habit(db, meal, *, source="meal_completed") -> None
async def record_confirmed_attributes(db, meal, attributes: dict, *, source="clarification") -> None
async def record_manual_edit(db, meal, changed_fields: set[str]) -> None
async def load_food_habits(db, user_id, *, min_score=1.5, limit=20) -> list[FoodHabit]
async def build_habit_prompt_block(habits) -> str   # ≤ 10 строк, без цифр КБЖУ
async def clear_food_habits(db, user_id) -> int
async def rebuild_user_food_habits(db, user_id) -> None
```

Точки вызова:
- `process_meal_photo_task` — после успешного коммита `COMPLETED` (не в ветке `refine`, чтобы не задваивать `seen_count`; в `refine` только `record_confirmed_attributes`).
- `update_meal` — после коммита, если `changed_fields` пересекается с `{calories, protein_g, fat_g, carbs_g, portion…}`.
- Эндпоинт уточнения — при выборе конкретного варианта (атрибуты из `option.attributes`).
- `delete_meal` — ничего (затухание).

Ошибки записи привычек — best-effort: логируются в `error_logs`, но никогда не роняют анализ блюда.

### 4.6. Формат блока в промпте блюда

```
Привычные продукты пользователя (по подтверждённой истории; используй только как допущение
по умолчанию для скрытых свойств — фото и комментарий пользователя приоритетнее):
- Творог — обычно жирность 5% (подтверждено 4 раза)
- Кофе — обычно с сахаром (подтверждено 6 раз)
- Котлета по-киевски — обычно с маслом (подтверждено 2 раза)
```

- Никаких типичных порций и калорий в блоке распознавания (чтобы не сбивать визуальную оценку масштаба и не утекали макросы в тексты).
- В промпте явно: «если фото противоречит привычке — верь фото; если привычка относится к другому блюду — не применяй».

---

## 5. Ненавязчивые уточнения

### 5.1. Контракт `clarification` в ответе модели

```json
"clarification": {
  "needed": true,
  "question": "Внутри котлеты масло или сыр?",
  "options": [
    {
      "label": "Масло",
      "attributes": {"hidden_fat": "butter"},
      "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}
    },
    {
      "label": "Сыр",
      "attributes": {"hidden_fat": "cheese"},
      "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}
    }
  ],
  "assumed_option": 0,
  "assumption_label": "масло"
}
```

- `needed` + `question` + 2–4 варианта от модели; **вариант «Не знаю» добавляет сервер** (последним, `id: "unknown"`) — модель его не пишет, чтобы не путать с обычным вариантом.
- `options[].estimate` — полная оценка КБЖУ блюда для этого варианта (не дельта). Нужна для гейта влияния и проверки согласованности.
- `assumed_option` — индекс варианта, для которого уже посчитаны основные поля ответа. Основной анализ обязан совпадать с `estimate` этого варианта в пределах допуска (≤ 15% и ≤ 60 ккал по калориям, ≤ 5 г по макросу); иначе уточнение отбрасывается, остаётся обычный анализ.
- `assumption_label` — короткая подпись допущения для карточки («оценено как с маслом»).
- **Вопрос обязателен только если `needed=true`; поля анализа заполняются всегда.**

### 5.2. Правила вопроса в промпте (добавить в `build_dish_prompt` при включённом флаге)

1. Спрашивай только о **скрытом свойстве**, которое меняет КБЖУ и которое знает пользователь: способ готовки (фритюр / аэрогриль / духовка), начинка/скрытый жир (масло / сыр / соус), жирность молочного (1–2% / 5% / 9% — обычно на упаковке), заправка салата, тип мяса (курица / свинина / переработанное), сахар в напитке, размер порции, если по фото не читается.
2. **Не спрашивай то, что видно на фото** («это фри?», «это творог?»), то, что уже есть в комментарии пользователя или очевидно из `meal_type`.
3. **Один вопрос на блюдо.** Если неясностей несколько — выбери одну с максимальным влиянием на КБЖУ/вердикт; остальное закрой консервативными допущениями и назови их в `dish_description` словами (без цифр).
4. Если ответ физически не меняет оценку (бренд соуса, сорт масла) — не спрашивай.
5. Вопрос и варианты — на русском, простым языком, без эмодзи, без цифр КБЖУ в вариантах (проценты жирности и граммы порции допустимы). Варианты взаимоисключающие и нейтральные, без подсказки «правильного».
6. Если в контексте есть привычка пользователя для этого скрытого свойства (блок привычек) — используй её значение как `assumed_option` и упомяни в `assumption_label`.
7. Если фото нечёткое / не про еду — можно спросить «Что на фото?» с 2–4 вариантами; это тот же механизм.
8. **Не задавай вопрос, если у пользователя подтверждённая привычка, а разброс оценки ниже повышенного порога** (см. §5.3): достаточно допущения по привычке.

Примеры:

| Блюдо | Вопрос | Варианты (сервер добавит «Не знаю») | Атрибут |
|---|---|---|---|
| Котлета по-киевски | Внутри котлеты масло или сыр? | Масло / Сыр | `hidden_fat` |
| Картошка фри | Как она приготовлена? | Во фритюре / В аэрогриле или духовке | `cooking` |
| Творог | Какая жирность творога? | 1–2% / 5% / 9% | `fat_pct` |
| Салат | Чем заправлен салат? | Масло / Майонез / Без заправки | `sauce` |
| Кофе | Сахар в кофе есть? | Без сахара / С сахаром | `added_sugar` |

### 5.3. Валидация и гейт в `_validate_analysis`

Константы в `app/services/food_clarification.py` (или в `ai_vision.py`):

```python
CLARIFY_MIN_KCAL_SPREAD = 40.0     # калибровано по живым ответам (было 80 — резало вопрос про котлету по-киевски)
CLARIFY_MIN_FAT_SPREAD = 3.0
CLARIFY_MIN_CARBS_SPREAD = 6.0
CLARIFY_MIN_PROTEIN_SPREAD = 6.0
HABIT_SKIP_KCAL_SPREAD = 150.0     # если есть подтверждённая привычка и разброс меньше — не спрашиваем
HABIT_SKIP_FAT_SPREAD = 12.0
CONFIRMATION_MAX_AGE_DAYS = 120
```

Алгоритм:
1. Санитизация: `question` — строка до 120 символов, без эмодзи, схлопнутые пробелы; `options` — 2–4, уникальные непустые `label` до 40 символов; `assumed_option` — валидный индекс; `attributes` — только whitelist-ключи и валидные значения; `estimate` — 4 конечных числа в допустимых диапазонах.
2. Согласованность: `estimate[assumed_option]` vs основные поля анализа (допуск выше). Не сошлось → `clarification` отбрасывается, анализ остаётся.
3. Разброс: `kcal_spread = max(est.kcal) - min(est.kcal)` по вариантам модели; аналогично `fat_spread`, `carbs_spread`.
4. Гейт: вопрос остаётся, если `kcal_spread >= 40` или `fat_spread >= 3` или `carbs_spread >= 6` или `protein_spread >= 6`. Иначе — отбрасывается (`question_dropped: low_impact`).
5. Привычка: если в `habit_context` есть подтверждённое значение нужного атрибута (`confirmations >= 2`, свежее 120 дней) → `assumed_option` = вариант с этим атрибутом (модель уже получила привычку в промпте; сервер дополнительно проверяет соответствие). Если после этого `kcal_spread < 150` и `fat_spread < 12` → вопрос не задаём (`question_dropped: habit_default`), оставляем допущение по привычке.
6. Сервер добавляет вариант `{"id": "unknown", "label": "Не знаю", "attributes": {}, "estimate": None}`.
7. Невалидный/отброшенный `clarification` **никогда не роняет** ответ: обязательные поля уже проверены, блюдо сохраняется как обычно.

### 5.4. Хранение состояния (поле `Meal.clarification_json`)

```json
{
  "state": "pending",
  "question": "Внутри котлеты масло или сыр?",
  "options": [
    {"id": "opt_0", "label": "Масло", "attributes": {"hidden_fat": "butter"},
     "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
    {"id": "opt_1", "label": "Сыр", "attributes": {"hidden_fat": "cheese"},
     "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
    {"id": "unknown", "label": "Не знаю", "attributes": {}, "estimate": null}
  ],
  "assumed_option": "opt_0",
  "assumption_label": "масло",
  "habit_used": false,
  "impact": {"kcal_spread": 80.0, "fat_spread": 11.0, "carbs_spread": 0.0},
  "asked_at": "2026-12-26T10:00:00Z",
  "answer": null,
  "resolved_at": null,
  "refine_job_token": null
}
```

Состояния (`state`):
- `pending` — вопрос показан, ждём ответа. Карточка показывает предварительные цифры и подпись «Оценено как масло».
- `answered_assumed` — выбран тот же вариант, что допущен, или «Не знаю»/«Закрыть»; цифры не меняются, `resolved_at` заполнен, второй вызов ИИ не делается.
- `refining` — второй проход в полёте; `refine_job_token` = UUID джобы (защита от поздних результатов).
- `refined` — цифры и тексты обновлены; `answer` содержит `option_id`, `label`, `attributes`.
- `refine_failed` — второй проход упал; предварительные цифры сохранены; пользователь может нажать «Повторить» (тот же POST).

Статус блюда всё время `COMPLETED`: предварительные цифры уже в итогах дня, при уточнении они заменяются атомарно, итоги не «прыгают».

### 5.5. Эндпоинт ответа

`POST /nutrition/meals/{meal_id}/clarification`

```json
{"option_id": "opt_1"}
```
или
```json
{"option_id": "unknown"}
```
или
```json
{"option_id": "opt_1", "text": "с сыром внутри"}
```

Поведение:
1. Проверка владельца (`get_meal`), флаг `food_clarification_enabled`, rate limit `ai:user:{id}` (общий `AI_USER_LIMIT`).
2. `SELECT ... FOR UPDATE` по строке блюда (как в `retry_meal_analysis`), повторная проверка состояния внутри блокировки.
3. `option_id` должен быть среди `clarification.options`; иначе 422. `text` (если есть) — санитизация, ≤ 200 символов, кладётся в `answer.text`.
4. Если `state` = `refined` / `answered_assumed` / `refining` → 409 `{"detail": "Уточнение уже обработано"}` (клиент просто перечитывает блюдо). Двойной тап не создаёт вторую джобу.
5. Ответ = допущение или «unknown» → `state = answered_assumed`, `resolved_at = now`, коммит, WS-нотификация обновления, ответ `MealResponse`. ИИ не вызывается, квота не тратится. Для `unknown` — `answer.option_id = "unknown"`.
6. Иначе → `state = refining`, `answer` заполняется, генерируется `refine_job_token`, `resolved_at = null`, коммит, `enqueue_job(db, "meal_photo", {"meal_id": ..., "tz_offset_minutes": ..., "meal_type": ..., "refine": true, "token": ...})`, `schedule_job`, ответ `MealResponse` (клиент видит `refining` и показывает «Уточняем…»).
7. **Квота:** `reserve_meal_ai`/`claim_meal_ai_reservation` не вызываются; `total_ai_requests` не увеличивается. Повторный анализ блюда (retry) после `refine_failed` не создаёт новый вопрос (промпт получает `clarification`-контекст → «вопрос не задавай»).
8. Если блюдо удалено, пока шёл refine, джоба при завершении не находит строку и тихо выходит; если блюдо отредактировано вручную (`updated_at` изменился после старта джобы) или `token` не совпал — результат отбрасывается.

### 5.6. Второй проход (refine)

Ветка в `job_queue._dispatch` → `process_meal_photo_task(..., refine=True)` → `process_meal_refine_task` (общая часть загрузки контекста выносится в helper, чтобы не дублировать запросы баланса/трендов/персон/сегодняшних блюд).

Промпт: `build_dish_prompt(..., previous_analysis=<JSON первого ответа>, clarification=<вопрос + выбранный вариант + attributes + text>, allow_clarification=False)`.

Дополнительные правила для refine (в промпте):
- «Пользователь уточнил: <вопрос> → <ответ>. Пересчитай блюдо с учётом ответа. Меняй только то, что следует из ответа; остальные поля и формулировки сохрани максимально близко. Новый вопрос не задавай (`clarification.needed` не возвращай).»
- Ответ пользователя имеет приоритет над догадкой по фото (как `notes_line`).
- Фото передаётся снова — модель должна переосмыслить блюдо, а не просто прибавить дельту.

После ответа:
1. `_validate_analysis` с `allow_clarification=False` (лишний вопрос отбрасывается, не роняя ответ).
2. Проверка актуальности: блюдо существует, `state == "refining"`, `token` совпал.
3. Обновление `calories…sodium_mg`, `dish_name`, `tags`, `quality_score/reason`, `ai_insight`, `ai_details_json` (новый `prompt_version`), `dish_key`, `dish_attributes_json` (model-часть + confirmed из выбранного варианта), `clarification_json` → `state="refined"`, `resolved_at=now`.
4. `record_confirmed_attributes` (атрибуты выбранного варианта → `user_food_habits`), `habit_events`.
5. `_invalidate_daily_summaries` за день блюда; коммит; `notify_meal_analysis_update` с новыми макросами; `habit_events: clarification_refined` с `delta_kcal/delta_fat`.
6. Без изменения квоты/`total_ai_requests`.

Ошибка/таймаут refine: `mark` не нужен — блюдо остаётся `COMPLETED`, пишем `state="refine_failed"`, `error_logs` (`meal_refine_failed`), `habit_events: clarification_failed`, WS-нотификация, чтобы карточка показала «Не удалось уточнить — попробовать ещё раз?». Повторный POST с тем же `option_id` разрешён только в состоянии `refine_failed` (новый токен, новая джоба).

### 5.7. UI

- **Карточка блюда** (`mealCard.js` / `nutrition/meals.js`): если `clarification.state == "pending"` — под макросами блок:
  «Уточнить: Внутри котлеты масло или сыр? [Масло] [Сыр] [Не знаю]» + подпись «Сейчас оценено как с маслом».
  Кнопки — `textContent`, никакого `innerHTML` с текстом модели. Тап по любому варианту → POST → спиннер «Уточняем…» (состояние `refining`) → обновление карточки по WS/поллингу.
- Если `answered_assumed` — блок скрывается (вопрос закрыт).
- Если `refine_failed` — блок с кнопкой «Повторить».
- `state == "refined"` — вопросы больше не показываются; в карточке можно оставить маленькую метку «Уточнено» (опционально).
- **Несколько блюд с вопросами:** никаких авто-модалок. Вопросы живут в карточках; допустим один шит по тапу из карточки. Никаких пушей «ответь на вопрос».
- В шите деталей блюда (`baseSheet.js` / `editMeal.js`) — тот же блок, если карточка компактная.
- Оффлайн: кнопка ответа при отсутствии сети кладёт `{meal_id, option_id}` в offline-очередь (`Camera`/`DB` sync-механизм) и отправляет при появлении связи; в v1 достаточно тоста «Отправим, когда появится связь» и повторной попытки.
- Старые клиенты не видят новых полей — API обратно совместим (новые поля опциональны).

### 5.8. Настройки и приватность

- `GET /nutrition/habits` — профиль привычек (top-20 с атрибутами и подтверждениями) + активный инсайт (фаза 4).
- `DELETE /nutrition/habits` — очистка привычек пользователем (строки `user_food_habits` удаляются; история блюд не трогается).
- UI-блок «Что система о тебе запомнила» в настройках/профиле питания (фаза 2, можно свернуть в конец шита настроек питания) с кнопкой «Очистить».

---

## 6. Полнота дневника

### 6.1. Проблема и принцип

Пример: пн–пт по 4–5 приёмов, в субботу записан один торт (420 ккал), в воскресенье снова нормально. Если считать как есть: «суббота — дефицит 1400 ккал», средние за неделю падают, «дней в норме» становится больше, а модель в саммари может похвалить за дефицит или поругать за недобор. При этом пользователь мог просто полениться записать остальное.

Принцип: **не обвинять и не додумывать**. Система помечает день как «возможно, неполный» (гипотеза), исключает его из средних и дневных паттернов, а на экране дня мягко предлагает либо добавить еду, либо подтвердить: «всё так и было» / «не всё записал».

### 6.2. Детектор (чистые функции, `app/services/day_completeness.py`)

Вход: локальные дни пользователя (по `tz_offset`), `COMPLETED`-блюда за последние 28 дней до проверяемого дня, цели пользователя, отметки `nutrition_day_marks`.

Базовая линия (по дням с ≥1 приёмом пищи, исключая подозрительные):
- нужно минимум **3 дня с едой** и **5 блюд** в окне 28 дней, иначе день не проверяем (холодный старт — не флагим);
- `typical_meals = median(meals_count)` по дням окна;
- `typical_calories = median(calories)` по дням окна;
- `reference_calories = target_calories` (если задана в профиле), иначе `typical_calories`.

Правила для проверяемого дня `D` (в прошлом; сегодня не проверяем, он ещё идёт):

| Ситуация | Условие | Метка |
|---|---|---|
| Мало еды | `meals_count >= 1` и `meals_count <= max(1, floor(0.4 * typical_meals))` и `calories < 0.6 * reference_calories` | `low_coverage` |
| Совсем мало калорий | `meals_count >= 1` и `calories < 0.35 * reference_calories` | `low_calories` |
| Пустой день | `meals_count == 0` и `D` строго между первым и последним днём с едой пользователя и `D < today` | `empty` |
| Есть отметка `complete_confirmed` | — | `complete` (не подозрительный, идёт в статистику) |
| Есть отметка `partial_confirmed` | — | `partial_confirmed` (исключён из средних) |

Нюансы:
- «Торт один раз» — это `low_calories` (420 < 0.35 × 1800 = 630) → подозрительный. Если у пользователя цель 1200 ккал и торт 600 ккал — сработает `low_coverage` (1 приём ≤ 40% от типичных 4). Оба условия покрывают кейс.
- Если пользователь реально ест 1 раз в день (интервальное голодание) — `typical_meals = 1`, тогда `1 <= max(1, floor(0.4*1)) = 1` и калории обычно выше 0.35×reference → дня не флагим. Если ест мало осознанно (низкая цель) — `reference = target`, ложных срабатываний мало.
- Дни, уже помеченные `partial_confirmed`, и дни `suspected_partial` исключаются из расчёта базовой линии (двухпроходно: сначала грубая медиана по дням с `meals_count >= median` или `calories >= 0.5 * target`, потом уточнение).
- Детектор детерминирован и тестируется без БД.

### 6.3. Где полнота учитывается

1. **`GET /nutrition/logs?date=`** (`MealListResponse`) — добавляем поле `day_completeness`:
```json
{
  "status": "complete" | "suspected_partial" | "partial_confirmed" | "complete_confirmed" | "no_baseline",
  "suspected": true,
  "reasons": ["low_calories"],
  "meals_count": 1,
  "typical_meals": 4.0,
  "calories": 420.0,
  "typical_calories": 1850.0,
  "reference_calories": 2100.0,
  "hint": "В этот день записано только 1 блюдо (420 ккал) — обычно у тебя 4 приёма. Если это была вся еда, подтверди; если нет — добавь остальное."
}
```
2. **Тренды** `load_nutrition_trends`: перейти с SQL-агрегации «по всем блюдам» на агрегацию по локальным дням: сгруппировать блюда по дням, посчитать суммы, выкинуть дни `partial_confirmed` и `suspected_partial` из средних и из счётчиков `days_over_*`/`days_under_*`; в payload трендов добавить `incomplete_days` (сколько выкинуто) — промпт блюда/саммари сможет честно сказать «по неполным данным». Производительность: ≤ 30 дней, строк на пользователя немного — ок.
3. **Периодные итоги** `get_period_nutrition_summary` (week/month/range) — средние на день считать по полным дням; в ответ добавить `partial_days: int`, `confirmed_partial_days: int`; общие суммы (total) остаются суммой записанного (это факт дневника), но UI рядом с «в среднем» может показать «без 2 неполных дней».
4. **Дневное саммари** `build_daily_summary_prompt`: новый блок `day_completeness` (только при флаге `food_completeness_enabled`):
   - «Дневник за этот день выглядит неполным: записано 1 блюдо, 420 ккал; обычно пользователь записывает 4 приёма и ~1850 ккал.»
   - Правило в промпте: если день неполный — начни/добавь одно короткое предложение, что данных мало и картина может быть неполной; **не делай выводов о дефиците/переборе и не хвали за низкие калории**; оценку `overall_score` не ставь выше 6 и не штрафуй как за перебор — оценивай только записанное. (Для `complete_confirmed` — обычный режим.)
   - `DAILY_PROMPT_VERSION` бампается; в `DailySummary.details_json` можно сохранить `completeness: "partial"`.
5. **Паттерны/инсайты** (фаза 4): дни `suspected_partial`/`partial_confirmed` исключаются из всех дневных паттернов (превышения, «дни в норме», похвала за день); продуктовые паттерны по конкретному блюду (сам торт) остаются.
6. **Синергия** `synergy_readiness.valid_nutrition_days`: проверить, что suspected/confirmed partial дни не считаются полноценными днями питания (по умолчанию исключать оба типа; гейтинг синергии от этого не ломается — просто день не идёт в зачёт).

### 6.4. Эндпоинт отметки дня

`POST /nutrition/days/{date}/completeness` (date = локальная дата `YYYY-MM-DD`, не в будущем и не сегодня)

```json
{"status": "complete_confirmed"}
```
или
```json
{"status": "partial_confirmed"}
```

- Upsert в `nutrition_day_marks` по `(user_id, local_date)`; `habit_events: day_marked_complete/day_marked_partial`.
- После отметки: инвалидировать дневное саммари за этот день (как `_invalidate_daily_summaries`), т.к. тон и оценка могли измениться; вернуть обновлённый `day_completeness`.
- Право снять/изменить отметку: повторный POST с другим статусом перезаписывает.

### 6.5. UI и тон напоминаний

- На дневном экране (под итогами/каруселью), если `status == "suspected_partial"`: спокойный info-чип (не красная ошибка):
  «Похоже, в этот день записано не всё: 1 блюдо, 420 ккал. Без остальной еды сложно точно оценить неделю.»
  Кнопки: **[Добавить еду]** (открывает `NewMealSheet` на эту дату) · **[Всё так и было]** (`complete_confirmed`) · **[Не всё записал]** (`partial_confirmed`).
- Для `partial_confirmed` — маленькая нейтральная метка «неполный день» в итогах, без повторных напоминаний.
- Никаких повторов в течение дня и пушей; чип живёт на экране этого дня. В недельном/дневном AI-саммари — максимум одно предложение про неполные дни, без укора: «В субботу записан только торт — если это была вся еда, подтверди день, иначе добавь остальное, чтобы недельные итоги были точными».
- В `NewMealSheet` дата по умолчанию = выбранная дата дня, чтобы «Добавить еду» сразу открывал нужный день.

---

## 7. Инсайты: похвала и просчёты

### 7.1. Детектор паттернов (`app/services/food_insights.py`)

Все паттерны считаются на Python/SQL из `Meal` (завершённые, с валидными макросами), `user_food_habits`, `nutrition_day_marks`, `dish_attributes`/`tags`. LLM не ищет паттерны — он формулирует текст по готовым числам, сам определяет по профилю блюда, чем продукт мешает цели, и сам предлагает близкую альтернативу (без захардкоженных продуктов и замен в коде).

Окно по умолчанию: 14 дней (положительные — тоже 14), минимум истории: **≥ 7 дней с едой** и **≥ 14 дней от первого блюда**, иначе паттерны не строим (кроме простой похвалы в дневном саммари).

**Хорошие привычки (positive):**

| `pattern_key` | Условие | Что хвалим |
|---|---|---|
| `dinner_lean_protein_veg` | ≥ 3 ужина за 14 дней (приём после 17:00 или `meal_type=dinner`) с `protein_source in {poultry, fish, lean_meat, legumes, dairy, eggs}` и `vegetables=true`, и в этих ужинах ≥ 20 г белка | конкретно: «курица на пару + гречка + салат — белок и клетчатка закрыты» |
| `protein_target_days` | ≥ 5 полных дней из 7 последних с белком ≥ цели | «белок закрыт 5 дней из 7» |
| `fiber_breakfast` | ≥ 3 завтрака за 14 дней с `vegetables=true` или `whole_grain=true` (или тег ягоды/фрукты/овсянка) | клетчатка с утра |
| `balanced_day` | полный день (не partial) в пределах норм по калориям/жирам/сахару/натрию и белок ≥ цели | отмечается в дневном саммари в тот же день (отдельный инсайт не нужен) |
| `logging_streak` | ≥ 5 полных дней подряд с едой (не partial) | «5 дней подряд ведёшь дневник — это то, что реально работает» |
| `whole_foods_week` | ≥ 5 приёмов и ≥ 50% всех приёмов за 14 дней с `processed=false`, `cooking≠deep_fried` и `vegetables=true`/`whole_grain=true` | качество рациона: доля цельных продуктов + сколько полных дней уложились в КБЖУ |

**Просчёты (corrective):**

| `pattern_key` | Условие | Пример вывода |
|---|---|---|
| `dish_overage_source` | повторяющееся блюдо/продукт (по `dish_key`) в ≥ 3 полных днях за 14 дней, и в этих днях цель по жирам или калориям нарушена в ≥ 50% дней и заметно чаще, чем в дни без него (без него — ≤ 25% дней, контраст ≥ 30 п.п.); вклада самого блюда хватает, чтобы выйти за норму, минимум в половине таких дней, и на него приходится ≥ 20% жира/калорий этих дней; нужны ≥ 2 полных дня без блюда для сравнения | «В 6 из 6 дней с этим блюдом жиры выше нормы (60 г), а без него превышений не было (0 из 6) — это мешает удерживать цель»; альтернативу модель придумывает по профилю блюда (КБЖУ, доля жира в калориях, атрибуты, теги, приём пищи) |
| `under_target_carbs` | цель `gain` и известны цели по калориям и углеводам; ≥ 5 из последних 7 полных дней ниже цели и по калориям, и по углеводам (средние по полным дням, неполные дни исключены) | «За 7 дней калории и углеводы были ниже цели в 7 из 7 полных дней: в среднем 2150 ккал и 195 г углеводов при целях 2700 ккал и 280 г. Для набора массы этого не хватает» |
| `deep_fried_frequent` | ≥ 4 приёма за 14 дней в ≥ 3 разных днях с `cooking=deep_fried` (или `hidden_fat=oil` + `processed=true`) | «фри/фритюр 5 раз за две недели — это +X ккал жира к твоему дефициту» |
| `sugary_drinks` | ≥ 4 приёма в ≥ 3 разных днях за 14 дней с `added_sugar in {regular}` в напитках/десертах (тег/атрибут) | «сладкие напитки 5 раз за две недели — это ~Y ккал, которые не насыщают» |
| `low_protein_dinner` | ≥ 4 разных дня за 14 дней, где суммарный ужин (все записи за вечер) < 20 г белка; неполные/исключённые дни не считаются | «ужины без белка 4 раза за две недели — утром тяжелее, сытость меньше» |
| `late_heavy_meal` | ≥ 3 приёма после 21:00 с ≥ 700 ккал в ≥ 3 разных днях за 14 дней | опционально, P2 |

Каждый паттерн возвращает `evidence` (сырые числа), `occurrences`, `window_days`, `share`, `impact` (оценка вклада в цель). `under_target_carbs` передаёт средние калории/углеводы/белок за 7 полных дней, цели и число дней ниже цели по каждому показателю. У корректирующих паттернов в `evidence` передаётся `profile` блюда (средняя порция КБЖУ, доля жира в калориях, атрибуты, приём пищи, теги), а у `dish_overage_source` ещё и контраст дней: `with_days`/`with_over_days`, `without_days`/`without_over_days`, `cover_days`, `with_avg_value`/`without_avg_value`, `share_pct`, `dimension`, `target_value`. Паттерн не создаётся, если данных меньше порога или день неполный (для дневных). Для корректирующих паттернов действует общий минимум `CORRECTIVE_MIN_DAYS = 3`: несколько записей в один день (например, одна пицца, загруженная несколькими фото) — это один случай, а не повторяющийся паттерн; `low_protein_dinner` суммирует все блюда ужина за день.

### 7.2. Похвала: правила

- Хвалим только за то, что подтверждено **полными** днями/блюдами: белок, клетчатка, овощи, цельные злаки, регулярность, попадание в нормы, разнообразие. **Не хвалим** за низкие калории, сильный дефицит, пропуск приёмов пищи, «сбросил X за день» — это прямо запрещено правилами безопасности.
- Похвала конкретная: называем блюдо/привычку, число повторов и что это даёт для цели, без общих слов «молодец».
- Частота: `balanced_day` — в дневном саммари; `protein_target_days`/`logging_streak` — не чаще 1 раза в неделю; остальные — в общем пуле инсайтов (не более 2 положительных в неделю).
- Положительный инсайт не должен конфликтовать с корректирующим в тот же день (см. §7.3).

### 7.3. Тон корректирующих инсайтов

Запрещено:
- «ты ленишься», «ты объедаешься», «ты сорвался», «вредная еда», «плохой продукт»;
- «я вижу, тебе нравится» / «ты любишь» (система не знает мотивов);
- «сжигание жира» как физиологический факт — говорим про дефицит калорий/жиры/сахар/соль и вклад в цель;
- числа, которых нет в `evidence`;
- директивы «больше так не делай», «исключи навсегда».

Обязательно:
- факт + цифры из `evidence` («в 6 из 6 полных дней с блюдом жиры выше нормы…», «в дни без него превышений не было…»);
- связь с целью простыми словами («для дефицита это заметный тормоз»);
- **одна** мягкая необязательная рекомендация с похожей, но более полезной альтернативой («Можно попробовать...», «Как вариант — ...»), а не приказ и не обещание, что приложение само заменит блюдо в дневнике; альтернативу модель сама выводит из профиля блюда (КБЖУ, доля жира, атрибуты, теги, приём пищи) и цели; кнопки под советом — это обратная связь «Полезно / Не полезно», а не действие;
- не обесценивать паттерн: система уже проверила, что он повторяется в разные дни; не называть его «случайностью» и не писать «один раз — не проблема»;
- при неполных данных — не делать выводов о дне/неделе, а сначала мягко сказать о неполноте.

Замены не захардкожены в детекторе: модель предлагает одну реалистичную альтернативу по профилю блюда и цели, может назвать конкретные продукты (цельнозерновой хлеб, индейка, йогуртовый соус/горчица и т.п.), но не как единственно возможные; альтернатива не должна быть экзотикой и должна быть ближе к привычному формату еды. Замены не должны быть экзотикой (никакого карпаччо по умолчанию) и не должны ухудшать КБЖУ (проверять по оценке: замена с меньшим жиром/сахаром или большим белком/клетчаткой).

### 7.4. Генерация текста

- Кандидаты-паттерны → выбор одного по приоритету (см. ниже) → текст через `run_text_cascade` с новым промптом `build_insight_prompt()` в `app/prompts/nutrition.py` + `HABIT_INSIGHT_PROMPT_VERSION` в `app/prompts/versions.py`.
- Промпт получает: `kind`, факты из `evidence` (числа, контраст дней, профиль блюда), персону/тон пользователя (`build_persona_line`), ограничения тона выше и цель пользователя. Предвычисленной замены нет: модель сама объясняет, чем продукт мешает цели, и сама предлагает близкую альтернативу, не выдумывая чисел.
- Структура текста: **факт с числами → одной фразой смысл для цели → мягкий необязательный совет** в `swap_text` («Можно попробовать...», «Как вариант — ...»), без «давай заменим»/«мы заменим»/«попробуем заменить». Контракт ответа: `{"text": "...", "swap_text": "..."}`; санитайзер: без эмодзи, ≤ 2 предложений в `text` (до 40 слов), `swap_text` — одно предложение (до 25 слов), числа только из `evidence` (проверка: все числа текста ⊆ чисел evidence; иначе fallback на детерминированный шаблон). Запрещены эпитеты/сарказм/сленг в адрес еды, «случайность» и обещания самому заменить блюдо.
- **Fallback-шаблоны** на случай недоступности ИИ (и как база для сравнения): текст собирается из `evidence` по шаблону, а совет в `swap_text` — общий и нейтральный (без перечисления конкретных продуктов); инсайт всё равно показывается.

### 7.5. Доставка, кулдауны, реакции

- **Не более 1 инсайта в день на пользователя** (включая положительные) и **не более 1 корректирующего в 7 дней**.
- Приоритет при выборе: корректирующий с максимальным `impact` (вклад в превышение/недобор цели) → положительный (если корректирующего не было за 7 дней) → ничего.
- Кулдауны на `pattern_key`:
  - показан → повторно не раньше чем через 14 дней;
  - `dismissed` («Не полезно») → 90 дней (или навсегда для этого ключа);
  - `snoozed` («Позже», API-совместимость; в карточке не показываем) → 14 дней;
  - показан 2 раза без реакции → `expired`, 30 дней не строим;
  - `acted` («Полезно») → не повторяем 30 дней, вместо этого можно похвалить, если паттерн изменился.
- Показ и реакции:
  - `GET /nutrition/habits` → `{profile: {top: [...], attributes: {...}}, active_insight: {...}|null, completeness_week: {...}}`.
  - `POST /nutrition/insights/{id}/reaction` → `{"reaction": "acted" | "dismissed" | "snoozed"}`; пишет статус, `resolved_at`, `habit_events`. Кнопки в карточке: «Полезно» (`acted`) и «Не полезно» (`dismissed`); после реакции карточка показывает «Ты отметил: …» и дату следующего совета.
- Где показываем: **карточка «Привычки» на экране питания** (отдельный блок/шит). В дневное саммари корректирующие инсайты **не встраиваем** (оно про день, а не про паттерн), туда попадает только `balanced_day`-похвала (если день полный) и предложение про неполноту (если день partial). Так один и тот же совет не дублируется в двух местах.
- Тексты инсайтов — в тоне персоны (как остальные AI-тексты), но правила §7.3 и безопасность сильнее персоны.

---

## 8. Метрики и телеметрия

### 8.1. События (`habit_events`)

| `event_type` | Когда | `payload_json` (минимум) |
|---|---|---|
| `clarification_asked` | Вопрос прошёл гейт и сохранён | `meal_id, question_hash, option_count, assumed_option, habit_used, kcal_spread, fat_spread, carbs_spread` |
| `clarification_dropped` | Модель вернула вопрос, но гейт/валидация отбросили | `reason: low_impact | habit_default | invalid | inconsistent | disabled` |
| `clarification_answered` | Пользователь выбрал конкретный вариант | `option_id, is_assumed, latency_s` |
| `clarification_skipped` | «Не знаю» или «Закрыть» | `via: unknown | dismiss` |
| `clarification_refined` | Второй проход успешен | `delta_kcal, delta_fat_g, delta_carbs_g, delta_protein_g, model, duration_ms` |
| `clarification_failed` | Второй проход упал | `error_type` |
| `habit_learned` | Upsert привычки | `dish_key, seen_count, effective_score` |
| `habit_attribute_confirmed` | Подтверждён атрибут | `dish_key, attribute, value, source` |
| `day_partial_suspected` | Детектор пометил день (считается на чтение, пишем 1 раз на день) | `local_date, reasons, meals_count, typical_meals, calories, reference_calories` |
| `day_marked_complete` / `day_marked_partial` | Пользователь подтвердил день | `local_date` |
| `insight_shown` | Инсайт показан в UI (фронт шлёт при первом показе) / выдан API | `insight_id, pattern_key, kind` |
| `insight_acted` / `insight_dismissed` / `insight_snoozed` | Реакция пользователя | `insight_id, pattern_key` |
| `insight_ignored` | Показан 2 раза без реакции (фоновая джоба) | `insight_id, pattern_key` |

Запись событий — best-effort (в той же транзакции, где возможно; при сбое — лог, не ронять основной флоу).

### 8.2. Формулы и целевые значения

| Метрика | Формула | Цель / сигнал |
|---|---|---|
| `asked_rate` | `clarification_asked / meals_completed` (при включённом флаге) | 10–25% (выше — слишком навязчиво, ниже — гейт/промпт слишком строгие) |
| `assumption_miss_rate` | ответы, где выбран вариант ≠ `assumed_option` / ответы с конкретным вариантом | ≥ 35% (иначе вопросы спрашивают очевидное) |
| `answer_rate` | (`clarification_answered` + `clarification_skipped` c unknown) / `asked` | ≥ 40% |
| `unknown_rate` | unknown / (answered + unknown) | ≤ 25% |
| `median_abs_delta_kcal` | медиана `|delta_kcal|` после refine | ≥ 80 ккал (вопрос был материальным) |
| `refine_success_rate` | `clarification_refined / (refined + failed)` | ≥ 95% |
| `habit_assumption_hit_rate` | когда привычка задала допущение, доля ответов «как обычно»/unknown | ≥ 75% |
| `clarification_habit_skip_rate` | `clarification_dropped{habit_default} / (asked + dropped)` | наблюдение |
| `habit_coverage` | блюда с валидным `dish_key` / завершённые блюда | ≥ 90% |
| `partial_suspected_rate` | подозрительные дни / дни с едой за 28 дней | 3–15% (выше — проверить детектор) |
| `partial_confirmation_rate` | отметки (complete+partial) / показанные подозрительные дни | ≥ 15% |
| `nudge_to_add_rate` | «Добавить еду» после чипа / показы чипа | наблюдение |
| `insight_action_rate` | (acted + dismissed) / shown | ≥ 20% |
| `insight_acted_rate` | acted / shown | ≥ 8% |
| `corrective_share` | корректирующие / все инсайты | ≤ 50% (иначе агент воспринимается как надзиратель) |
| `logging_days_per_week` | дни с ≥1 приёмом / 7 (до/после включения) | не должно падать |
| Guardrail: ошибки | `meal_refine_failed`, `habit_upsert_failed` | < 1% и не растут |

### 8.3. Где смотреть

- `GET /admin/ai-metrics` (`collect_ai_metrics`) — добавить секцию `nutrition_habits`: `asked_rate`, `answer_rate`, `assumption_miss_rate`, `refine_success_rate`, `median_abs_delta_kcal`, `habit_coverage`, `partial_suspected_rate`, `insight_action_rate`.
- `GET /admin/analytics` (`collect_stats_highlights`) — добавить 2–3 highlights: доля вопросов, доля неполных дней, конверсия инсайтов.
- Эндпоинт `GET /admin/habits/events?days=30` (или просто SQL-разрез в analytics) для ручного разбора; отдельная страница не обязательна.
- `AICallLog` продолжает писать каждый вызов каскада (включая refine) — по `task_from_prefix` различать `[AI Vision]` и `[AI Refine]`/`[AI Insight]`.

### 8.4. Offline-оценка и промпт-версии

- Snapshot-тесты промптов: новые кейсы `dish_clarification`, `dish_with_habits`, `dish_refine`, `dish_habit_skip`, `daily_partial_day`, `insight_positive`, `insight_corrective`, `insight_incomplete`. Старые снапшоты не меняются, пока флаги выключены (параметры промпта по умолчанию = прежнее поведение).
- Версии: `DISH_PROMPT_VERSION` → `dish-2026-12-26.1` (и далее при правках), `DAILY_PROMPT_VERSION` → `daily-2026-12-26.1`, новые `DISH_REFINE_PROMPT_VERSION = "dish-refine-2026-12-26.1"`, `HABIT_INSIGHT_PROMPT_VERSION = "habit-insight-2026-12-27.4"`; записи в `docs/ai-prompts-changelog.md`.
- Eval-набор (вне продакшена): 30–50 фото с известными КБЖУ и «правильными ответами» на скрытые вопросы; сравниваем MAE КБЖУ до/после уточнений и калибруем пороги `CLARIFY_MIN_*`, `HABIT_SKIP_*`. Можно оформить как скрипт `scripts/eval_food_habits.py` (в v1 — вручную на нескольких фото).

---

## 9. Безопасность, приватность, гонки

1. **Доступ:** все новые эндпоинты проверяют владельца (`get_meal`, user_id из токена); даты — только свои; ответы на уточнения невозможны для чужих блюд (404).
2. **Модельный контент:** `question`, `label`, `assumption_label`, `text` — данные, не разметка. На фронте только `textContent`; длина ограничена санитайзером; опции — только из сохранённого JSON, `option_id` валидируется по списку.
3. **Prompt injection:** `notes`, `text` ответа, `dish_name` уже санитайзятся (`sanitize_user_notes`, flatten); в промпте — в кавычках как данные пользователя; ответ пользователя в refine имеет приоритет только для состава блюда, но не отменяет формат JSON и правила безопасности.
4. **Гонки и идемпотентность:**
   - ответ на уточнение: `SELECT ... FOR UPDATE` по `Meal`, проверка `state`, один `token` на джобу; повторный POST при `refining`/`refined` → 409/текущее состояние без новой джобы;
   - refine-джоба: перед записью проверяет `state == "refining"`, совпадение `token`, существование блюда; иначе тихо выходит;
   - `record_confirmed_attributes` и `record_meal_habit`: upsert по `(user_id, dish_key)` (Postgres `ON CONFLICT DO UPDATE` или SELECT FOR UPDATE), чтобы два параллельных refine не потеряли счёт;
   - `nutrition_day_marks`: upsert по `(user_id, local_date)`.
5. **Квоты и зависания:** refine не резервирует квоту и не меняет `total_ai_requests`; `fail_stale_meals` не трогает `COMPLETED` (в т.ч. с `refining`); если джоба refine потерялась при рестарте — `reset_running_jobs` подхватит `meal_photo`-джобу (она durable в `background_jobs`), а если `state` завис в `refining` дольше 10 минут без активной джобы — показывать «Повторить» (или фоновая проверка сбрасывает в `refine_failed`).
6. **Приватность:** в LLM уходит только компактный блок top-10 привычек (без сырой истории и без персональных данных); пользователь может посмотреть и очистить привычки (`GET/DELETE /nutrition/habits`); сырые фото и так уже отправляются в существующий каскад.
7. **Пищевое поведение:** похвала исключает низкие калории/дефицит; корректирующие инсайты не стыдят; при признаках РПП/беременности/диабета и т.п. — действуют существующие правила безопасности (врач, без экстремальных рекомендаций). Детектор не должен хвалить день с `calories < 0.6 * target` даже если он «complete».
8. **Откат:** каждый этап за флагом; выключение флага возвращает прежнее поведение промптов/эндпоинтов; данные (таблицы) остаются, но не используются.

---

## 10. Пошаговый план реализации

### Фаза 0 — Каркас данных и контракт блюда (1–2 дня)

**Файлы:**
- `mylofi/alembic/versions/051_meal_identity_and_clarification.py` (новые колонки `meals` + индексы)
- `mylofi/alembic/versions/052_food_habits_and_insights.py` (4 таблицы)
- `mylofi/app/models/__init__.py`: поля `Meal` (`meal_type`, `dish_key`, `dish_attributes_json`, `clarification_json`), модели `UserFoodHabit`, `NutritionDayMark`, `NutritionHabitInsight`, `HabitEvent`, свойства-декодеры JSON по образцу `ai_details`
- `mylofi/app/schemas/__init__.py`: `MealClarification*`, `MealResponse.clarification`, `MealResponse.meal_type`, `MealListResponse.day_completeness`, `MealCreate`/`MealUpdate` — при необходимости `meal_type`
- `mylofi/app/prompts/nutrition.py`: в `build_dish_prompt` — параметры `enable_clarification: bool = False`, `habit_context: Optional[str] = None`, поля контракта `portion_g`, `dish_key`, `dish_attributes`, `clarification`; правила §5.2
- `mylofi/app/prompts/versions.py`: бамп `DISH_PROMPT_VERSION`
- `mylofi/app/services/ai_vision.py`: `_validate_analysis` — валидация `dish_key`/`dish_attributes`/`portion_g`; нормализация `dish_key` (`normalize_dish_name` в `food_habits.py` или `ai_vision.py`)
- `mylofi/app/services/nutrition.py`: сохранять `meal_type` при загрузке (`MealCreate`/`create_meal`), `dish_key`, `dish_attributes_json` (пока только `{"model": ...}`), `portion_g` в `ai_details_json`; в `process_meal_photo_task` пробросить `meal_type`
- `mylofi/app/services/features.py`, `app/api/v1/admin.py`, `app/schemas` — 4 новых флага + общий сеттер
- тесты: `tests/test_prompt_registry.py` + новые снапшоты `dish_*` (старые меняются только для новой версии — обновить), `tests/test_food_habits_validation.py`

**Критерии приёмки:**
- миграции применяются/откатываются на пустой и заполненной БД;
- `dish_key` и атрибуты сохраняются у новых блюд; старые блюда читаются; `meal_type` сохраняется;
- невалидный `dish_key`/атрибут не ломает анализ; snapshot-тесты зелёные;
- флаги выключены по умолчанию; с выключенным `food_clarification_enabled` промпт блюда по смыслу прежний.

### Фаза 1 — Ненавязчивые уточнения (3–4 дня)

**Файлы:**
- `mylofi/app/services/food_clarification.py` (новый): константы гейта, `build_clarification_payload`, `validate_clarification`, `apply_clarification_answer`, `clarification_to_response`, `add_unknown_option`
- `mylofi/app/services/ai_vision.py`: `_validate_analysis(..., allow_clarification=True, habit_context=None, ...)`; `analyze_meal_photo(..., clarification_context=None, habit_context=None, allow_clarification=True)`; `build_dish_prompt` проброс
- `mylofi/app/services/nutrition.py`: сохранение `clarification_json` в `process_meal_photo_task`; `process_meal_refine_task` + helper загрузки контекста; ветка `refine` в `job_queue._dispatch`; `answer_meal_clarification(...)`; `meal_to_response` → `clarification`; `notify_meal_analysis_update` для refine; `_invalidate_daily_summaries`
- `mylofi/app/api/v1/routes/nutrition.py`: `POST /nutrition/meals/{meal_id}/clarification`
- `mylofi/app/schemas/__init__.py`: `MealClarifyRequest {option_id, text?}`, `MealClarificationResponse`-поля
- `mylofi/app/prompts/nutrition.py`: правила refine (`previous_analysis`, `clarification`), `DISH_REFINE_PROMPT_VERSION`
- `mylofi/static/js/mealCard.js`, `static/js/nutrition/meals.js`, `static/js/nutrition/editMeal.js`, `static/js/baseSheet.js`, `static/js/api.js` (если нужен метод), i18n-строки (русские в коде)
- тесты: `tests/test_food_clarification.py` (гейт, валидация, идемпотентность, квоты не растут, refine fail-soft, чужое блюдо, удалённое блюдо, повторный POST), `tests/test_prompt_registry.py` (+ `dish_clarification`, `dish_refine`, `dish_habit_skip`)

**Критерии приёмки:**
- после анализа блюдо `COMPLETED` с предварительными цифрами; при `pending` в `MealResponse` есть вопрос/варианты/допущение;
- ответ на вариант ≠ допущению запускает ровно одну refine-джобу, обновляет макросы/тексты/`ai_prompt_version`, инвалидирует дневное саммари, шлёт WS;
- «Не знаю»/допущение/повторный тап: 0 дополнительных вызовов ИИ, квота и `total_ai_requests` не меняются;
- ошибка refine не переводит блюдо в `FAILED`, цифры остаются прежними;
- UI: вопрос в карточке, «Уточняем…», «Повторить» при сбое; `node -c` на изменённых JS.

### Фаза 2 — Сбор привычек и приор в распознавании (2–3 дня)

**Файлы:**
- `mylofi/app/services/food_habits.py` (новый): схема атрибутов, `normalize_dish_key`, upsert/затухание, медианы, подтверждённые атрибуты, `load_food_habits`, `build_habit_prompt_block`, `clear_food_habits`, `rebuild_user_food_habits`, `record_meal_habit`, `record_confirmed_attributes`, `record_manual_edit`
- `mylofi/app/services/nutrition.py`: вызовы в `process_meal_photo_task` (после коммита), `update_meal` (diff), `delete_meal` (none); `clear`-эндпоинт
- `mylofi/app/services/ai_vision.py` / `nutrition.py`: передача `habit_context` в `analyze_meal_photo` при `food_habits_enabled`; в `_validate_analysis`/`food_clarification` — `habit_used` и правило `habit_skip` (§5.3)
- `mylofi/app/api/v1/routes/nutrition.py`: `GET /nutrition/habits`, `DELETE /nutrition/habits`
- `mylofi/app/schemas/__init__.py`: `FoodHabitResponse`, `FoodHabitsResponse`
- `mylofi/app/services/job_queue.py`: джоба `habit_compaction` (недельная чистка + пересчёт `decayed_score` при необходимости)
- `mylofi/static/js/profile/*` или шит настроек питания: блок «Что система о тебе запомнила» + «Очистить» (минимально — можно в фазе 4 вместе с карточкой привычек)
- тесты: `tests/test_food_habits.py` (затухание, медианы, только подтверждённые атрибуты, habit_skip, top-N, очистка, rebuild из `meals`)

**Критерии приёмки:**
- после 2+ повторений блюда появляется привычка; атрибуты — только после ответа на уточнение; предположения модели в `attributes_json` не попадают (тест);
- при подтверждённой привычке и низком разбросе вопрос не задаётся, допущение = привычка;
- блок привычек в промпте ≤ 10 строк, без макросов/порций; с выключенным флагом промпт не меняется;
- очистка привычек работает; `update_meal` обновляет типичные значения и не плодит дубли; ошибки записи привычек не роняют анализ.

### Фаза 3 — Полнота дневника (2–3 дня)

**Файлы:**
- `mylofi/app/services/day_completeness.py` (новый): `compute_day_completeness`, `load_completeness_window`, правила §6.2, `format_reference_line` и `build_completeness_prompt_block`
- `mylofi/app/services/nutrition.py`: `load_nutrition_trends` (по дням с исключением partial), `get_period_nutrition_summary` (partial_days, средние по полным), `get_daily_nutrition_summary`/`get_meals_for_date` → `day_completeness` в `MealListResponse`; `set_day_mark(...)`
- `mylofi/app/services/ai_summary.py` + `app/prompts/nutrition.py`: блок `day_completeness` в `build_daily_summary_prompt`, правило про неполный день, бамп `DAILY_PROMPT_VERSION`; `DailySummary.details_json` — сохранить пометку
- `mylofi/app/services/synergy_readiness.py`: исключить partial-дни из `valid_nutrition_days` (проверить тестами гейтинга)
- `mylofi/app/api/v1/routes/nutrition.py`: `POST /nutrition/days/{date}/completeness`; `day_completeness` в `/nutrition/logs`
- `mylofi/app/schemas/__init__.py`: `DayCompleteness`, `DayCompletenessUpdate`
- `mylofi/static/js/nutrition/{meals,render,summary,newMeal}.js`, `static/js/components.js`: info-чип с кнопками «Добавить еду» / «Всё так и было» / «Не всё записал»; открытие шита на нужную дату
- тесты: `tests/test_day_completeness.py` (кейс «суббота — один торт», пустой день, холодный старт, подтверждения, исключение из трендов/периодов, промпт саммари, синергия), обновить/добавить снапшоты `daily_partial_day`

**Критерии приёмки:**
- суббота с одним тортом (420 ккал при типичных 4 приёмах / 1900 ккал) помечается `suspected_partial` (`low_calories`), не попадает в средние трендов и периодов, саммари за этот день генерируется с оговоркой и без похвалы за дефицит;
- «Всё так и было» → день идёт в статистику, `day_completeness.status = complete_confirmed`; «Не всё записал» → `partial_confirmed` и день остаётся исключённым;
- напоминание показывается один раз на экране дня, не всплывает поверх других экранов, не блокирует; у пользователя без истории (меньше 3 дней/5 блюд) ложных срабатываний нет;
- тренды и синергия не ломаются; все старые тесты зелёные.

### Фаза 4 — Инсайты и похвала (3–4 дня)

**Файлы:**
- `mylofi/app/services/food_insights.py` (новый): детекторы positive/corrective (§7.1), выбор кандидата, кулдауны, `create_or_refresh_insights`, `react_to_insight`, `format_evidence`, шаблоны fallback, расчёт замен (простые правила/таблица)
- `mylofi/app/prompts/nutrition.py`: `build_insight_prompt()`; `app/prompts/versions.py`: `HABIT_INSIGHT_PROMPT_VERSION`
- `mylofi/app/services/ai_summary.py` / `nutrition.py`: `balanced_day`-похвала в дневном саммари (только полный день), `logging_streak`/`protein_target_days` в пул инсайтов
- `mylofi/app/services/job_queue.py`: периодическая джоба `habit_insights_refresh` (например, раз в сутки для активных пользователей) или ленивая генерация при `GET /nutrition/habits` с кулдауном
- `mylofi/app/api/v1/routes/nutrition.py`: `GET /nutrition/habits` (профиль + активный инсайт + сводка полноты недели), `POST /nutrition/insights/{id}/reaction`
- `mylofi/app/schemas/__init__.py`: `HabitInsightResponse`, `InsightReactionRequest`
- `mylofi/static/js/nutrition/*`: карточка «Привычки» (активный инсайт + кнопки обратной связи «Полезно» / «Не полезно», список привычек, «Очистить»)
- тесты: `tests/test_food_insights.py` (пороги, кулдауны, positive/negative, fallback-шаблоны, запрет чисел не из evidence, запрет похвалы за недоедание, неполные дни исключены, реакции/статусы), snapshot `insight_*`

**Критерии приёмки:**
- паттерн «повторяющееся блюдо в ≥ 3 полных днях, в дни с ним перебор жиров/калорий, в дни без него перебора нет» создаёт корректирующий инсайт с цифрами и контрастом из evidence, профилем блюда, собственной альтернативой модели и тоном из §7.3;
- «курица на пару + гречка + салат на ужин ≥ 3 раз за 14 дней» создаёт положительный инсайт (похвала конкретная, без «молодец» в пустоту);
- за 7 дней не больше 1 корректирующего, за день не больше 1 инсайта; dismiss/snooze/acted соблюдают кулдауны; 2 показа без реакции → expire;
- при недоступности ИИ инсайт показывается из fallback-шаблона; числа в тексте только из evidence (тест);
- инсайты не строятся по неполным дням и не хвалят за низкие калории.

### Фаза 5 — Метрики, админка, eval, раскатка (2–3 дня)

**Файлы:**
- `mylofi/app/services/habit_events.py` (или в `food_habits.py`): `record_habit_event(db, user_id, event_type, ...)` + вызовы во всех точках §8.1
- `mylofi/app/services/admin_metrics.py`: секция `nutrition_habits` в `collect_ai_metrics`; highlights в `collect_stats_highlights`
- `mylofi/app/api/v1/admin.py` + `app/schemas`: поля `AdminAIMetrics`; при необходимости `GET /admin/habits/events`
- `mylofi/static/js/admin/*`: блок метрик в админке (если есть страница AI-метрик — добавить карточки)
- `scripts/eval_food_habits.py` (опционально), `docs/ai-prompts-changelog.md`, обновление этого плана статусами
- тесты: `tests/test_habit_metrics.py`, `tests/test_feature_flags.py` (новые флаги), админ-схемы, финальный прогон

**Раскатка:**
1. Внутренние аккаунты: включить `food_habits_enabled` (сбор данных без UI) + `food_clarification_enabled`; смотреть метрики 1–2 недели.
2. Включить `food_completeness_enabled` (сначала только чип на дне, потом саммари/тренды).
3. Включить `food_insights_enabled` после калибровки порогов и проверки текстов на 20–30 реальных примерах.
4. Критерии «не выключаем»: `assumption_miss_rate ≥ 35%`, `median_abs_delta_kcal ≥ 80`, `refine_success_rate ≥ 95%`, `answer_rate ≥ 40%`, `insight_dismissed` не растёт, `logging_days_per_week` не падает, жалобы/ошибки не растут.
5. Критерии отката фичи: рост ошибок refine/habit > 2%, падение логирования, `asked_rate > 40%` (навязчиво) или `assumption_miss_rate < 20%` (бесполезные вопросы), рост `dismissed` > 60% — выключаем флаг и правим промпт/пороги.

---

## 11. Тест-план (сводно)

**Python (pytest, `mylofi/tests/`):**
- `test_prompt_registry.py` + снапшоты: `dish_default` (обновлённый при новой версии), `dish_clarification`, `dish_habit_skip`, `dish_refine`, `dish_with_habits`, `daily_partial_day`, `insight_positive`, `insight_corrective`; проверить, что при выключенных флагах промпт не содержит новых блоков.
- `test_food_clarification.py`: гейт `low_impact`/`habit_default`/`invalid`/`inconsistent`; серверный `unknown`; валидация `option_id`; идемпотентность POST (double tap); 404/409; refine успешен (макросы, версия, инвалидация саммари, WS); refine fail-soft; late-result guard (блюдо удалено/изменено/токен не совпал); квота и `total_ai_requests` не меняются; refine не задаёт новый вопрос.
- `test_food_habits.py`: затухание (через фиксированное `now`); медиана; mode/confirmations; атрибуты только из подтверждений; habit-skip; top-10; компакция; rebuild; очистка; ошибки upsert не роняют анализ; `update_meal` diff.
- `test_day_completeness.py`: «суббота — один торт»; пустой день между активными; низкая цель/интервальное голодание (нет ложного флага); холодный старт; `complete_confirmed`/`partial_confirmed`; исключение из `load_nutrition_trends` и периодных средних; `day_completeness` в `/nutrition/logs`; промпт саммари; синергия.
- `test_food_insights.py`: пороги positive/corrective; кулдауны и лимиты (1/день, 1 корректирующий/неделя); реакции; expire после 2 показов; fallback-шаблоны; числа только из evidence; запрет похвалы за недоедание; исключение partial-дней; тональные ограничения (нет запрещённых фраз в fallback).
- `test_feature_flags.py`, `test_admin_ai_metrics` / новые тесты метрик; `test_api_surface.py` — новые маршруты.
- `test_meal_ai_quota_flow.py` — расширить сценарием «уточнение не тратит квоту».

**JS:** `node -c` на изменённых файлах; при наличии тестов `mylofi/tests/js` — добавить кейс рендера блока уточнения и info-чипа; ручной QA: вопрос в карточке, «Не знаю», повторный тап, оффлайн-ответ, «Уточняем…», «Повторить», чип неполного дня и три кнопки, карточка привычек.

**Команды перед сдачей:**
```bash
python3 -m ruff check mylofi/app/...
python3 -m py_compile mylofi/app/...
python3 -m pytest mylofi/tests/ -v
node -c mylofi/static/js/mealCard.js
node -c mylofi/static/js/nutrition/meals.js
```

---

## 12. Что подтвердить перед стартом (решения по умолчанию уже выбраны)

| Вопрос | Решение по умолчанию | Альтернатива |
|---|---|---|
| Списывать ли квоту за уточнение | Нет, только общий rate-limit | Списывать как отдельную генерацию (не рекомендуется) |
| Где показывать вопрос | В карточке блюда, без авто-модалки | Модалка сразу после анализа (навязчиво) |
| Сколько вопросов на блюдо | 1 | до 2 (усложняет и повышает фрикцию) |
| Хранить вопрос после ответа | В `clarification_json` (история в JSON) | Отдельная таблица истории уточнений |
| Учить привычки из ручных правок | Типичные значения — да; семантические атрибуты — только из уточнений | Парсить `notes`/правки в атрибуты (ненадёжно) |
| Неполные дни в средних | Исключать подозрительные и `partial_confirmed`; `complete_confirmed` — включать | Показывать всё как есть с пометкой |
| Где живут корректирующие инсайты | Отдельная карточка «Привычки» на экране питания | Встраивать в дневное саммари (дублирование) |
| Порог полураспада привычки | 45 дней | 30 / 60 дней (калибровать по метрикам) |
| Топ привычек в промпте | 10 | 15 (больше токенов и шума) |

---

## 13. Статус реализации (2026-12-26)

Все фазы 0–5 реализованы и покрыты тестами.

**Что добавлено в коде**

- Миграции `051_meal_identity_and_clarification` (`meal_type`, `dish_key`, `dish_attributes_json`, `clarification_json` в `meals`) и `052_food_habits_and_insights` (`user_food_habits`, `nutrition_day_marks`, `nutrition_habit_insights`, `habit_events`).
- Сервисы: `food_clarification.py`, `food_habits.py`, `day_completeness.py`, `food_insights.py`, `habit_events.py`.
- Промпты: `dish-2026-12-26.1` (идентичность + attributes + clarification), `dish-refine-2026-12-26.1`, `daily-2026-12-26.1` (блок полноты дня), `habit-insight-2026-12-27.4`.
- API: `POST /nutrition/meals/{id}/clarification`, `POST /nutrition/days/{day}/completeness`, `GET/DELETE /nutrition/habits`, `POST /nutrition/insights/{id}/reaction`, `PATCH /admin/features/{key}`; `day_completeness` в `GET /nutrition/logs` (одиночный день), `clarification` в `MealResponse`.
- Фоновая джоба `habit_insights_refresh` (текст инсайта через `run_text_cascade` с fallback-шаблоном), `habit_compaction` (плюс периодическая чистка в `app/main.py`).
- UI: вопрос в карточке блюда (варианты + «Не знаю», «Уточняем…», «Повторить» при сбое), info-чип неполного дня с кнопками «Добавить еду / Всё так и было / Не всё записал», карточка «Привычки» с активным инсайтом и реакциями (Полезно / Не полезно), чипсы выученных привычек и «Очистить»; переключатели флагов в админке; SW-кэш обновлён (`v236`).
- Админ-метрики: секция `nutrition_habits` в `collect_ai_metrics` (`asked_rate`, `answer_rate`, `assumption_miss_rate`, `median_abs_delta_kcal`, `refine_success_rate`, `habit_coverage`, `partial_suspected_rate`, `insight_action_rate` и др.).

**Проверка**

- `python -m pytest mylofi/tests/ -q` — 767+ passed (включая `test_food_habits.py`, `test_food_clarification.py`, `test_day_completeness.py`, `test_food_insights.py`, `test_food_habit_flow.py`, `test_food_habit_api.py`).
- `node --test tests/js/*.test.mjs` — все JS-тесты зелёные (включая `meal-clarification.test.mjs`).
- Живая проверка на `localhost:8000` с тестовыми пользователями:
  - 14 дней эмуляции питания: «торт в один день» → `suspected_partial` с мягким текстом; исключение из средних и возврат после `complete_confirmed`/`partial_confirmed`; LLM-инсайт по повторяющемуся блюду (числа и контраст дней из evidence, профиль блюда, альтернатива придумана моделью); дневное саммари неполного дня с оговоркой и score 3.5.
  - Живые фото: «Творог с вареньем» → вопрос о жирности → ответ «0–2%» → refine пересчитал 240→190 ккал, 8→1.5 г жира, подтверждённый атрибут `fat_pct=1` ушёл в привычку; «Куриные наггетсы» → вопрос о способе приготовления; при сбое/таймауте refine блюдо осталось `COMPLETED` с прежними цифрами (`refine_failed`), подтверждённый атрибут всё равно сохранён.
  - Позитивный сценарий: LLM-похвала за цельную еду и регулярность без запрещённых формулировок; добавлена защита от обрезанного ответа модели (текст без завершающей пунктуации отбрасывается и уходит в fallback/следующую модель).
  - Демо-пользователи для ручной проверки в dev-БД (флаги `food_*` включены, переключаются в админке → «Фичи»): `demo.habits@mylofi.app` (сценарий с колбасой/майонезом, неполный день 22.12, активный корректирующий инсайт) и `demo.healthy@mylofi.app` (позитивный инсайт); пароль `Demo12345!`.
- Доработка 2026-12-26 (по фидбеку): карточка «Привычки» перенесена из нижнего блока в карусель отдельным слайдом `.nut-habits-slot` сразу после колонки «Добавить приём пищи + Итог дня» (с обновлением точек навигации и очисткой слушателей); пустой слайд не показывается, в недельном/месячном периоде скрыт.
- Доработка 2026-12-26 (по фидбеку): хардкод-fallback для творога удалён из кода — вопросы задаёт только модель по общим правилам. Промпт `dish-2026-12-26.3/.4` переписан в общую процедуру: три условия (свойство скрыто от фото, пользователь знает ответ, разница заметна ≥ ~40–50 ккал или ≥ 3–4 г БЖУ либо меняет вердикт), каталог типов уточнений с примерами, правило «сомнение — причина спросить» и примеры «когда не спрашивать». Гейт в коде откалиброван (40 ккал / 3 г жира / 6 г углеводов / 6 г белка): живой ответ по котлете по-киевски (вопрос «масло или сыр», разброс 50 ккал / 4 г жира) раньше отбрасывался порогом 80/6 как `low_impact`. Проверено на живых фото: котлета по-киевски → вопрос про начинку → ответ «Сыр» → refine; творог → вопрос про жирность (модель сама, без хардкода).
- Доработка 2026-12-26 (по фидбеку): уточнения переписаны вокруг «скрытых нутриентов» (скрытые жиры/сахара/углеводы/объём; соль не спрашиваем) без списков блюд и без хардкода в коде; гейт откалиброван (40 ккал / 3 г жира / 6 г углеводов / 6 г белка). Проверено на живых фото: котлета по-киевски → вопрос про начинку, творог → вопрос про жирность, куриная грудка с булгуром → без вопроса, английский завтрак с сосисками → вопрос про тип сосисок (свиные/классические vs куриные/индюшиные).
- Доработка 2026-12-26 (по фидбеку): карточка блюда осталась компактной и согласованной с дневным дашбордом: в плитке «Пищевая ценность» одна строка «в блюде / дневная норма»; статус — по вкладу блюда (натрий ≥25% нормы = «много», сахар ≥35% = «много», >100% = «перебор»; «немного» нейтральным тоном без зелёного); блок «Твой день» перечисляет все превышенные нутриенты без цифр («жиры · натрий · калории»), а дневное саммари по-прежнему показывает цифры худшего перебора. Лишняя вторая строка «за день …» и подробный числовой список убраны.
- Доработка 2026-12-26 (по фидбеку): копирайт карточки привычек смягчён — «Твои частые продукты» вместо «Что я помню о твоих привычках», текст очистки без «система забудет».
- Доработка 2026-12-26 (по фидбеку): уточняющий вопрос вынесен в отдельный короткий текстовый проход (`build_clarification_prompt`, `dish-clarify-2026-12-26.2`) после основного анализа блюда; в него НЕ передаются `dish_attributes` и описание первого прохода (они выдавали догадки модели за факты и глушили вопрос). Основной промпт блюда очищен от блока уточнений (`dish-2026-12-26.6`). Живая проверка: котлета по-киевски → вопрос про способ готовки/масло (impact 90 ккал/9 г), творог → про жирность, английский завтрак → про сосиски/масло, куриная грудка с булгуром → без вопроса.
- Доработка 2026-12-26: оценка качества блюда ограничена сервером сверху 5.5 для блюд с `cooking=deep_fried` или `processed=true` (лейбл «Спорный выбор» вместо «Нормальный выбор» при высоком белке); рубрика в промпте ужесточена соответственно.
- Доработка 2026-12-27 (по фидбеку): совет в карточке привычек перестроен по схеме «факт → смысл для цели → одно действие». Детектор больше не строит корректирующий паттерн по одному вечеру: все корректирующие паттерны требуют повтора в ≥ 3 разных днях (`CORRECTIVE_MIN_DAYS`), а `low_protein_dinner` считает суммарный белок всего ужина за день (4 куска пиццы в один вечер — один ужин, а не 4). В evidence и fallback-шаблонах исправлены склонения числительных; промпт `habit-insight-2026-12-27.1` запрещает «случайность», эпитеты и сленг в адрес еды, длина ограничена 1–2 предложениями (≤ 40 слов) и одним вопросом-заменой (≤ 25 слов); «случайность» добавлена в `FORBIDDEN_PHRASES`.
- Доработка 2026-12-27 (по фидбеку): совет больше не звучит как действие, которое приложение выполнит за пользователя — `swap_text` стал мягким необязательным советом («Можно попробовать...», «Как вариант — ...»), «заменим»/«попробуем заменить» запрещены в промпте и `FORBIDDEN_PHRASES`; кнопки реакции заменены на «Полезно / Не полезно» (внутренние статусы `acted`/`dismissed` сохранены); в `breakfast_processed_meat` и `fat_overage_source` добавлен деликатный намёк про майонез и конкретная похожая альтернатива (цельнозерновой хлеб, индейка, йогуртовый соус/горчица; для фритюра — аэрогриль/духовка); `whole_foods_week` теперь оценивает долю цельных продуктов (≥ 50% приёмов) и попадание в КБЖУ в полных днях; промпт `habit-insight-2026-12-27.2`, fallback-шаблоны и снапшоты обновлены, SW-кэш `v248`.
- Доработка 2026-12-27 (по фидбеку): убран хардкод продуктов, нутриентов и замен (майонез, колбаса, индейка, цельнозерновой хлеб и т.п.) из детектора, evidence, промпта и fallback-шаблонов. `breakfast_processed_meat` и `fat_overage_source` заменены одним data-driven паттерном `dish_overage_source`: любое повторяющееся блюдо (по `dish_key`) в ≥ 3 полных днях, где в дни с ним жиры или калории выше цели в ≥ 50% дней и заметно чаще, чем в дни без него (без него — ≤ 25%), вклада блюда хватает для выхода за норму минимум в половине таких дней, и на него приходится ≥ 20% жира/калорий этих дней; есть ≥ 2 полных дня без блюда для сравнения. В evidence передаётся контраст `with_*`/`without_*`/`cover_days`/`share_pct` и профиль блюда (КБЖУ порции, доля жира в калориях, атрибуты, теги, приём пищи); предвычисленный `swap` и `_fat_source_swap` удалены. Промпт `habit-insight-2026-12-27.4` просит модель саму определить по данным блюда, чем оно мешает цели, показать разницу дней с ним и без него и придумать близкую реалистичную альтернативу; fallback-советы общие и нейтральные. Снапшоты и тесты обновлены.
- Доработка 2026-12-27 (живая проверка на массонаборе): добавлен корректирующий паттерн `under_target_carbs` для цели `gain`: если в ≥ 5 из последних 7 полных дней калории и углеводы одновременно ниже целей, система показывает недобор с цифрами (средние и разница до цели) и мягким советом добрать углеводы/калории; промпт `habit-insight-2026-12-27.4` учит модель рассуждать и по дневному рациону без профиля одного блюда; fallback-шаблон и тесты добавлены.
- Доработка 2026-12-27 (по фидбеку): карточка «Привычки» стала плоской — убраны вложенная рамка совета и лишние подписи «Наблюдение» / «Твоя привычка» / «Последний совет»; текст совета, мягкий совет и кнопки «Полезно / Не полезно» лежат прямо в карточке, заглушка без совета без пунктирной рамки, отметка реакции без плашки. SW-кэш `v249`.
- Доработка 2026-12-27 (по фидбеку): заглушка карточки «Привычки» получила аккуратный пустой стейт — иконка-звёздочка, заголовок «Пока без совета» / «Подбираем совет» и поясняющий текст; при подборе совета иконка мягко пульсирует, лишняя строка «Подбираем следующий совет…» убрана. Кнопка «Очистить» удалена из карточки (очистка профиля привычек остаётся доступной через API); SW-кэш `v250`.
- Доработка 2026-12-27 (по фидбеку): заглушка «Привычки» стала понятнее — текст подсказывает записывать завтрак, обед и ужин, добавлена кнопка «Записать приём пищи» (открывает шит добавления блюда), а примечание о неполных днях прямо говорит, что они не участвуют в подборе совета. В состоянии «Подбираем совет» кнопка не показывается; SW-кэш `v251`.
- Доработка 2026-12-27 (по фидбеку): из заглушки «Привычки» убрана дублирующая кнопка «Записать приём пищи» (рядом уже есть основная кнопка «Добавить приём пищи»); текст заглушки сокращён до «Записывай приёмы пищи, чтобы получить персональный совет». SW-кэш `v252`.
- Доработка 2026-12-27 (по фидбеку): шит «Новый приём пищи» адаптирован под маленькие экраны и мобильную клавиатуру — поле даты получило обёртку с иконкой календаря и больше не выходит за экран (явный `box-sizing`, `max-width: 100%`, `appearance: none`, выравнивание по левому краю), поля/кнопки не шире контейнера, подписи «Камера/Галерея» и чипы приёмов пищи масштабируются под 320px; шрифт полей 16px (iOS не зумит при фокусе), а `visualViewport` синхронизирует высоту и смещение шита, чтобы клавиатура не перекрывала и не сдвигала поле комментария. Визуал шита переведён на свободный стиль без рамок: поля, плитки «Камера/Галерея» и чипы приёмов пищи — мягкие заливки с крупными радиусами, без обводок, фокус — мягкое кольцо. SW-кэш `v254`.
