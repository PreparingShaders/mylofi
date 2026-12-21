# Типы подходов (Warm Up / Normal / Failure / Drop): план реализации

> **Дата:** 2026-12-18  
> **Статус:** план, не реализовано  
> **Основание:** разбор модуля тренировок после сравнения с Hevy; выбранный первый шаг — типы подходов (PR-1).  
> **Связанные документы:** [`workouts-improvements-plan.md`](workouts-improvements-plan.md), [`workouts-ux-redesign.md`](workouts-ux-redesign.md), [`workouts-audit-plan.md`](workouts-audit-plan.md).  
> **Область:** `app/models/__init__.py`, `app/schemas/__init__.py`, `app/services/workout.py`, `app/services/ai_workout_service.py`, `app/api/v1/routes/sessions.py`, `static/js/workouts/*`, `static/js/app/actions.js`, `static/css/styles.css`, `static/sw.js`, новая миграция `036`, тесты.

---

## 0. Коротко

Добавляем подходам тип: **обычный**, **разминочный**, **до отказа**, **дроп-сет**. Тип хранится у подхода (`workout_sets.set_type`), доступен в активной тренировке, сохраняется офлайн, возвращается в истории и учитывается в аналитике.

Логика, которую копируем у Hevy:

1. По умолчанию подход — `normal`; при желании пользователь меняет тип нажатием на номер подхода.
2. Автоматический таймер отдыха **не запускается**, если следующий подход помечен как `drop` (смысл дроп-сета — без отдыха между подходами).
3. `warmup` не идёт в тоннаж, рабочий объём, личные рекорды, 1ПМ и аналитику, но остаётся видимым в тренировке и истории и участвует в прогрессе выполнения тренировки.
4. `failure` и `drop` — рабочие подходы: входят в тоннаж, объём, PR и аналитику наравне с `normal`.
5. В истории и деталях тренировки тип виден, чтобы не приходилось писать «последние 2 подхода до отказа» в заметках.

В скоуп PR-1 **не входит** программирование типов в шаблонах (в шаблонах пока нет per-set строк — это отдельный шаг «программирование по подходам»), заметки, live PR и суперсеты.

---

## 1. Продуктовые правила

### 1.1. Значения и подписи

| Код | Русская подпись в меню | Короткий бейдж | Смысл |
|---|---|---|---|
| `normal` | Обычный | нет (по умолчанию) | Рабочий подход |
| `warmup` | Разминочный | `Р` (янтарный) | Подготовка, не рабочий объём |
| `failure` | До отказа | `О` (розовый/красный) | Рабочий подход, выполнен до мышечного отказа |
| `drop` | Дроп-сет | `Д` (голубой/фиолетовый) | Рабочий подход, обычно без отдыха перед ним |

Короткая буква — вспомогательная; полное название всегда есть в `aria-label`, `title` и в меню. Точные цвета и буквы финализируются на этапе вёрстки, но должны различаться без опоры только на цвет (буква + цвет).

### 1.2. Где тип доступен

- В активной тренировке — для силовых подходов (`exercise_type = 'weight_reps'`).
- В кардио-подходах (`duration_only`, `duration_distance`) выбор типа в UI не показывается; подходы создаются и остаются `normal`.
- На бэкенде для кардио-упражнений допустим только `normal`; запрос с другим типом для кардио возвращает `400` с понятным сообщением. Это правило легко ослабить позже, но в PR-1 даёт однозначную семантику.
- В шаблонах и при старте из шаблона все новые подходы — `normal`. Типы подходов в шаблонах появятся вместе с per-set программированием (отдельная задача).
- При автозаполнении из прошлой истории тип копируется из того прошлого подхода, чьи вес/повторы/время берутся (см. раздел 4.1). Если истории нет — `normal`.
- «+ подход» создаёт новый подход `normal` (вес/повторы по-прежнему копируются из предыдущего). Пользователь меняет тип явно.

### 1.3. Влияние на таймер отдыха

Текущая логика (`static/js/workouts/screen.js`, обработчик `[data-action="toggle-set"]`, строки ~428–450):

- таймер автозапускается после завершения подхода, если это не последний подход, упражнение не кардио и у упражнения не выключен `restAutoStart`.

Изменение:

- перед запуском таймера найти **следующий** подход упражнения (по порядку `set_number`; в массиве `exercise.sets` он уже отсортирован, но безопасно искать по индексу текущего подхода);
- если `nextSet.set_type === 'drop'` — не запускать таймер;
- во всех остальных случаях поведение не меняется: завершение разминочного подхода таймер запускает (если он не последний и автозапуск включён); завершение дроп-сета, за которым идёт обычный подход, таймер запускает; завершение последнего подхода не запускает; отключённый `restAutoStart` по-прежнему отменяет автозапуск;
- уже идущий таймер при завершении следующего подхода сохраняется как раньше (`stopAndSaveRestTimer`);
- ручной запуск таймера и кнопки `−15/+15` не меняются.

