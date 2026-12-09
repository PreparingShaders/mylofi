# План рефакторинга MyLofi (FastAPI + Vanilla JS PWA)

## 0. Границы и ограничения (соблюдать строго)
- Только анализ/план; реализацию выполняет implementation-агент.
- Без breaking changes: пути API, `response_model`, схемы Pydantic, модели SQLAlchemy/миграции и поведение офлайн-режима (`static/js/db.js`, `sync.js`, `api.js`, `sw.js`) остаются неизменными.
- Никакого косметического рефакторинга: не переименовывать без пользы, не менять библиотеки, не оверинжинирить.
- Проверка после каждого шага: `pytest`, `ruff check .`, `mypy app` (или иные команды из CI), плюс точечная проверка затронутых эндпоинтов и офлайн-сценариев.

---

## 1. Карта проекта и главные проблемы

Стек: FastAPI (async SQLAlchemy 2, Pydantic v2, Alembic), PostgreSQL; фронт — vanilla JS SPA + IndexedDB + Service Worker (офлайн).

Ключевые узкие места (с ссылками):

1. **Транспортный монолит `app/api/v1/routes.py` (2107 строк).** Смешаны зависимости, auth, users, feedback, nutrition, exercise catalog, workouts, AI-coach, WebSocket, synergy. Побочно: `settings = get_settings()` объявлен на строке 1184, но используется раньше (строка 532); локальные `import json` (842, 2059). `app/api/v1/admin.py` импортирует `get_current_admin_user` из `routes.py` (admin.py:24) — риск циклических импортов при разбиении.

2. **N+1 в админке.** `list_users` собирает элементы через `_build_user_item` на каждого пользователя (admin.py:200-205), а тот вызывает `_user_counts` (2 запроса, admin.py:32-47) и `_effective_last_seen` (ещё 2-3 запроса, admin.py:50-95). Итого ~4-5 запросов × N пользователей. `_build_user_item` и `_build_user_detail` (admin.py:98-144) почти дублируют друг друга.

3. **N+1 + отладочный мусор в `get_last_exercise_sets`.** `app/services/workout.py:2050-2098` выполняет запрос на каждую `session_id` в цикле (2070-2084) и содержит `print(...)` (2052, 2064, 2082). Функция вызывается в циклах из `build_workout_session`, `quick_start_workout`, `build_session_exercises_from_template`, `add_exercise_to_session` — N+1 усиливается.

4. **Дублирование логики (DRY).** Разъехавшиеся `_as_utc`/`as_utc`/`utcnow`/`_as_date` в `nutrition.py:54-94`, `workout.py:1315`, `limits.py:52-79`, `schemas/__init__.py:9`, `admin.py:50-95`; `MONTH_LABELS` дважды (`nutrition.py:26`, `workout.py:1312`); логика продления PRO `max(now, existing_expiry)` дублируется в `admin.py:299-307` и `admin.py:503-513`; JSON-парсинг `tags`/`images` рассыпан (`nutrition.py:275`, `admin.py:407`, `routes.py:842`).

5. **Побочные эффекты на read-пути и несогласованность времени.** `load_meals_for_range` на каждом чтении вызывает `fail_stale_meals` (bulk UPDATE + commit, `nutrition.py:354`, `562-614`); наивный `datetime.utcnow()` в `routes.py:634` против aware-времени в остальном коде; `get_period_nutrition_summary` делает 2 запроса (`nutrition.py:739-774`), `get_workout_statistics` — ~6 последовательных запросов (`workout.py:1154-1302`).

Фронт: `static/js/app.js` (1150+ строк) — монолит (auth-жизненный цикл, resume, роутинг, рендер landing со статикой); мёртвые no-op обёртки `readQueue`/`writeQueue`/`processOfflineQueue` в `api.js:479-485,713-715`; `console.log("[DEBUG] ...")` в шапке почти каждого модуля.

---

## 2. Приоритизированный план

### Фаза 1 — High impact / Low risk (безопасные чистки и фиксы)

