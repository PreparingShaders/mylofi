# План: гейтинг ИИ-Синергии в MyLofi

> **Дата:** 2026-12-14  
> **Статус:** адаптирован под `C:\PyProj\mylofi`  
> **Основа:** черновик `PLAN.md` из рабочей папки  
> **Область:** `app/services/ai_synergy_service.py`, `app/api/v1/routes/ai.py`, `static/js/nutrition/synergy.js`, `static/js/components/synergy.js`, модели, миграции, тесты.

---

## 0. Краткий вывод по проекту

### 0.1. Что уже есть

| Слой | Факт |
|---|---|
| Backend | FastAPI, async SQLAlchemy 2, Alembic, PostgreSQL |
| Модели | `User`, `Meal`, `WorkoutSession`, `WorkoutSessionExercise`, `WorkoutSet`, `ExerciseCatalog`, `PeriodSummary`, `DailySummary` |
| Питание | Только фото-приёмы: `POST /nutrition/photos`, AI заполняет `calories`, БЖУ, клетчатку, сахар, натрий, `quality_score` |
| Тренировки | `WorkoutSession` + упражнения + подходы, `duration_seconds`, `is_completed`, RPE, тоннаж |
| Синергия | `POST/GET /ai/synergy`, `run_ai_synergy`, `_aggregate_period_data`, LLM-промпт, кэш в `period_summaries` на 7 дней |
| PRO-гейт | `can_use_combined_ai(user)` — Синергия только для PRO |
| Frontend | `Nutrition` singleton, `Components.aiSynergyWidget`, `Components.aiSynergyModal`, `aiSynergyFilters`, экшены в `app/actions.js` |
| Тесты | `tests/test_ai_synergy_rules.py` (59 passed), API snapshot, E2E Playwright |

### 0.2. Чего нет и что это меняет

| Чего нет | Последствие для плана |
|---|---|
| Истории веса | Есть только `users.weight_kg`. Нужна таблица `body_measurements`. |
| Плановых тренировок | Нельзя считать «записано / запланировано». Гейт строится на абсолютном минимуме 3/6/12 сессий. |
| Wearable, шагов, пульса, HRV | Нельзя автоматически утверждать «тренировался, но не записал». Только `last_seen_at` + вопрос в один тап. |
| Слотов приёмов пищи | Нет breakfast/lunch/dinner. Валидный день = 3+ завершённых приёма, без проверки слотов. |
| Граммовки блюд | Нет `meal_items`. Валидный приём = завершённый AI-анализ с калориями. |
| Истории сна | Сон приходит только параметром `avg_sleep_hours` в запросе. Не гейтим, не храним в MVP. |
| Отдельной таблицы readiness | Готовность считаем на чтение, снимок кладём в payload отчёта. |

### 0.3. Найденные баги, которые план обязан исправить

1. **`tz_offset_minutes` принимается, но не используется** в `_aggregate_period_data`. Период и дни считаются по UTC, а не по локальным дням пользователя.
2. **Тоннаж включает незавершённые подходы**: в запросе подходов нет фильтра `WorkoutSet.is_completed`.
3. **`tonnage_trend_pct = 0.0` при одной половине без данных**. На скрине «1 тренировка → +0.0%» — это ложная динамика. Нужно `None` и «—».
4. **7 и 14 дней неразличимы**: `_resolve_period_type` отдаёт `week` для обоих, а `_get_latest_synergy` берёт самый новый `week`-отчёт. Нужен `period_days`.
5. **`days_analyzed` считается как `(end - start).days`**, то есть без последнего дня. Нужно inclusive.
6. **Средние калории делятся на дни с едой**, а не на весь период. Это скрывает пропуски. Нужны два показателя: `avg_logged_kcal` и `avg_period_kcal`.
7. **Скор-потолок использует `total_workouts`**, а не валидные тренировки. Одна «пустая» сессия может как помочь, так и испортить вывод.
8. **Нет проверки полноты записи**: отчёт может быть категоричным при 1 приёме пищи.

---

## 1. Решения для этого проекта

1. **PRO-гейт остаётся первым.** Free видит текущий premium-блок. Readiness считается только для PRO.
2. **Два основных уровня:** `locked` (не хватает данных) и `ready` (100% + все блоки). Промежуточный `preview` убираем: в `locked` плитка уже показывает прогресс и подсказку, что добавить, но полного ИИ-отчёта нет.
3. **Кнопка всегда кликабельна.** При нехватке данных она открывает чек-лист, а не остаётся серой.
4. **Валидный день питания = 3+ завершённых приёма.** `MIN_MEALS_PER_DAY = 3`. Для 7-дневного чекпоинта нужны **все 7 дней** с 3+ приёмами.
5. **Вес — журнал, а не два поля.** Старт берём из последнего замера до периода, финиш — из последнего в периоде. Плитка веса появляется между кнопкой «Добавить приём пищи» и итогами дня, только когда пришло время.
6. **Здоровье не гейтим.** BMR/TDEE считаем формулой, сон — опциональный параметр отчёта.
7. **Пустой месяц не обвиняет.** Без wearable мы можем только показать «нет данных» и задать вопрос в один тап.
8. **Полный отчёт — только при `ready`.** В `locked` показываем прогресс и одну подсказку, без LLM.
9. **В баре нет эмодзи.** Только текст, прогресс-бары и существующие SVG-иконки.
10. **Периоды: 7 / 14 / 30 / custom.** По умолчанию 7 дней.

---

## 2. Целевой поток

```
Пользователь открывает Питание
        |
        v
GET /ai/synergy/readiness?period_days=7&tz_offset=...
        |
        +--> locked  -> плитка: прогресс + подсказка + "Дозаполнить"
        |
        +--> ready   -> плитка: "Запустить анализ" / "Посмотреть отчёт"
                              |
                              v
                    POST /ai/synergy
                              |
                              v
                    LLM + сохранение в period_summaries
                              |
                              v
                    GET /ai/synergy?period_days=7
```

---

## 3. Данные

### 3.1. Новая таблица `body_measurements`

```sql
body_measurements (
    id              serial primary key,
    user_id         integer not null references users(id) on delete cascade,
    measured_on     date not null,              -- локальный день пользователя
    measured_at     timestamptz not null,       -- UTC-инстант
    weight_kg       double precision null,      -- точный вес, если известен
    direction       varchar(10) null,           -- down | same | up, если точный неизвестен
    is_approximate  boolean not null default false,
    source          varchar(20) not null default 'manual', -- manual | profile | legacy | direction
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (user_id, measured_on),
    check (weight_kg is not null or direction is not null)
);
create index ix_body_measurements_user_date on body_measurements(user_id, measured_on);
```

Правила:

