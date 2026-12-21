# План: гейтинг ИИ-Синергии в MyLofi

> **Дата:** 2026-12-14 (правки контрактов — 2026-12-14)  
> **Статус:** адаптирован под `/Users/vojtivit/Desktop/python_test/mylofy/mylofi` (macOS/Linux; команды через `.venv/bin/python`)  
> **Основа:** черновик `PLAN.md` из рабочей папки  
> **Область:** `app/services/ai_synergy_service.py`, `app/api/v1/routes/ai.py`, `static/js/nutrition/synergy.js`, `static/js/components/synergy.js`, модели, миграции, тесты.
>
> **Решения по открытым вопросам (зафиксированы):**
> - `stale` — это состояние сохранённого отчёта (`report_state`), а не статус readiness; статусы readiness: `locked | ready | paused | insufficient_activity`.
> - `DELETE /users/me/weight/{id}` в MVP не входит.
> - `force` не обходит readiness-preflight; он только снимает 7-дневный cooldown при `ready` (5-минутный floor сохраняется).
> - Custom-период поддерживается, но требует минимум 3 активных дня; пороги масштабируются от эффективных дней (см. 6.1–6.2).
> - Пауза/болезнь исключают дни из всех блоков; травма исключает только тренировочный блок.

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
6. **Средние калории делятся на дни с едой**, а не на весь период. Это скрывает пропуски. Нужны два показателя: `avg_logged_calories` и `avg_period_calories`.
7. **Скор-потолок использует `total_workouts`**, а не валидные тренировки. Одна «пустая» сессия может как помочь, так и испортить вывод.
8. **Нет проверки полноты записи**: отчёт может быть категоричным при 1 приёме пищи.

---

## 1. Решения для этого проекта

1. **PRO-гейт остаётся первым.** Free видит текущий premium-блок. Readiness считается только для PRO.
2. **Статусы readiness:** `locked`, `ready`, `paused`, `insufficient_activity`. `ready` = 100% + все блоки валидны (минимумы + распределение). Промежуточный `preview` убран: в `locked` плитка показывает прогресс и подсказку, полного ИИ-отчёта нет. `stale` — отдельное состояние сохранённого отчёта (`report_state`), не статус readiness.
3. **Кнопка всегда кликабельна.** При нехватке данных она открывает чек-лист, а не остаётся серой.
4. **Валидный день питания = 3+ завершённых приёма.** `MIN_MEALS_PER_DAY = 3`. Для 7-дневного чекпоинта нужны все **активные** дни; дни `pause`/`sick` исключаются из `effective_days` и пороги пересчитываются (см. 6.1–6.2). Для 14/30 — 85% активных дней.
5. **Вес — журнал, а не два поля.** Anchor — последний замер до периода (не старше 10 дней), старт/финиш отчёта — средние точных точек в первой/последней 40% активных дней (с fallback на anchor/последнюю точку). Плитка веса появляется между кнопкой «Добавить приём пищи» и итогами дня, только когда пришло время; `weight_tile` считает сервер.
6. **Здоровье не гейтим.** BMR/TDEE считаем формулой, сон — опциональный параметр отчёта.
7. **Пустой месяц не обвиняет.** Без wearable мы можем только показать «нет данных» и задать вопрос в один тап.
8. **Полный отчёт — только при `ready`.** В `locked` показываем прогресс и одну подсказку, без LLM; черновик/превью не генерируем.
9. **В баре нет эмодзи.** Только текст, прогресс-бары и существующие SVG-иконки.
10. **Периоды: 7 / 14 / 30 / custom.** По умолчанию 7 дней во всех слоях; custom — от 3 активных дней, до 90 дней.

---

## 2. Целевой поток

```
Пользователь открывает Питание
        |
        v
GET /ai/synergy/readiness?period_days=7&tz_offset=...
        |
        +--> locked  -> плитка: прогресс + подсказка + "Дозаполнить"
        +--> paused / insufficient_activity -> статусная плитка (см. 6.4)
        |
        +--> ready   -> плитка: "Запустить анализ" / "Посмотреть отчёт"
        |              (если report_state='stale' — "Обновить отчёт")
                              |
                              v
                    POST /ai/synergy (preflight: только ready)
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

- один замер на локальный день; повторный `POST` обновляет существующий (upsert по `(user_id, measured_on)`): точный вес обнуляет `direction`, `is_approximate=false`, `source` из запроса; `direction` обнуляет `weight_kg`, `is_approximate=true`, `source='direction'`; `measured_at` = момент сохранения UTC, `updated_at` обновляется;
- `measured_on` по умолчанию — локальная сегодняшняя дата (`local_day_of(utcnow(), tz_offset)`), не в будущем относительно неё; `measured_at` — UTC-инстант сохранения;
- `weight_kg` в диапазоне `30–300`, если он есть;
- `direction` — быстрый ответ «ниже / так же / выше» (`down | same | up`), если точный вес неизвестен;
- в API одновременно должен быть передан ровно один из `weight_kg` / `direction` (не оба и не пусто);
- `is_approximate` означает приблизительность самого веса: `true` только для direction-only точки; legacy-вес точный, приблизительна только его дата (это учитывается через `source='legacy'` и `weight_confidence`);
- `source='legacy'` — данные, засеянные из `users.weight_kg`; дата приблизительная (UTC-дата `created_at`), confidence ниже;
- `source='profile'` — пользователь сохранил антропометрию;
- `source='manual'` — быстрое взвешивание из Синергии;
- `source='direction'` — пользователь отметил только направление.

Синхронизация с профилем и вычисляемые поля:

- `POST /users/me/weight` и `PATCH /users/me/anthropometrics` обновляют `users.weight_kg`, если записанный точный вес является самым свежим точным замером пользователя (direction-only и старые даты профиль не меняют);
- `PATCH /users/me` при изменении `weight_kg` также делает upsert в журнал (`source='profile'`, локальная дата из нового optional-поля `tz_offset` или UTC-дата) — иначе журнал и профиль расходятся;
- `weight_jump` не хранится в БД: вычисляется на чтение — `true` у точки, если предыдущая точная точка была в предыдущий календарный день и `abs(weight_kg - prev.weight_kg) > 1.0`; поле возвращается в `GET /users/me/weight` (и в `weight_series` readiness при наличии);
- миграционный seed пропускает `users.weight_kg IS NULL` и значения вне `30–300`.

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

Назначение и семантика полей:

- `pause`/`sick` — исключают дни из **всех** блоков readiness (и из `effective_days`); `start_date`/`end_date` — включительно, `end_date IS NULL` — открытая пауза до `resume`;
- `injury` — исключает дни только из **тренировочного** блока; питание и вес в эти дни остаются активными;
- `unlogged_workouts`/`unlogged_meals` — ответ пользователя на вопрос «было, но не записал». Хранится с диапазоном `start_date..end_date` (по умолчанию — окно периода readiness); влияет на формулировки, `data_quality` и `suggested_checkin`, но **не заменяет** валидные записи и не меняет `valid_*`/`readiness`;
- `weight_snooze` — «Позже» (`note='later'`, `value_int=1`) или «Мне лень» (`note='lazy'`, `value_int=3`); `start_date` = локальная сегодняшняя дата, плитка скрыта, пока `local_today < start_date + value_int`; хранится на сервере, чтобы не терялось между устройствами;
- `resume` — служебное действие checkin (не отдельный kind в БД): закрывает активные открытые `pause`/`sick`/`injury`, выставляя `end_date = local_today - 1` (если пауза началась сегодня — событие удаляется/обнуляется).

### 3.3. Изменения `period_summaries`

Добавить nullable-колонки:

```sql
alter table period_summaries add column period_days integer null;
alter table period_summaries add column readiness integer null;
alter table period_summaries add column confidence integer null;
```

Зачем:

- `period_days` — различать 7/14/30 с одинаковым `period_type='week'`; в миграции заполняется из `payload_json->period_days` (если есть), иначе из `(end_date - start_date).days + 1` для legacy-строк;
- `readiness`/`confidence` — сохранить снимок на момент отчёта (оба целые 0–100), чтобы старый отчёт не выглядел «свежим» после изменения данных.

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
2. Добавить `period_days`, `readiness`, `confidence integer` в `period_summaries`, если их нет.
3. Backfill `period_summaries.period_days`: Python-проходом по строкам с `payload_json` (без SQL JSON-операторов, dialect-agnostic): из `payload["period_days"]`, иначе `(end_date - start_date).days + 1`, если `period_days IS NULL`.
4. Засеять вес из `users.weight_kg`:
   - dialect-agnostic через `select` + `insert` (не `::date`, чтобы не сломать SQLite);
   - только `weight_kg IS NOT NULL` и `30 <= weight_kg <= 300`;
   - `measured_on = date(created_at)` (UTC-дата) — точная дата замера неизвестна, поэтому это только приблизительный anchor;
   - `measured_at = created_at`;
   - `source='legacy'`, `direction=null`, `is_approximate=false`;
   - `ON CONFLICT`/проверка существования по `(user_id, measured_on)`;
   - readiness использует legacy-точку только как anchor и помечает `weight_confidence` ниже.
5. Downgrade: удалить колонки и таблицы.

Проверка:

```bash
.venv/bin/python -m alembic upgrade head
.venv/bin/python -m alembic downgrade -1
.venv/bin/python -m alembic upgrade head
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
- **все агрегаты питания** (калории, БЖУ, клетчатка, сахар, натрий, quality) считаются только по валидным приёмам из этого раздела;
- блюдо без фото в текущей схеме невозможно; если появится ручной ввод, правило расширим.

### 5.2. Валидный день питания

```python
valid_nutrition_day = count(valid_meals_on_local_day) >= MIN_MEALS_PER_DAY
```

`MIN_MEALS_PER_DAY = 3` (конфиг в `app/services/synergy_readiness.py`).