### 1.4. Влияние на метрики

| Метрика | Включает `warmup`? | Комментарий |
|---|---:|---|
| Прогресс выполнения тренировки: `total_sets`, `completed_sets`, `completion_percent`, «Сделано X из Y» | **Да** | Это выполнение плана тренировки, а не объём |
| Тоннаж: `total_volume_kg`, `total_tonnage_kg`, `get_filtered_tonnage`, `_session_tonnage`, локальный тоннаж | **Нет** | Разминка не рабочий объём |
| Рабочие подходы в аналитике: `total_sets` в `get_workout_statistics`, `sets_count` в `get_filtered_tonnage`, `top_exercises.sets`, `load_muscle_volume.sets_count` | **Нет** | Согласовано с объёмом |
| `get_workout_history_stats.total_sets/completed_sets` (сводка «Подходы завершено / всего») | **Да** | Сводка выполнения, как в карточке тренировки |
| PR, e1RM, `personal_records`, `best_set`, `best_e1rm`, серии прогресса по упражнению, `reps` в деталях упражнения | **Нет** | Только рабочие подходы |
| Кардио-секунды/дистанция | — | Кардио-подходы всегда `normal` |
| AI: тоннаж, объём по мышцам, `top_weight_kg`, `reps`, рабочие подходы, история последних результатов | **Нет** | Разминочные подходы не должны раздувать вердикт |
| AI: `completed_sets`, `sets_count` в метриках сессии | **Да** | Отражают выполнение тренировки |
| AI: `load_rest_stats` | **Да** | Отдых после разминки — тоже отдых; правило не трогаем |

Важно: все старые строки после миграции получают `normal`, поэтому существующие цифры не меняются, пока пользователь сам не пометит подход разминочным.

---

## 2. Модель данных и миграция

### 2.1. Модель

`app/models/__init__.py`:

- рядом с `ExerciseType` добавить enum:

```python
class WorkoutSetType(str, enum.Enum):
    NORMAL = "normal"
    WARMUP = "warmup"
    FAILURE = "failure"
    DROP = "drop"
```

- в `WorkoutSet` (сейчас строки 569–599) добавить поле:

```python
set_type: Mapped[str] = mapped_column(
    String(16),
    default=WorkoutSetType.NORMAL.value,
    server_default=text("'normal'"),
    nullable=False,
)
```

Почему `String(16)` с валидацией на границах, а не `Enum(WorkoutSetType)` в PostgreSQL: в проекте `exercise_type` и многие строковые статусы уже хранятся как `String` с проверкой в Pydantic/сервисе; это переносимо между PostgreSQL и SQLite, не требует отдельного типа в БД и упрощает будущее расширение.

Индекс по `set_type` не нужен: фильтрация идёт внутри запросов, уже ограниченных сессией/пользователем, а таблица подходов невелика. Если позже появится тяжёлая глобальная аналитика с фильтром только по типу — добавить индекс отдельно.

### 2.2. Миграция `036_workout_set_types.py`

- `revision = "036_workout_set_types"`, `down_revision = "035_ai_style_traits"` (проверено: `alembic heads` = `035_ai_style_traits`).
- `upgrade()`:
  - через `inspect(conn).get_table_names()` / `get_columns("workout_sets")` проверить наличие таблицы и колонки;
  - если `set_type` отсутствует — `op.add_column("workout_sets", sa.Column("set_type", sa.String(length=16), server_default=text("'normal'"), nullable=False))`;
  - идемпотентно, в стиле `035_ai_style_traits`.
- `downgrade()`: если колонка есть — `op.drop_column("workout_sets", "set_type")`.
- Backfill не нужен: `server_default` заполняет все исторические строки значением `normal`.
- Проверка: `alembic upgrade head` → `alembic downgrade 035_ai_style_traits` → `alembic upgrade head`; после upgrade все старые строки `normal`.

---

## 3. API-контракт

`app/schemas/__init__.py`:

- определить алиас:

```python
SetTypeLiteral = Literal["normal", "warmup", "failure", "drop"]
```

(использовать `Literal`, а не новый `Enum`-компонент, чтобы не менять список schemas в `tests/api_surface.json`; Pydantic сам вернёт `422` на неизвестное значение).