- один замер на локальный день; повторный `POST` обновляет существующий;
- `weight_kg` в диапазоне `30–300`, если он есть;
- `direction` — быстрый ответ «ниже / так же / выше», если точный вес неизвестен;
- `is_approximate=true` для direction-only точки;
- `source='legacy'` — данные, засеянные из `users.weight_kg`; дата приблизительная (дата регистрации), confidence ниже;
- `source='profile'` — пользователь сохранил антропометрию;
- `source='manual'` — быстрое взвешивание из Синергии;
- `source='direction'` — пользователь отметил только направление.

### 3.2. Новая таблица `synergy_events`

```sql
synergy_events (
    id          serial primary key,
    user_id     integer not null references users(id) on delete cascade,
    kind        varchar(30) not null,  -- pause | sick | injury | unlogged_workouts | unlogged_meals | weight_snooze
    start_date  date not null,
    end_date    date null,
    value_int   integer null,          -- сколько тренировок/приёмов не записано
    note        text null,
    created_at  timestamptz not null default now()
);
create index ix_synergy_events_user_range on synergy_events(user_id, start_date, end_date);
```

Назначение:

- `pause`/`sick`/`injury` — исключают дни из периода;
- `unlogged_workouts`/`unlogged_meals` — ответ пользователя на вопрос «было, но не записал». Влияет на формулировки и confidence, но **не заменяет** валидные записи для полного отчёта;
- `weight_snooze` — «Позже» (до завтра) или «Мне лень» (на 3 дня); хранится на сервере, чтобы не терялось между устройствами.

### 3.3. Изменения `period_summaries`

Добавить nullable-колонки:

```sql
alter table period_summaries add column period_days integer null;
alter table period_summaries add column readiness integer null;
alter table period_summaries add column confidence double precision null;
```

Зачем:

- `period_days` — различать 7/14/30 с одинаковым `period_type='week'`;
- `readiness`/`confidence` — сохранить снимок на момент отчёта, чтобы старый отчёт не выглядел «свежим» после изменения данных.

### 3.4. Чего не добавляем в MVP

- `health_snapshots` — нет источника данных, кроме ручного ввода;
- `workout_plans` — нет планировщика;
- `meal_items` — нет граммовки;
- wearable-интеграции.

---

## 4. Миграция `034_body_measurements_and_synergy_events`

Файл: `alembic/versions/034_body_measurements_and_synergy_events.py`  
`down_revision = "033_daily_summary_details"`.

Порядок:

1. Создать `body_measurements` и `synergy_events` с индексами.
2. Добавить `period_days`, `readiness`, `confidence` в `period_summaries`, если их нет.
3. Засеять вес из `users.weight_kg`:
   - dialect-agnostic через `select` + `insert` (не `::date`, чтобы не сломать SQLite);
   - `measured_on = date(created_at)` — точная дата замера неизвестна, поэтому это только приблизительный anchor;
   - `measured_at = created_at`;
   - `source='legacy'`, `direction=null`, `is_approximate=false`;
   - `ON CONFLICT`/проверка существования;
   - readiness использует legacy-точку только как anchor и помечает confidence ниже.
4. Downgrade: удалить колонки и таблицы.

Проверка:

```bash
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m alembic downgrade -1
.venv\Scripts\python.exe -m alembic upgrade head
```

---

## 5. Валидность записей

### 5.1. Приём пищи

В проекте нет `meal_items` и граммов. Приём создаётся только через фото.

Валидный приём:

```python
meal.status == MealStatus.COMPLETED
and (meal.calories or 0) > 0
and meal.calories < 5000
and meal.photo_path is not None
```

Что не считаем:

- `PENDING`, `PROCESSING`, `FAILED`;
- `calories <= 0`;
- удалённые записи (сейчас удаление физическое, но фильтр `deleted_at` добавить на будущее не нужно).

Дополнительно:

- `quality_score` есть — используем в отчёте;
- `fiber_g`, `sugar_g`, `sodium_mg` есть — добавляем в агрегат;
- блюдо без фото в текущей схеме невозможно; если появится ручной ввод, правило расширим.

### 5.2. Валидный день питания

```python
valid_nutrition_day = count(valid_meals_on_local_day) >= MIN_MEALS_PER_DAY
```

`MIN_MEALS_PER_DAY = 3` (конфиг в `app/services/synergy_readiness.py`).

- 2 приёма — день не валиден;
- 3 приёма — валиден;
- 4+ приёмов — тоже валиден;
- для 7-дневного чекпоинта нужны все 7 валидных дней подряд.

### 5.3. Валидная тренировка

Сессия валидна, если:

```python
session.status == WorkoutSessionStatus.COMPLETED
and session.duration_seconds >= MIN_WORKOUT_DURATION_SECONDS  # 900
and session.started_at is not None
```

Для силовой:

```python
exercise_count >= 3
and completed_sets >= 6
and at least_one_completed_set_with_reps
```

Для кардио (все упражнения `duration_only` / `duration_distance`):

```python
exercise_count >= 1
and duration_seconds >= 600
and (distance_m or duration_seconds)
```

Дополнительно:

- не более 2 валидных сессий в один локальный день;
- дубль: одинаковая `template_id`/`name` и старт в пределах 5 минут — считать одной;
- `is_completed=True` обязателен для подходов;
- растяжка/мобилити сама по себе не считается тренировкой;
- сессия с 1–2 упражнениями и 1 минутой отсекается.

### 5.4. Валидное взвешивание

- `30 <= weight_kg <= 300`;
- `measured_on` не в будущем;
- один замер на день;
- при повторном замере в тот же день — обновляем, а не добавляем;
- если разница с предыдущим за день > 1 кг — флаг `weight_jump`.

### 5.5. Период и таймзона

Использовать существующие функции из `app/services/nutrition.py`:

- `normalize_tz_offset`;
- `day_bounds_utc`;
- `local_day_of`.

Правила:

```
period_end = локальная сегодняшняя дата (или end_date)
period_start = period_end - period_days + 1
start_dt, end_dt = day_bounds_utc(period_start, period_end, tz_offset)
```

- `days` — inclusive: `(end_date - start_date).days + 1`;
- группировка еды и тренировок — по `local_day_of`;
- `7` и `14` — разные окна, не один `week`-бакет.

---

## 6. Готовность

### 6.1. Требования

| Блок | 7 дней | 14 дней | 30 дней | Что считается |
|---|---:|---:|---:|---|
| Питание, валидные дни | 7 | 12 | 26 | День с 3+ приёмами |
| Тренировки, валидные сессии | 3 | 6 | 12 | Разные дни, см. 5.3 |
| Вес, точки | 3 | 5 | 8 | Включая якорь до периода |

Питание: для 7-дневного чекпоинта — **все 7 дней** с 3+ приёмами. Для 14/30 — 85% дней (12 из 14 и 26 из 30), чтобы отпуск/болезнь не блокировали отчёт навсегда. Если нужна строгая ежедневность и там, ставим 14/14 и 30/30.

Вес: `3/5/8` — это **общее** число точек, включая последний замер до периода (якорь). Если якоря нет, столько же точек нужно внутри периода.

