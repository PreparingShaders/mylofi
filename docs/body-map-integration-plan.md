# Body Map: подбор упражнений, нагрузка, баланс и восстановление

> **Дата:** 2026-12-19  
> **Статус:** план к реализации, код фичи ещё не изменён  
> **Область:** каталог упражнений, история тренировок, SVG body map, ExercisePicker,
> «Прогресс», offline/PWA  
> **Связанные документы:** `docs/workouts-ux-redesign.md`,
> `docs/workout-set-types-plan.md`, `docs/workouts-improvements-plan.md`,
> `docs/exercise-catalog-target.md`

---

## 0. Краткое решение

Добавляем в модуль тренировок два входа к одной интерактивной карте мышц:

1. **«Прогресс → Мышцы»** (`#workouts/progress/muscles`) — нагрузка, текущее
   восстановление, региональный баланс и предупреждения.
2. **«Карта» внутри существующего `ExercisePicker`** — выбор мышцы или региона,
   просмотр подходящих упражнений и добавление их через текущий
   local/server/offline-сценарий.

Ключевые архитектурные решения:

- Упражнение получает несколько связей `ExerciseMuscleTarget` с ролью
  `primary`/`secondary` и необязательным анатомическим регионом.
- **Не используем нормализованный `share` с суммой 1.** Для мышечного стимула
  применяем эффективные подходы: primary = 1, secondary = 0,5. Один подход может
  стимулировать несколько мышц, поэтому суммы по мышцам не обязаны совпадать с
  числом исходных подходов.
- Нагрузка, восстановление и баланс — три независимых показателя. Большой объём
  не означает автоматически «плохо», а отсутствие нагрузки не означает «хорошо».
- Региональная нагрузка и сравнение передней/средней/задней дельты входят в MVP.
  Восстановление в MVP оценивается на уровне родительской группы (`shoulders`),
  а не с медицинской точностью для каждой головы дельты.
- Для новых тренировок сохраняем `catalog_id` и версионированный snapshot целей
  упражнения. Последующие изменения каталога не переписывают историю.
- Старые записи с неизвестным регионом не привязываем к произвольному региону:
  `region=NULL` означает «группа известна, регион не уточнён».
- В MVP используются скользящие 7 дней для текущего объёма, предыдущие 21 день
  для baseline и текущий момент для восстановления. Переключатели
  «неделя/месяц/всё время» не добавляем, чтобы не смешивать разные временные оси.
- Подбор упражнений работает по полному каталогу на клиенте, включая offline.
  Существующий фильтр `muscle_group` и текущие агрегаты тоннажа не меняются.

Все численные коэффициенты восстановления и целевые диапазоны — **настраиваемые
продуктовые эвристики**, а не медицинские нормы. UI использует формулировки
«оценка», «выше/ниже ориентира», «риск недовосстановления», не ставит диагнозы и
не блокирует тренировку.

---

## 1. Продуктовые сценарии

### 1.1. Пользователь хочет тренировать грудь

1. Открывает добавление упражнения и переключается «Группы → Карта» либо
   открывает «Прогресс → Мышцы».
2. Нажимает на грудь.
3. В picker видит все активные упражнения, у которых грудь — primary или
   secondary target. Основные упражнения идут первыми, вспомогательные отмечены
   отдельно.
4. Может использовать поиск, фильтр оборудования и выбрать одно или несколько
   упражнений в зависимости от режима текущего picker.
5. Добавление проходит через тот же код, что и текущая кнопка `+`:
   - есть сессия — упражнение добавляется в неё;
   - сессии нет — создаётся локальная тренировка с выбранными упражнениями;
   - offline — сценарий продолжает работать и синхронизируется позже.

### 1.2. Пользователь хочет тренировать пресс

- Нажатие на любую часть пресса в picker сначала открывает **всю группу `abs`**,
  а не только один геометрический сегмент.
- В список входят динамические упражнения и `duration_only` (`Планка`,
  `Боковая планка`). Отсутствие веса или повторов не исключает упражнение из
  аналитики.
- Чипы «Вся группа / Прямая мышца / Косые / Другие доступные регионы» позволяют
  сузить выбор.

### 1.3. Пользователь следит за комплексным развитием

В «Прогресс → Мышцы» он видит:

- объём по 11 группам за скользящие 7 дней;
- группы ниже/в пределах/выше настраиваемого ориентира;
- текущую остаточную усталость по группам;
- до трёх наиболее важных insights с возможностью открыть остальные;
- покрытие данных: сколько нагрузки удалось связать с каталогом и регионами.

Отсутствие данных показывается нейтрально. При неполной истории или большом числе
`unmapped` карта сообщает «недостаточно данных», а не делает уверенный вывод о
дисбалансе.

### 1.4. Передние дельты перегружены, средние отстают

Пример логики, а не медицинского заключения:

- жимы дают `deltoid_anterior` secondary-вклад;
- армейский жим даёт передней дельте primary, средней — secondary;
- махи в стороны дают средней дельте primary;
- после достаточного количества истории API видит:
  - передняя дельта выше целевого диапазона;
  - средняя ниже диапазона;
  - разница и отношение превышают настроенные пороги;
  - покрытие региональных привязок достаточно.

UI показывает: «Передняя дельта получает заметно больше стимула, чем средняя»,
числа и кнопку **«Упражнения на среднюю дельту»**. По кнопке открывается picker
с фильтром `deltoid_lateral`. Жим лёжа там отсутствует, махи в стороны присутствуют.

---

## 2. Что уже есть и что исправляем в исходном плане

### 2.1. Проверенная основа

- `body-front.svg` и `body-back.svg` содержат 11 уникальных `data-muscle`:
  `chest, back, shoulders, biceps, triceps, forearms, abs, quadriceps,
  hamstrings, glutes, calves`.
- `full_body` и `cardio` являются группами каталога, но не областями тела.
- В SVG есть 52 уникальных геометрических `data-region`; `soleus` встречается на
  двух видах. Левая и правая стороны повторяют одни и те же регионы.
- Группы уже имеют `data-level`, `tabindex`, `role="button"` и `aria-label`.
- `ExerciseCatalog` имеет только одну основную `muscle_group`.
- `WorkoutSessionExercise` хранит снимок `name`, `exercise_type`, `equipment`,
  но не `catalog_id` и не анатомические цели.
- `WorkoutSet` поддерживает силовые и duration/cardio-поля, `rpe`,
  `is_completed`, `completed_at`.
- `ExercisePicker` уже поддерживает поиск, single/multi-select и `preSelected`.
- Каталог уже загружается на клиент и может сохраняться в IndexedDB.
- `API.get()` имеет read cache; IndexedDB каталога очищается при смене аккаунта.

### 2.2. Ошибки, которые нельзя переносить в реализацию