- `WorkoutSetBase` (сейчас 786–808): добавить `set_type: SetTypeLiteral = "normal"`.
  - Автоматически получают поле `WorkoutSetCreate`, `WorkoutSetItem`, `WorkoutSetResponse`, вложенные схемы сессий и `OfflineSessionSyncRequest`.
- `WorkoutSetUpdate` (826–840): добавить `set_type: Optional[SetTypeLiteral] = None` — как и остальные поля, обновляется только при передаче.
- `WorkoutSetItem` (815–824): переопределить `set_type` как `Optional[SetTypeLiteral] = None`, чтобы старые клиенты, присылающие вложенные `sets` с существующими `id` без поля типа, не сбрасывали сохранённый тип на `normal`. Для нового подхода без `id` сервис подставит `normal`.
- `CreateSetRequest` (852–865): добавить `set_type: SetTypeLiteral = "normal"`.

Новых маршрутов нет, поэтому `tests/api_surface.json` по операциям не меняется. Если в процессе всё же появится новый компонентный schema (например, решат вынести enum отдельно) — перегенерировать снимок по инструкции в `tests/test_api_surface.py`.

Ошибки:

- неизвестный `set_type` — `422` от Pydantic;
- не-`normal` тип для кардио-упражнения — `ValueError` из сервиса → `400` с текстом «Типы подходов доступны только для силовых упражнений» (маршруты `PATCH /workouts/sets/{id}`, `POST /workouts/sets`, `PATCH /workouts/sessions/{id}`, `POST /workouts/sessions`, `POST /workouts/sessions/sync-offline` должны перехватывать `ValueError`).

---

## 4. Backend: точки изменения

### 4.1. Запись `set_type`

Нужно пройти **все** пути создания/обновления подходов, иначе тип будет теряться. В `app/services/workout.py`:

- ввести константы/хелперы:
  - `SET_TYPES = {"normal", "warmup", "failure", "drop"}`;
  - `_normalize_set_type(value: Optional[str]) -> str` — пустое значение → `"normal"`, неизвестное → `ValueError`;
  - `_validate_set_type_for_exercise(set_type: str, exercise_type: str) -> str` — если тип упражнения `duration_only`/`duration_distance`, допустим только `normal`, иначе `ValueError`.
- `create_workout_session` (150–210): валидировать и копировать `set_type=set_data.set_type` в `WorkoutSet`.
- `sync_offline_session` (213–272): валидировать и копировать `set_type=set_data.set_type`; кардио — только `normal`.
- `update_workout_session` (324–447):
  - существующий подход: если `set_data.set_type is not None`, валидировать (с учётом `exercise.exercise_type`) и обновить; если `None` — не трогать;
  - новый подход ветки `else`: `set_type=set_data.set_type or "normal"`.
- `update_set_completion` (660–724): добавить параметр `set_type: Optional[str] = None`; после загрузки подхода и его упражнения (нужен `WorkoutSessionExercise.exercise_type` — сейчас запрос селектит только `WorkoutSet`; либо присоединить/подгрузить упражнение, либо валидировать по типу через join) валидировать и обновлять только при `set_type is not None`.
- `create_session_set` (770–859): добавить параметр `set_type: Optional[str] = None`; валидировать по `exercise.exercise_type`; для кардио принудительно/проверочно `normal`; создавать `WorkoutSet(set_type=normalized)`.
- `add_exercise_to_session` (862–950): при копировании прошлых подходов переносить `ps.set_type` (для кардио — `normal`); новые подходы — `normal`.
- `build_session_exercises_from_template` (1139–1229): в `WorkoutSetCreate` для прошлых подходов передавать `set_type` из `ps` (кардио — `normal`), для недостающих — `normal`; в `WorkoutSetCreate` кардио-ветки — `normal`.
- `build_workout_session` (1232–1308): при копировании `past_sets` переносить `ps.set_type` (кардио — `normal`); новые подходы — `normal`.
- `quick_start_workout` (1358–1436): то же для `past_sets`; новые — `normal`.
- `get_last_exercise_sets` (2487–2531) не менять: он возвращает все подходы, включая разминочные, чтобы автозаполнение сохраняло структуру и типы.

### 4.2. Маршруты

`app/api/v1/routes/sessions.py`:

- `PATCH /workouts/sets/{set_id}` — передавать `set_type=set_data.set_type` (лучше именованными аргументами, чтобы не перепутать позиционные параметры) и ловить `ValueError` → `400`.
- `POST /workouts/sets` — передавать `set_type=set_data.set_type`, ловить `ValueError` → `400`.
- `PATCH /workouts/sessions/{session_id}` — ловить `ValueError` → `400`.
- `POST /workouts/sessions` и `POST /workouts/sessions/sync-offline` уже ловят `ValueError`.
- Остальные маршруты не меняются.