### 6.2. Распределение

**Питание**

- для 7 дней — без пропусков: 7 из 7;
- для 14/30 — не более 2 пропущенных дней подряд;
- дни распределены, а не «28 приёмов за два дня».

**Тренировки**

- минимум 2 тренировки в любом скользящем окне 7 дней;
- максимальный разрыв — 7 дней;
- не более 2 в один день.

**Вес**

- минимум одна точка в первой 40% периода и одна в последней 40%;
- между точками не менее 2 дней;
- якорь может быть до `period_start`, но не старше 10 дней.

Если распределение не выполнено, блок не закрыт, даже если сумма набрана. Готовность может показать 99%, но статус останется `locked`.

### 6.3. Формула

```python
N = min(1, valid_nutrition_days / required_nutrition_days)
T = min(1, valid_workouts / required_workouts)
W = min(1, weight_points / required_weight_points)

readiness = round(100 * (0.40*N + 0.35*T + 0.25*W))
```

Правила статуса:

```python
if paused covers most of period or effective_days < 3:
    status = "paused"
elif readiness >= 100 and all_minimums and distribution_ok:
    status = "ready"
elif no_data and not app_active:
    status = "insufficient_activity"
else:
    status = "locked"
```

### 6.4. Статусы и UI

| Статус | Плитка | CTA |
|---|---|---|
| `locked` | Прогресс + одна подсказка, что добавить | «Дозаполнить» |
| `ready` | «Данных достаточно» | «Запустить анализ» / «Посмотреть отчёт» |
| `stale` | «Отчёт за прошлый период» | «Обновить отчёт» |
| `paused` | «Пауза до …» | «Вернуться» |
| `insufficient_activity` | «Нет данных за период» | «Начать вести дневник» |

### 6.5. Пустой месяц

Доступные сигналы в этом проекте:

- `users.last_seen_at` — был ли пользователь в приложении;
- `meals`, `workout_sessions`, `body_measurements` — есть ли записи;
- `daily_summaries`, `period_summaries` — генерировались ли ИИ-тексты;
- `synergy_events` — ответы пользователя и паузы.

Нет wearable, шагов, пульса, HRV. Поэтому **нельзя** автоматически заявлять «тренировался, но не записал».

Матрица:

| Активность в приложении | Записи | Вердикт |
|---|---|---|
| `last_seen_at` в периоде | нет тренировок | «Возможно, не записывал» + вопрос в один тап |
| `last_seen_at` в периоде | нет еды | «Возможно, не вносил» + вопрос |
| `last_seen_at` вне периода, записей нет | нет | «Нет данных / пауза», не анализируем |
| записи есть частично | есть | анализ с coverage и confidence |
| есть вес, нет еды | есть вес | только динамика веса, без выводов о рационе |

Один тап:

- «Тренировался, но не записывал» → `synergy_events(kind='unlogged_workouts')`;
- «Ел, но не вносил» → `synergy_events(kind='unlogged_meals')`;
- «Пауза/болезнь» → `synergy_events(kind='pause'|'sick'|'injury')`.

Ответ пользователя:

- не увеличивает `valid_workouts`;
- не разблокирует полный отчёт;
- меняет формулировку: «По твоим записям тренировок нет; ты отметил, что они были — объём оценить не можем»;
- снижает риск ложного вывода «ты не тренируешься».

### 6.6. Подсказка в `locked`

Это не отчёт и не LLM — одна строка, которая объясняет, чего не хватает:

```
Питание: 6 из 7 дней. Тренировки: 2 из 3. Вес: 2 из 3.
Нужен ещё 1 день с 3+ приёмами.
```

Если данных нет:

```
За период нет записей. Начни с одного приёма пищи и одного взвешивания.
```

Важно: подсказка не заменяет полный отчёт и не показывается как «предварительный анализ».

---

## 7. Журнал веса

### 7.1. Почему так

Текущий `users.weight_kg` — одно число без истории. Нельзя построить тренд и отличить «похудел» от «записал один раз».

### 7.2. Алгоритм

```
anchor = последний body_measurement до period_start, не старше 10 дней
points = замеры внутри [period_start, period_end]
series = anchor + points

если len(series) < 2: тренда нет
если len(series) >= 3 и span >= 4 дней:
    линейная регрессия -> кг/нед
иначе:
    (последняя точка - первая) / дни * 7
```

Если `anchor.source='legacy'`, используем его только при отсутствии более свежей точки и помечаем `weight_confidence` ниже. Это лучше, чем считать, что старта нет вообще.

Если среди точек есть `direction` без `weight_kg`:

- точную регрессию строим только по точкам с весом;
- если точных точек меньше 2, отдаём `qualitative_trend` (`down`/`same`/`up`);
- `direction`-точки не участвуют в adaptive TDEE;
- для readiness они считаются, но `weight_confidence` ниже.

Стартовая/финишная точки для отчёта:

- `weight_start` = среднее точек первой 40% периода (или anchor);
- `weight_end` = среднее точек последней 40%;
- не сравнивать две случайные точки.

Adaptive TDEE:

```
delta_kg = weight_end - weight_start
days = (last_date - first_date).days
tdee = avg_logged_kcal - delta_kg * 7700 / days
```

Только если:

- coverage >= 70%;
- span >= 7 дней;
- есть хотя бы 2 точки.

Флаг `weight_intake_mismatch`:

- если `abs(expected_change - actual_change) > 0.7 кг` за 14+ дней;
- для 7 дней не ставим — вода и соль дают шум.

### 7.3. API

Точный вес:

```http
POST /api/v1/users/me/weight
{
  "weight_kg": 82.4,
  "measured_on": "2026-12-14",
  "tz_offset": -180
}
```

Только направление, если точный вес неизвестен:

```http
POST /api/v1/users/me/weight
{
  "direction": "down",
  "measured_on": "2026-12-14",
  "tz_offset": -180
}
```

```http
GET /api/v1/users/me/weight?start_date=2026-12-08&end_date=2026-12-14&tz_offset=-180
```

Ответ:

```json
{
  "points": [
    {"id": 1, "measured_on": "2026-12-08", "weight_kg": 82.6, "direction": null, "is_approximate": false, "source": "manual"},
    {"id": 2, "measured_on": "2026-12-11", "weight_kg": null, "direction": "down", "is_approximate": true, "source": "direction"}
  ],
  "start_weight_kg": 82.6,
  "end_weight_kg": null,
  "trend_kg_week": null,
  "qualitative_trend": "down",
  "adaptive_tdee": null,
  "coverage": 0.71,
  "confidence": 0.64
}
```

Валидация:

- должен быть либо `weight_kg`, либо `direction`, но не оба одновременно;
- `direction` ∈ `down | same | up`;
- `weight_kg` 30–300;
- один замер на `measured_on`.

`direction`-точки:

- считаются как взвешивание для readiness;
- дают качественный тренд;
- не используются для adaptive TDEE и точной скорости кг/нед;
- снижают `weight_confidence`.

`POST /users/me/anthropometrics`:

- при `weight_kg` также делает upsert в `body_measurements`;
- `measured_on` берёт из нового optional-поля `measured_on` (frontend передаёт локальную дату), иначе UTC-дата;
- `source='profile'`.

### 7.4. UI

**Где живёт плитка веса**

В `static/js/nutrition/render.js` в `actionStackSlot` сейчас:

```js
addMealActionCard()
dailySummaryHtml
```

Нужно:

```js
addMealActionCard()
weightTile()          // новая плитка, если пришло время
dailySummaryHtml
```

То есть **между кнопкой «Добавить приём пищи» и «Итогами дня»**.

**Когда плитка появляется**

Плитка не висит постоянно. Она появляется, когда пришло время:

| Ситуация | Показывать? |
|---|---|
| Веса нет вообще | Да, сразу: «Укажи стартовый вес» |
| Последний вес <= 3 дней назад | Нет |
| Последний вес > 3 дней назад (7-дневный период) | Да |
| Последний вес > 5 дней назад (14-дневный период) | Да |
| Последний вес > 7 дней назад (30-дневный период) | Да |
| Вес — единственное, чего не хватает до `ready` | Да, даже если 3 дня ещё не прошли |
| Пользователь нажал «Позже» | Скрыть до завтра |
| Пользователь нажал «Мне лень» | Скрыть на 3 дня |

Базовое условие — **3 дня** для 7-дневного периода. Для 14/30 интервал больше, чтобы не приставать: 5 и 7 дней. Это конфиг, а не хардкод.

**Как выглядит плитка**

```
┌──────────────────────────────────────────┐
│ Вес сегодня                              │
│                                          │
│        82.4 кг    [ − ]   [ + ]          │
│                                          │
│ Стрелка:  [ Ниже ]  [ Так же ]  [ Выше ] │
│                                          │
│ [ Мне лень ]                    [ Готово ]│
│                                 Позже    │
└──────────────────────────────────────────┘
```

Поведение:

- предыдущий вес подставляется автоматически;
- `−` / `+` меняют вес на 0,1 кг (долгое нажатие — 0,5 кг);
- чипы «Ниже / Так же / Выше» — быстрый способ отметить направление, если точный вес не знаешь;
- «Готово» сохраняет точку;
- «Позже» скрывает плитку до завтра (`synergy_events.kind='weight_snooze'`);
- «Мне лень» скрывает на 3 дня (тот же тип события);
- если пользователь выбрал только направление, сохраняем `direction` и `is_approximate=true`, без выдуманного точного веса;
- если пользователь поправил число, сохраняем точный `weight_kg`;
- сохранение антропометрии в профиле тоже создаёт точку и сбрасывает 3-дневный таймер;
- плитка не блокирует добавление фото и не открывает модалку.

**Почему 3 дня для 7-дневного периода**

Если спрашивать раз в 5–7 дней, за 7 дней будет 1–2 точки, и вес-блок не закроется. 3 дня дают старт, середину и финиш. Для 14/30 можно реже — там хватает 5/7 дней.

**Дополнительный триггер**

Если readiness показывает, что до `ready` не хватает только веса, плитка появляется вне очереди с текстом: «Для отчёта не хватает только веса». Это лучше, чем держать пользователя в `locked` до следующего 3-дневного окна.

**Снуз**

`POST /api/v1/ai/synergy/checkin`:

```json
{"kind": "weight_snooze", "note": "later"}
```

- `later` — скрыть до завтра;
- `lazy` — скрыть на 3 дня.

Сервер хранит событие в `synergy_events`, поэтому «Мне лень» не сбрасывается при перезагрузке и синхронизируется между устройствами.

---

## 8. Backend: файлы и функции

### 8.1. Новые файлы

| Файл | Содержимое |
|---|---|
| `app/services/synergy_readiness.py` | константы, period window, validity, distribution, readiness, locked-hint, data quality |
| `app/services/body_metrics.py` | journal, series, trend, adaptive TDEE |
| `app/services/synergy_events.py` | pause/checkin events, effective days |
| `app/schemas/body_metrics.py` | Pydantic-схемы веса |
| `alembic/versions/034_body_measurements_and_synergy_events.py` | миграция |
| `tests/test_synergy_readiness.py` | unit-тесты правил |
| `tests/test_body_measurements.py` | unit/integration веса |
| `tests/e2e/test_synergy_gate.py` | E2E гейта (по возможности) |

### 8.2. Изменяемые файлы

| Файл | Изменение |
|---|---|
| `app/models/__init__.py` | `BodyMeasurement`, `SynergyEvent`, поля `PeriodSummary` |
| `app/schemas/ai_synergy.py` | readiness response, checkin, новые поля отчёта |
| `app/api/v1/routes/ai.py` | `GET /ai/synergy/readiness`, `POST /ai/synergy/checkin`, preflight в `POST /ai/synergy` |
| `app/api/v1/routes/users.py` | `POST/GET /users/me/weight`, запись веса в anthropometrics |
| `app/services/ai_synergy_service.py` | timezone, completed sets, `None`-тренд, valid workouts, вес, data quality, `period_days` |
| `app/prompts/nutrition.py` | правила для readiness/data quality/weight |
| `app/prompts/versions.py` | новая версия промпта |
| `static/js/nutrition.js` | состояние readiness |
| `static/js/nutrition/synergy.js` | загрузка readiness, period_days, weight/checkin actions |
| `static/js/components/synergy.js` | плитка с прогрессом, checklist sheet, weight sheet, 7 дней, вес в отчёте |
| `static/js/nutrition/render.js` | передача readiness в плитку |
| `static/js/app/actions.js` | новые экшены и preflight |
| `static/css/styles.css` | стили прогресс-баров и чек-листа |
| `static/sw.js` | bump cache version |
| `tests/api_surface.json` | regenerate snapshot |
| `tests/test_ai_synergy_rules.py` | обновить под новые правила |

### 8.3. Ключевые функции

```python
# app/services/synergy_readiness.py

@dataclass(frozen=True)
class PeriodWindow:
    start_date: date
    end_date: date
    days: int
    tz_offset_minutes: int

@dataclass
class ReadinessBlock:
    key: str
    label: str
    current: int
    required: int
    unit: str
    valid: bool
    reason: str

@dataclass
class ReadinessResult:
    status: str
    readiness: int
    confidence: int
    blocks: list[ReadinessBlock]
    checklist: list[dict]
    hint: str
    data_quality: dict
    weight_series: dict | None


async def compute_synergy_readiness(
    db: AsyncSession,
    user: User,
    period_days: int = 7,
    start_date: date | None = None,
    end_date: date | None = None,
    tz_offset_minutes: int = 0,
) -> ReadinessResult: ...
```