- 2 приёма — день не валиден;
- 3 приёма — валиден;
- 4+ приёмов — тоже валиден;
- день группируется по `local_day_of(meal.eaten_at, tz_offset)`; дни `pause`/`sick` не входят в `effective_days` и не считаются пропущенными;
- для 7-дневного чекпоинта (и любого периода с `effective_days <= 7`) нужны все активные дни с 3+ приёмами.

### 5.3. Валидная тренировка

Общие условия для всех типов:

```python
session.status == WorkoutSessionStatus.COMPLETED
and session.started_at is not None
and session.duration_seconds is not None
```

Ветки взаимоисключающие и проверяются в этом порядке:

1. **Кардио** — все упражнения сессии имеют `exercise_type in ("duration_only", "duration_distance")`:

```python
exercise_count >= 1
and session.duration_seconds >= MIN_CARDIO_DURATION_SECONDS  # 600
and at least_one_completed_set_with_duration_or_distance
```

2. **Силовая / смешанная** — все остальные сессии (включая смешанные):

```python
session.duration_seconds >= MIN_STRENGTH_DURATION_SECONDS  # 900
and exercise_count >= 3
and completed_sets >= 6
and at least_one_completed_set_with_reps  # reps > 0
```

Дополнительно:

- `is_completed=True` обязателен для подходов при подсчёте;
- порядок обработки сессий:
  1. взять все `COMPLETED` сессии в окне → `total_workouts` (сырой счётчик, включая дубли и невалидные);
  2. отсортировать по `started_at`; дубль — та же непустая `template_id` **или** то же нормализованное `name` (trim/lower) и `abs(started_at - other.started_at) <= 5 минут`; оставить самую раннюю, дубли исключить из валидных;
  3. применить проверки ветки кардио/силовой;
  4. в каждый локальный день (`local_day_of(started_at, tz_offset)`) оставить не более 2 валидных сессий (первые по `started_at`), остальные в валидные не входят;
  5. финальный набор — `valid_workouts`;
- дубли не увеличивают `valid_workouts`, выставляют `data_quality.duplicate_workouts=true` и снижают `confidence` (см. 9.4);
- растяжка/мобилити пока **не выделяется** в данных (нет признака в `ExerciseType`/каталоге), поэтому в MVP отдельного правила нет; если появится признак в каталоге, добавим исключение;
- агрегаты тренировок считаются по финальному набору `valid_workouts`, если явно не указано иное:
  - `avg_duration_min`, `avg_rpe`, `total_tonnage_kg`, `tonnage_trend_pct` — по валидным сессиям и только `is_completed=True` подходам (тоннаж — где есть `weight_kg` и `reps > 0`, RPE — где `rpe is not None`);
  - `sets_per_muscle_group` — количество завершённых подходов по группам мышц (join `ExerciseCatalog` по имени; неизвестные — `прочие мышцы`), по валидным сессиям; `muscle_groups_hit` остаётся как legacy-поле;
  - `tonnage_trend_pct` — сравнение тоннажа второй и первой половины окна (граница — середина `start_dt..end_dt` в UTC); если хотя бы в одной половине тоннаж `<= 0` — `None` (не `0.0`).

### 5.4. Валидное взвешивание

- `30 <= weight_kg <= 300`;
- `measured_on` не в будущем относительно локальной сегодняшней даты;
- один замер на день (upsert);
- при повторном замере в тот же день — обновляем, а не добавляем;
- `weight_jump` вычисляется на чтение: `true`, если предыдущая точная точка была в предыдущий календарный день и `abs(weight_kg - prev_weight_kg) > 1.0`; в БД не хранится.

### 5.5. Период и таймзона

Использовать существующие функции из `app/services/nutrition.py`:

- `normalize_tz_offset`;
- `day_bounds_utc`;
- `local_day_of`.

Правила:

```
local_today = local_day_of(utcnow(), tz_offset)
period_end = end_date or local_today
period_start = start_date or (period_end - period_days + 1)  # для custom start_date обязателен
start_dt, end_dt = day_bounds_utc(period_start, period_end, tz_offset)
```

- даты периода — локальные календарные, включительно;
- `days` — inclusive: `(end_date - start_date).days + 1`;
- для custom: `start_date <= end_date <= local_today`, длина `<= 90` дней, иначе `422`; `period_days` для custom не используется для окна (вычисляется как длина inclusive);
- для preset допустимы `7 / 14 / 30` (валидация в API readiness/POST); default — `7` во всех слоях;
- группировка еды и тренировок — по `local_day_of(eaten_at / started_at, tz_offset)` после выборки по UTC-границам `day_bounds_utc`;
- `7` и `14` — разные окна и разные ключи кэша, не один `week`-бакет;
- `run_ai_synergy` и `_aggregate_period_data` принимают один и тот же `PeriodWindow` (или локальные даты + `tz_offset`), а не пересчитывают окно по-своему; `resolved_start_date/resolved_end_date` = `period_start/period_end`.

---

## 6. Готовность

### 6.1. Требования

Базовые требования (без паузы/болезни/травмы):

| Блок | 7 дней | 14 дней | 30 дней | Что считается |
|---|---:|---:|---:|---|
| Питание, валидные дни | 7 | 12 | 26 | День с 3+ приёмами |
| Тренировки, валидные сессии | 3 | 6 | 12 | Разные дни, см. 5.3 |
| Вес, точки | 3 | 5 | 8 | Включая якорь до периода |

**Эффективные дни (`effective_days`)** — количество дат периода, не попавших в `pause`/`sick`. Для `injury` дни остаются активными, но вычитаются из тренировочного окна.

Пороги масштабируются от эффективных дней (это важно, чтобы один день болезни не делал `ready` недостижимым):

```python
period_days = (period_end - period_start).days + 1
effective_days = period_days - paused_sick_days   # pause + sick
training_days = effective_days - injury_days      # дни, доступные для тренировок

required_nutrition_days = (
    effective_days if effective_days <= 7
    else ceil(0.85 * effective_days)
)
required_weight_points = (
    max(2, ceil(base_weight_points * effective_days / period_days))
)
# base_weight_points: period_days<=7 -> 3, <=14 -> 5, <=30 -> 8,
# >30 -> min(12, max(8, ceil(period_days * 8 / 30)))

if training_days < 3:
    excluded_blocks = {"training"}               # травма покрыла почти всё окно
    required_workouts = 0                        # блок возвращается valid=true, current=required=0
else:
    excluded_blocks = set()
    required_workouts = max(2, ceil(0.4 * training_days))
```

Проверка на пресетах без пауз/травм: `required_nutrition_days` = 7 / 12 / 26, `required_workouts` = 3 / 6 / 12, `required_weight_points` = 3 / 5 / 8. Для custom >30 дней питание — 85% активных дней, тренировки — `ceil(0.4 * active_days)`, вес — `base_weight_points` для 30+ дней, масштабированный по паузам.

Питание: для 7-дневного чекпоинта (и любого окна с `effective_days <= 7`) — **все активные дни** с 3+ приёмами. Для 14/30 — 85% активных дней, чтобы отпуск/болезнь не блокировали отчёт.

Вес: `required_weight_points` — это **общее** число точек, включая последний замер до периода (якорь). Если якоря нет, столько же точек нужно внутри периода. Замеры, датированные `pause`/`sick` днями, в период не входят.

### 6.2. Распределение

**Питание**

- для `effective_days <= 7` — без пропусков: все активные дни валидны;
- для `effective_days > 7` — не более 2 пропущенных **активных** дней подряд (дни `pause`/`sick` не считаются пропусками и не разрывают/не продлевают серию);
- дни распределены, а не «28 приёмов за два дня» (валидный день уже требует 3+ приёма).

**Тренировки**

- для окна >= 7 дней: в любом скользящем 7-дневном календарном окне внутри `[period_start, period_end]` должно быть минимум 2 валидные тренировки (учитываются только дни не в `pause`/`sick`/`injury`);
- максимальный разрыв между соседними валидными тренировками — не более 7 календарных дней;
- не более 2 валидных тренировок в один локальный день (см. 5.3);
- для custom-периодов < 7 дней скользящее окно и max-разрыв не проверяются, действует только лимит 2/день и минимум сессий.

**Вес**

- минимум одна точка в первой 40% **активных дней** периода и одна — в последней 40% (якорь до периода не закрывает это требование);
- частые взвешивания (включая соседние дни и якорь накануне периода) допустимы и не инвалидируют серию: важны минимум точек и покрытие начала/конца периода;
- якорь может быть до `period_start`, но не старше 10 дней: `0 <= (period_start - anchor_date).days <= 10` (10 — учитывается, 11 — нет).

Если распределение не выполнено, соответствующий блок считается невалидным (`valid=false`), даже если сумма набрана.

### 6.3. Формула

```python
N = min(1, valid_nutrition_days / required_nutrition_days)
T = min(1, valid_workouts / required_workouts) if "training" not in excluded_blocks else None
W = min(1, weight_points / required_weight_points)

if "training" in excluded_blocks:   # травма на всё окно: перераспределяем веса
    readiness = round(100 * (0.40*N + 0.25*W) / 0.65)
else:
    readiness = round(100 * (0.40*N + 0.35*T + 0.25*W))
```

Правила статуса:

```python
all_blocks_valid = all(block.valid for block in blocks)  # count + distribution
paused_days = paused_sick_days

if paused_days * 2 >= period_days or effective_days < 3:
    status = "paused"
elif all_blocks_valid and readiness >= 100:
    status = "ready"
elif no_data and not app_active:
    status = "insufficient_activity"
else:
    status = "locked"

if status != "ready":
    readiness = min(readiness, 99)   # не показываем «100%, но locked»
```

Где:

- `paused_days * 2 >= period_days` — «пауза покрывает большую/половину периода»; `effective_days < 3` — слишком короткое активное окно (в т.ч. custom 1–2 дня);
- `no_data` = нет валидных приёмов, валидных тренировок и точек веса внутри периода;
- `app_active` = `last_seen_at` есть и его локальная дата (`local_day_of(last_seen_at, tz_offset)`) внутри `[period_start, period_end]`;
- если `no_data and app_active` — статус `locked` с подсказкой и вопросом в один тап (см. 6.5);
- `stale` **не входит** в статусы readiness — это отдельное поле `report_state` (см. 6.4).