### 4.3. Чтение и агрегаты `app/services/workout.py`

Добавить в SQL-запросы условие `WorkoutSet.set_type != "warmup"` (колонка `NOT NULL` + default `normal`, поэтому NULL-ловушки нет), а в Python-циклах — хелпер `_is_working_set(workout_set)` (`getattr(workout_set, "set_type", "normal") not in (None, "warmup")`, чтобы не падать на stub-объектах в тестах).

Точки:

1. **`get_workout_history_stats`** (575–657):
   - `total_sets`/`completed_sets`: считать все подходы (включая warmup) — это метрика выполнения;
   - `total_tonnage_kg`: суммировать только рабочие завершённые подходы;
   - кардио-поля не меняются.
2. **`get_workout_statistics`** (1439–1629):
   - volume-запрос: добавить фильтр не-warmup; `total_volume_kg` и `total_sets` считают рабочие подходы (уточнить в docstring);
   - `top_exercises`: фильтр не-warmup (и `sets`, и `volume_kg`);
   - `personal_records`: фильтр не-warmup (PR не должен ставиться разминкой);
   - streak не меняется.
3. **`_session_tonnage`** (2115–2122): пропускать warmup.
4. **`_session_best_set`** (2125–2139): пропускать warmup.
5. **`get_filtered_tonnage`** (1957–2105): добавить `WorkoutSet.set_type != "warmup"` в `where` (это исключает warmup и из тоннажа, и из `sets_count`).
6. **`get_workout_session_detail`** (2214–2485):
   - общие метрики: `total_sets`/`completed_sets`/`completion_percent` — все подходы; `tonnage_kg` — только рабочие; кардио-суммы — как раньше (защитно игнорировать warmup, если он когда-то появится у кардио);
   - per-exercise: `total_sets`/`completed_sets` — все подходы; `tonnage`, `reps`, `best_e1rm`, `best_set` — только рабочие;
   - запрос трендов `per_session` (2306–2322): добавить фильтр не-warmup;
   - в ответ каждого подхода уже попадёт `set_type` через `WorkoutSetResponse` — фронт сможет отрисовать бейдж.
7. **`get_exercise_progress`** (2535–2692): фильтровать `completed_sets` по не-warmup; сессии, где остались только разминочные подходы, не добавляют точку в график; `total_sessions`/`sessions_with_weight` — проверить, чтобы не появились пустые точки.
8. **`resolve_rest_times` / `measured_rest_times`**: не меняются.
9. **`get_workout_session_detail` / `build_session_summary_text`**: правило-сводка использует уже отфильтрованные метрики; отдельно упоминать warmup в тексте не требуется в PR-1.

### 4.4. AI-сервис `app/services/ai_workout_service.py`

Фильтр «не warmup» нужен в объёмных запросах; счётчики выполнения оставить по всем подходам:

- `load_workout_metrics` (391–459): один агрегатный запрос. Нельзя просто добавить `WHERE set_type != 'warmup'` — это уберёт warmup и из `sets_count`/`completed_sets`. Сделать условные агрегаты:
  - тоннаж, `top_weight_kg`, `reps` — через `case((WorkoutSet.is_completed.is_(True) & (WorkoutSet.set_type != "warmup"), ...))`;
  - `sets_count` и `completed_sets` — как сейчас по всем подходам.
- `load_muscle_volume` (462–505): добавить `WorkoutSet.set_type != "warmup"` в `where` (тоннаж и `sets_count` — рабочие).
- `_load_working_sets` (542–596): добавить фильтр не-warmup.
- `load_recent_performance` (599+): добавить фильтр не-warmup в агрегатный запрос (тоннаж, `sets_count`, `top_weight_kg`, `top_reps`, `best_e1rm`).
- `load_rest_stats` (508–539): не менять (отдых после любого подхода — реальный отдых).
- Проверить, что выбор «рабочего подхода» для шаблонов/промптов не берёт warmup (см. фронт: `ai.js`, `templates.js`).
- Тесты `tests/test_ai_workout_rules.py` проверяют SQL-подстроки (`workout_sets.is_completed IS true`) — существующие проверки должны продолжать проходить; добавить проверки наличия фильтра warmup и обновить stub-объекты, если они собираются вручную.

---

## 5. Frontend: точки изменения

### 5.1. Общие константы/хелперы

Добавить `static/js/workouts/setTypes.js` (или расширить `constants.js`, если хелперов мало):

