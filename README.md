# MyLofi Fitness & Nutrition PWA

[![Python](https://img.shields.io/badge/Python-3.10%2B-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.112-009688.svg)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15%2B-4169E1.svg)](https://www.postgresql.org/)
[![PWA](https://img.shields.io/badge/PWA-offline--ready-5A0FC8.svg)](https://web.dev/progressive-web-apps/)

MyLofi — прогрессивное веб-приложение для контроля питания и тренировок. Фото блюда превращается в КБЖУ и рекомендации ИИ-нутрициолога, тренировки ведутся в реальном времени с учётом подходов, повторов, RPE, отдыха и кардио-метрик, а ИИ-тренер помогает спланировать сессию и разбирает её после завершения. Приложение работает офлайн: изменения складываются в очередь и синхронизируются при возвращении сети.

---

## ✨ Возможности

### Питание
- Загрузка фото еды (JPEG/PNG/WebP/GIF, HEIC/HEIF через `pillow-heif`) с перекодированием в WebP, сжатием и миниатюрами.
- ИИ-распознавание блюда: название, калории, белки, жиры, углеводы, клетчатка, сахар, натрий, оценка качества.
- Структурированный вердикт нутрициолога: краткое резюме, описание блюда и конкретная рекомендация. Версия промпта и персона сохраняются вместе с результатом.
- Дневник по дням, неделям, месяцам и произвольному диапазону; итоги дня, графики и ИИ-итог дня.
- Комментарий к блюду, ручное редактирование, повторный анализ и удаление записи.
- Персоны ИИ: добрый, строгий, саркастичный или свой стиль общения.
- **ИИ-Синергия** — совместный анализ питания и тренировок за 14/30 дней или свой период, с учётом сна и цели. Отчёт сохраняется и обновляется по расписанию (ручной пересчёт — не чаще раза в 5 минут).

### Тренировки
- Каталог упражнений с группами мышц, оборудованием, русскими названиями и кардио-упражнениями; личные упражнения пользователя.
- Шаблоны тренировок, быстрый старт, сборка сессии из каталога и редактирование состава.
- Активная тренировка: подходы, вес, повторы, RPE, время отдыха, длительность и дистанция для кардио; таймер отдыха.
- История, статистика, тоннаж, прогресс по упражнениям и личные рекорды.
- ИИ-план перед тренировкой и разбор сессии после неё (оценка, объём по группам мышц, рекомендации).
- Полностью офлайн-режим: активная сессия и завершение тренировки ставятся в очередь и синхронизируются позже.

### Профиль, тарифы и поддержка
- Антропометрия (пол, возраст, рост, вес, активность, цель) и автоматический расчёт BMR/TDEE и целевых КБЖУ по формуле Mifflin–St Jeor. Второй режим — своя норма: пользователь вводит калории и БЖУ сам, с явной пометкой, что за эти значения отвечает он.
- Отображение остатков квот, статуса PRO и срока действия подписки.
- Светлая, тёмная и системная темы.
- Вход через Telegram Mini App (бот InspectorAI): автоматическая авторизация по `initData`, привязка Telegram к email-аккаунту по одноразовому коду из профиля и добавление email + пароля Telegram-аккаунту.
- Обратная связь с вложениями (до 3 изображений) и ответом поддержки на email.

### Административная панель
- Дашборд с KPI, 14-дневными трендами и отдельной вкладкой «Аналитика»: новые пользователи, DAU/WAU, PRO и конверсия, завершённые тренировки, успешность ИИ, качество блюд, топ упражнений и поддержка.
- Поиск, фильтрация и пагинация пользователей; активация/деактивация и переключение прав администратора с подтверждением.
- Выдача PRO на 7/30 дней или произвольный диапазон дат. Продление идёт от `max(now, existing_expiry)`, поэтому оплаченное время не перезаписывается.
- Сброс дневной квоты фото и недельных квот ИИ-анализа.
- Статистика: всего/активных пользователей, активные сегодня, тренировки, приёмы пищи, доля ошибок ИИ.
- Обработка обращений: просмотр, смена статуса, выдача PRO и ответ на email через Brevo, просмотр вложений в полноэкранном просмотрщике.

### Офлайн и PWA
- Service worker с кешем оболочки, статики и каталога упражнений.
- IndexedDB-очередь мутаций и фоновая синхронизация после восстановления сети.
- Установка на экран «Домой», ярлыки «Сфотографировать еду» и «Начать тренировку».
- Самохостинг шрифта Inter и заранее собранный Tailwind CSS: `npm run build` кладёт минифицированные хэшированные бандлы в `static/dist/` (см. `docs/frontend-build.md`).
- Внутри Telegram Mini App service worker не регистрируется, а landing пропускается: приложение сразу авторизуется по `initData` (обычный браузер/PWA работает как раньше).

---

## 💳 Тарифы

| Возможность | Free | PRO |
|---|---|---|
| Распознавание фото блюда | 5 в сутки (UTC) | Безлимит |
| ИИ-разбор тренировки | 1 раз в 7 дней | Безлимит |
| Ручной пересчёт ИИ-итога дня | 1 раз в 7 дней | Безлимит |
| История ИИ-итогов дня | Последние 7 дней | Полная |
| ИИ-Синергия | — | Да |

PRO действует, пока `is_premium = true` и не истёк `premium_expires_at`. Истёкшая подписка автоматически возвращает Free-ограничения.

---

## 🚀 Технологический стек

**Бэкенд**
- Python 3.10+, FastAPI, Uvicorn
- PostgreSQL, SQLAlchemy 2 (AsyncSession), Alembic
- Pydantic v2 / pydantic-settings
- JWT (python-jose) с ротацией refresh-токенов, bcrypt + SHA-256 для паролей
- Google Gemini и OpenRouter через Cloudflare Worker: каскад текстовых и vision-моделей с таймаутами и fallback
- Реестр промптов с версиями (`app/prompts/`), snapshot-тесты промптов
- WebSocket для обновлений статуса блюд, ИИ-итогов и планов тренировок
- Фоновые задачи через `asyncio.create_task`, очистка зависших анализов
- Brevo API для кодов подтверждения и ответов поддержки
- Pillow + pillow-heif для обработки изображений

**Фронтенд**
- Vanilla JavaScript SPA на ES-модулях (`static/js/`)
- Tailwind CSS (прекомпилированный и минифицированный) + собственные CSS-компоненты
- Тёмная/светлая/системная тема, мобильный адаптивный интерфейс
- PWA: manifest, service worker, IndexedDB-очередь, офлайн-синхронизация

**Тестирование и качество**
- pytest, pytest-asyncio, httpx, Playwright (e2e)
- ruff, mypy
- Snapshot API-контракта (`tests/api_surface.json`) и snapshot промптов (`tests/snapshots/`)

**Развёртывание**
- Uvicorn за reverse proxy (Nginx); приложение рассчитано на один процесс (см. «Ограничения»).

---

## 🗂️ Структура проекта

```
mylofi/
├── alembic/                 # Миграции БД
│   └── versions/
├── app/
│   ├── api/
│   │   ├── deps.py          # Зависимости авторизации
│   │   └── v1/
│   │       ├── admin.py     # Админ-роутер
│   │       └── routes/      # auth, users, nutrition, workouts, ai, sessions, feedback, ws
│   ├── core/                # Конфигурация, rate limit, работа со временем
│   ├── db/                  # Сессия БД, сидирование и очистка тестовых пользователей
│   ├── models/              # SQLAlchemy-модели
│   ├── prompts/             # Реестр промптов и версии
│   ├── schemas/             # Pydantic-схемы
│   ├── services/            # Бизнес-логика: ИИ, питание, тренировки, лимиты, auth, email
│   ├── ws/                  # Менеджер WebSocket-соединений
│   └── main.py              # FastAPI-приложение, lifespan, статика, /health
├── static/
│   ├── css/                 # styles.css; сборка Tailwind и JS в static/dist/
│   ├── fonts/inter/         # Самохостинг шрифта
│   ├── icons/               # Иконки PWA
│   ├── images/              # Изображения для лендинга
│   ├── js/                  # Модули SPA (app, nutrition, workouts, profile, admin, api)
│   ├── index.html           # Точка входа
│   ├── manifest.json
│   └── sw.js                # Service worker (генерируется из sw.template.js)
├── tests/                   # Unit/integration, e2e Playwright, snapshots
├── docs/                    # Планы, аудиты и отчёты по разработке
├── scripts/                 # make_admin, reassign_user_id, оптимизация изображений и др.
├── uploads/                 # Приватные загрузки (создаётся автоматически, в git не входит)
├── alembic.ini
├── pytest.ini
└── mypy.ini
```

---

## 🛠️ Запуск локально

### Требования
- Python 3.10+
- PostgreSQL 15+
- Node.js не требуется: фронтенд отдаётся статикой без шага сборки

### 1. Виртуальное окружение и зависимости

```bash
python3 -m venv .venv
source .venv/bin/activate
```

В репозитории есть зафиксированный набор зависимостей:

```bash
pip install -r requirements.txt
```

Для тестов и линтеров дополнительно:

```bash
pip install -r requirements-dev.txt
```

### 2. База данных

Создайте базу и укажите на неё `DATABASE_URL`:

```bash
createdb mylofi
# или: psql -c "CREATE DATABASE mylofi;"
```

### 3. Переменные окружения

```bash
cp .env.example .env
```

Обязательные переменные:

- `DATABASE_URL` — например, `postgresql+asyncpg://postgres:postgres@localhost:5432/mylofi`
- `SECRET_KEY` — минимум 32 символа, не placeholder. Сгенерируйте:
  ```bash
  python -c "import secrets;print(secrets.token_urlsafe(48))"
  ```

Рекомендуемые:

- `GEMINI_API_KEY`, `OPEN_ROUTER_API_KEY`, `WORKER_URL` — без них ИИ-функции недоступны
- `BREVO_API_KEY` — без него коды регистрации/сброса и ответы поддержки не отправляются по email (код всё равно сохраняется в БД)
- `CORS_ORIGINS`, `UPLOAD_DIR`, `MAX_FILE_SIZE_MB`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`
- `TELEGRAM_BOT_TOKEN` (токен бота InspectorAI, только на сервере), `TELEGRAM_BOT_USERNAME` (без `@`), `TELEGRAM_WEBAPP_URL`, `TELEGRAM_AUTH_MAX_AGE_SECONDS` — для входа через Telegram Mini App; без токена `/api/v1/auth/telegram` отвечает 503, остальной сайт работает как раньше

### 4. Миграции

```bash
alembic upgrade head
```

При старте приложение проверяет подключение к БД и загружает каталог упражнений, но схему нужно приводить в актуальное состояние именно миграциями (`alembic upgrade head`). На полностью пустой БД эта команда создаёт актуальную схему и ставит текущий head.

### 5. Сервер разработки

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- Приложение: <http://localhost:8000>
- Swagger UI и ReDoc: `/docs` и `/redoc` только при `DEBUG=true`
- Health check: `GET /health`

### 6. Администратор

```bash
python scripts/make_admin.py --email user@example.com
# или по id:
python scripts/make_admin.py --id 1
```

### Тестовые пользователи для e2e

```bash
python -m app.db.seed_test_users
```

Создаёт `free_user@mylofi.test` и `premium_user@mylofi.test` с паролем `Password123!`. Удалить сгенерированные тестовые аккаунты:

```bash
python -m app.db.clean_test_users
```

### Скриншоты лендинга

```bash
python scripts/seed_landing_demo.py
python scripts/capture_landing_screenshots.py
```

`seed_landing_demo.py` наполняет тестовый PRO-профиль `premium_user@mylofi.test` демо-данными (питание, тренировки, замеры, ИИ-отчёты) и сбрасывает его прежние записи. `capture_landing_screenshots.py` снимает интерфейс через Playwright в тёмной и светлой темах и раскладывает оптимизированные WebP в `static/images/{Black,White}/{nutrition,workout,sinergy}/`. Оба шага требуют запущенного сервера на `http://localhost:8000`; перед повторной съёмкой сначала снова выполните сид (скрипт съёмки удаляет активную демо-тренировку после кадра).

---

## 🔌 API

Все маршруты доступны под `/api/v1`; админские — под `/api/v1/admin`. Авторизация — `Bearer <access_token>`.

| Группа | Основные маршруты |
|---|---|
| Auth | `POST /auth/register`, `/auth/verify-register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, восстановление пароля |
| Users | `GET/PATCH /users/me`, `PATCH /users/me/anthropometrics`, `GET /users/me/usage` |
| Nutrition | `POST /nutrition/photos`, `GET /nutrition/meals`, `/nutrition/summary`, `/nutrition/daily-summary`, `/nutrition/week`, `/nutrition/month`, `/nutrition/range`, `PATCH/DELETE /nutrition/meals/{id}`, retry-analysis |
| Workouts | Каталог и личные упражнения, шаблоны, сессии, подходы, история, статистика, тоннаж, прогресс, `sync-offline` |
| AI | `POST /ai/workout-preview`, `POST/GET /ai/workout-summary/{id}`, `POST/GET /ai/synergy` |
| Feedback | `POST /feedback` |
| Admin | Пользователи, статусы, PRO, сброс квот, статистика, `GET /admin/analytics`, обратная связь |
| WebSocket | `/ws` — обновления блюд, ИИ-итогов и планов тренировок |

---

## 🧪 Тестирование

Тесты используют реальную PostgreSQL из `DATABASE_URL`; каждый тест откатывает транзакцию.

```bash
pytest -v                          # unit + integration
pytest tests/test_auth.py -v       # один модуль
```

E2E Playwright требует запущенного сервера на `http://localhost:8000`, применённых миграций, тестовых пользователей и браузера:

```bash
playwright install chromium
pytest tests/e2e -v
```

Линтеры и проверка синтаксиса JS:

```bash
ruff check app tests
mypy app
node --check static/js/app.js
```

---

## 📚 Документация

- [`docs/ai-coach-prompts-plan.md`](docs/ai-coach-prompts-plan.md) — архитектура и план ИИ-промптов
- [`docs/ai-prompts-changelog.md`](docs/ai-prompts-changelog.md) — версии промптов
- [`docs/workouts-improvements-plan.md`](docs/workouts-improvements-plan.md) — развитие тренировок
- [`docs/workouts-improvements-report.md`](docs/workouts-improvements-report.md) — отчёт по тренировкам
- [`docs/exercise-catalog-target.md`](docs/exercise-catalog-target.md) — целевой каталог упражнений
- [`docs/bug-audit-report.md`](docs/bug-audit-report.md) — отчёт аудита и исправлений
- [`docs/full-audit-2026-12-22.md`](docs/full-audit-2026-12-22.md) — полный аудит от 2026-12-22 (баги, архитектура, UX, данные питания и тренировок)
- [`docs/fix-report-2026-12-22.md`](docs/fix-report-2026-12-22.md) — отчёт об исправлениях по итогам аудита

---

## ⚠️ Ограничения

- Приложение рассчитано на **один процесс** Uvicorn: rate limit, фоновые задачи и WebSocket-менеджер хранятся в памяти. Не запускайте несколько workers без внешнего хранилища.
- ИИ-функции требуют `GEMINI_API_KEY` / `OPEN_ROUTER_API_KEY` и доступный `WORKER_URL`; без них сценарии возвращают пустое состояние с причиной.
- Email-коды и ответы поддержки требуют действующего `BREVO_API_KEY`; без ключа письма не отправляются.
- Поле push-подписки есть в API и модели пользователя, но отправка Web Push пока не реализована.
- Загрузки (`uploads/`) отдаются только владельцу или администратору через проверку доступа.