| Было в старом плане | Почему это неправильно | Новое решение |
|---|---|---|
| `share` с суммой 1 одновременно для тоннажа и подходов | Занижает вторичный стимул; добавление ещё одной мышцы уменьшает нагрузку остальных | Только роли и stimulus sets; атрибуция тоннажа не нужна для карты |
| Сеты выбираются только с `weight_kg/reps` | Исчезают планка и другие duration-only упражнения | Для stimulus sets достаточно завершённого рабочего подхода и targets |
| `PRIMARY_REGION_BY_GROUP` | Все старые упражнения на плечи ошибочно стали бы средней дельтой | Только `region=NULL`; никаких региональных догадок |
| Региональная подсветка после MVP | Нельзя показать разницу передней и средней дельты | Региональные метрики и CSS-подсветка в MVP |
| Уровень от максимума среди групп | После одной лёгкой тренировки одна группа всё равно получит level 4 | Абсолютные пороги stimulus sets за 7 дней |
| «Приоритет личной записи — как в существующих join» | Текущие join не задают приоритет и могут умножать сеты при дубликатах | Snapshot/catalog_id; отдельный детерминированный legacy resolver |
| `ExerciseCatalog.muscle_group` автоматически синхронизируется с primary | Много primary-целей и `full_body` сломают текущие фильтры и AI | Поле остаётся стабильной display/search primary group |
| Карта — ещё одна карточка «Дневника» | Нарушается лимит пяти блоков и главная задача дневника | «Прогресс → Мышцы» + режим в ExercisePicker |
| Миграция `036` от `035_ai_style_traits` | Тот же номер/head зарезервирован планом типов подходов | Body Map следует после `036_workout_set_types`, условно `037` |
| Три тренировки груди = перегрузка | Частота сама по себе не доказывает недовосстановление | Независимые frequency, fatigue, volume и balance signals |

---

## 3. Единая модель мышц и SVG-регионов

### 3.1. Три разных понятия

1. **Группа каталога** — 13 значений: 11 областей тела + `full_body` + `cardio`.
   Сохраняется в `ExerciseCatalog.muscle_group` для обратной совместимости.
2. **Канонический анатомический регион** — стабильный ключ в базе и API,
   например `deltoid_lateral` или `rectus_abdominis`.
3. **Геометрический регион SVG** — значение `data-region` конкретного path.
   Один канонический регион может объединять несколько геометрических paths.

Пример:

```text
rectus_abdominis
  └── SVG: abs_segment_1, abs_segment_2, abs_segment_3, abs_segment_4

serratus
  └── SVG: serratus_1, serratus_2, serratus_3

deltoid_lateral
  └── SVG: deltoid_lateral
```

Нельзя считать каждый геометрический сегмент пресса отдельной мышцей и строить
между ними «баланс».

### 3.2. Реестр `app/services/muscle_map.py`

```python
CATALOG_MUSCLE_GROUPS: dict[str, str]
BODY_MUSCLE_GROUPS: tuple[str, ...]       # 11 групп SVG
MUSCLE_GROUP_ORDER: tuple[str, ...]
MUSCLE_REGIONS: dict[str, dict]
SVG_REGION_BINDINGS: dict[str, dict]
LOAD_LEVEL_THRESHOLDS = (4.0, 8.0, 12.0)
ROLE_STIMULUS_WEIGHT = {"primary": 1.0, "secondary": 0.5}
```

Формат `MUSCLE_REGIONS`:

```python
"deltoid_lateral": {
    "group": "shoulders",
    "label": "Средняя дельта",
    "svg_regions": ("deltoid_lateral",),
    "balance_tracked": True,
},
"rectus_abdominis": {
    "group": "abs",
    "label": "Прямая мышца пресса",
    "svg_regions": (
        "abs_segment_1", "abs_segment_2", "abs_segment_3", "abs_segment_4",
    ),
    "balance_tracked": True,
},
```

Правила:

- `exercise_data.py` реэкспортирует группы и порядок из нового реестра, чтобы не
  ломать текущие импорты.
- Канонический регион всегда принадлежит одной группе.
- Каждый SVG `data-region` либо связан с каноническим регионом, либо явно помечен
  `group_only=True`. Неизвестных ключей быть не должно.
- Для `soleus` одна каноническая запись управляет paths на обоих видах.
- `data-side` используется только для визуального контекста. Лево-/правосторонний
  дисбаланс не вычисляется: в сессиях нет необходимой сторонности нагрузки.
- Реестр и подписи приходят на frontend через `/workouts/exercises/meta`; JS не
  создаёт второй независимый анатомический реестр.
- Контрактный тест сравнивает Python-реестр, `body_map_geometry.json` и оба SVG.
  Генератор SVG остаётся stdlib-совместимым и не импортирует backend.

### 3.3. Изменения SVG и генератора

Файлы: `scripts/generate_body_map_svg.py`, `scripts/body_map_geometry.json`,
`static/images/body-map/body-front.svg`, `body-back.svg`.

- Сохраняем `g[data-muscle]` и `path[data-region][data-side]`.
- Root интерактивного SVG меняем с `role="img"` на `role="group"` с
  `aria-labelledby`: интерактивные потомки не должны теряться в image-семантике.
- Не делаем все 120 paths отдельными tab-stop. Клавиатурная навигация:
  группы в SVG + обычные HTML-кнопки групп/регионов рядом с картой.
- Добавляем selectors для `path[data-level]` и `path[data-state]`: текущий
  `data-region-level` без новых CSS-правил ничего не окрашивал бы.
- Selected/focused path получает контур с `vector-effect="non-scaling-stroke"`.
- Палитра использует CSS-переменные из приложения; светлая и тёмная темы задаются
  в `styles.css`, а не зашиваются только в SVG.
- `body-map-preview.svg` и JPG-референсы остаются демо-ассетами и не участвуют в
  production-логике.

---

## 4. База данных

### 4.1. `ExerciseMuscleTarget`

Новая модель в `app/models/__init__.py` и таблица
`exercise_muscle_targets`:

| Колонка | Тип | Правило |
|---|---|---|
| `id` | Integer PK | |
| `exercise_id` | FK `exercise_catalog.id` | `ON DELETE CASCADE`, indexed |
| `muscle_group` | String(50), not null | Одна из 11 body-групп |
| `region` | String(64), nullable | Канонический регион; `NULL` = группа без уточнения |
| `role` | String(16), not null | `primary` или `secondary` |
| `created_at` | DateTime | По общему паттерну моделей |
| `updated_at` | DateTime | По общему паттерну моделей |

Связь:

```python
ExerciseCatalog.muscle_targets = relationship(
    "ExerciseMuscleTarget",
    cascade="all, delete-orphan",
    lazy="selectin",
)
```

Ограничения:

- `CheckConstraint("role IN ('primary', 'secondary')")`.
- Для `region IS NOT NULL`: уникальный `(exercise_id, region)`.
- Для `region IS NULL`: уникальный `(exercise_id, muscle_group)` с partial index.
- В ORM и Alembic для partial indexes задаются и `sqlite_where`, и
  `postgresql_where`: обычный unique constraint не запрещает повторные `NULL`.
- Индексы: `(exercise_id)`, `(muscle_group, exercise_id)`,
  `(region, exercise_id)`.
- `muscle_group` должен соответствовать родительской группе канонического региона.
  Для `region=NULL` проверяется только принадлежность к body-группам.

В таблице **нет** `share`, `tonnage_share` или обязательной суммы коэффициентов.

### 4.2. Snapshot упражнения в тренировке

В `WorkoutSessionExercise` добавляем:

| Колонка | Тип | Назначение |
|---|---|---|
| `catalog_id` | nullable FK `exercise_catalog.id` | Стабильная связь; `ON DELETE SET NULL`, indexed |
| `muscle_targets_json` | nullable Text | Версионированный immutable snapshot целей |

В `WorkoutTemplateExercise` добавляем nullable `catalog_id` с тем же FK-поведением.
Targets шаблона не дублируем: при запуске создаётся новый snapshot из текущей
записи каталога.

Формат snapshot:

```json
{
  "version": 1,
  "targets": [
    {"muscle_group": "chest", "region": "chest_sternocostal", "role": "primary"},
    {"muscle_group": "shoulders", "region": "deltoid_anterior", "role": "secondary"},
    {"muscle_group": "triceps", "region": "triceps_lateral", "role": "secondary"}
  ]
}
```

- JSON сериализуется в `Text` по существующему паттерну проекта; SQLite JSON1 и
  PostgreSQL JSONB не требуются.
- Snapshot создаёт сервер. Клиентский `muscle_targets_json` при offline-sync не
  принимается как авторитетный источник.
- При выборе `catalog_id` сервер проверяет `global OR user_id=current_user`.
- Если пользователь вручную меняет имя session exercise, старые `catalog_id` и
  snapshot очищаются, после чего выполняется новый resolve.
- Изменение targets в каталоге влияет на новые сессии и не переписывает старые.

Snapshot заполняется на всех серверных путях создания/обновления:
`create_workout_session`, `sync_offline_session`, `update_workout_session`,
`add_exercise_to_session`, `build_workout_session`, `quick_start_workout`, а также
при построении сессии из шаблона и повторе тренировки.

### 4.3. Миграция

Предпочтительная последовательность:

1. Сначала вливается `036_workout_set_types` из
   `docs/workout-set-types-plan.md`.
2. Затем создаётся `037_body_map_muscle_targets.py` с
   `down_revision="036_workout_set_types"`.

Если порядок PR меняется, номер и `down_revision` пересчитываются по фактическому
`alembic heads`. Нельзя создавать две независимые миграции `036` от одного head.

`upgrade()`:

1. Создаёт `exercise_muscle_targets`, constraints и indexes.
2. Через `batch_alter_table` добавляет новые FK/Text колонки в существующие таблицы
   — это обязательно для SQLite.
3. Для существующих упражнений с одной из 11 body-групп создаёт один target:
   `region=NULL`, `role=primary`.
4. Для `full_body` и `cardio` миграция targets не выдумывает. Курируемый
   `full_body` получает явные targets при последующем seed; `cardio` остаётся без
   targets.
5. Не выполняет массовый backfill `catalog_id` по имени: регистр, кириллица и
   дубликаты делают такой backfill ненадёжным. Старые записи обслуживает legacy
   resolver.

`downgrade()` удаляет только новые колонки, таблицу и indexes через batch-операции.
Проверяется `upgrade → downgrade → upgrade`. Идемпотентность реализуется по стилю
проекта через `inspect(conn)`. `metadata.create_all()` не считается заменой
миграции и backfill.

---

## 5. Привязка каталога и CRUD упражнений

### 5.1. `app/services/exercise_muscles.py`

Создаём `EXERCISE_MUSCLE_OVERRIDES`, используемый только при seed глобального
каталога. Ключ — точное каноническое имя из `exercise_data.py`; runtime-история по
этому словарю не резолвится.

Примеры:

| Упражнение | Targets |
|---|---|
| Жим штанги лёжа | chest/pectoral primary; anterior deltoid secondary; triceps secondary |
| Армейский жим | anterior deltoid primary; lateral deltoid secondary; triceps secondary |
| Махи гантелями в стороны | lateral deltoid primary |
| Подтягивания | lats primary; biceps/forearms secondary; posterior deltoid secondary |
| Становая тяга | glutes/hamstrings/erectors primary; lats/forearms secondary |
| Планка | rectus abdominis primary; obliques secondary |
| Боковая планка | obliques primary; rectus abdominis secondary |

Правила наполнения:

- Primary коэффициент всегда 1, secondary — 0,5; произвольные дробные доли в seed
  не вводим.
- Несколько primary-групп допустимы. `ExerciseCatalog.muscle_group` при этом не
  перезаписывается.
- Стабилизаторы с незначительным вкладом не добавляем «для полноты»: это
  раздувает восстановление и объём.
- Шраги не назначают нагрузку на шею только потому, что соответствующий path есть
  в SVG.
- Все активные курируемые не-cardio упражнения получают явные targets. Приоритет
  контроля полноты: плечи и пресс, затем базовые жимы/тяги/ноги, затем остальные.
- Архивные глобальные упражнения также сохраняют/получают targets для старой
  истории, но не появляются в picker.
- `full_body` получает явные targets минимум в две body-группы; `cardio` — пустой
  список.
- Тест гарантирует, что каждый override соответствует ровно одному курируемому
  упражнению и не содержит неизвестных регионов.

`seed_exercise_catalog()` синхронизирует targets только глобальных курируемых
записей. Персональные записи пользователей не перезаписываются.

### 5.2. Pydantic и сервисная валидация

```python
class ExerciseMuscleTargetIn(BaseModel):
    muscle_group: Optional[str] = Field(None, max_length=50)
    region: Optional[str] = Field(None, max_length=64)
    role: Literal["primary", "secondary"] = "primary"
```

- Если задан регион, группа выводится из реестра; явно переданная несовпадающая
  группа отклоняется.
- Для group-only target обязательна валидная body-группа и `region=None`.
- Дубликаты и нарушения parent group/role проверяются в schema и повторно в
  сервисе.
- Для обычной body-группы при создании без targets создаётся один group-only
  primary target — старые клиенты продолжают работать.
- `full_body` без targets остаётся допустимым ради совместимости, но даёт
  `unmapped`, пока пользователь или seed не задаст цели. `cardio` без targets —
  нормальное состояние.
- Если targets заданы для не-cardio, требуется хотя бы один primary. Для
  `full_body` с targets требуется минимум две body-группы.
- `ExerciseCatalogCreate.targets` использует `default_factory=list`.
- В `ExerciseCatalogUpdate`: `None`/поле отсутствует — не менять targets; `[]` —
  явная очистка, допустимая только там, где это разрешено сервисными правилами.
  Targets исключаются из общего `setattr`-цикла и сохраняются отдельно в той же
  транзакции.
- Неизвестные группы в старых записях не должны вызывать response validation
  error: чтение помечает их `unmapped`.
- Ошибки записи преобразуются в HTTP 400; неизвестные значения `Literal` — 422.

### 5.3. Ответ каталога и meta

`ExerciseCatalogResponse` дополняется:

```json
{
  "muscle_targets": [
    {"muscle_group": "chest", "region": "chest_sternocostal", "role": "primary"},
    {"muscle_group": "shoulders", "region": "deltoid_anterior", "role": "secondary"}
  ]
}
```

- `get_exercises()` использует `selectinload`, N+1 недопустим.
- Текущий параметр `muscle_group` сохраняет старое поведение — фильтр только по
  основной группе каталога.