- `SET_TYPES = ['normal', 'warmup', 'failure', 'drop']`;
- `SET_TYPE_LABELS = { normal: 'Обычный', warmup: 'Разминочный', failure: 'До отказа', drop: 'Дроп-сет' }`;
- `SET_TYPE_SHORT = { warmup: 'Р', failure: 'О', drop: 'Д' }`;
- `normalizeSetType(value)` → одно из значений или `'normal'`;
- `isWarmupSet(set)`, `isWorkingSet(set)`;
- `setTypeBadgeHtml(set)` для истории/деталей и, при необходимости, общие CSS-классы.

Правило: везде отсутствие `set_type` (старые локальные сессии в `localStorage`, кэш) трактуется как `normal`.

### 5.2. Активная тренировка (`static/js/workouts/screen.js`)

**Рендер строки подхода — `renderSetRowHtml` (615–673):**

- на корневой `.set-row` добавить `data-set-type="${normalizeSetType(set.set_type)}"` и модификатор класса (`set-row--warmup`, `--drop`, `--failure`);
- заменить `<span data-set-number>` на кнопку с сохранением хуков:
  - кнопка `data-action="set-type-picker"` (или обёртка с существующим `data-set-number` внутри, чтобы `renumberSetRows` и e2e-селекторы не сломались);
  - `aria-haspopup="listbox"`, `aria-expanded="false"`, `aria-label="Тип подхода N: Обычный"`;
  - внутри — номер подхода; для не-`normal` — компактный цветной бейдж/буква под номером или рядом (учесть узкую сетку: на ширине 360px строка уже Tight — см. `@media (max-width: 460px)` в `styles.css:7393+`; нельзя допустить горизонтальный скролл или выход за карточку);
- визуально различать warmup/drop/failure (например, цветной акцент/бейдж), но не скрывать номер и не уменьшать читаемость;
- `renderCardioSetRowHtml` (678–787): добавить `data-set-type="normal"`; номер оставить некликабельным (выбор типа для кардио не показываем).

**Меню выбора типа:**

- реализовать `openSetTypePicker(button, { app })` по образцу `openRpePicker` (2290–2371): поповер/шит с четырьмя опциями, `role="listbox"`, выбранная опция помечена, закрытие по Escape/backdrop/scroll/resize, возврат фокуса на кнопку;
- пункты: Обычный, Разминочный, До отказа, Дроп-сет + пояснение одной строкой (например, «Обычный — рабочий подход», «Дроп-сет — без отдыха перед ним» — по желанию, но меню должно быть понятным без документации);
- вынести общие стили/логику позиционирования с `rpe-popover`, чтобы не дублировать код (или переиспользовать классы `.rpe-popover*`, добавив модификатор).

**Обработчик выбора типа (`changeSetType` / внутри `bindSetRowEvents`):**

1. Найти `session`, `exercise`, `set` по `setId`; для кардио — выйти.
2. Запомнить старое значение для отката.
3. Оптимистично обновить `sessionSet.set_type`, строку DOM (`dataset.setType`, классы, бейдж, `aria-label`), закрыть меню.
4. Пересчитать метрики экрана: `this.updateWorkoutMetricsUI(session)` (тоннаж изменится, если warmup переключается на рабочий и наоборот).
5. Персистенция:
   - локальная сессия: `persistLocalSession(session)`, `recordLocalSetPatch(session.key, setId, { set_type })`, `autoSaveSession(session)`;
   - серверная сессия: `autoSaveSession(session)`; если id реальный — `API.patch('/workouts/sets/' + setId, { set_type }, token)`; при ошибке (не `offlineQueued`) откатить DOM и state, показать тост; при `offlineQueued` оставить оптимистичное значение (очередь синхронизирует);
   - временный/нереальный id серверного подхода — не отправлять PATCH, оставить в локальном кэше (как в других местах экрана).
6. Не перезапускать таймер отдыха и не менять `is_completed`.

**Таймер (в `bindSetRowEvents`, ~428–450):**

- найти индекс текущего подхода в `ex.sets` и следующий подход;
- запускать `startRestTimer`, только если следующий подход существует и его `set_type !== 'drop'` (в дополнение к текущим проверкам: не кардио, не последний, автозапуск включён).
- Проверить, что правило работает для обоих режимов (таймер/секундомер): оно влияет на факт запуска, а не на режим.

**Остальное в `screen.js`:**