### 6.4. Статусы и UI

Статусы readiness (`status`):

| Статус | Плитка | CTA |
|---|---|---|
| `locked` | Прогресс + одна подсказка, что добавить | «Дозаполнить» |
| `ready` | «Данных достаточно» | «Запустить анализ» / «Посмотреть отчёт» |
| `paused` | «Пауза до …» (или «Слишком короткий период») | «Вернуться» |
| `insufficient_activity` | «Нет данных за период» | «Начать вести дневник» |

Состояние сохранённого отчёта (`report_state`, отдельное поле ответа readiness):

| `report_state` | Значение |
|---|---|
| `none` | отчёта за это окно/`period_days` ещё нет |
| `fresh` | есть отчёт моложе 7 дней (`created_at` + 7 дней > now) |
| `stale` | есть отчёт старше 7 дней |

Правила UI-приоритета:

- `paused` / `insufficient_activity` показываются всегда, даже если есть старый отчёт; в чек-листе/модалке доступна вторичная кнопка «Посмотреть прошлый отчёт», если `report_state != "none"`;
- `report_state == "stale"` и `status == "ready"` → плитка «Отчёт за прошлый период», CTA «Обновить отчёт» (открывает модалку/запуск; preflight разрешён, т.к. `status == "ready"`);
- `status == "ready"`: есть `fresh` отчёт → «Посмотреть отчёт»; иначе → «Запустить анализ»;
- `status == "locked"` → прогресс и «Дозаполнить»; старый отчёт можно открыть вторичной ссылкой, но он не считается актуальным;
- `stale` не участвует в preflight `POST /ai/synergy`: проверяется только `status == "ready"`.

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

- «Тренировался, но не записывал» → `POST /ai/synergy/checkin` с `kind='unlogged_workouts'` (диапазон по умолчанию — текущее окно readiness);
- «Ел, но не вносил» → `kind='unlogged_meals'`;
- «Пауза/болезнь/травма» → `kind='pause'|'sick'|'injury'`, `start_date` по умолчанию локальная сегодня, `end_date` опционально (включительно; `null` — открытая пауза); «Вернуться» → `kind='resume'`.

Ответ пользователя:

- не увеличивает `valid_workouts` и `valid_nutrition_days`;
- не разблокирует полный отчёт и не меняет `readiness`;
- заполняет `data_quality.unlogged_workouts/unlogged_meals` и `suggested_checkin` (приоритет: сначала workouts, потом meals);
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
anchor = последний body_measurement до period_start,
         если 0 <= (period_start - measured_on).days <= 10
points = замеры внутри [period_start, period_end]
         (исключая дни pause/sick)
series = anchor + points                     # все точки для readiness
exact_series = только точки с weight_kg      # для точного тренда/TDEE
```

Если `anchor.source='legacy'`, используем его как anchor (если нет более свежего замера до периода) и помечаем `weight_confidence` ниже.

Тренд:

```
если len(exact_series) < 2: trend_kg_week = None
иначе:
    span_days = (last_date - first_date).days
    если span_days <= 0: trend_kg_week = None
    elif len(exact_series) >= 3 and span_days >= 4:
        линейная регрессия (МНК) по (date, weight_kg) -> наклон * 7
    else:
        (last.weight_kg - first.weight_kg) / span_days * 7
```

То есть две точные точки в разные дни уже дают `trend_kg_week`; `None` — только если точных точек меньше 2 или все они в один день.

Если среди точек есть `direction` без `weight_kg`:

- точную регрессию и adaptive TDEE строим только по `exact_series`;
- если точных точек меньше 2, отдаём `qualitative_trend`: значение `direction` у последней direction-точки в серии (`down`/`same`/`up`), иначе `None`;
- `direction`-точки не участвуют в adaptive TDEE и точной скорости кг/нед;
- для readiness они считаются как точки (в `weight_points`), но снижают `weight_confidence`.

Стартовая/финишная точки для отчёта (`start_kg`/`end_kg`):

- `start_kg` = среднее `weight_kg` точных точек в первой 40% **активных дней** периода; если там нет точных точек — `anchor.weight_kg` (если anchor точный);
- `end_kg` = среднее `weight_kg` точных точек в последней 40% активных дней периода; если там нет точных точек — последняя точная точка периода;
- `direction`-точки в средние не входят;
- не сравнивать две случайные точки.

`weight_confidence` (0..1, 2 знака) для readiness/GET weight (`required_weight_points` — по правилам 6.1 для окна; для GET weight — от длины запрошенного диапазона):

```
exact_ratio = exact_points / max(1, counted_points)   # counted = exact + direction
base = min(1, counted_points / max(1, required_weight_points))
legacy_penalty = 0.9 if anchor_used and anchor.source == "legacy" else 1.0
weight_confidence = round(base * (0.7 + 0.3 * exact_ratio) * legacy_penalty, 2)
```

Adaptive TDEE (только по `exact_series`):

```
coverage = valid_nutrition_days / effective_days     # питание, а не вес
span_days = (last_exact.measured_on - first_exact.measured_on).days
delta_kg = last_exact.weight_kg - first_exact.weight_kg
tdee = avg_period_calories - delta_kg * 7700 / span_days  # среднее за активные дни!
```

Только если:

- `coverage >= 0.70`;
- `span_days >= 7`;
- `len(exact_series) >= 2` (то есть есть первая и последняя точные точки).

Используется именно `avg_period_calories` (сумма калорий валидных приёмов / `effective_days`), а не `avg_logged_calories`: при покрытии 70–99% среднее по дням с едой завышает TDEE.

Флаг `weight_intake_mismatch`:

- считается только при `span_days >= 14`, `coverage >= 0.70`, `len(exact_series) >= 2` и наличии расчётного TDEE из профиля (`calculate_macro_targets(...).tdee`);
- `expected_change_kg = (avg_period_calories - estimated_tdee) * span_days / 7700`;
- `actual_change_kg = last_exact.weight_kg - first_exact.weight_kg`;
- `weight_intake_mismatch = abs(expected_change_kg - actual_change_kg) > 0.7`;
- для 7 дней флаг всегда `false` — вода и соль дают шум; если профиль неполный/нет `estimated_tdee` — тоже `false`.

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
    {"id": 1, "measured_on": "2026-12-08", "weight_kg": 82.6, "direction": null, "is_approximate": false, "source": "manual", "weight_jump": false},
    {"id": 2, "measured_on": "2026-12-11", "weight_kg": null, "direction": "down", "is_approximate": true, "source": "direction", "weight_jump": false}
  ],
  "start_weight_kg": 82.6,
  "end_weight_kg": null,
  "trend_kg_week": null,
  "qualitative_trend": "down",
  "adaptive_tdee": null,
  "coverage": 0.71,
  "confidence": 0.57
}
```

`coverage` в ответе — покрытие питанием (`valid_nutrition_days / effective_days`, нужно для TDEE, используется `avg_period_calories`), `confidence` — `weight_confidence` из 7.2 (0..1). `start_weight_kg`/`end_weight_kg` — по правилам 7.2 (с anchor/точками); `points` — точки строго внутри `[start_date, end_date]`, anchor в массив `points` не включается.

Валидация:

- должен быть передан ровно один из `weight_kg` или `direction` (не оба и не пусто);
- `direction` ∈ `down | same | up`;
- `weight_kg` 30–300;
- `measured_on` не в будущем относительно локальной даты (`tz_offset`); по умолчанию — локальная сегодняшняя дата; один замер на `measured_on` (upsert);
- `GET /users/me/weight`: `start_date`/`end_date` опциональны (default — последние 30 дней до локального сегодня), `end_date - start_date <= 366` дней, `end_date` не в будущем; ответ 422 при неверном диапазоне.

`direction`-точки:

- считаются как взвешивание для readiness;
- дают качественный тренд;
- не используются для adaptive TDEE и точной скорости кг/нед;
- снижают `weight_confidence`.

`PATCH /users/me/anthropometrics` (фактический роут — PATCH, не POST):

- при `weight_kg` также делает upsert в `body_measurements` (`source='profile'`);
- в `AnthropometricsUpdate` добавляются optional-поля `measured_on: date | None` и `tz_offset: int | None`; `measured_on` берётся из поля, иначе вычисляется как локальная сегодняшняя дата по `tz_offset` (если `tz_offset` не передан — UTC-дата); не в будущем;
- `measured_on`/`tz_offset` передаёт `static/js/profile/anthro.js`;
- `PATCH /users/me` при изменении `weight_kg` также синхронизирует журнал (`source='profile'`, дата из `measured_on`/`tz_offset`, иначе UTC-сегодня).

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

Если readiness показывает, что до `ready` не хватает только веса, плитка появляется вне очереди с текстом: «Для отчёта не хватает только веса». Это лучше, чем держать пользователя в `locked` до следующего 3-дневного окна. Snooze важнее этого триггера: если пользователь нажал «Позже»/«Мне лень», плитка не показывается до `snoozed_until` даже при «не хватает только веса».

**Контракт `readiness.weight_tile`**

Сервер (а не фронт) решает, пора ли показывать плитку, и возвращает в `GET /ai/synergy/readiness`:

```json
{
  "weight_tile": {
    "due": true,
    "reason": "interval_elapsed",
    "last_weight_kg": 82.4,
    "last_measured_on": "2026-12-11",
    "snoozed_until": null
  }
}
```