```python
# app/services/body_metrics.py

async def record_weight(
    db, user,
    weight_kg: float | None = None,
    direction: str | None = None,
    measured_on: date | None = None,
    source: str = "manual",
) -> BodyMeasurement
async def get_weight_points(db, user_id, start_date, end_date) -> list[BodyMeasurement]
async def resolve_weight_series(db, user_id, window) -> WeightSeries
def compute_weight_trend(points) -> float | None
def compute_qualitative_trend(points) -> str | None
def compute_adaptive_tdee(points, avg_kcal, coverage) -> float | None
```

```python
# app/services/ai_synergy_service.py

async def _aggregate_period_data(...):
    # 1. meals по local_day_of
    # 2. workouts + exercises + completed sets
    # 3. weight series
    # 4. nutrition/workout/weight coverage
    # 5. data_quality flags
```

### 8.4. API readiness

```http
GET /api/v1/ai/synergy/readiness?period_days=7&tz_offset=-180
```

```json
{
  "status": "locked",
  "readiness": 74,
  "period": {"days": 7, "start": "2026-12-08", "end": "2026-12-14"},
  "blocks": [
    {"key": "nutrition", "label": "Питание", "current": 6, "required": 7, "unit": "дней", "valid": false, "reason": "Нужен ещё 1 день с 3+ приёмами"},
    {"key": "training", "label": "Тренировки", "current": 2, "required": 3, "unit": "сессий", "valid": false, "reason": "Нужна ещё 1 валидная тренировка"},
    {"key": "weight", "label": "Вес", "current": 2, "required": 3, "unit": "взвешиваний", "valid": false, "reason": "Нужно ещё 1 взвешивание"}
  ],
  "checklist": [
    {"key": "nutrition", "label": "Добавить приём пищи", "action": "add_meal"},
    {"key": "training", "label": "Добавить тренировку", "action": "add_workout"},
    {"key": "weight", "label": "Добавить вес", "action": "add_weight"}
  ],
  "hint": "Питание: 6 из 7 дней. Тренировки: 2 из 3. Вес: 2 из 3.",
  "data_quality": {
    "app_active": true,
    "last_seen_at": "2026-12-14T09:12:00Z",
    "suggested_checkin": "unlogged_workouts"
  },
  "weight_series": {
    "points": 2,
    "start_kg": 82.6,
    "end_kg": 82.1,
    "trend_kg_week": null
  }
}
```

### 8.5. Preflight в `POST /ai/synergy`

```python
readiness = await compute_synergy_readiness(...)
if readiness.status != "ready":
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "synergy_not_ready",
            "status": readiness.status,
            "readiness": readiness.readiness,
            "blocks": [...],
            "checklist": [...],
        },
    )
```

- Free-пользователь до этого получает существующий `raise_limit` от `can_use_combined_ai`.
- `409` не ломает фронт: он сначала запрашивает readiness и не вызывает POST, если не готово.
- Внутри `run_ai_synergy` повторная проверка — для API-клиентов и гонок.

### 8.6. Кэш и cooldown

- Полный отчёт хранится в `period_summaries`, как сейчас.
- `_get_latest_synergy` принимает `period_days` и фильтрует по новой колонке; legacy-строки с `NULL` — fallback по старой логике.
- `GET /ai/synergy` принимает `period_days`.
- `POST /ai/synergy`:
  - если есть полный отчёт за этот `period_days` и прошло <7 дней — вернуть кэш;
  - если отчёт старый/другой период — генерировать;
  - `force` и 5-минутный floor оставить.
- Preview не сохраняем в `period_summaries` — он не тратит LLM и пересчитывается на чтение.

---

## 9. Отчёт и LLM

### 9.1. Что добавить в `aggregated`

```json
{
  "period_summary": {
    "days_analyzed": 7,
    "readiness": 100,
    "confidence": 78,
    "data_quality": {
      "nutrition_coverage": 0.86,
      "training_coverage": 1.0,
      "weight_coverage": 1.0,
      "unlogged_workouts": false,
      "unlogged_meals": false,
      "weight_intake_mismatch": false
    },
    "nutrition": {
      "valid_days": 6,
      "avg_logged_calories": 2490,
      "avg_period_calories": 2134,
      "avg_daily_protein_g": 135,
      "fiber_g_per_1000_kcal": 8.0,
      "sugar_pct": 0.06,
      "sodium_mg": 2250
    },
    "workouts": {
      "valid_workouts": 3,
      "total_workouts": 4,
      "avg_duration_min": 52,
      "total_tonnage_kg": 12400,
      "tonnage_trend_pct": null,
      "sets_per_muscle_group": {"Грудь": 9, "Спина": 12},
      "avg_rpe": 7.4
    },
    "weight": {
      "points": 3,
      "start_kg": 82.4,
      "end_kg": 82.0,
      "trend_kg_week": -0.3,
      "adaptive_tdee": 2600
    }
  }
}
```

### 9.2. Правила промпта

Добавить в `build_synergy_prompt`:

1. «Не утверждай, что тренировок не было, если `valid_workouts` меньше нормы. Скажи: по записям недостаточно данных».
2. «Если `data_quality.unlogged_workouts=true`, не обвиняй в отсутствии тренировок; укажи, что объём не оценён».
3. «Если `tonnage_trend_pct=null`, не говори о стагнации или росте тоннажа».
4. «Если `weight.trend_kg_week=null`, не делай выводов о наборе/похудении».
5. «Если `nutrition_coverage < 0.7`, говори «по записям», а не «ты ешь».
6. «Учитывай вес: сравни динамику с целью, но не ставь диагноз по одной точке».
7. «Не выдумывай цифры, которых нет в JSON».

### 9.3. Скор-потолок

Исправить `_synergy_score_ceiling`:

```python
valid_workouts = work.get("valid_workouts", work.get("total_workouts", 0))
tonnage_trend_pct = work.get("tonnage_trend_pct")  # может быть None

if is_gain and valid_workouts == 0:
    return 2
if tonnage_trend_pct is not None and days_analyzed >= 14 and tonnage_trend_pct <= 0:
    ceiling = min(ceiling, 7)
```

- `None` не равен `0`; не капать за отсутствие динамики, если её нельзя посчитать.
- Для полного отчёта readiness уже гарантирует минимум тренировок, поэтому потолок не должен наказывать за «1 тренировку».

### 9.4. Confidence

Считать на сервере:

```python
N = min(1, valid_nutrition_days / period_days)
T = min(1, valid_workouts / required_workouts)
W = min(1, weight_points / required_weight_points)
confidence = round(100 * (0.50*N + 0.30*T + 0.20*W))
```

- `>=75` — высокая;
- `50–74` — средняя;
- `<50` — низкая (полный отчёт не выдаём).

Добавить в ответ и в `payload_json`.

### 9.5. Схемы

`AISynergyResponse`:

```python
status: str = "ready"
readiness: int = 100
confidence: int = 0
data_quality: Dict[str, Any] = {}
```

`AISynergySavedResponse`:

```python
readiness: Optional[int] = None
confidence: Optional[int] = None
data_quality: Optional[Dict[str, Any]] = None
```

`AISynergyVerdict` не ломать: `overall_score` остаётся float.

---

## 10. Frontend

### 10.1. Состояние

`static/js/nutrition.js`:

```js
aiSynergy: {
    period: '7',
    customRange: { start: '', end: '' },
    result: null,
    readiness: null,
    readinessLoading: false,
    running: false,
},
weightTile: {
    due: false,
    lastWeight: null,
    lastMeasuredOn: null,
    draftWeight: null,
    direction: null,
    snoozedUntil: null,
}
```

### 10.2. Плитка

Без эмодзи:

```
┌──────────────────────────────────────────┐
│ ИИ-Синергия                  [74% готово]│
│ Добавь данные — отчёт станет точнее      │
│                                          │
│ Питание      ▓▓▓▓▓▓▓▓░   6/7 дней        │
│ Тренировки   ▓▓▓▓▓░░░░   2/3             │
│ Вес          ▓▓▓▓▓░░░░   2/3             │
│                                          │
│ [ Дозаполнить: питание ]   [ 7 дней ▾ ]  │
└──────────────────────────────────────────┘
```

Требования:

- 3 строки максимум;
- прогресс-бар с `role="progressbar"` и `aria-valuenow`;
- бейдж `74% готово`;
- CTA меняется по статусу;
- без эмодзи;
- высота не прыгает между состояниями.

### 10.3. Checklist sheet

`Components.aiSynergyReadinessSheet(readiness)`:

- заголовок «Данные для отчёта»;
- 3 строки прогресса;
- одна подсказка `hint` (не «предварительный отчёт»);
- кнопки:
  - «Добавить приём пищи»;
  - «Добавить тренировку»;
  - «Добавить вес»;
  - «Тренировался, но не записывал»;
  - «Ел, но не вносил»;
  - «Пауза / болезнь»;
- после действия — перезагрузка readiness и плитки.

### 10.4. Weight tile

`Components.weightTile({ lastWeight, lastMeasuredOn, due, reason })`:

- живёт в `actionStackSlot` **между `addMealActionCard()` и `dailySummaryHtml`**;
- появляется только когда `due=true`: нет веса или прошло 3/5/7 дней по периоду;
- предыдущий вес подставляется в поле;
- кнопки `−` / `+` меняют на 0,1 кг (долгое нажатие — 0,5 кг);
- чипы «Ниже / Так же / Выше» — если точный вес неизвестен;
- «Готово» сохраняет;
- «Позже» — скрыть до завтра;
- «Мне лень» — скрыть на 3 дня;
- если выбрано только направление, сохраняется `direction`, а не выдуманный вес;
- не блокирует добавление фото;
- без эмодзи, только текст и SVG.

Пример:

```
┌──────────────────────────────────────────┐
│ Вес сегодня                              │
│                                          │
│        82.4 кг    [ − ]   [ + ]          │
│                                          │
│ Стрелка:  [ Ниже ]  [ Так же ]  [ Выше ] │
│                                          │
│ [ Мне лень ]                    [ Готово ]│
│                                 Позже    │
└──────────────────────────────────────────┘
```

Если веса нет:

```
┌──────────────────────────────────────────┐
│ Вес                                      │
│ Запиши стартовый вес для отчёта          │
│        0.0 кг     [ − ]   [ + ]          │
│ [ Позже ]                       [ Готово ]│
└──────────────────────────────────────────┘
```

### 10.5. Weight sheet

`Components.synergyWeightSheet({ value, measuredOn })` — резервный точный ввод, если плитка не помещается или пользователь хочет ввести число вручную:

- поле `weight_kg`, `inputmode="decimal"`;
- дата по умолчанию сегодня;
- кнопки «Отмена» / «Сохранить»;
- ошибка диапазона 30–300;
- после сохранения — toast, скрыть плитку, обновить readiness.

### 10.6. Периоды

`aiSynergyFilters`:

```js
const periodOptions = [
    { value: '7', label: '7 дней' },
    { value: '14', label: '14 дней' },
    { value: '30', label: '30 дней' },
    { value: 'custom', label: 'Кастомный' },
];
```

- default `'7'`;
- note: «Отчёт обновляется раз в 7 дней»;
- при смене периода — перезагрузка readiness и saved report.

### 10.7. Экшены

Добавить в `app/actions.js`:

```js
case 'synergy-open-checklist':
    Nutrition.openAiSynergyChecklist();
    break;
case 'synergy-open-weight':
    Nutrition.openSynergyWeightSheet();
    break;
case 'synergy-weight-step':
    Nutrition.stepWeight(target.dataset.delta);
    break;
case 'synergy-weight-direction':
    Nutrition.setWeightDirection(target.dataset.direction);
    break;
case 'synergy-weight-save':
    await Nutrition.saveSynergyWeight();
    break;
case 'synergy-weight-later':
    Nutrition.snoozeWeightTile('later');
    break;
case 'synergy-weight-dismiss':
    Nutrition.snoozeWeightTile('lazy');
    break;
case 'synergy-checkin-unlogged-workouts':
    await Nutrition.saveSynergyCheckin('unlogged_workouts');
    break;
case 'synergy-checkin-unlogged-meals':
    await Nutrition.saveSynergyCheckin('unlogged_meals');
    break;
case 'synergy-set-pause':
    await Nutrition.saveSynergyPause();
    break;
```

Изменить:

- `launch-ai-synergy`:
  ```js
  const status = Nutrition._state.aiSynergy.readiness?.status;
  if (status !== 'ready' && status !== 'stale') {
      Nutrition.openAiSynergyChecklist();
      return;
  }
  // existing sleep modal
  ```
- `open-ai-synergy-modal`:
  - если есть `result` — открыть;
  - иначе если `ready` — открыть запуск;
  - иначе — checklist.
- `reanalyze-ai-synergy`:
  - если readiness не ready — checklist/toast, не вызывать POST.

### 10.8. Отчёт

`Components.aiSynergyModal`:

- добавить строку «Вес»:
  ```
  Вес   82.4 → 82.0   −0.4 кг   −0.3 кг/нед
  ```
- добавить бейдж confidence рядом со score;
- добавить блок «Качество данных», если есть флаги;
- если `tonnage_trend` null — «—», не «+0.0%»;
- footer:
  - `ready` → «Пересчитать»;
  - иначе → «Дозаполнить данные» (открывает checklist).

### 10.9. CSS и SW

- Новые классы в `static/css/styles.css`:
  - `.ai-synergy__readiness`;
  - `.ai-synergy__readiness-row`;
  - `.ai-synergy__bar`;
  - `.ai-synergy__bar-fill`;
  - `.ai-synergy__checklist`;
  - `.ai-synergy__weight-sheet`.