- `create` нового подхода по «+ подход» (2015–2088): в `newSet` добавить `set_type: 'normal'`; в теле `POST /workouts/sets` передавать `set_type` (или не передавать — default, но для единообразия передавать).
- восстановление сессии из шаблона (972–1008): временным подходам добавить `set_type: 'normal'`.
- `getWorkoutMetrics` (1291–1312): `tonnage` считать только по рабочим подходам; `total/completed` — по всем; кардио-суммы как раньше.
- `historyPoints` для мини-графика динамики (1104–1112): исключить warmup-подходы.
- `renumberSetRows` (840–846): обновлять номер внутри кнопки, не затирая бейдж типа; обновлять `aria-label`.
- `computePrevText` (142–165): не ломать; подумать о сопоставлении по типу (можно отложить, зафиксировать в «не входит»).
- удаление подхода / перестановка: новых полей не требует, set_type едет вместе с объектом подхода.

### 5.3. История и прогресс

- **`history.js`**:
  - в `renderHistoryDetail` (649–656) рядом с номером/подходом показывать бейдж типа (warmup — приглушённо/с подписью «Разминка», failure — «Отказ», drop — «Дроп»); для `normal` бейдж не нужен;
  - `getWorkoutMetrics` (общий метод) уже отдаст тоннаж без warmup, поэтому карточки истории/списка автоматически станут корректными; `completed/total` останутся по всем подходам;
  - в превью упражнений в списке истории (280–296) можно помечать warmup-подходы, чтобы строка не вводила в заблуждение (или показывать только рабочие + пометку) — решение зафиксировать в PR;
  - `cardioTotals` не меняется.
- **`progress.js`**: `computeExerciseProgress` (208–243) — исключить warmup из `sets` при расчёте лучшего e1RM; при необходимости обновить подпись, что прогресс считается по рабочим подходам.
- **`dashboard.js`**: `getPersonalRecords` (27–53) — пропускать `set_type === 'warmup'`.
- **`diary.js`**: `findFreshRecord` (128–156) — пропускать warmup; баннер рекорда не должен срабатывать на разминку.
- **`tonnage.js`**: `computeLocalTonnage` (90–107) — не суммировать warmup в тоннаж и `sets_count` (локальный fallback при отсутствии сети).
- **`templates.js`**: `createTemplateFromLast` (494–533) — при выборе `completed` подхода для целевого веса/повторов сначала искать завершённый **рабочий** подход; если рабочих нет — fallback на первый, как сейчас.
- **`ai.js`**: `promptTemplateUpdateIfNeeded` (408–421) — `completedSet` выбирать среди завершённых рабочих подходов (не warmup), иначе fallback на первый.

### 5.4. Офлайн и локальные сессии

- **`offline.js`**:
  - создание локальной сессии из шаблона (~20–78): каждому подходу добавить `set_type: 'normal'` (кардио — тоже `normal`);
  - `buildLocalSessionFromSession` (89–153): при повторе тренировки копировать тип из соответствующего исходного подхода по индексу (`sourceSets[i]?.set_type || 'normal'`), для кардио — `normal`; если исходных подходов меньше — `normal`;
  - `syncSessionFromDOM` (439–558): при сборе подходов из DOM читать `set_type` из `row.dataset.setType` (или `existingSet?.set_type`), записывать в `mergedSet.set_type`; для кардио — `normal`;
  - `hydrateSessionExerciseMeta` (182–215): при превращении сохранённой силовой сессии в кардио — сбрасывать `set_type` на `normal` (защита от старых/битых данных);
  - `recordLocalSetPatch` уже универсален — `{ set_type }` попадёт в очередь как есть; убедиться, что `PATCH /workouts/sets/{id}` при синхронизации принимает поле.
- **`storage.js`**: `buildOfflineSyncPayload` (179–216) — добавить `set_type` каждому подходу (`cardio ? 'normal' : (set.set_type || 'normal')`).
- **Другие места создания подходов**:
  - `builder.js` — локальное добавление упражнения (813–841) и оптимистичное добавление в серверную сессию (851–871): `set_type: 'normal'`;
  - `builder.js` / `offline.js` — старт из шаблона: все подходы `normal`;
  - `screen.js` — восстановление из шаблона, «+ подход», (см. выше);
  - `app/actions.js` — `flushPendingSetEdits` (723–763) не трогает `set_type` (тип сохраняется сразу при выборе); проверить, что при завершении/офлайне нет пути, который пересоздаёт подходы без типа.
- **Локальный кэш**: старые сохранённые сессии без `set_type` должны читаться как `normal` — все хелперы используют `normalizeSetType`, backend отдаёт default `normal`.

### 5.5. CSS и доступность