- `reason`: `no_weight | interval_elapsed | only_weight_missing | null`;
- `snoozed_until`: первая локальная дата, когда плитку снова можно показывать (`YYYY-MM-DD`), либо `null`;
- интервал: `period_days <= 7` → 3 дня, `8..14` → 5, `>= 15` → 7; для custom — по длине окна (<=7 → 3, <=14 → 5, иначе 7);
- `due = false` и `reason = null`, если активен snooze (`local_today < snoozed_until`);
- `last_weight_kg` — последний **точный** вес (не direction), `last_measured_on` — дата последней точки;
- `only_weight_missing` — только если `status == "locked"` и невалиден ровно блок `weight` (питание и тренировки валидны);
- readiness-ответ обязан содержать `weight_tile`; фронт не вычисляет `due` самостоятельно.

**Снуз и checkin**

`POST /api/v1/ai/synergy/checkin`:

```json
{
  "kind": "weight_snooze",
  "note": "later",
  "tz_offset": -180
}
```

- `note='later'` → `value_int=1`, плитка скрыта на локальный сегодняшний день (видна со следующего дня, `snoozed_until = local_today + 1`);
- `note='lazy'` → `value_int=3`, плитка скрыта на 3 календарных дня включая сегодня (`snoozed_until = local_today + 3`);
- `start_date = local_today`; сервер хранит `synergy_events(kind='weight_snooze', value_int=1|3, note='later'|'lazy')`, поэтому «Мне лень» не сбрасывается при перезагрузке и синхронизируется между устройствами;
- ответ: `{"ok": true, "event": {...}, "snoozed_until": "2026-12-17"}`.

**Полная схема `POST /ai/synergy/checkin`**

```json
{
  "kind": "unlogged_workouts | unlogged_meals | pause | sick | injury | resume | weight_snooze",
  "start_date": "2026-12-14",
  "end_date": "2026-12-16",
  "note": null,
  "period_days": 7,
  "tz_offset": -180
}
```

- `pause/sick/injury`: `start_date` по умолчанию `local_today`, `end_date` опционально (включительно, `>= start_date`); `end_date=null` — открытая пауза;
- `unlogged_workouts/unlogged_meals`: если `start_date/end_date` не переданы, сервер берёт текущее окно для `period_days` (или `start_date/end_date` custom, переданные в запросе); `note` опционален;
- `resume`: закрывает активные открытые `pause/sick/injury` (`end_date = local_today - 1`; если пауза началась сегодня — удаляет событие);
- `weight_snooze`: требует `note in ("later", "lazy")`;
- `period_days`/`start_date`/`end_date` для `unlogged_*` валидируются так же, как окно readiness; `tz_offset` нормализуется `normalize_tz_offset`;
- PRO-гейт: `can_use_combined_ai(current_user)` + `raise_limit` на `GET /ai/synergy/readiness`, `POST /ai/synergy/checkin` и `POST/GET /ai/synergy`; `POST/GET /users/me/weight` доступны всем авторизованным пользователям (не только PRO).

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
| `app/models/__init__.py` | `BodyMeasurement`, `SynergyEvent`, поля `PeriodSummary` (`period_days`, `readiness`, `confidence`) |
| `app/schemas/__init__.py` | `AnthropometricsUpdate.measured_on`, `tz_offset`; `UserUpdate.tz_offset` (для синхронизации веса) |
| `app/schemas/ai_synergy.py` | readiness response (+`confidence`, `report_state`, `weight_tile`, `checklist`), checkin request/response, новые поля отчёта (+`weight`) |
| `app/api/v1/routes/ai.py` | `GET /ai/synergy/readiness`, `POST /ai/synergy/checkin`, preflight в `POST /ai/synergy`, `period_days` в `GET /ai/synergy` |
| `app/api/v1/routes/users.py` | `POST/GET /users/me/weight`, запись веса в anthropometrics, синхронизация `PATCH /users/me` |
| `app/services/ai_synergy_service.py` | timezone, completed sets, `None`-тренд, valid workouts, вес, data quality, `period_days`, `PeriodWindow`, preflight |
| `app/prompts/nutrition.py` | правила для readiness/data quality/weight (новые поля aggregates) |
| `app/prompts/versions.py` | новая версия `SYNERGY_PROMPT_VERSION` |
| `static/js/nutrition.js` | состояние readiness и `weightTile` |
| `static/js/nutrition/synergy.js` | загрузка readiness, period_days в запросах/ключах кэша, weight/checkin actions |
| `static/js/components/synergy.js` | плитка с прогрессом, checklist sheet, weight tile/sheet, 7 дней, вес/confidence/data quality в отчёте |
| `static/js/nutrition/render.js` | передача readiness/weightTile в плитку и слот `addMeal → weightTile → dailySummary` |
| `static/js/app/actions.js` | новые экшены, preflight, обработка `409 synergy_not_ready` |
| `static/js/profile/anthro.js` | передача `measured_on` (локальная дата) и `tz_offset` в `PATCH /users/me/anthropometrics` |
| `static/css/styles.css` | стили прогресс-баров, чек-листа и weight-плитки/шита |
| `static/sw.js` | bump cache version (v102 → v103) |
| `tests/api_surface.json` | regenerate snapshot |
| `tests/test_ai_synergy_rules.py` | обновить под новые правила/запросы/preflight |
| `tests/test_prompt_registry.py`, `tests/snapshots/synergy_*.txt` | обновить снапшоты после изменения промпта и агрегатов |
| `tests/test_manual_nutrition_targets.py` | не сломать `PATCH anthropometrics` при добавлении полей |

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
    status: str                 # locked | ready | paused | insufficient_activity
    readiness: int              # 0..100; <100 и <=99, если status != ready
    confidence: int             # 0..100, справочный (гейт по status)
    blocks: list[ReadinessBlock]
    checklist: list[dict]
    hint: str
    data_quality: dict
    weight_series: dict | None
    weight_tile: dict           # см. 7.4
    report_state: str           # none | fresh | stale


async def compute_synergy_readiness(
    db: AsyncSession,
    user: User,
    period_days: int = 7,
    start_date: date | None = None,
    end_date: date | None = None,
    tz_offset_minutes: int = 0,
) -> ReadinessResult: ...

# PeriodWindow — единственный источник окна для readiness, агрегации и preflight:
# period_days, start_date, end_date, start_dt, end_dt, effective_days, active_dates
```

```python
# app/services/body_metrics.py

async def record_weight(
    db, user,
    weight_kg: float | None = None,
    direction: str | None = None,
    measured_on: date | None = None,
    source: str = "manual",
    tz_offset_minutes: int = 0,
) -> BodyMeasurement
async def get_weight_points(db, user_id, start_date, end_date) -> list[BodyMeasurement]
async def resolve_weight_series(db, user_id, window, required_weight_points) -> WeightSeries
def compute_weight_trend(points) -> float | None
def compute_qualitative_trend(points) -> str | None
def compute_adaptive_tdee(points, avg_period_calories, coverage) -> float | None
def compute_weight_intake_mismatch(points, user, avg_period_calories, coverage) -> bool
```

```python
# app/services/ai_synergy_service.py

async def _aggregate_period_data(
    db, user, window: PeriodWindow, readiness: ReadinessResult | None = None,
) -> Dict[str, Any]:
    # 1. meals query в day_bounds_utc, фильтр валидного приёма, группировка local_day_of
    # 2. workouts + exercises + completed sets (только is_completed)
    # 3. weight series / weight_intake_mismatch
    # 4. nutrition/workout/weight coverage
    # 5. data_quality flags
    # 6. агрегаты по валидным приёмам/валидным тренировкам