- `/workouts/exercises/meta` дополнительно возвращает `muscle_regions`,
  `svg_region_bindings`, порядок групп и версию реестра.
- В MVP отдельные server-side `target_group/target_region` не нужны: полный
  активный каталог уже загружается и кэшируется. Фильтр по targets реализуется
  общей pure JS-функцией и работает offline. Server-side `EXISTS`-фильтр добавится,
  если каталог будет пагинироваться или перестанет помещаться в кэш.

---

## 6. Агрегация мышечного стимула

### 6.1. Какие события учитываются

Сервис `app/services/muscle_load.py`:

- Только `WorkoutSession.status == "completed"`. У cancelled тоже может быть
  `completed_at`, поэтому одного диапазона даты недостаточно.
- Только `WorkoutSet.is_completed == true`.
- После внедрения типов подходов `warmup` исключается; `normal`, `failure`, `drop`
  являются рабочими.
- Для stimulus sets **не требуются** `weight_kg` и `reps`: подходы с весом тела,
  нулевым весом и `duration_only` учитываются.
- `cardio` не попадает в карту из-за отсутствия muscle targets, а не из-за типа
  длительности.
- Время стимула: `set.completed_at → session.completed_at → session.started_at`.
  Все даты нормализуются через `as_utc`.
- События существенно «из будущего» не создают отрицательный возраст: они
  исключаются из recovery и попадают в диагностический `invalid_events_count`.

### 6.2. Resolve targets для старой и новой истории

Порядок:

1. Валидный `muscle_targets_json` — `mapping_source="snapshot"`, высокая
   достоверность.
2. `catalog_id` и текущие targets при отсутствии snapshot —
   `mapping_source="catalog_id"`.
3. Legacy exact-name resolver:
   - нормализация в Python: `casefold` + схлопывание пробелов, без fuzzy match;
   - если ровно одна доступная персональная запись — она имеет приоритет;
   - иначе, если персональных нет и ровно одна глобальная — она;
   - несколько кандидатов внутри одного пространства — `ambiguous`, произвольную
     первую запись не выбираем;
   - архивные записи допустимы для истории.
4. Строго распознанный старый префикс `notes` с известной группой — только
   group-only fallback, `mapping_confidence="low"`. Пользовательский свободный
   текст не разбирается как анатомия.
5. Иначе — `unmapped`.

Новый resolver не переиспользует текущие join `lower(name)` из тоннажа/AI: при
personal/global дубликатах они могут умножать нагрузку.

### 6.3. Формула primary/secondary

Для одного завершённого подхода и одного субъекта (группы или региона):

- если есть primary target, подход засчитывается один раз в `primary_sets`;
- иначе, если есть secondary target, подход засчитывается один раз в
  `secondary_sets`;
- несколько targets одного субъекта не умножают подход: берётся самая сильная роль.

```text
stimulus_sets = primary_sets + 0.5 × secondary_sets
```

Для группы с несколькими регионами действует то же правило max role. Например,
один присед с тремя регионами квадрицепса — это один primary подход для группы
`quadriceps`, а не три.

Региональные суммы **не аддитивны**: один подход может засчитываться нескольким
регионам и нескольким группам. Это ожидаемое поведение, а не ошибка консервации.

Пример четырёх подходов жима лёжа:

| Субъект | primary_sets | secondary_sets | stimulus_sets |
|---|---:|---:|---:|
| Грудь | 4 | 0 | 4 |
| Передняя дельта | 0 | 4 | 2 |
| Трицепс | 0 | 4 | 2 |
| Средняя дельта | 0 | 0 | 0 |

### 6.4. Временные окна

`now` передаётся в сервис параметром для детерминированных тестов.

- **Acute:** `[now - 7 дней; now]` — текущая окраска и weekly volume.
- **Baseline:** `[now - 28 дней; now - 7 дней)` — предыдущие 21 день.
- `baseline_weekly_stimulus_sets = baseline_stimulus_sets / 3`.
- Отдельный запрос определяет первую завершённую сессию пользователя, чтобы не
  принимать левую границу выборки за начало истории.
- Recovery всегда вычисляется на `now`, независимо от отображаемых 7/28 дней.

### 6.5. Абсолютные уровни нагрузки

Для `stimulus_sets_7d`:

| `data-level` | Диапазон | Смысл |
|---:|---|---|
| 0 | 0 | Нет учтённого стимула |
| 1 | `(0; 4]` | Небольшой объём |
| 2 | `(4; 8]` | Умеренный объём |
| 3 | `(8; 12]` | Высокий объём |
| 4 | `> 12` | Очень высокий объём |

Это визуальная шкала количества, а не оценка пользы. Она не зависит от максимума
других групп. Пороги находятся в реестре и могут быть скорректированы после
проверки реальных данных.

### 6.6. Покрытие и `unmapped`

Для каждой группы и всего ответа вычисляем:

- `mapped_sets` — подходы, связанные с targets;
- `region_mapped_sets` — подходы с явным каноническим регионом;
- `regional_coverage = region_mapped_sets / mapped_sets`;
- `unmapped.sets` и список неопознанных названий;
- `ambiguous` отдельно от полностью неизвестных;
- `mapping_confidence` и общую `confidence`.

Group-only targets участвуют в нагрузке и восстановлении группы, но не попадают в
региональные суммы. Если покрытие недостаточно, региональный баланс получает
`insufficient_data`, а не ложный `untrained`.

### 6.7. Производительность

- Сначала агрегируем подходы по `WorkoutSessionExercise.id`, затем один раз
  загружаем snapshots/catalog targets. Нельзя join-ить строки targets в агрегат:
  это умножит сеты.
- Число запросов фиксировано и не растёт с числом упражнений: сеты за 28 дней,
  первая сессия, batch catalog/snapshots.
- Не обещаем искусственно «ровно два SQL-запроса»; критерий — отсутствие N+1 и
  чтение только необходимого 28-дневного окна.
- Ответ содержит фиксированный реестр групп/регионов и остаётся небольшим.

---

## 7. Восстановление, ориентиры и дисбаланс

### 7.1. Независимые оси

1. **Volume:** сколько stimulus sets выполнено за 7 дней.
2. **Recovery:** какая остаточная усталость оценивается сейчас у группы.
3. **Balance:** как объём соотносится с настраиваемым ориентиром и baseline.

Эти значения не схлопываются в один «процент здоровья мышцы» или единый балл тела.

### 7.2. Начальные окна восстановления

| Группы | `T_group` |
|---|---:|
| chest, back, quadriceps, hamstrings, glutes | 72 ч |
| shoulders, biceps, triceps, abs | 48 ч |
| forearms, calves | 36 ч |

`REF_SETS` для нормализации нагрузки одной сессии:

- крупные группы — 8 stimulus sets;
- средние — 6;
- малые — 5.

Для каждой группы и каждой сессии внутри её окна:

```text
session_stress = clamp(session_stimulus_sets / REF_SETS[group], 0.2, 1.0)
decay = max(0, 1 - age_hours / T_group)
r_i = clamp(session_stress × decay, 0, 0.95)
fatigue_score = 100 × (1 - Π(1 - r_i))
recovery_pct = 100 - fatigue_score
```