#### 1.1 Убрать отладочный вывод
- **Файлы:** `app/services/workout.py` (2052, 2064, 2082), `static/js/app.js`, `api.js`, `db.js`, `sync.js` (строки `console.log("[DEBUG] Loaded ...")`), прочие `console.log` в `app.js`.
- **Проблема -> Решение:** `print()`/debug-логи засоряют stdout и раскрывают внутренние id. Удалить `print(...)`, убрать debug-шапки модулей; оставить только осмысленные `logger.*` (уровень WARNING/INFO) при необходимости.
- **Риск и проверка:** минимальный. Проверка: `pytest`, `ruff check .`; убедиться, что в консоли сервера нет `print`.

#### 1.2 Поднять `settings` и убрать локальные `import json`
- **Файлы:** `app/api/v1/routes.py` (1184, 532; 842; 2059), `app/api/v1/admin.py:407`.
- **Проблема -> Решение:** `settings` объявлен после использования; `import json` дублируется внутри функций при наличии верхнего. Перенести `settings = get_settings()` в начало модуля, удалить локальные импорты.
- **Риск и проверка:** нет изменения поведения (имя резолвится в рантайме). Проверка: запуск приложения, `pytest tests/test_auth.py`.

#### 1.3 Устранить наивное время
- **Файлы:** `app/api/v1/routes.py:634`.
- **Проблема -> Решение:** `datetime.utcnow()` (наивный) → aware `datetime.now(timezone.utc)` (как в `nutrition.utcnow`), чтобы `updated_at` не расходился по tz.
- **Риск и проверка:** низкий. Проверка: `PATCH /users/me`, затем `GET /users/me` — `updated_at` корректный.

#### 1.4 Вынести дублирующую логику продления PRO
- **Файлы:** `app/api/v1/admin.py` (299-307, 503-513).
- **Проблема -> Решение:** одинаковый `base = max(now, existing_expiry); expires = base + timedelta(days=...)` в двух местах. Вынести в приватный хелпер `_extend_premium(user, days, now)` и переиспользовать.
- **Риск и проверка:** низкий (чистый вынос). Проверка: `tests/test_feedback.py`, сценарии grant/revoke/extension в админке.

#### 1.5 Консолидировать time/JSON-хелперы (без смены семантики)
- **Файлы:** `app/services/nutrition.py`, `workout.py`, `limits.py`, `schemas/__init__.py`, `admin.py`; новый модуль `app/core/timeutils.py` (или `app/services/_time.py`).
- **Проблема -> Решение:** 4-5 вариантов `as_utc`/`_as_utc`/`_as_date`. Свести к общим функциям, **сохранив обе семантики**: `as_utc(value, tz_offset_minutes=0)` (nutrition) и `as_utc_optional(value)` (workout/limits). Импортировать из общего модуля, локальные обёртки удалить.
- **Риск и проверка:** средний (разные сигнатуры). Проверка: `pytest` (особенно `test_workout_stats_rules.py`, `test_ai_*`), офлайн/часовые сценарии в `tests/`.

### Фаза 2 — Структурный рефакторинг (разделение ответственности)

#### 2.1 Разбить `routes.py` на доменные роутеры
- **Файлы:** `app/api/v1/routes.py` → `app/api/v1/routers/{auth,users,feedback,nutrition,workouts,ai,ws}.py`; `app/main.py` (include_router); новый `app/api/deps.py`.
- **Проблема -> Решение:** монолит 2107 строк. Разнести по доменам **с идентичными путями и `response_model`**; `get_current_user`/`get_optional_current_user`/`get_current_admin_user` вынести в `app/api/deps.py` (устраняет цикл `admin.py → routes.py`). Убрать дублирование извлечения токена в `get_current_user`/`get_optional_current_user`.
- **Риск и проверка:** средний (много перемещений). Проверка: полный `pytest` + e2e (`tests/e2e/`), сверка OpenAPI (`/docs` при `DEBUG=true`) до/после — набор путей и схем не изменился.