```

### 8.4. API readiness

```http
GET /api/v1/ai/synergy/readiness?period_days=7&tz_offset=-180
```

Для custom: `?start_date=2026-12-01&end_date=2026-12-14&tz_offset=-180` (валидация по 5.5). Даты `start_date/end_date` аналогично передаются в `GET /ai/synergy`.

```json
{
  "status": "locked",
  "readiness": 74,
  "confidence": 68,
  "report_state": "none",
  "period": {
    "days": 7, "start": "2026-12-08", "end": "2026-12-14",
    "effective_days": 7, "tz_offset_minutes": -180
  },
  "blocks": [
    {"key": "nutrition", "label": "Питание", "current": 6, "required": 7, "unit": "дней", "valid": false, "reason": "Нужен ещё 1 день с 3+ приёмами"},
    {"key": "training", "label": "Тренировки", "current": 2, "required": 3, "unit": "сессий", "valid": false, "reason": "Нужна ещё 1 валидная тренировка"},
    {"key": "weight", "label": "Вес", "current": 2, "required": 3, "unit": "взвешиваний", "valid": false, "reason": "Нужно ещё 1 взвешивание"}
  ],
  "checklist": [
    {"key": "nutrition", "label": "Добавить приём пищи", "action": "add_meal"},
    {"key": "training", "label": "Добавить тренировку", "action": "add_workout"},
    {"key": "weight", "label": "Добавить вес", "action": "add_weight"},
    {"key": "checkin_workouts", "label": "Тренировался, но не записывал", "action": "unlogged_workouts"},
    {"key": "checkin_meals", "label": "Ел, но не вносил", "action": "unlogged_meals"},
    {"key": "pause", "label": "Пауза / болезнь", "action": "start_pause"}
  ],
  "hint": "Питание: 6 из 7 дней. Тренировки: 2 из 3. Вес: 2 из 3.",
  "data_quality": {
    "app_active": true,
    "last_seen_at": "2026-12-14T09:12:00Z",
    "nutrition_coverage": 0.86,
    "training_coverage": 0.67,
    "weight_coverage": 0.67,
    "unlogged_workouts": false,
    "unlogged_meals": false,
    "duplicate_workouts": false,
    "suggested_checkin": "unlogged_workouts"
  },
  "weight_series": {
    "points": 3,
    "exact_points": 3,
    "direction_points": 0,
    "start_kg": 82.6,
    "end_kg": 82.0,
    "trend_kg_week": -0.6,
    "weight_confidence": 1.0
  },
  "weight_tile": {
    "due": false,
    "reason": null,
    "last_weight_kg": 82.4,
    "last_measured_on": "2026-12-12",
    "snoozed_until": null
  }
}
```

- `checklist` содержит только применимые действия (незакрытые блоки + checkin/pause; для `insufficient_activity` — «Начать вести дневник»); фронт рендерит элементы по `action`, а не хардкодит 6 кнопок.
- `data_quality.suggested_checkin`: `unlogged_workouts`, если в периоде нет валидных тренировок и `app_active`, иначе `unlogged_meals`, если нет валидных приёмов и `app_active`, иначе `null`.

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

Порядок проверок в `POST /ai/synergy`:

1. rate limit (`_enforce_rate_limit`) и PRO-гейт (`can_use_combined_ai` + `raise_limit`) — как сейчас;
2. построить `PeriodWindow` (preset/custom, timezone);
3. `readiness = await compute_synergy_readiness(...)`; если `readiness.status != "ready"` → `409` (LLM и чтение кэша не происходят); `stale`/старый отчёт на `409` не влияет;
4. только после `ready` — `run_ai_synergy(..., window=window, readiness=readiness)`; внутри `run_ai_synergy` повторная проверка readiness — для API-клиентов и гонок (исключение `SynergyNotReady` маппится в `409`);
5. `force` не обходит шаг 3; при `ready` он только снимает 7-дневный cooldown, 5-минутный floor сохраняется.

- Free-пользователь получает `raise_limit` до расчёта readiness.
- `409` не ломает фронт: он сначала запрашивает readiness и не вызывает POST, если не готово; на всякий случай actions обрабатывают `409` обновлением readiness и открытием checklist.
- В `GET /ai/synergy/readiness` и `POST /ai/synergy/checkin` также проверяются PRO-гейт/авторизация.

### 8.6. Кэш и cooldown

- Полный отчёт хранится в `period_summaries`, как сейчас; в строку пишутся `period_days`, `readiness`, `confidence`; в `payload_json` — `weight`, `confidence`, `data_quality`, `status`.
- `_get_latest_synergy(db, user_id, period_type, period_days=None, start_date=None, end_date=None)`:
  - для preset фильтрует `PeriodSummary.period_days == period_days` (7/14/30 — разные окна);
  - legacy-строки после миграционного backfill получают `period_days` из payload/дат; строки с `NULL` не подставляются под несовпадающий `period_days` (7-дневный запрос никогда не получает legacy 14-дневный отчёт);
  - custom — как раньше, по `period_type='custom'` + точным `start_date/end_date`.
- `GET /ai/synergy` принимает `period_days: int | None = None` (7/14/30) или `start_date/end_date` для custom; legacy `period_type` поддерживается для обратной совместимости (используется, только если `period_days`/даты не заданы).
- `POST /ai/synergy`:
  - если есть полный отчёт за этот `period_days` и прошло <7 дней — вернуть кэш (только после успешного preflight `ready`);
  - если отчёт старый/другой период — генерировать;
  - `force` и 5-минутный floor оставить;
  - если данные изменились и readiness стал `locked` — POST возвращает `409`, но `GET /ai/synergy` по-прежнему отдаёт сохранённый отчёт (доступен через «Посмотреть прошлый отчёт»).
- Черновик/превью не генерируем и не сохраняем в `period_summaries`: в `locked` отдаём только детерминированные `blocks`/`hint`/`checklist` без LLM.

---

## 9. Отчёт и LLM

### 9.1. Что добавить в `aggregated`

```json
{
  "period_summary": {
    "days_analyzed": 7,
    "effective_days": 7,
    "period_days": 7,
    "readiness": 100,
    "confidence": 93,
    "data_quality": {
      "nutrition_coverage": 0.86,
      "training_coverage": 1.0,
      "weight_coverage": 1.0,
      "unlogged_workouts": false,
      "unlogged_meals": false,
      "duplicate_workouts": false,
      "weight_intake_mismatch": false
    },
    "nutrition": {
      "valid_days": 6,
      "avg_logged_calories": 2490,
      "avg_period_calories": 2134,
      "avg_daily_calories": 2490,
      "avg_daily_protein_g": 135,
      "avg_daily_carbs_g": 250,
      "avg_daily_fat_g": 80,
      "fiber_g_per_1000_kcal": 8.0,
      "sugar_pct": 0.06,
      "sodium_mg": 2250
    },
    "workouts": {
      "valid_workouts": 3,
      "total_workouts": 4,
      "avg_duration_min": 52,
      "avg_workout_duration_min": 52,
      "total_tonnage_kg": 12400,
      "tonnage_trend_pct": null,
      "sets_per_muscle_group": {"Грудь": 9, "Спина": 12},
      "muscle_groups_hit": {"Грудь": 2, "Спина": 3},
      "avg_rpe": 7.4
    },
    "weight": {
      "points": 3,
      "exact_points": 3,
      "direction_points": 0,
      "start_kg": 82.4,
      "end_kg": 82.0,
      "trend_kg_week": -0.3,
      "qualitative_trend": null,
      "adaptive_tdee": 2600,
      "weight_confidence": 1.0
    }
  }
}
```

Определения агрегатов (все — по валидным приёмам/валидным тренировкам из раздела 5):

- `days_analyzed = period_days` (inclusive длина окна), `effective_days` — активные дни без `pause`/`sick`;
- `avg_logged_calories = total_kcal / days_with_valid_meals` (старый ключ `avg_daily_calories` остаётся алиасом того же значения для совместимости);
- `avg_period_calories = total_kcal / effective_days`;
- `avg_daily_protein_g/carbs_g/fat_g = total_* / days_with_valid_meals` (как раньше);
- `fiber_g_per_1000_kcal = total_fiber_g / total_kcal * 1000` (`null`/0 при `total_kcal <= 0`);
- `sugar_pct = total_sugar_g * 4 / total_kcal` — доля энергии свободного сахара 0..1 (`null` при `total_kcal <= 0`);
- `sodium_mg = total_sodium_mg / effective_days` — среднее на активный день;
- `avg_duration_min`, `avg_workout_duration_min` (алиас) — по валидным сессиям; `sets_per_muscle_group` — см. 5.3;
- **старые ключи `avg_daily_calories`, `avg_workout_duration_min`, `muscle_groups_hit`, `avg_meal_quality_score`, `calorie_target_adherence_pct`, `protein_target_adherence_pct`, `meals_logged_count`, `days_with_meals` сохраняются** (промпт, `_synergy_score_ceiling`, metrics_snapshot и legacy-отчёты продолжают работать); новые ключи — дополнительные;
- `tonnage_trend_pct` — `None`, если одну из половин нельзя посчитать; в JSON/промпте это `null` (не `0.0`).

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

Исправить `_synergy_score_ceiling` целиком (не только один `if`):

```python
valid_workouts = work.get("valid_workouts", work.get("total_workouts", 0)) or 0
tonnage_trend_pct = work.get("tonnage_trend_pct")  # может быть None
days_analyzed = period.get("days_analyzed", 14) or 14
# цена калорийности: берём avg_daily_calories (алиас avg_logged_calories),
# чтобы не менять поведение скоринга; coverage отдельно отражается в quality-правилах
avg_calories = nut.get("avg_daily_calories", nut.get("avg_logged_calories", 0)) or 0
tonnage_known = tonnage_trend_pct is not None

if is_gain and valid_workouts == 0:
    return 2
if tonnage_known and days_analyzed >= 14 and tonnage_trend_pct <= 0:
    ceiling = min(ceiling, 7)

# Все сравнения динамики тоннажа должны быть None-safe:
# is_excellent: ... and tonnage_known and tonnage_trend_pct > 2
# good balance: ... and tonnage_known and tonnage_trend_pct > 0
```

- `None` не равен `0`; не капать за отсутствие динамики, если её нельзя посчитать; условия `is_excellent`/`good balance` при `None` дают `False`.
- Явно обновить `metrics_snapshot["tonnage_trend"]`: при `None` писать `"—"` (строка), иначе `f"{pct:+.1f}%"` — иначе `f"{None:+.1f}%"` падает с `TypeError`. Фронт 10.8 показывает `—`.
- Для полного отчёта readiness уже гарантирует минимум тренировок, поэтому потолок не должен наказывать за «1 тренировку».
- `avg_daily_calories`/`avg_daily_protein_g`/`weight_kg` в существующих тестах и `test_prompt_registry` продолжают работать благодаря алиасам.

### 9.4. Confidence

Считать на сервере (целое 0–100):

```python
N = min(1, valid_nutrition_days / effective_days)
W = min(1, weight_points / required_weight_points)
if "training" in excluded_blocks:
    base = (0.50*N + 0.20*W) / 0.70    # веса перераспределены, как в readiness
else:
    T = min(1, valid_workouts / required_workouts)
    base = 0.50*N + 0.30*T + 0.20*W

penalty = 1.0
if duplicate_workouts: penalty *= 0.95
if weight_series.used_legacy_anchor: penalty *= 0.97
if weight_series.direction_points > 0: penalty *= 0.95
confidence = max(0, min(100, round(100 * base * penalty)))
```

- confidence — **справочная метрика качества** (для бейджа, `data_quality` и промпта), а не второй гейт: полный отчёт разрешён только при `status == "ready"`, поэтому при `ready` confidence обычно `>= 85`;
- пороги для UI: `>=75` — высокая; `50–74` — средняя; `<50` — низкая (показываем бейдж «низкая уверенность», но не блокируем отдельно — блокировка уже по `status != "ready"`);
- `confidence` — `integer` в БД и API; добавить в `AISynergyResponse`, `AISynergySavedResponse` и `payload_json`.

### 9.5. Схемы

`AISynergyResponse` (добавить поля; `period_days` default меняется на 7):

```python
status: str = "ready"
readiness: int = 100
confidence: int = 0
data_quality: Dict[str, Any] = {}
weight: Optional[Dict[str, Any]] = None
# weight = {"points": int, "start_kg": float|null, "end_kg": float|null,
#           "trend_kg_week": float|null, "qualitative_trend": str|null,
#           "adaptive_tdee": float|null}
```

`AISynergySavedResponse`:

```python
readiness: Optional[int] = None
confidence: Optional[int] = None
data_quality: Optional[Dict[str, Any]] = None
weight: Optional[Dict[str, Any]] = None   # читается из payload_json сохранённого отчёта
```

Новые readiness/checkin схемы (`app/schemas/ai_synergy.py`):

```python
class SynergyReadinessBlock(BaseModel):
    key: Literal["nutrition", "training", "weight"]
    label: str
    current: int
    required: int
    unit: str
    valid: bool
    reason: str