- В MVP RPE не изменяет формулу. Это исключает ложную точность при пропущенном RPE.
  После проверки базовой модели можно добавить модификатор с `rpe_coverage`.
- `fatigue_score` и `recovery_pct` возвращаются раздельно, чтобы UI не подписывал
  усталость как восстановление.
- Если у пользователя вообще нет истории — `no_data`. Если старая нагрузка была,
  но окно восстановления прошло, возможен `ready`; одновременно баланс может быть
  `below_target`.
- Статусы: `ready < 15`, `recovering 15–45`, `fatigued 45–75`,
  `high_fatigue > 75`.
- `sessions_7d` и минимальный интервал возвращаются как факты. Частота ≥3 сама по
  себе не создаёт предупреждение о перегрузке.
- Риск недовосстановления показывается при высокой остаточной усталости; сочетание
  высокой усталости и резкого роста объёма получает более приоритетный insight.

### 7.3. Недельные ориентиры

Начальные значения выносятся в конфигурацию backend и проходят продуктовое/
спортивное ревью. Они не являются универсальной медицинской нормой.

| Субъект | Ориентир stimulus sets/неделю |
|---|---:|
| chest, back, quadriceps | 8–16 |
| hamstrings, glutes, shoulders, biceps, triceps, calves | 6–12 |
| abs | 4–10 |
| forearms | 4–10 |
| deltoid_anterior | 4–10 |
| deltoid_lateral, deltoid_posterior | 6–12 |
| rectus_abdominis | 4–10 |
| obliques | 4–8 |

Статусы: `below_target`, `within_target`, `above_target`, `no_data`,
`insufficient_data`. В UI «выше ориентира» не окрашивается автоматически как
ошибка; красный цвет зарезервирован для высокой остаточной усталости/серьёзного
предупреждения.

### 7.4. Достоверность выводов

- `high`: история ≥28 дней и покрытие ≥0,8.
- `medium`: история ≥14 дней и покрытие ≥0,6; допустимы только предварительные
  групповые выводы.
- `low`: остальное; показываем фактические числа и `insufficient_data`, но не
  уверенный дисбаланс.

`ramp_rate = acute_7d / baseline_weekly` вычисляется только при достаточной истории
и `baseline_weekly >= 2`. Иначе `null`.

- `>=1.3` и acute выше минимального ориентира — `volume_caution`.
- `>=1.5` и acute выше максимального ориентира — `volume_spike`.
- Нулевой или очень маленький baseline не превращается в бесконечный процент.

### 7.5. Региональный дисбаланс

Для отслеживаемых наборов регионов, прежде всего трёх дельт, insight
`regional_imbalance` создаётся только при одновременном выполнении:

1. `confidence="high"`;
2. доминирующий регион `above_target`;
3. отстающий регион `below_target`;
4. отношение stimulus sets ≥1,75;
5. абсолютная разница ≥4 stimulus sets.

В ответ включаются оба региона и все метрики. Текст формирует frontend; API
возвращает стабильный `code`, `severity`, `group`, `region`, `related_region` и
`metrics`.

`single_group_dominance` может показываться только как описательный факт, например
«62% учтённого объёма — грудь», если доля >60% и минимум три отслеживаемые группы
ниже ориентира. Он не равен диагнозу и не равен перегрузке.

---

## 8. API `GET /api/v1/workouts/muscle-map`

Маршрут размещается в `app/api/v1/routes/sessions.py`, вычисления — в
`muscle_load.py`, `muscle_recovery.py` и `muscle_balance.py`.

В MVP параметры периода отсутствуют. Ответ всегда описывает скользящие 7 дней,
baseline 21 день и текущее восстановление. Пользовательские диапазоны — отдельное
после-MVP расширение.

Пример фрагмента ответа:

```json
{
  "algorithm_version": 1,
  "basis": "stimulus_sets",
  "generated_at": "2026-12-19T18:00:00Z",
  "window": {"acute_days": 7, "baseline_days": 21},
  "groups": {
    "shoulders": {
      "primary_sets_7d": 8.0,
      "secondary_sets_7d": 12.0,
      "stimulus_sets_7d": 14.0,
      "baseline_weekly_stimulus_sets": 9.0,
      "load_level": 4,
      "sessions_7d": 3,
      "last_trained_at": "2026-12-19T08:00:00Z",
      "fatigue_score": 62.0,
      "recovery_pct": 38.0,
      "recovery_status": "fatigued",
      "regional_coverage": 0.96,
      "volume_status": "within_target"
    }
  },
  "regions": {
    "deltoid_anterior": {
      "group": "shoulders",
      "primary_sets_7d": 8.0,
      "secondary_sets_7d": 12.0,
      "stimulus_sets_7d": 14.0,
      "baseline_weekly_stimulus_sets": 8.0,
      "load_level": 4,
      "target_weekly": {"min": 4.0, "max": 10.0},
      "balance_status": "above_target"
    },
    "deltoid_lateral": {
      "group": "shoulders",
      "primary_sets_7d": 0.0,
      "secondary_sets_7d": 8.0,
      "stimulus_sets_7d": 4.0,
      "baseline_weekly_stimulus_sets": 5.0,
      "load_level": 1,
      "target_weekly": {"min": 6.0, "max": 12.0},
      "balance_status": "below_target"
    }
  },
  "overall": {
    "has_data": true,
    "history_days": 90,
    "confidence": "high",
    "mapping_coverage": 0.96,
    "invalid_events_count": 0
  },
  "insights": [
    {
      "code": "regional_imbalance",
      "severity": "warning",
      "group": "shoulders",
      "region": "deltoid_lateral",
      "related_region": "deltoid_anterior",
      "metrics": {"ratio": 3.5, "difference": 10.0}
    }
  ],
  "unmapped": {"sets": 0, "exercises": [], "ambiguous_exercises": []}
}
```

- Все 11 групп возвращаются даже с нулями, чтобы frontend не угадывал отсутствующие
  ключи.
- Канонические регионы тоже имеют стабильный набор ключей; для неотслеживаемых
  target/balance равны `null`/`insufficient_data`.
- Pydantic response-схемы добавляются в OpenAPI и `tests/api_surface.json`.
- Неизвестное упражнение не роняет весь ответ.
- Пользователь видит только свои персональные упражнения и свою историю.
- Атрибутированного `tonnage_kg` по мышцам нет. Общий тоннаж продолжает отдавать
  существующий `/workouts/tonnage`.

---

## 9. Frontend: единый компонент и два сценария

### 9.1. `static/js/bodyMap.js`

Низкоуровневый компонент не знает об API и добавлении в сессию.

```js
createBodyMap(container, {
  meta,
  view: 'front',
  mode: 'load',
  intent: 'explore', // или 'pick'
  onSelect
});
```

Методы:

- `setView('front'|'back')`;
- `setMode('load'|'recovery'|'balance')`;
- `setMetrics(groups, regions)`;
- `select({group, region})`;
- `setTheme(...)`;
- `destroy()`.

`onSelect` возвращает:

```js
{
  view: 'front',
  group: 'shoulders',
  region: 'deltoid_lateral', // канонический регион или null
  geometryRegion: 'deltoid_lateral',
  side: 'left' // только визуальный контекст, не аналитический фильтр
}
```