#### 2.2 Устранить N+1 в админке
- **Файлы:** `app/api/v1/admin.py` (32-205).
- **Проблема -> Решение:** `_user_counts`/`_effective_last_seen` на каждого пользователя. Считать `total_meals`/`completed_workouts` одним `GROUP BY` на всю страницу; `max(updated_at/created_at)` по workout/meal одним запросом; `_build_user_item`/`_build_user_detail` свести к общему конструктору.
- **Риск и проверка:** средний. Проверка: `GET /admin/users`, `GET /admin/users/{id}` — совпадение с прежними значениями; `tests/test_feedback.py`.

#### 2.3 Устранить N+1 в `get_last_exercise_sets`
- **Файлы:** `app/services/workout.py:2050-2098`.
- **Проблема -> Решение:** запрос на каждую `session_id` в цикле. Заменить на один запрос (join `WorkoutSession→Exercise→Set` с `DISTINCT ON`/окном или агрегацией), **сохранив семантику fallback** (последняя сессия с весом>0, иначе первая). Учитывать вызовы в циклах (build/quick-start/template/add).
- **Риск и проверка:** средний-высокий (меняется логика выборки). Проверка: `tests/test_ai_workout_*`, `test_workout_stats_rules.py`; сценарии «последний вес» в quick-start/build.

#### 2.4 Снизить лишние запросы на read-пути
- **Файлы:** `app/services/nutrition.py` (354, 739-821), `app/services/workout.py:1154-1302`.
- **Проблема -> Решение:** `fail_stale_meals` (UPDATE+commit) на каждом `GET`; `get_period_nutrition_summary` — 2 запроса; `get_workout_statistics` — ~6. Объединить агрегаты в один запрос там, где это не меняет форму ответа; `fail_stale_meals` вызывать не на каждом чтении (например, при наличии PENDING/PROCESSING старше порога или с лёгким троттлингом), сохранив гарантию «зависшие meal → FAILED».
- **Риск и проверка:** средний. Проверка: `GET /nutrition/logs|week|month|range|summary`, `GET /workouts/statistics`; `tests/test_workout_stats_rules.py`, e2e.

#### 2.5 (Опционально) Фронт: декомпозиция `app.js` и чистка `api.js`
- **Файлы:** `static/js/app.js` (вынести landing-данные/рендер в `landing.js`), `static/js/api.js` (удалить мёртвые `readQueue`/`writeQueue`/`processOfflineQueue`, 479-485/713-715).
- **Проблема -> Решение:** монолит и мёртвые обёртки. Вынести статику landing в модуль; удалить no-op обёртки (используется `SyncEngine` напрямую).
- **Риск и проверка:** низкий, но **не трогать офлайн-контракт** (`sync_queue`, `atomicWrite`, replay). Проверка: e2e `tests/e2e/`, ручной офлайн-сценарий (авиарежим → мутация → восстановление сети).

---

## 3. Вопросы и допущения (нужно решение до старта)
1. **Объём.** В запросе папка/модуль не указаны (плейсхолдер `[укажи папку/модуль]`). Допущение: рефакторинг всего проекта. Если нужен только backend или только фронт — скажите, урежу план.
2. **Фронт (Фаза 2.5).** Включать ли декомпозицию `app.js`/`api.js` или ограничиться backend? Рекомендация: включить, но только безопасные чистки (без изменения офлайн-поведения).
3. **N+1-фиксы (2.2/2.3/2.4) vs «без breaking changes».** Они сохраняют контракты и результаты, но меняют запросы. Подтвердите, что такие перф-фиксы в скоупе (рекомендация: да).
4. **`get_last_exercise_sets` fallback.** Сохраняем текущую семантику «последняя сессия с весом>0, иначе первая»? Рекомендация: сохранить 1:1.
5. **Команды проверки.** Подтвердите `ruff check .` и `mypy app` как обязательные гейты (и иные из CI), чтобы implementation-агент запускал их после каждого шага.