class SynergyChecklistItem(BaseModel):
    key: str
    label: str
    action: Literal["add_meal", "add_workout", "add_weight",
                    "unlogged_workouts", "unlogged_meals", "start_pause", "start_diary"]

class SynergyWeightTile(BaseModel):
    due: bool
    reason: Optional[Literal["no_weight", "interval_elapsed", "only_weight_missing"]] = None
    last_weight_kg: Optional[float] = None
    last_measured_on: Optional[date] = None
    snoozed_until: Optional[date] = None

class AISynergyReadinessResponse(BaseModel):
    status: Literal["locked", "ready", "paused", "insufficient_activity"]
    readiness: int = 0
    confidence: int = 0
    report_state: Literal["none", "fresh", "stale"] = "none"
    period: dict
    blocks: list[SynergyReadinessBlock]
    checklist: list[SynergyChecklistItem]
    hint: str
    data_quality: dict
    weight_series: Optional[dict] = None
    weight_tile: SynergyWeightTile

class SynergyCheckinRequest(BaseModel):
    kind: Literal["unlogged_workouts", "unlogged_meals", "pause", "sick",
                 "injury", "resume", "weight_snooze"]
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    note: Optional[str] = None
    period_days: Optional[int] = None
    tz_offset: Optional[int] = None
    # model_validator: end_date >= start_date; weight_snooze требует note in later|lazy

class SynergyCheckinResponse(BaseModel):
    ok: bool = True
    event: Optional[dict] = None
    snoozed_until: Optional[date] = None
```

`AISynergyVerdict` не ломать: `overall_score` остаётся float. `resolved` ответ `GET /ai/synergy` должен возвращать `weight`/`confidence`/`data_quality` из `payload_json`, а для legacy-отчётов — дефолты (`None`/`{}`).

---

## 10. Frontend

### 10.1. Состояние

`static/js/nutrition.js`:

```js
aiSynergy: {
    period: '7',
    customRange: { start: '', end: '' },
    result: null,
    readiness: null,          // ответ GET /ai/synergy/readiness как есть
    readinessLoading: false,
    running: false,
},
weightTile: {
    // заполняется из readiness.weight_tile, фронт не пересчитывает due сам
    due: false,
    reason: null,
    lastWeight: null,
    lastMeasuredOn: null,
    snoozedUntil: null,
    draftWeight: null,
    direction: null,
}
```

**Жизненный цикл readiness на фронте**

`loadAiSynergyReadiness()` вызывается:

- при инициализации/рендере day-view для PRO-пользователя (`is_premium === true`); для Free не вызывается вообще;
- при смене периода/кастомного диапазона;
- после сохранения/удаления приёма пищи (в т.ч. после завершения анализа фото), сохранения тренировки/подхода, сохранения веса, checkin, паузы/возврата;
- после `409 synergy_not_ready` от `POST /ai/synergy`.

Пока readiness грузится, плитка показывает стабильную заглушку без прыжка высоты; ошибка сети не рушит страницу (оставляем прошлый readiness/скрываем прогресс, показываем toast/повтор). При смене периода сбрасываем старый `readiness`, чтобы не показать прогресс чужого окна.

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
- 3 строки прогресса (только не исключённые травмой блоки);
- одна подсказка `hint` (не «предварительный отчёт»);
- кнопки рендерятся из `readiness.checklist` по `action` (`add_meal`, `add_workout`, `add_weight`, `unlogged_workouts`, `unlogged_meals`, `start_pause`, `start_diary`), а не хардкодятся списком;
- для `pause/sick/injury` — выбор даты начала/окончания (по умолчанию сегодня, «бессрочно» = `end_date: null`), для `resume` — кнопка «Вернуться»; для `pause`-статуса показываем «Пауза до <end_date>» или «Бессрочная пауза»;
- если `report_state != "none"` — вторичная кнопка «Посмотреть прошлый отчёт»;
- после действия — перезагрузка readiness и плитки (после `resume` — и веса/тренировок).

### 10.4. Weight tile

`Components.weightTile({ lastWeight, lastMeasuredOn, due, reason, snoozedUntil })`:

- живёт в `actionStackSlot` **между `addMealActionCard()` и `dailySummaryHtml`**;
- показывается только при `readiness.weight_tile.due === true` (сервер уже учёл интервал 3/5/7, отсутствие веса, «не хватает только веса» и snooze);
- `reason="no_weight"` — «Укажи стартовый вес»; `reason="only_weight_missing"` — «Для отчёта не хватает только веса»;
- предыдущий `lastWeight` подставляется в поле;
- кнопки `−` / `+` меняют на 0,1 кг (долгое нажатие — 0,5 кг);
- чипы «Ниже / Так же / Выше» — если точный вес неизвестен;
- «Готово» сохраняет (`POST /users/me/weight` с `measured_on=local today` и `tz_offset`);
- «Позже» — `POST /ai/synergy/checkin {kind:'weight_snooze', note:'later', tz_offset}` и скрыть до `snoozed_until`;
- «Мне лень» — `POST /ai/synergy/checkin {kind:'weight_snooze', note:'lazy', tz_offset}` и скрыть на 3 дня;
- если выбрано только направление, сохраняется `direction`, а не выдуманный вес;
- после сохранения/снуза — перезагрузка readiness (и `GET /users/me`/локального веса, если он обновился);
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

- default `'7'` (поменять везде: `nutrition.js`, дефолты компонентов, `aiSynergyFilters`, `aiSynergySleepModal`, `aiSynergyModal`, `aiSynergyResultFromSaved`);
- note: «Отчёт обновляется раз в 7 дней»;
- при смене периода — перезагрузка readiness и saved report;
- **ключи кэша/cooldown/снимков привязать к `period_days`**:
  - `aiSynergyReportEndpoint()` для preset: `/ai/synergy?period_days=${period}&tz_offset=...`; для custom — `?period_type=custom&start_date=...&end_date=...&tz_offset=...`;
  - `aiSynergySnapshotKey()` — `synergy_snapshot:${userId}:${period}` (для custom — с датами), а не `week`;
  - в `aiSynergyModal` `samePeriod` сравнивает `period_days === selected period` (или точные даты для custom), а не `period_type === 'week'`;
  - запрос readiness — `/ai/synergy/readiness?period_days=7&tz_offset=...` (для custom — с start/end);
  - иначе 7- и 14-дневные отчёты снова будут конфликтовать в localStorage и cooldown.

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
case 'synergy-resume-pause':
    await Nutrition.saveSynergyCheckin('resume');
    break;
```

Изменить:

- `launch-ai-synergy`:
  ```js
  const readiness = Nutrition._state.aiSynergy.readiness;
  const status = readiness?.status;
  if (status !== 'ready') {
      Nutrition.openAiSynergyChecklist();
      return;
  }
  // existing sleep modal (stale не статус: при ready старый отчёт просто обновляем)
  ```
- `open-ai-synergy-modal` (клик по плитке/«Посмотреть отчёт»):
  - если есть `result` — открыть модалку отчёта;
  - иначе если `status === 'ready'` — открыть запуск (sleep sheet);
  - иначе — checklist.
- `reanalyze-ai-synergy`:
  - если `readiness.status !== 'ready'` — checklist/toast, POST не вызывать;
  - при `409 synergy_not_ready` (например, данные удалили между запросами) — обновить readiness, закрыть/перерисовать модалку, открыть checklist, показать toast.
- пресеты `7/14/30`: `getAiSynergyRequestData()` возвращает `{ period_days }`; custom — `{ start_date, end_date }`.

### 10.8. Отчёт

`Components.aiSynergyModal`:

- добавить строку «Вес» из `result.weight` (не из verdict):
  ```
  Вес   82.4 → 82.0   −0.4 кг   −0.3 кг/нед
  ```
  если `trend_kg_week === null` — «—» и качественный тренд/«нет данных»; если точек мало — «по записям»;
- добавить бейдж confidence рядом со score;
- добавить блок «Качество данных», если есть флаги (`unlogged_*`, `duplicate_workouts`, `nutrition_coverage < 0.7`, `weight_intake_mismatch`);
- если `metrics_snapshot.tonnage_trend` null/`'—'` — показывать «—», не «+0.0%»;
- footer (порядок проверок):
  1. пустой отчёт (`!result?.verdict`):
     - `readiness.status === 'ready'` → «Запустить анализ»;
     - иначе → «Дозаполнить данные» (checklist);
  2. отчёт есть:
     - `readiness.status !== 'ready'` → «Дозаполнить данные» (checklist);
     - cooldown активен → disabled «Доступно после …»;
     - иначе → «Пересчитать».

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
| Силовая 899 сек | Не валидна |
| Силовая 900 сек, 3 упражнения, 6 завершённых подходов с повторами | Валидна |
| Кардио 599 сек | Не валидно |
| Кардио 600 сек, 1 упражнение (`duration_only`/`duration_distance`) | Валидно |
| Смешанная сессия | Проверяется как силовая (900 сек, 3 упр., 6 подходов) |
| 2 тренировки в один день | Максимум 2 валидных, третья не считается |
| Дубли тренировок | Дедуп по template/name + 5 мин, остаётся ранняя; `duplicate_workouts=true`, confidence ниже |
| Растяжка/мобилити | В MVP отдельного правила нет (нет признака в данных) |
| Вес только в конце | Нет старта → вес не анализируем |
| Вес один раз | Нет тренда, блок не закрыт |
| Две точные точки в разные дни | Тренд считается по slope, не `null` |
| Пользователь не знает точный вес | `direction`-точка: считается для гейта, `weight_confidence` ниже, adaptive TDEE не считаем |
| «Мне лень» | Плитка скрыта на 3 календарных дня включая сегодня (`snoozed_until = today + 3`) |
| «Позже» | Плитка скрыта до завтра (`snoozed_until = today + 1`) |
| Отпуск/болезнь | Дни `pause`/`sick` исключаются из активных, пороги/coverage пересчитываются по `effective_days`; если пауза ≥50% периода или активных <3 — `status='paused'` |
| Травма | `injury` исключает только тренировочный блок; питание/вес не сжимаются; если тренировочных дней <3 — блок исключён, веса readiness перераспределены |
| Смена единиц | нормализация кг |
| Часовой пояс | `day_bounds_utc` + `local_day_of`, `tz_offset` в readiness/weight/checkin |
| Удаление записи | readiness пересчитывается (кроме удаления веса — в MVP нет DELETE weight) |
| Отчёт старше 7 дней | `report_state='stale'`, не статус readiness; при `ready` CTA «Обновить отчёт» |
| Пользователь врёт | confidence и data quality, без обвинений |
| `unlogged_*` | не меняет `valid_*`/`readiness`, только формулировки/data_quality/confidence-подсказки |