- События делегируются через один listener на SVG root.
- Click по path находит geometry region, затем canonical binding и parent group.
- Enter/Space на группе выбирает всю группу.
- В `intent="pick"` первый click по любому path открывает всю группу; чипы
  уточняют регион. В `intent="explore"` click показывает детали конкретного
  региона, а «Вся группа» доступна отдельной кнопкой.
- При выборе задней дельты контроллер переключается на back; при `soleus`
  выделение сохраняется между видами.
- Recovery окрашивает paths одной группы одинаково. Региональная нагрузка и
  баланс окрашивают связанные paths независимо.

### 9.2. Экран «Прогресс → Мышцы»

Точки изменения:

- `static/js/workouts/frame.js` — подвкладки `Обзор / Мышцы / История`;
- `static/js/app/ui.js` — маршрут `#workouts/progress/muscles`;
- `static/js/workouts/progress.js` — новый режим рендера;
- новый `static/js/workouts/muscleExplorer.js` — контроллер экрана.

Структура:

```text
[ Нагрузка | Восстановление | Баланс ]
[ Спереди | Сзади ]   [ Список мышц ]

SVG-карта                  Выбранная группа/регион
                           подходы, ориентир, recovery группы
                           [ Найти упражнения ]

До 3 важных insights      Покрытие/дата данных
```

- Подпись всегда уточняет ось: «Объём за 7 дней», «Восстановление сейчас»,
  «Баланс за 7 дней».
- В карточке региона recovery подписывается «оценка для плеч целиком».
- В режиме нагрузки — нейтральная/last-active палитра уровней 0–4.
- В режиме восстановления — ready/recovering/fatigued/high_fatigue; группа без
  нагрузки не становится автоматически зелёной.
- В режиме баланса — серый `insufficient_data`, нейтральный `within_target`,
  янтарный `below_target`, фиолетовый `above_target`. Цвет всегда дублируется
  текстом/иконкой/штриховкой.
- «Найти упражнения» открывает ExercisePicker с уже выбранными group/region.
- Ошибка muscle-map API не мешает открыть picker и выбрать упражнения.

### 9.3. Режим «Карта» в `ExercisePicker`

В `static/js/workouts/exercisePicker.js` добавляется переключатель:

```text
[ Группы | Карта ]     общий поиск и фильтр оборудования
```

- Переключение меняет состояние **того же экземпляра picker**. Повторно вызывать
  `ExercisePicker.open()` из карты нельзя: текущая реализация удаляет существующий
  modal.
- Поиск работает по всему каталогу либо по выбранному target, с явной кнопкой
  сброса.
- Фильтры результата: `Все / Основные / Вспомогательные`; по умолчанию `Все`.
- На строке видны название, оборудование, роль совпавшего target и при необходимости
  регион.
- Одно упражнение показывается один раз независимо от числа совпавших targets.
- Сортировка: primary match → secondary match → название.
- `region=NULL` попадает в поиск по группе, но не раздаётся всем регионам.
- При `fatigued/high_fatigue` показывается нейтральное предупреждение. CTA остаётся
  «Добавить»/«Начать», а не «Рекомендуем добавить нагрузку».

### 9.4. Общий каталог и pure filter

Новый `static/js/workouts/exerciseCatalogStore.js` объединяет:

- два существующих пути загрузки глобального и персонального каталога;
- meta;
- IndexedDB fallback;
- единый cache invalidation.

Он используется и `Workouts.fetchExerciseCatalog()`, и `ExercisePicker`; обратного
импорта `Workouts` в picker не будет, поэтому не возникает циклическая зависимость.

Новый `static/js/workouts/exerciseTargets.js`:

```js
filterExercisesByTarget(exercises, { group = null, region = null, role = 'any' })
getMatchedTarget(exercise, { group, region })
```

Это чистые функции, общие для online/offline и тестов. Идентичность строки — по
`exercise.id`, не по названию.

### 9.5. Добавление выбранных упражнений

Из `builder.js::showAddExerciseModal()` выделяется общий
`addCatalogExerciseToSession()`:

- local session — временные IDs, сохранение, rerender;
- server session — optimistic add, POST, offline queue и rollback;
- после добавления — переход/scroll к новой карточке и возможность «Добавить ещё».

Если активной сессии нет:

1. picker возвращает выбранные catalog rows;
2. общий factory создаёт локальную сессию;
3. `saveLocalSession()` сохраняет её;
4. открывается `renderWorkoutScreen()`.

Для шаблона используется существующий `preSelected`; `showBuildWorkout()` получает
явный параметр начального выбора. Отдельной второй реализации добавления для Body
Map не создаётся.

### 9.6. Адаптивность и доступность

- Mobile: один вид тела, bottom sheet/detail panel, текстовые кнопки групп и
  регионов, sticky CTA там, где выбран режим добавления.
- Desktop от 1024 px: локальные две колонки — карта слева, детали/результаты справа.
  Picker в map-режиме шире текущего мобильного `max-w-md`.
- Маленькие paths не считаются достаточной tap-зоной: HTML-список обязателен.
- `role="dialog"`, focus trap, Escape/backdrop, возврат фокуса на выбранную группу.
- `aria-pressed` для выбора, `aria-live="polite"` для summary.
- Контраст текста ≥4.5:1, controls ≥44 px, `prefers-reduced-motion`.
- Проверяются 320 px, обе темы, клавиатура и screen reader.

---

## 10. Offline, cache и обновление данных

### 10.1. Ассеты

В `static/sw.js` добавляются в precache:

- `body-front.svg`, `body-back.svg`;
- `bodyMap.js`, `muscleExplorer.js`, `exerciseTargets.js`,
  `exerciseCatalogStore.js`;
- фактически необходимый текущий module graph picker/workouts, включая ранее
  пропущенные `exercisePicker.js`, `frame.js`, `diary.js`, `templates.js`,
  `progress.js`.

`SHELL_CACHE` и связанные версии повышаются по принятому в проекте процессу.
Preview/JPG в precache не нужны.

### 10.2. Каталог и аналитика

- IndexedDB хранит расширенные catalog rows с `muscle_targets` и meta с bindings.
- После logout/account switch действует текущая очистка user-scoped данных.
- `API.get('/workouts/muscle-map')` использует существующий read cache; service
  worker специально не кэширует API.
- В `static/js/api/constants.js::READ_CACHE_RELATIONSHIPS` добавляется
  `workouts/muscle-map` к изменениям `workouts/sets` и `workouts/sessions`.
- `static/js/constants.js` содержит зеркало API/cache констант: оно либо заменяется
  реэкспортом фактического источника, либо синхронно обновляется в том же PR.
  Третий независимый список не создаётся.
- В `API_ENDPOINTS` добавляется `WORKOUTS_MUSCLE_MAP`.
- После завершения и синхронизации сессии read cache карты инвалидируется.
- Offline показывает `generated_at`: «Данные на …». Незасинхронизированные сессии
  не добавляются визуально в server aggregate; выводится badge «Есть изменения,
  ожидающие синхронизации».