- `static/css/styles.css`: стили бейджей/кнопки номера/модификаторов строки и поповера; проверить тёмную и светлую темы, контраст ≥ 4.5:1 для текста бейджа;
- сохранить hit-area/удобство на 360px; существующие `@media (max-width: 460px)` для `.set-row` не должны ломаться;
- `prefers-reduced-motion` уже поддерживается — animations поповера делать по аналогии с RPE;
- доступность: фокус на кнопке номера, `aria-expanded`, `aria-label` с полным названием типа, закрытие Escape, клик по backdrop, возврат фокуса;
- `static/sw.js`: поднять версии кэшей (`mylofi-shell-v107` → `v108` и т.д.) при изменении JS/CSS, чтобы PWA получил обновление (shell-ассеты кэшируются cache-first).

---

## 6. Тесты и проверка

### 6.1. Backend (pytest)

Добавить `tests/test_set_types.py` (или расширить существующие workout-тесты) и обновить существующие stub-хелперы:

- **Схемы/API**:
  - значение по умолчанию `normal` для `WorkoutSetCreate`/`WorkoutSetResponse`/`CreateSetRequest`;
  - `PATCH /workouts/sets/{id}` с `{"set_type": "warmup"}` меняет тип; повторный PATCH без поля тип сохраняет;
  - `POST /workouts/sets` с `set_type` сохраняет его;
  - неизвестный тип → `422`;
  - не-`normal` тип для кардио-подхода → `400`;
  - `PATCH /workouts/sessions/{id}` (вложенные sets) сохраняет/обновляет тип, не сбрасывает при отсутствии поля;
  - `POST /workouts/sessions` и `sync-offline` сохраняют `set_type`.
- **Сервис**:
  - `update_set_completion` обновляет `set_type`, не затирает при `None`;
  - `create_session_set` принимает/валидирует тип; кардио — только `normal`;
  - автозаполнение из прошлой истории переносит `set_type` (`build_session_exercises_from_template`, `build_workout_session`, `quick_start_workout`, `add_exercise_to_session`);
  - `get_workout_history`/`get_workout_session` возвращают `set_type` в ответе.
- **Метрики** (по правилам раздела 1.4):
  - warmup не входит в тоннаж `/workouts/tonnage`, `/workouts/history/stats.total_tonnage_kg`, `/workouts/statistics.total_volume_kg`, `top_exercises`, `personal_records`, `history/{id}.metrics.tonnage_kg`, `best_set`, `e1rm`, `exercise-progress`;
  - warmup входит в `total_sets`/`completed_sets`/`completion_percent` сессии и в `history/stats.total_sets/completed_sets`;
  - failure/drop входят в тоннаж и PR;
  - кардио-метрики не меняются.
- **AI**:
  - `load_workout_metrics`: warmup не влияет на тоннаж/`top_weight_kg`/`reps`, но учитывается в `sets_count`/`completed_sets`;
  - `load_muscle_volume`, `_load_working_sets`, `load_recent_performance` исключают warmup;
  - существующие SQL-stub тесты в `tests/test_ai_workout_rules.py` обновить/дополнить (они проверяют SQL-подстроки);
  - `tests/test_ai_workout_eager_loading.py` — проверить, что создаваемые в тестах `WorkoutSet` без `set_type` получают дефолт.
- **Существующие тесты**: прогнать `tests/test_workout_stats_rules.py`, `tests/test_cardio_rules.py`, `tests/test_audit_regressions.py`, `tests/test_api_surface.py`. В stub-объектах `SimpleNamespace` без `set_type` Python-циклы не должны падать (использовать безопасный `getattr` или обновить фейки).
- **Миграция**: вручную проверить `alembic upgrade head` / `downgrade 035_ai_style_traits` / `upgrade head`; убедиться, что старые строки получили `normal`, а повторный upgrade идемпотентен.

### 6.2. Frontend

- `node --check` для изменённых модулей (`screen.js`, `history.js`, `progress.js`, `dashboard.js`, `diary.js`, `tonnage.js`, `ai.js`, `templates.js`, `offline.js`, `storage.js`, `builder.js`, `actions.js`, новый `setTypes.js`).
- Ручной сценарий в браузере (desktop + 360px):
  1. Добавить упражнение, поставить типы 1 — разминка, 2 — обычный, 3 — до отказа, 4 — дроп; обновить страницу — типы сохранились (серверная сессия).
  2. Повторить офлайн: выбрать тип, завершить тренировку без сети, вернуться в сеть, синхронизировать — тип в истории и в БД.
  3. Отметить подход 1 (следующий — `drop`) — таймер не стартует; отметить подход с `drop`, следующий — обычный — таймер стартует; последний подход — не стартует; выключенный автозапуск — не стартует.
  4. Сменить warmup ↔ normal у завершённого подхода: тоннаж в шапке/карточке пересчитывается, история и «Прогресс» показывают корректные цифры.
  5. Повтор тренировки из «Дневника» сохраняет типы подходов.
  6. Меню: открытие по клику/Enter/Space, выбор, Escape, backdrop, возврат фокуса; на 360px строка не переполняется.
  7. История: бейджи типов видны в деталях; `normal` без лишнего шума; warmup не становится «свежим рекордом» в дневнике.
  8. Добавление подхода после warmup даёт `normal`, вес/повторы копируются как раньше.