---

## 12. Тесты

### 12.1. Новые unit-тесты

`tests/test_synergy_readiness.py`:

- `MIN_MEALS_PER_DAY=3`: 2 приёма — невалидно, 3 — валидно;
- день с 3 приёмами, но один `FAILED` — невалиден; приёмы без фото/с калорией вне `(0, 5000)` не считаются;
- 7-дневный чекпоинт: 6/7 дней — `locked`, 7/7 — `ready` по блоку питания;
- силовая 899 сек — невалидна, 900 + 3 упражнения + 6 завершённых подходов с reps — валидна; `is_completed=False` подходы не считаются;
- кардио 599 сек — невалидно, 600 сек + 1 cardio-упражнение + заполненный подход — валидно; смешанная сессия проверяется по силовой ветке;
- 6 тренировок за последние 3 дня (по 2/день) не закрывают 14-дневный период из-за распределения, хотя `valid_workouts=6`;
- 7 тренировок за 3 дня: третья в день отсекается, тоже не закрывает;
- дубль `template_id`/`name` в пределах 5 минут считается одной, `duplicate_workouts=true`;
- readiness 99 → `locked`, 100 при невалидном distribution → `readiness <= 99` и `locked`; 100/ready только при всех valid-блоках;
- weight anchor за 10 дней — учитывается, за 11 — нет; boundary 10 включён;
- `direction`-точка считается для readiness, но не для adaptive TDEE и точного тренда;
- timezone: период на границе суток по `local_day_of`, `days_analyzed` inclusive, default 7;
- пауза: исключает дни, пересчитывает `effective_days`/пороги/coverage; пауза ≥50% или <3 активных дней → `paused`; 1 день болезни в 7-дневном периоде не делает `ready` недостижимым; `injury` исключает только тренировочный блок; `resume` закрывает паузу;
- stale-отчёт: readiness `status='ready'`, `report_state='stale'`, preflight разрешён;
- `no_data` + `last_seen_at` в периоде → `locked` + `suggested_checkin`; вне периода → `insufficient_activity`;
- конфликт 7/14: `_get_latest_synergy` не отдаёт 14-дневный отчёт на запрос 7 дней, legacy backfill проверяется.

`tests/test_body_measurements.py`:

- upsert одного дня (manual→direction и обратно);
- профиль создаёт `source='profile'`, `measured_on` из локальной даты/tz;
- тренд по 3 точкам (регрессия) и по 2 точкам (slope); `None` при <2 точках или одинаковом дне;
- adaptive TDEE использует `avg_period_calories`; не считается при coverage <0.70 / span <7 / direction-only;
- `weight_intake_mismatch` включается только при span >=14, coverage>=0.70, наличии estimated_tdee;
- `direction='down'` без веса сохраняется как approximate;
- нет anchor → нет старта; legacy anchor снижает `weight_confidence`;
- вес вне диапазона/будущая дата/оба поля сразу/пустой запрос — ошибка;
- `weight_jump` при разнице >1 кг с предыдущим днём;
- `POST/GET /users/me/weight` обновляет `users.weight_kg` только для самого свежего точного веса;
- плитка веса: due через 3/5/7 дней, «не хватает только веса», snooze «Позже» — до завтра, «Мне лень» — на 3 дня, snooze важнее only_weight_missing.

### 12.2. Обновить существующие

`tests/test_ai_synergy_rules.py`:

- `_aggregate_period_data` теперь принимает `PeriodWindow` и делает больше запросов; обновить `_Session`/`_Result` фикстуры и `len(statements)`; `run_ai_synergy` preflight тоже добавляет запросы — мокать readiness;
- `tonnage_trend_pct` теперь `None`, а не `0.0`, когда половина пуста; `metrics_snapshot.tonnage_trend == "—"`;
- `_synergy_score_ceiling`: `None`-safe сравнения, `valid_workouts`, `is_gain` кейс;
- prompt содержит readiness/data quality/weight; обновить `tests/snapshots/synergy_default.txt` и `synergy_persona_custom.txt` (и `tests/test_prompt_registry.py` при необходимости);
- `_validate_synergy` не ломается;
- дефолт `period_days` в тестах/схемах — 7.

`tests/api_surface.json`:

- regenerate после новых эндпоинтов:
  ```bash
  .venv/bin/python - <<'PY'
  ...
  PY
  ```
  (команда из docstring `tests/test_api_surface.py`).

### 12.3. Integration

- `GET /ai/synergy/readiness` для 7/14/30 и custom (включая `weight_tile`, `confidence`, `report_state`); Free → `raise_limit`.
- `POST /ai/synergy` при locked → 409 (в т.ч. с `force=true`), LLM не вызывается; при ready → 200; кэш 7/14 не смешивается; `GET /ai/synergy` отдаёт legacy/старый отчёт с `weight=None`.
- `POST /users/me/weight` → readiness пересчитан, upsert в тот же день.
- `PATCH /users/me/anthropometrics` → создана точка `source='profile'`.
- `POST /ai/synergy/checkin` → `unlogged_*` не меняет valid/readiness; `pause/sick` пересчитывают effective days; `resume` закрывает; `weight_snooze` возвращает `snoozed_until`, readiness `weight_tile.due=false`.
- `GET /users/me/weight` — coverage/TDEE/confidence/weight_jump.
- Миграция: upgrade/backfill `period_days`/downgrade/upgrade на тестовой БД.

### 12.4. E2E

`tests/e2e/test_synergy_gate.py`:

1. PRO-пользователь с пустыми данными видит `locked` и чек-лист.
2. Добавляет вес через sheet → строка «Вес» обновляется.
3. Добавляет тренировки/приёмы (фикстуры) → `ready`.
4. Кнопка запускает анализ, модалка открывается.
5. Free-пользователь видит premium-блок, readiness не считается.

### 12.5. Команды

```bash
.venv/bin/python -m pytest tests/test_synergy_readiness.py tests/test_body_measurements.py tests/test_ai_synergy_rules.py -q
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check app tests
.venv/bin/python -m mypy app
```

---

## 13. Этапы внедрения

### Этап 0. Спецификация

- [x] Изучить проект.
- [x] Зафиксировать расхождения.
- [x] Приёмы: 3+ в день, для 7 дней — все активные дни; для 14/30 — 85% активных дней; пороги от `effective_days`.
- [x] Период по умолчанию: 7 дней; custom минимум 3 активных дня.
- [x] Статусы readiness: `locked | ready | paused | insufficient_activity`; `stale` — отдельный `report_state`; `preview` убран.
- [x] Вес: плитка между кнопкой фото и итогами дня; интервал 3/5/7 дней; контракт `weight_tile` на сервере.
- [x] Вес: «Мне лень» — 3 дня, «Позже» — до завтра; можно отметить только направление.
- [x] Пауза/болезнь исключают дни; травма — только тренировочный блок; `resume` закрывает паузу.
- [x] Конфиденциальность/валидность: кардио 600 vs силовая 900, дедуп/лимит 2 в день, растяжка не выделяется в MVP.
- [x] Совместимость агрегатов: старые ключи сохранены, новые добавлены; `None`-безопасный ceiling/metrics.
- [x] Решены открытые вопросы: weight DELETE не в MVP; `force` не обходит preflight.

### Этап 1. Данные и readiness (backend)

- [ ] Модели `BodyMeasurement`, `SynergyEvent`.
- [ ] Поля `PeriodSummary` (`period_days`, `readiness`, `confidence` integer).
- [ ] Миграция 034 + backfill `period_days` + seed legacy weight (фильтр 30–300).
- [ ] `body_metrics.py` (upsert, тренд, TDEE, mismatch, weight_tile).
- [ ] `synergy_events.py` (pause/sick/injury/resume, unlogged, snooze).
- [ ] `synergy_readiness.py` (`PeriodWindow`, validity, distribution, effective days, statuses, hint, confidence).
- [ ] `GET /ai/synergy/readiness` (PRO-гейт, `weight_tile`, `report_state`, `confidence`).
- [ ] `POST /users/me/weight`, `GET /users/me/weight`; синхронизация `users.weight_kg`.
- [ ] `PATCH /users/me/anthropometrics` + `PATCH /users/me` пишут вес; `AnthropometricsUpdate.measured_on/tz_offset`; `profile/anthro.js`.
- [ ] `POST /ai/synergy/checkin` (все kind + resume + snooze).
- [ ] Unit-тесты.

**Приёмка:** readiness корректен на фикстурах (включая паузы/травму/stale/timezone); миграция up/down/backfill проходит; weight/checkin API соответствуют контрактам.

### Этап 2. Гейт и агрегация