- Bump `SHELL_CACHE`/`RUNTIME_CACHE`/`CATALOG_CACHE` в `static/sw.js` (v102 → v103).

---

## 11. Крайние случаи

| Случай | Поведение |
|---|---|
| Нет тренировок, `last_seen_at` в периоде | «Возможно, не записывал» + вопрос, не «ты не тренируешься» |
| Нет тренировок, `last_seen_at` вне периода | «Нет данных / пауза» |
| Нет еды, вес растёт | «Вероятно, профицит» с низким confidence, без утверждения |
| Нет еды, вес стабилен | «Не знаем, что ел» |
| 2 приёма в день | День не валиден |
| 3 приёма в день | День валиден |
| 4 приёма в день | День валиден |
| Тренировка 14:59 | Не валидна |
| Тренировка 15:00, 3 упражнения, 6 подходов | Валидна |
| Кардио 10 минут, 1 упражнение | Валидно |
| 2 тренировки в один день | Максимум 2, третья не считается |
| Дубли тренировок | Дедуп, confidence ниже |
| Вес только в конце | Нет старта → вес не анализируем |
| Вес один раз | Нет тренда, блок не закрыт |
| Пользователь не знает точный вес | `direction`-точка: считается для гейта, confidence ниже, adaptive TDEE не считаем |
| «Мне лень» | Плитка скрыта на 3 дня |
| «Позже» | Плитка скрыта до завтра |
| Отпуск/болезнь | Дни исключаются, период сжимается |
| Травма | `injury`, тренировочный блок не давит |
| Смена единиц | нормализация кг |
| Часовой пояс | `day_bounds_utc` + `local_day_of` |
| Удаление записи | readiness пересчитывается |
| Отчёт старше 7 дней | `stale` |
| Пользователь врёт | confidence и data quality, без обвинений |

---

## 12. Тесты

### 12.1. Новые unit-тесты

`tests/test_synergy_readiness.py`:

- `MIN_MEALS_PER_DAY=3`: 2 приёма — невалидно, 3 — валидно;
- день с 3 приёмами, но один `FAILED` — невалиден;
- 7-дневный чекпоинт: 6/7 дней — `locked`, 7/7 — `ready` по блоку питания;
- тренировка 899 сек — невалидна, 900 + 3 упражнения + 6 подходов — валидна;
- кардио 599 сек — невалидно, 600 — валидно;
- 7 тренировок за 3 дня не закрывают 14-дневный период;
- readiness 99 → `locked`, 100 → `ready`; 59/60 не меняет статус без полного набора;
- distribution: 6 тренировок в последние 3 дня — невалидно;
- weight anchor за 10 дней — учитывается, за 11 — нет;
- `direction`-точка считается для readiness, но не для adaptive TDEE;
- timezone: период на границе суток;
- pause исключает дни;
- empty period статусы.

`tests/test_body_measurements.py`:

- upsert одного дня;
- профиль создаёт `source='profile'`;
- тренд по 3 точкам;
- adaptive TDEE;
- `direction='down'` без веса сохраняется как approximate;
- нет anchor → нет старта;
- вес вне диапазона — ошибка;
- плитка веса: due через 3 дня, «Позже» — до завтра, «Мне лень» — 3 дня.

### 12.2. Обновить существующие

`tests/test_ai_synergy_rules.py`:

- `_aggregate_period_data` теперь делает больше запросов; обновить `_Session`/`_Result` фикстуры и `len(statements)`;
- `tonnage_trend_pct` теперь `None`, а не `0.0`, когда половина пуста;
- `_synergy_score_ceiling` использует `valid_workouts`;
- prompt содержит readiness/data quality/weight;
- `_validate_synergy` не ломается.

`tests/api_surface.json`:

- regenerate после новых эндпоинтов:
  ```bash
  .venv\Scripts\python.exe - <<'PY'
  ...
  PY
  ```
  (команда из docstring `tests/test_api_surface.py`).

### 12.3. Integration

- `GET /ai/synergy/readiness` для 7/14/30.
- `POST /ai/synergy` при locked → 409.
- `POST /ai/synergy` при ready → 200.
- `POST /users/me/weight` → readiness пересчитан.
- `PATCH /users/me/anthropometrics` → создана точка.
- `POST /ai/synergy/checkin` → статус/текст изменился.
- Пауза → дни исключены.

### 12.4. E2E

`tests/e2e/test_synergy_gate.py`:

1. PRO-пользователь с пустыми данными видит `locked` и чек-лист.
2. Добавляет вес через sheet → строка «Вес» обновляется.
3. Добавляет тренировки/приёмы (фикстуры) → `ready`.
4. Кнопка запускает анализ, модалка открывается.
5. Free-пользователь видит premium-блок, readiness не считается.

### 12.5. Команды

```bash
.venv\Scripts\python.exe -m pytest tests\test_synergy_readiness.py tests\test_body_measurements.py tests\test_ai_synergy_rules.py -q
.venv\Scripts\python.exe -m pytest -q
.venv\Scripts\python.exe -m ruff check app tests
.venv\Scripts\python.exe -m mypy app
```

---

## 13. Этапы внедрения

### Этап 0. Спецификация

- [x] Изучить проект.
- [x] Зафиксировать расхождения.
- [x] Приёмы: 3+ в день, для 7 дней — все 7 дней; для 14/30 — 85% дней.
- [x] Период по умолчанию: 7 дней.
- [x] Статусы: только `locked` и `ready`; `preview` убран.
- [x] Вес: плитка между кнопкой фото и итогами дня; интервал 3 дня для 7-дневного периода.
- [x] Вес: «Мне лень» — 3 дня, «Позже» — до завтра; можно отметить только направление.

### Этап 1. Данные и readiness (backend)

- [ ] Модели `BodyMeasurement`, `SynergyEvent`.
- [ ] Поля `PeriodSummary`.
- [ ] Миграция 034 + seed legacy weight.
- [ ] `body_metrics.py`.
- [ ] `synergy_events.py`.
- [ ] `synergy_readiness.py`.
- [ ] `GET /ai/synergy/readiness`.
- [ ] `POST /users/me/weight`, `GET /users/me/weight`.
- [ ] `PATCH /users/me/anthropometrics` пишет вес.
- [ ] Unit-тесты.

**Приёмка:** readiness корректен на фикстурах; миграция up/down проходит.

### Этап 2. Гейт и агрегация

- [ ] Preflight в `POST /ai/synergy`.
- [ ] `period_days` в `PeriodSummary` и `_get_latest_synergy`.
- [ ] Timezone fix в `_aggregate_period_data`.
- [ ] Фильтр `is_completed` для подходов.
- [ ] `tonnage_trend_pct = None`.
- [ ] `valid_workouts`, `valid_nutrition_days`, `weight`.
- [ ] `data_quality` и confidence.
- [ ] `_synergy_score_ceiling` fix.
- [ ] Prompt update + версия.
- [ ] Preview text.