- E2E Playwright (`tests/e2e/test_offline_workout.py`): существующие селекторы `[data-set-id]`, `[data-set-number]`, `[data-action="toggle-set"]` сохранить; по возможности добавить короткий e2e на смену типа и отсутствие запуска таймера перед drop (или покрыть это ручным сценарием + unit-тестами, если e2e слишком тяжёлый).

### 6.3. Команды проверки

```bash
.venv/Scripts/python.exe -m pytest tests/test_set_types.py tests/test_workout_stats_rules.py tests/test_cardio_rules.py tests/test_ai_workout_rules.py tests/test_ai_workout_eager_loading.py tests/test_audit_regressions.py tests/test_api_surface.py -q
.venv/Scripts/python.exe -m ruff check app tests
.venv/Scripts/python.exe -m mypy app
node --check static/js/workouts/screen.js
# и остальные изменённые JS-файлы
```

Полный прогон `pytest -q` — перед завершением.

---

## 7. Порядок реализации

1. Миграция `036` + модель + схемы (`set_type`).
2. Backend-запись: все пути создания/обновления/синхронизации, валидация кардио, маршруты.
3. Backend-чтение: статистика, детали, прогресс, тонаж, AI-запросы; тесты метрик.
4. Frontend: `setTypes.js`, рендер строки и меню, сохранение (сервер/локально/офлайн), правило таймера, пересчёт метрик.
5. История, прогресс, дневник, шаблоны, AI-выбор рабочего подхода.
6. CSS, доступность, `sw.js` версия кэша.
7. Тесты, ручная проверка, миграция upgrade/downgrade/upgrade.

Оценка: **1,5–2 дня** (без неожиданностей в e2e).

---

## 8. Деплой и откат

- Деплой: сначала `alembic upgrade head`, затем рестарт приложения; клиентский JS/CSS обновится после инвалидации SW-кэша (не забыть bump версии в `static/sw.js`).
- Совместимость: старые клиенты без поля `set_type` продолжают работать — API подставит `normal`; серверные ответы содержат новое поле, старые клиенты его игнорируют.
- Откат кода: вернуть предыдущие версии файлов; колонку можно оставить (она с дефолтом и не мешает старому коду) или откатить миграцией `alembic downgrade 035_ai_style_traits`.
- **Важно:** `downgrade` удаляет `set_type` и безвозвратно теряет выставленные типы подходов. Если откат нужен после начала использования функции — сначала сделать бэкап таблицы `workout_sets` или откатывать только код, оставив колонку.

---

## 9. Что сознательно не входит в PR-1

- Типы подходов в шаблонах и per-set программирование (нужна отдельная модель/таблица целей по подходам).
- Автоматическое создание разминочных подходов калькулятором.
- Live-уведомления о PR, заметки к упражнениям, суперсеты, калькулятор блинов.
- Сопоставление «предыдущего подхода» по типу (сейчас — по номеру/индексу; можно улучшить позже).
- Специальные правила отдыха для суперсетов (появятся вместе с суперсетами).
- Изменение UI для кардио-типов (кардио остаётся `normal`).

---

## 10. Критерии готовности

- [ ] Миграция `036` применяется и откатывается идемпотентно; старые строки — `normal`.
- [ ] `set_type` принимается и возвращается во всех API-путях подходов, включая вложенные сессии и `sync-offline`.
- [ ] Кардио-подходы не могут получить не-`normal` тип через API.
- [ ] В активной тренировке у силового подхода можно выбрать 4 типа; выбор сохраняется онлайн, офлайн и после перезагрузки.
- [ ] Автотаймер отдыха не запускается, если следующий подход — `drop`; остальные правила таймера не изменились.
- [ ] Warmup исключён из тоннажа, PR, e1RM, прогресса по упражнениям, объёмной аналитики и AI-объёма; при этом виден в тренировке/истории и учитывается в прогрессе выполнения.
- [ ] Failure и drop учитываются как рабочие подходы.
- [ ] История показывает типы подходов; повтор тренировки сохраняет типы.
- [ ] Старые локальные сессии без `set_type` читаются как `normal`.
- [ ] Тесты (unit/integration), `ruff`, `mypy`, `node --check` и ручной сценарий на 360px пройдены.