- Каталог и SVG доступны независимо от аналитики. Ошибка/устаревание метрик не
  блокирует старт тренировки.

---

## 11. Совместимость с существующим функционалом

- **Каталог:** `muscle_group` и старые групповые плитки не меняют смысл.
- **Тоннаж:** `/workouts/tonnage`, общий тоннаж сессий и PR не изменяются.
  Атрибуция внешнего тоннажа мышцам не вводится.
- **AI:** `load_muscle_volume()` и текущие промпты в MVP не переводятся на новые
  targets. Это отдельный PR с обновлением SQL-тестов и снапшотов. В реестр подписей
  можно отдельно добавить отсутствующий `forearms`.
- **Synergy:** текущая `sets_per_muscle_group` не используется как источник новой
  карты.
- **Cardio:** поведение кардио-метрик не меняется; отсутствие targets исключает
  кардио из body map, но не из остальной статистики.
- **Offline:** старые клиенты могут не передавать `catalog_id` и snapshot — поля
  optional, работает legacy resolver.
- **История:** архивные/удалённые упражнения не удаляются и не приводят к падению
  агрегата.
- **Дневник:** новый большой блок не добавляется; текущий UX с одним главным CTA
  сохраняется.

---

## 12. Этапы реализации

### Этап 0. Контракт и зависимости

- [ ] Согласовать порядок с `036_workout_set_types`; зафиксировать фактический
      Alembic head.
- [ ] Создать `muscle_map.py`, реэкспорт групп, canonical regions и SVG bindings.
- [ ] Добавить контрактный тест SVG ↔ geometry ↔ canonical registry.
- [ ] Обновить генератор/CSS SVG: региональные уровни, root role, темы.
- [ ] Проверить, что preview не используется в проде.

### Этап 1. База, snapshot и CRUD

- [ ] Добавить `ExerciseMuscleTarget`, constraints и partial unique indexes.
- [ ] Добавить `catalog_id` в session/template exercise и
      `muscle_targets_json` в session exercise.
- [ ] Создать миграцию `037` с group-only backfill.
- [ ] Расширить схемы Create/Update/Response и meta.
- [ ] Обновить `get_exercises`, `create_exercise`, `update_exercise` и seed.
- [ ] Заполнять `catalog_id`/snapshot на всех серверных путях создания и
      синхронизации.
- [ ] Реализовать строгий legacy resolver и диагностику `ambiguous/unmapped`.

### Этап 2. Seed анатомических целей

- [ ] Заполнить overrides для всех активных курируемых не-cardio упражнений.
- [ ] Проверить вручную плечи, пресс и базовые многосуставные упражнения.
- [ ] Покрыть архивные упражнения, встречающиеся в истории.
- [ ] Проверить идемпотентность seed и неизменность персональных записей.
- [ ] Не менять `ExerciseCatalog.muscle_group` автоматически.

### Этап 3. Подбор упражнений через карту

- [ ] Реализовать `bodyMap.js` и режим `intent="pick"`.
- [ ] Добавить `exerciseCatalogStore.js` и `exerciseTargets.js`.
- [ ] Встроить «Группы / Карта» в тот же ExercisePicker.
- [ ] Реализовать primary/secondary/region filters без дублей.
- [ ] Выделить общий `addCatalogExerciseToSession()` и factory новой сессии.
- [ ] Проверить chest, abs, anterior/lateral/posterior deltoid и offline.

Этот этап уже даёт полный пользовательский сценарий «нажал мышцу → получил
упражнения → добавил», даже если аналитика ещё не подключена.

### Этап 4. Нагрузка и API

- [ ] Реализовать `muscle_load.py`, stimulus sets и absolute levels.
- [ ] Учитывать duration-only, нулевой вес, warmup и nullable timestamps.
- [ ] Добавить rolling 7d, baseline 21d, coverage и unmapped.
- [ ] Добавить `/workouts/muscle-map` и response schemas.
- [ ] Обновить `tests/api_surface.json` и cache relationships.

### Этап 5. Баланс, восстановление и insights

- [ ] Реализовать `muscle_recovery.py` с `now` для тестов.
- [ ] Реализовать `muscle_balance.py`, target ranges, confidence и ramp rate.
- [ ] Добавить региональный дисбаланс дельт и действия для отстающего региона.
- [ ] Не выдавать high-frequency или high-volume отдельно за перегрузку.

### Этап 6. Explorer, темы и offline

- [ ] Добавить `#workouts/progress/muscles`, `muscleExplorer.js` и подвкладку.
- [ ] Подключить режимы load/recovery/balance и панель выбранного субъекта.
- [ ] Добавить insights, empty/error/insufficient-data состояния.
- [ ] Реализовать mobile/desktop, keyboard, focus restore и обе темы.
- [ ] Обновить `sw.js`, IndexedDB catalog и invalidation read cache.
- [ ] Выполнить полный regression-прогон.

---

## 13. Тестирование

### 13.1. Новые backend-тесты

**`tests/test_body_map_contract.py`**

- 11 body-групп совпадают с SVG.
- Каждый geometry region связан или явно `group_only`.
- `rectus_abdominis` управляет всеми четырьмя сегментами.
- `soleus` работает на двух видах; side не влияет на агрегаты.
- Нет unknown slugs и неподписанных интерактивных групп.

**`tests/test_exercise_muscle_targets.py`**

- Миграция upgrade/downgrade/upgrade на SQLite; при наличии — PostgreSQL.
- Partial unique indexes корректно работают с `region=NULL`.
- CRUD targets, `None` vs `[]` в update, HTTP 400/422.
- Seed идемпотентен, персональные targets не перезаписываются.
- Каждый override соответствует ровно одному курируемому упражнению.
- `full_body/cardio` обработаны, старое `muscle_group` не изменилось.
- `catalog_id` проверяет владельца; удаление каталога сохраняет историю.
- Snapshot не меняется после редактирования catalog targets.

**`tests/test_muscle_load_stats.py`**

- Четыре жима: chest=4, anterior=2, triceps=2, lateral=0.
- Несколько регионов одной группы не умножают групповой подход.
- Primary и secondary в одном субъекте не дублируют подход.
- Планка/duration-only и вес тела учитываются без `weight_kg/reps`.
- Warmup исключён; незавершённые сеты и cancelled-сессии исключены.
- `completed_at` fallback и naive/future timestamps обработаны.
- Personal/global дубликат не умножает нагрузку.
- Snapshot → catalog_id → legacy name → notes → unmapped порядок соблюдён.
- Несколько неоднозначных кандидатов не выбираются произвольно.
- Baseline исключает acute 7 дней; отсутствие истории не создаёт ramp rate.
- Уровни 0–4 соответствуют абсолютным границам.

**`tests/test_muscle_recovery.py`**

- Затухание на границах 36/48/72 часов.
- `r_i` всегда ограничен, fatigue/recovery не выходят за 0–100.
- Пустая история — `no_data`, а не overload.
- Старая нагрузка — ready, но возможен below_target.
- Три умеренные тренировки с интервалами не считаются перегрузкой только из-за
  частоты.
- Высокая остаточная усталость + volume spike даёт приоритетный insight.
- Отсутствие RPE не влияет на MVP-формулу.