**Приёмка:** locked не вызывает LLM; ready вызывает; старые отчёты читаются.

### Этап 3. Frontend

- [ ] State readiness.
- [ ] Плитка с прогресс-барами (без эмодзи).
- [ ] Checklist sheet.
- [ ] Weight sheet.
- [ ] 7 дней в фильтрах.
- [ ] Preflight в actions.
- [ ] Вес и confidence в модалке.
- [ ] CSS + SW bump.
- [ ] E2E.

**Приёмка:** все состояния плитки работают; кнопка не disabled; нет эмодзи.

### Этап 4. Крайние случаи и rollout

- [ ] Pause/sick/injury.
- [ ] Checkin «было, но не записал».
- [ ] Empty period statuses.
- [ ] API snapshot.
- [ ] Analytics (если есть).
- [ ] Feature flag.
- [ ] Rollout 10% → 50% → 100%.

**Приёмка:** нет роста ошибок; locked-пользователи понимают, что добавить; ready-конверсия не падает.

---

## 14. Риски

| Риск | Мера |
|---|---|
| Пользователь не понимает, почему отчёт закрыт | Чек-лист, `hint`, CTA |
| 3 приёма каждый день — всё ещё требует дисциплины | Прогресс 6/7, подсказка; порог в конфиге |
| Нет веса | Плитка веса + CTA; без веса full недоступен |
| Нет wearable | Не утверждать «тренировался»; только вопрос |
| Free-пользователь путается | Premium-блок остаётся первым |
| 7 и 14 конфликтуют в кэше | `period_days` колонка и фильтр |
| Timezone ломает периоды | `day_bounds_utc` + тесты |
| Тесты падают из-за новых запросов | Обновить `_Session`/`_Result` |
| LLM дорого | Full только ready; `locked` без LLM |
| Миграция на SQLite | dialect-agnostic seed |

---

## 15. Открытые вопросы

1. Нужен ли `DELETE /users/me/weight/{id}` в MVP?
2. Оставлять ли `force` для locked-пользователя (сейчас он обходит cooldown, но preflight всё равно не пустит)?

---

## Приложение A. Карта изменений по файлам

```
app/models/__init__.py
  + BodyMeasurement
  + SynergyEvent
  ~ PeriodSummary: period_days, readiness, confidence
  ~ User: relationships (optional)

app/schemas/ai_synergy.py
  + AISynergyReadinessResponse
  + SynergyReadinessBlock
  + SynergyChecklistItem
  + SynergyCheckinRequest
  ~ AISynergyResponse: status, readiness, confidence, data_quality
  ~ AISynergySavedResponse: readiness, confidence, data_quality

app/schemas/body_metrics.py
  + WeightMeasurementCreate
  + WeightMeasurementResponse
  + WeightSeriesResponse

app/services/synergy_readiness.py
  + constants
  + PeriodWindow
  + validity
  + distribution
  + compute_synergy_readiness
  + build_locked_hint

app/services/body_metrics.py
  + record_weight
  + get_weight_points
  + resolve_weight_series
  + compute_weight_trend
  + compute_adaptive_tdee

app/services/synergy_events.py
  + create_event
  + list_events
  + paused_days
  + weight_snooze_until

app/services/ai_synergy_service.py
  ~ _aggregate_period_data
  ~ _synergy_score_ceiling
  ~ run_ai_synergy
  ~ _get_latest_synergy
  + readiness integration

app/api/v1/routes/ai.py
  + GET /ai/synergy/readiness
  + POST /ai/synergy/checkin
  ~ POST /ai/synergy preflight
  ~ GET /ai/synergy period_days

app/api/v1/routes/users.py
  + POST /users/me/weight
  + GET /users/me/weight
  ~ PATCH /users/me/anthropometrics

app/prompts/nutrition.py
  ~ build_synergy_prompt: readiness/data quality/weight

static/js/nutrition.js
  ~ aiSynergy.readiness
  + weightTile: due, lastWeight, lastMeasuredOn, snoozedUntil, direction

static/js/nutrition/synergy.js
  + loadAiSynergyReadiness
  + openAiSynergyChecklist
  + openSynergyWeightSheet
  + stepWeight
  + setWeightDirection
  + saveSynergyWeight
  + snoozeWeightTile
  + saveSynergyCheckin
  + saveSynergyPause
  ~ period default 7
  ~ period_days in requests

static/js/components/synergy.js
  + readiness tile
  + readiness sheet
  + weight tile
  + weight sheet
  ~ filters: 7/14/30/custom
  ~ modal: weight, confidence, data quality

static/js/nutrition/render.js
  ~ pass readiness
  ~ actionStackSlot: addMeal -> weightTile -> dailySummary

static/js/app/actions.js
  + new actions
  ~ launch/open/reanalyze preflight

static/css/styles.css
  + readiness/checklist styles

static/sw.js
  ~ cache version bump

tests/api_surface.json
  ~ regenerate

tests/test_ai_synergy_rules.py
  ~ update

tests/test_synergy_readiness.py
  + new

tests/test_body_measurements.py
  + new

tests/e2e/test_synergy_gate.py
  + new (optional MVP)
```

---

## Приложение B. Чек-лист приёмки

- [ ] Free-пользователь видит premium-блок, readiness не считается.
- [ ] PRO-пользователь с пустыми данными видит `locked`, а не отчёт.
- [ ] День с 2 приёмами не валиден; с 3 — валиден.
- [ ] 6 из 7 дней с 3+ приёмами дают `locked`, 7 из 7 — закрывают блок питания.
- [ ] Тренировка 1 минута / 1–2 упражнения не валидна.
- [ ] 6 тренировок за 3 дня не закрывают 14-дневный период.
- [ ] Вес стартует из последнего замера до периода.
- [ ] Плитка веса стоит между кнопкой добавления фото и итогами дня.
- [ ] Плитка появляется через 3 дня для 7-дневного периода.
- [ ] «Мне лень» скрывает плитку на 3 дня, «Позже» — до завтра.
- [ ] Направление «ниже/так же/выше» сохраняется как approximate-точка.
- [ ] Повторный вес в тот же день обновляет, а не дублирует.
- [ ] `tonnage_trend` = `—`, если данных мало.
- [ ] В отчёте есть вес и confidence.
- [ ] `POST /ai/synergy` при locked возвращает 409, LLM не вызывается.
- [ ] 7 и 14 дней не конфликтуют в `period_summaries`.
- [ ] Таймзона учитывается в периодах и днях.
- [ ] Пауза исключает дни.
- [ ] «Тренировался, но не записывал» меняет формулировку, но не разблокирует full.
- [ ] В баре нет эмодзи.
- [ ] API snapshot обновлён.
- [ ] `pytest`, `ruff`, `mypy` зелёные.
- [ ] Alembic upgrade/downgrade проходят.