- [ ] Preflight в `POST /ai/synergy` (до кэша и LLM; `force` не обходит).
- [ ] `PeriodWindow` в `run_ai_synergy` и `_aggregate_period_data`; `period_days` в `PeriodSummary`/`_get_latest_synergy`; legacy backfill-фильтр.
- [ ] Timezone fix в `_aggregate_period_data` (выборка по `day_bounds_utc`, группировка `local_day_of`, inclusive `days_analyzed`).
- [ ] Фильтр `is_completed` для подходов; валидация кардио/силовой; дедуп/лимит 2 в день; агрегаты по valid.
- [ ] `tonnage_trend_pct = None` + None-safe `_synergy_score_ceiling` + `metrics_snapshot.tonnage_trend='—'`.
- [ ] `valid_workouts`, `valid_nutrition_days`, `weight`, новые nutrient-агрегаты и алиасы старых ключей.
- [ ] `data_quality` и confidence.
- [ ] Prompt update + версия + снапшоты.
- [ ] Locked hint/checklist (без LLM; не preview).

**Приёмка:** locked не вызывает LLM и возвращает 409; ready вызывает; старые отчёты читаются; метрики/промпт не падают на None; 7/14 не конфликтуют.

### Этап 3. Frontend

- [ ] State readiness/weightTile + жизненный цикл загрузки.
- [ ] Плитка с прогресс-барами (без эмодзи), учёт `report_state`.
- [ ] Checklist sheet из `readiness.checklist` (+ даты паузы/resume).
- [ ] Weight tile из `weight_tile` + weight sheet.
- [ ] 7 дней в фильтрах + ключи кэша/cooldown по `period_days`; дефолт 7 везде.
- [ ] Preflight в actions + обработка 409.
- [ ] Вес, confidence, data quality в модалке; `—` для пустого тоннажа.
- [ ] CSS + SW bump (v102 → v103).
- [ ] E2E.

**Приёмка:** все состояния плитки работают; кнопка не disabled; нет эмодзи; 7/14 не конфликтуют в localStorage/cooldown; профиль передаёт локальную дату веса.

### Этап 4. Крайние случаи и rollout

- [ ] Pause/sick/injury/resume + пересчёт effective дней; checkin `unlogged_*`.
- [ ] Empty period statuses; `insufficient_activity`; stale overlay.
- [ ] API snapshot; обновление снапшотов промптов.
- [ ] Analytics: в проекте нет отдельной продуктовой аналитики/feature-флага — не блокирует MVP; rollout вручную/через деплой (отметить как N/A для текущего репозитория).
- [ ] Rollout 10% → 50% → 100% (если есть инфраструктура флагов; иначе одномоментный релиз с мониторингом ошибок).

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

Закрыты перед реализацией:

1. `DELETE /users/me/weight/{id}` в MVP **не добавляем**; журнал обновляется через upsert, удаление записи веса не требуется для гейта.
2. `force` **не обходит** readiness-preflight: при `status != "ready"` всегда `409`, LLM не вызывается; при `ready` `force` снимает 7-дневный cooldown, 5-минутный floor сохраняется.
3. `stale` — поле `report_state`, не статус readiness; preflight проверяет только `ready`.
4. Custom-период — минимум 3 активных дня, максимум 90 дней; пороги и распределение масштабируются от эффективных дней.
5. Травма исключает только тренировочный блок; пауза/болезнь — дни из всех блоков.
6. Аналитика/feature flag в текущем репозитории отсутствуют — не блокируют реализацию; rollout одномоментный с мониторингом ошибок, при появлении флагов — 10/50/100%.

---

## Приложение A. Карта изменений по файлам

```
app/models/__init__.py
  + BodyMeasurement
  + SynergyEvent
  ~ PeriodSummary: period_days, readiness, confidence
  ~ User: relationships (optional)

app/schemas/__init__.py
  ~ AnthropometricsUpdate: measured_on, tz_offset
  ~ UserUpdate: tz_offset (синхронизация веса)

app/schemas/ai_synergy.py
  + AISynergyReadinessResponse
  + SynergyReadinessBlock
  + SynergyChecklistItem
  + SynergyWeightTile
  + SynergyCheckinRequest / SynergyCheckinResponse
  ~ AISynergyResponse: status, readiness, confidence, data_quality, weight
  ~ AISynergySavedResponse: readiness, confidence, data_quality, weight
  ~ period_days default 7

app/schemas/body_metrics.py
  + WeightMeasurementCreate (ровно один из weight_kg/direction)
  + WeightMeasurementResponse (+ weight_jump)
  + WeightSeriesResponse (+ coverage, confidence)

app/services/synergy_readiness.py
  + constants
  + PeriodWindow
  + validity
  + distribution
  + compute_synergy_readiness
  + build_locked_hint

app/services/body_metrics.py
  + record_weight (upsert, sync users.weight_kg)
  + get_weight_points
  + resolve_weight_series
  + compute_weight_trend
  + compute_qualitative_trend
  + compute_adaptive_tdee (avg_period_calories)
  + compute_weight_intake_mismatch
  + weight_jump / weight_confidence / weight_tile

app/services/synergy_events.py
  + create_event
  + list_events
  + resume_events
  + paused_sick_days / injury_days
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
  + loadAiSynergyReadiness (+ жизненный цикл)
  + openAiSynergyChecklist
  + openSynergyWeightSheet
  + stepWeight
  + setWeightDirection
  + saveSynergyWeight
  + snoozeWeightTile
  + saveSynergyCheckin
  + saveSynergyPause / resume
  ~ period default 7
  ~ period_days in requests / snapshot keys / samePeriod
  ~ local-day + tz_offset для веса

static/js/profile/anthro.js
  ~ передавать measured_on (локальная дата) и tz_offset в PATCH anthropometrics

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
  ~ update (PeriodWindow, preflight, None-safe, default 7)

tests/test_prompt_registry.py + tests/snapshots/synergy_default.txt / synergy_persona_custom.txt
  ~ regenerate после изменения промпта/агрегатов

tests/test_manual_nutrition_targets.py
  ~ не сломать PATCH anthropometrics с новыми optional-полями

tests/test_synergy_readiness.py
  + new

tests/test_body_measurements.py
  + new

tests/e2e/test_synergy_gate.py
  + new (optional MVP)
```

---

## Приложение B. Чек-лист приёмки

- [ ] Free-пользователь видит premium-блок, readiness не считается; readiness/checkin/POST возвращают `raise_limit`.
- [ ] PRO-пользователь с пустыми данными видит `locked`, а не отчёт.
- [ ] День с 2 приёмами не валиден; с 3 — валиден; без фото/с калориями вне (0,5000) не считается.
- [ ] 6 из 7 дней с 3+ приёмами дают `locked`, 7 из 7 — закрывают блок питания.
- [ ] Силовая 1 минута / 1–2 упражнения не валидна; 899 сек невалидна, 900 сек + 3 упр. + 6 завершённых подходов валидна; `is_completed=False` не считается.
- [ ] Кардио 599 сек невалидно, 600 сек валидно; смешанная сессия проверяется как силовая.
- [ ] 6/7 тренировок за 3 дня (с учётом лимита 2/день) не закрывают 14-дневный период.
- [ ] Дубли в пределах 5 минут считаются одной, выставляют `duplicate_workouts`.
- [ ] `readiness` не показывает 100% при `locked` (кап 99); 99 → locked, 100 + все valid → ready.
- [ ] Вес: anchor до 10 дней включён, 11 — нет; `start_kg`/`end_kg` по правилам 7.2; две точные точки дают тренд.
- [ ] Adaptive TDEE использует `avg_period_calories`; direction-only не участвует; `weight_intake_mismatch` только при span>=14/coverage>=0.70.
- [ ] Плитка веса стоит между кнопкой добавления фото и итогами дня; `weight_tile` приходит с сервера.
- [ ] Плитка появляется через 3/5/7 дней (7/14/30), при «не хватает только веса» — вне очереди; snooze важнее триггера.
- [ ] «Мне лень» скрывает плитку на 3 календарных дня, «Позже» — до завтра; возвращается `snoozed_until`.
- [ ] Направление «ниже/так же/выше» сохраняется как approximate-точка; вес вне 30–300/будущая дата/оба поля — ошибка.
- [ ] Повторный вес в тот же день обновляет, а не дублирует; `users.weight_kg` синхронизируется с самым свежим точным весом.
- [ ] `PATCH /users/me/anthropometrics` (не POST) создаёт точку; профиль передаёт `measured_on`/`tz_offset`.
- [ ] `tonnage_trend` = `—` при малом объёме; `metrics_snapshot` не падает на `None`; ceiling None-safe.
- [ ] В отчёте есть вес, confidence, data quality; старые ключи агрегатов не сломаны.
- [ ] `POST /ai/synergy` при locked возвращает 409 (в т.ч. `force=true`), LLM не вызывается; `GET /ai/synergy` отдаёт прошлый отчёт.
- [ ] 7 и 14 дней не конфликтуют в `period_summaries`, localStorage и cooldown; default 7.
- [ ] `stale` — отдельное поле `report_state`, не статус readiness; при `ready` CTA «Обновить отчёт».
- [ ] Таймзона учитывается в периодах, днях, датах веса и snooze.
- [ ] Пауза/болезнь исключают дни и пересчитывают пороги/coverage; 1 день болезни не блокирует 7-дневный ready; ≥50% или <3 активных дней → `paused`; injury исключает только тренировочный блок; `resume` закрывает паузу.
- [ ] Custom-период: 1–2 активных дня → paused; >90 дней/будущая дата → 422.
- [ ] «Тренировался, но не записывал» / «Ел, но не вносил» меняют формулировку/data_quality, но не разблокируют full и не меняют `valid_*`.
- [ ] В баре нет эмодзи; кнопка не disabled.
- [ ] API snapshot и prompt snapshots обновлены.
- [ ] `pytest`, `ruff`, `mypy` зелёные.
- [ ] Alembic upgrade (с backfill `period_days` и seed) / downgrade / upgrade проходят.