**`tests/test_muscle_balance.py`**

- Достаточная история: anterior выше диапазона, lateral ниже, разница ≥4 и ratio
  ≥1,75 → `regional_imbalance`.
- Те же числа при низком regional coverage → `insufficient_data`, без warning.
- Первая неделя — фактические числа без уверенного дисбаланса.
- Маленький baseline не создаёт бесконечный spike.
- Высокий объём в пределах хорошего recovery не окрашивается как ошибка.
- Группа без нагрузки не получает зелёный ready только из-за отсутствия сетов.

### 13.2. Frontend/E2E

- Click по груди показывает primary и secondary упражнения груди.
- Click по прессу показывает всю группу и планку.
- Жим доступен из груди, передней дельты и трицепса, но не средней дельты.
- Махи в стороны доступны из средней дельты.
- Несколько совпавших targets не дублируют строку.
- Primary → secondary сортировка и role badges корректны.
- «Группы ↔ Карта» не пересоздаёт modal и сохраняет поиск/выбор.
- Добавление из карты использует тот же local/server/offline-путь, что и `+`.
- Без активной сессии offline создаётся новая локальная тренировка.
- Insight средней дельты открывает уже отфильтрованный picker.
- После sync карта инвалидируется; offline отображает дату старых данных.
- Ошибка muscle-map не ломает picker и старт.
- 320 px, desktop две колонки, обе темы, клавиатура, Escape, focus restore,
  reduced motion.

### 13.3. Существующие регрессионные тесты

Обязательно учитывать:

- `tests/test_exercise_catalog_curation.py` — размеры/идемпотентность seed;
- `tests/test_exercise_picker_meta.py` — meta и порядок групп;
- `tests/test_cardio_rules.py` — duration/cardio semantics;
- `tests/test_audit_regressions.py` — дубликаты имён и старые ограничения;
- `tests/test_ai_workout_rules.py` — текущий SQL AI не меняется в MVP;
- `tests/test_api_surface.py` — новый endpoint и schemas;
- offline/e2e сценарии тренировок.

Команды из корня репозитория после реализации:

```bash
python3 -m ruff check mylofi/app mylofi/tests
python3 -m py_compile mylofi/app/api/v1/routes/sessions.py
python3 -m py_compile mylofi/app/services/muscle_load.py
node -c mylofi/static/js/bodyMap.js
node -c mylofi/static/js/workouts/exercisePicker.js
node -c mylofi/static/js/workouts/muscleExplorer.js
python3 -m pytest mylofi/tests/ -v
```

Перед ручной проверкой: `alembic upgrade head`, затем контролируемые
`downgrade/upgrade` на тестовой БД и повторный seed.

---

## 14. Критерии готовности MVP

### Подбор упражнений

- [ ] В ExercisePicker есть рабочая карта front/back.
- [ ] Грудь и пресс открывают все упражнения соответствующей группы, включая
      secondary и duration-only.
- [ ] Региональные чипы и insights фильтруют упражнения по canonical region.
- [ ] Упражнения не дублируются; роли и сортировка понятны.
- [ ] Добавление работает в существующую/новую сессию и offline.

### Данные

- [ ] Миграции применяются/откатываются без потери существующей истории.
- [ ] Все активные курируемые не-cardio упражнения имеют валидные targets.
- [ ] Новые session exercises имеют `catalog_id` и snapshot, если упражнение
      найдено в доступном каталоге.
- [ ] Старые/неизвестные упражнения не ломают ответ и не получают выдуманный регион.
- [ ] Personal/global дубликаты не умножают подходы.

### Нагрузка и восстановление

- [ ] `/workouts/muscle-map` возвращает все группы, регионы, coverage, unmapped,
      generated_at и алгоритмическую версию.
- [ ] Планка и вес тела учитываются в stimulus sets.
- [ ] Нагрузка не зависит от максимума другой группы.
- [ ] Recovery отделено от volume; fatigue и recovery_pct не перепутаны.
- [ ] Сценарий anterior/lateral при достаточной истории даёт региональный insight,
      а при плохом покрытии — insufficient_data.
- [ ] Пустая история и три частые, но умеренные тренировки не создают ложный
      диагноз перегрузки.

### UX и регрессии

- [ ] «Дневник» не получил шестой блок; маршрут и подвкладка «Мышцы» работают с
      browser back/deep link.
- [ ] Региональная подсветка действительно меняет SVG-path, а не только API-поля.
- [ ] Оба theme, mobile 320 px, keyboard и offline проходят ручную проверку.
- [ ] Тоннаж, PR, cardio, AI и существующие offline-сценарии не изменились без
      отдельного решения.
- [ ] Все новые и существующие тесты зелёные.

---

## 15. Риски и способы контроля

| Риск | Контроль |
|---|---|
| Неверная анатомическая разметка seed | Ревью приоритетных упражнений, простые роли вместо псевдоточных долей, contract-тесты |
| Искажение старой истории по имени | Snapshot для новых записей, strict resolver, confidence/unmapped для старых |
| Региональные суммы кажутся «не сходящимися» | В документации и tooltip явно указано, что stimulus sets не аддитивны |
| Ложный недогруз при group-only targets | `regional_coverage` и `insufficient_data`, запрет PRIMARY_REGION fallback |
| Ложная перегрузка новичка | Минимальная история/baseline, независимые сигналы, осторожные формулировки |
| Восстановление воспринято как медицинский диагноз | Дисклеймер, отсутствие блокировок, позднее — субъективные check-ins |
| Конфликт миграций с типами подходов | Последовательность 036 → 037 и проверка фактического head перед PR |
| Дубли каталога в двух JS-реализациях | Общий store, pure filter и общий commit в сессию |
| API ошибка блокирует тренировку | Независимые состояния карты и каталога, cached catalog, local session factory |
| Offline показывает устаревшие выводы | `generated_at`, sync badge, invalidation через cache relationships |
| Маленькие SVG-path недоступны | HTML-список групп/регионов, keyboard controls, focus restore |

---

## 16. После MVP, отдельными PR

- Пользовательские периоды и сравнение произвольных диапазонов.
- Server-side `target_group/target_region` через `EXISTS`, если появится пагинация
  каталога.
- Редактор muscle targets для персональных упражнений.
- Настраиваемые цели/диапазоны под программу пользователя вместо общего ориентира.
- RPE-модификатор с `rpe_coverage`, субъективные check-ins боли/самочувствия и сон.
- Перенос AI muscle volume на targets с отдельным ревью снапшотов и промптов.
- Учёт стороны тела только после появления side-specific данных в подходах.
- Более подробная региональная модель восстановления после проверки базовой
  групповой эвристики на реальных данных.

---

## 17. Итоговая граница MVP

MVP считается полным только когда работают **обе** основные задачи:

1. Пользователь нажимает на мышцу и сразу получает релевантный список упражнений с
   возможностью добавить их в тренировку.
2. Пользователь видит не просто раскрашенное тело, а объём, текущее восстановление,
   достоверность данных и конкретный региональный перекос с переходом к упражнениям
   для отстающей области.

Ради первой раскраски SVG нельзя приносить в жертву корректность привязки,
доступность, offline и воспроизводимость истории.
