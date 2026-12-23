# Telegram Mini App для MyLofi (вторая точка входа через бота InspectorAI)

> **Дата:** 2026-12-23  
> **Статус:** план согласован, готов к реализации  
> **Проекты:**
> - MyLofi (сайт + API): `/Users/vojtivit/Desktop/python_test/mylofy/mylofi`
> - InspectorAI (Telegram-бот): `/Users/vojtivit/Desktop/python_test/InspectorAI/InspectorAI`
>
> **Домен Mini App:** `https://mylofi.live`

---

## 1. Цель и границы

### 1.1. Что делаем

У MyLofi появляется вторая точка входа — Telegram Mini App:

1. В боте **InspectorAI** добавляется кнопка «Открыть MyLofi» (инлайн-меню, постоянная кнопка меню чата и поддержка deep-link для привязки аккаунта).
2. По нажатию Telegram открывает `https://mylofi.live` в своём WebView на весь экран.
3. Пользователь автоматически авторизуется через `Telegram.WebApp.initData` (без ввода пароля).
4. У одного пользователя MyLofi может быть **и Telegram, и email + пароль** — аккаунты связываются друг с другом.

### 1.2. Что НЕ трогаем

- **SQLite-базы бота InspectorAI** (`nutrition.db`, `workouts.db`, `finance.db`, `access.db`, `settings.db`) не меняются.
- Логика модулей бота (нутрициолог, тренировки, финансы, ИИ, лимиты, PRO) не меняется.
- Данные бота и данные MyLofi остаются **раздельными**: записи из чата бота не видны в Mini App, записи Mini App не видны в чате бота. Это осознанное решение: «полный функционал — в Mini App/на сайте, метрики и записи в боте — отдельные».
- Лимиты/PRO бота (`access.db`) и тарифы/квоты MyLofi (`is_premium`, квоты) — независимые.
- Сайт и PWA в обычном браузере продолжают работать как раньше (email + пароль, service worker, офлайн-режим).

### 1.3. Архитектура

```
[Браузер / PWA] ──email+пароль──┐
                                  ├──► MyLofi (FastAPI + PostgreSQL, mylofi.live)
[Telegram-бот] ──web_app─────────┘        ▲
   │                                      │ initData → /api/v1/auth/telegram → JWT
   │  чат-модули (как раньше)             │
   ▼                                      │
[SQLite бота InspectorAI]        [Telegram WebView: Mini App]

Одна учётка MyLofi может иметь:
- email + hashed_password (вход на сайте)
- telegram_id (вход через Mini App)
- оба признака одновременно (после привязки)
```

**Связь через бота + логин/пароль:**

- Сайт (email-аккаунт) → профиль → «Привязать Telegram» → одноразовый код → ссылка на бота → бот присылает кнопку `web_app` с этим кодом → Mini App передаёт `initData + link_code` → `telegram_id` привязывается к существующему аккаунту.
- Telegram-аккаунт (создан автоматически) → профиль → «Добавить email и пароль» → код на email → та же учётка получает email + пароль и может входить на сайте.

### 1.4. Принятые решения

| Вопрос | Решение |
|---|---|
| Какой бот открывает Mini App | Существующий бот **InspectorAI** (его `BOT_TOKEN` используется для проверки `initData`) |
| Где хранятся данные Mini App | PostgreSQL MyLofi — **та же база**, что у сайта/PWA |
| База бота | Не меняется |
| Вход в Mini App | Автоматический по `initData`, автосоздание аккаунта при первом входе |
| Привязка к email-аккаунту | Одноразовый код из профиля сайта → deep-link на бота → кнопка `web_app` в Mini App |
| Telegram-аккаунт без email | Может добавить email + пароль в профиле Mini App/сайта (через код подтверждения) |
| Слияние двух аккаунтов с данными | В v1 не делается (см. § 10) |
| Landing внутри Telegram | Пропускается: сразу splash/авторизация → основное приложение |
| Service worker внутри Telegram | Не регистрируется; существующие регистрации на этом origin снимаются |

---

## 2. Бэкенд MyLofi

### 2.1. Модель данных и миграция Alembic

Файл миграции: `alembic/versions/047_telegram_auth.py` (следующий номер после `046_background_jobs.py`).

1. В `User` (`app/models/__init__.py`):
   ```python
   telegram_id: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True, unique=True, index=True)
   ```
   - `NULL` у существующих пользователей (миграция безопасна, backfill не нужен).
   - `BigInteger`, т.к. ID Telegram может превышать 32-битный `int`.
   - Уникальность обеспечивается индексом/констрейнтом в PostgreSQL (NULL не конфликтуют).

2. Новая таблица `telegram_link_codes`:
   ```python
   class TelegramLinkCode(Base):
       __tablename__ = "telegram_link_codes"
       id: int PK
       user_id: int FK users.id ON DELETE CASCADE, index
       code_hash: str(64) unique index   # SHA-256 от кода, сам код не храним
       expires_at: datetime
       used_at: datetime | None
       created_at: datetime
   ```

3. Схемы (`app/schemas/__init__.py`):
   - `TelegramAuthRequest { init_data: str, link_code: Optional[str] = None }`
   - `TelegramLinkCodeResponse { code: str, deep_link: str, expires_at: datetime }`
   - `TelegramEmailRequest { email: TestEmailStr, password: str }` (мин. длина как в `UserRegister`)
   - `TelegramEmailConfirm { email: TestEmailStr, code: str }`
   - В `UserMe` добавить:
     - `telegram_linked: bool = False`
     - `email_is_placeholder: bool = False`
   - `_user_me()` в `app/api/v1/routes/users.py` заполняет их по `user.telegram_id is not None` и `is_placeholder_email(user.email)`.

### 2.2. Конфигурация (`app/core/config.py`, `.env.example`)

Добавить настройки:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `None` | Токен бота InspectorAI для проверки подписи `initData` (на сервере, наружу не отдаётся) |
| `TELEGRAM_BOT_USERNAME` | `""` | Username бота без `@` для deep-link `t.me/<bot>?start=link_<code>` |
| `TELEGRAM_WEBAPP_URL` | `https://mylofi.live` | Публичный URL мини-аппа |
| `TELEGRAM_AUTH_MAX_AGE_SECONDS` | `600` | Максимальный возраст `auth_date` в `initData` |

Требования:
- В `.env.example` — только плейсхолдеры.
- Если `TELEGRAM_BOT_TOKEN` пуст, эндпоинты Telegram-авторизации отвечают `503` с понятным сообщением, остальной сайт работает как раньше.
- В production токен обязателен.

### 2.3. Сервис проверки `initData` (`app/services/telegram.py`)

Реализовать по официальной схеме Telegram Mini Apps:

1. `init_data` — query string из `Telegram.WebApp.initData`.
2. Разобрать через `urllib.parse.parse_qsl(..., keep_blank_values=True)`.
3. Извлечь `hash`, остальные поля отсортировать по ключу, склеить `key=value` через `\n` (включая `signature` и `query_id`, если пришли — это часть data-check-string).
4. `secret_key = HMAC_SHA256(key=b"WebAppData", msg=bot_token)`
5. `expected = HMAC_SHA256(key=secret_key, msg=data_check_string).hexdigest()`
6. Сравнить через `hmac.compare_digest(expected, hash)`.
7. Проверить `auth_date`: `now - auth_date <= TELEGRAM_AUTH_MAX_AGE_SECONDS` (и `auth_date` не из будущего больше допустимого skew, например 60 c).
8. Распарсить `user` (JSON): `id`, `first_name`, `last_name`, `username`, `language_code`, `is_premium`. Обязателен `id`.
9. Вернуть типизированный результат `TelegramInitUser` либо бросить понятную ошибку (`TelegramAuthError`: `invalid_signature`, `expired`, `malformed`).

Дополнительно:
- `create_placeholder_email(telegram_id)` → `tg_<id>@telegram.example` (проходит `_validate_test_email`, зарезервированный TLD).
- `is_placeholder_email(email)` — регэксп `^tg_\d+@telegram\.example$`.
- `user_has_data(db, user_id)` — проверка наличия доменных данных для решения о безопасном удалении пустого авто-аккаунта (см. § 2.5).
- `generate_link_code()` — `secrets.token_urlsafe`/base32, например 8–10 символов; хранить только `hash_token(code)`.

### 2.4. Авторизация через Telegram

Новый роутер `app/api/v1/routes/telegram.py` (подключить в `app/api/v1/routes/__init__.py`, порядок не важен) **или** размещение в `auth.py` + `users.py`. Рекомендуется отдельный роутер, чтобы не раздувать `auth.py`.

#### `POST /api/v1/auth/telegram`

Публичный. Тело: `TelegramAuthRequest`. Ответ: `Token` + установка HttpOnly cookies `access_token`/`refresh_token` (как в `/auth/login`).

Логика:

1. Rate limit по IP (переиспользовать `_enforce_rate_limit` из `_common.py`; отдельные лимиты, например 30/мин на IP и 20/мин на `telegram_id` после валидации).
2. Проверить `initData` (если `TELEGRAM_BOT_TOKEN` не задан — 503).
3. Найти пользователя по `telegram_id`.
4. **Если `link_code` передан** — ветка привязки (см. § 2.5).
5. **Если `link_code` нет:**
   - пользователь найден, `is_active=True` → выдать токены;
   - найден, но `is_active=False` → `403` («Аккаунт деактивирован»);
   - не найден → создать:
     - `email = tg_<id>@telegram.example`;
     - `hashed_password = get_password_hash(secrets.token_urlsafe(32))` (пароль неизвестен никому);
     - `full_name` из `first_name` + `last_name` (обрезать до 255);
     - `is_verified=True`, `role=USER`, `is_admin=False` (через Telegram админ не выдаётся; первый пользователь-админ создаётся только существующей регистрацией);
     - гонку двух параллельных первых входов обработать: `IntegrityError` по `telegram_id` → rollback → повторный `SELECT` и выдать токены существующему.
6. `last_seen_at = now`, `create_user_tokens(db, user)`, установить cookies, вернуть `Token(access_token=...)`.

Вынести общий хелпер установки auth-cookies из `auth.py` (сейчас код дублируется в `verify_register`, `login`, `refresh_token`) или переиспользовать локальную функцию — главное, чтобы `Secure` зависел от `settings.ENVIRONMENT == "production"`, `SameSite=Lax`, `HttpOnly` как сейчас.

#### Ограничение `forgot-password` для placeholder-email

В `POST /auth/forgot-password` для адресов, где `is_placeholder_email(user.email)`, не отправлять письмо (вернуть тот же нейтральный ответ `code_sent`), чтобы не было ошибок Brevo и попыток сброса несуществующей почты.

### 2.5. Привязка Telegram к email-аккаунту

#### `POST /api/v1/users/me/telegram/link-code` (auth required)

- Требует `get_current_user`.
- Если у пользователя уже есть `telegram_id` → `409` с detail `telegram_already_linked`.
- Удалить/пометить использованными прошлые непогашенные коды этого пользователя.
- Сгенерировать код, сохранить `TelegramLinkCode(user_id=current_user.id, code_hash=hash_token(code), expires_at=now+10min)`.
- Вернуть:
  ```json
  {
    "code": "AB12CD34",
    "expires_at": "...",
    "deep_link": "https://t.me/<TELEGRAM_BOT_USERNAME>?start=link_AB12CD34"
  }
  ```
- Rate limit на пользователя (например 10 кодов/час).
- В UI показывать код и кнопку-ссылку «Открыть бота» (`deep_link`), чтобы на телефоне сразу перейти в Telegram.

#### Бот (InspectorAI): deep-link payload

В `handlers/base.py` `start()` (или отдельный хендлер до существующей логики) обработать `context.args`:

- Если первый аргумент начинается с `link_`:
  - `code = arg[5:]` (только `[A-Za-z0-9_-]`, ограничить длину);
  - отправить сообщение: «Нажмите кнопку ниже, чтобы привязать Telegram к аккаунту MyLofi» + `InlineKeyboardMarkup([[InlineKeyboardButton("🔗 Привязать Telegram", web_app=WebAppInfo(url=f"{MYLOFI_WEBAPP_URL}/?link_code={code}"))]])`;
  - не менять базу/состояние бота; обычный `/start` без payload работает как раньше.
- Пользователь без доступа к боту (blocked/removed) обрабатывается существующей проверкой `authorized_users` до этого блока.

#### `POST /api/v1/auth/telegram` с `link_code`

1. Валидировать `initData`, получить `tg_id`.
2. Найти код по `hash_token(link_code)`; проверить:
   - существует;
   - `expires_at > now`;
   - `used_at is None`;
   - целевой пользователь активен.
   Иначе `400` с понятным кодом (`invalid_link_code`, `expired_link_code`, `link_code_used`).
3. Найти `tg_user` по `telegram_id`, `target = code.user_id`.
4. Ветвление:
   - `target.telegram_id == tg_id` → уже привязан, просто пометить код использованным, выдать токены `target`.
   - `target.telegram_id` занят другим `telegram_id` → `409` (`telegram_already_linked_to_other_account`).
   - `tg_user` существует и `tg_user.id != target.id`:
     - если `user_has_data(db, tg_user.id)` → `409` (`telegram_account_has_data`, текст: «Этот Telegram уже использовался в MyLofi, а аккаунт содержит данные. Объединение аккаунтов пока не поддерживается — войдите в нужный аккаунт на сайте»);
     - если данных нет (пустой авто-аккаунт) → удалить его refresh-токены/коды и сам аккаунт, затем `target.telegram_id = tg_id`.
   - `tg_user` не существует → `target.telegram_id = tg_id`.
5. В одной транзакции: проставить `telegram_id`, пометить код `used_at=now` (условным UPDATE `WHERE used_at IS NULL` или блокировкой строки, чтобы два параллельных запроса не использовали один код), закоммитить. При гонке за `telegram_id` — `IntegrityError` → `409`.
6. Выдать токены `target` (пользователь сразу авторизован в Mini App как владелец email-аккаунта).
7. Frontend после успеха очищает `link_code` из URL (`history.replaceState`), чтобы код не светился и не отправлялся повторно.

#### `DELETE /api/v1/users/me/telegram` (auth required)

- Если `is_placeholder_email(user.email)` → `400` (`cannot_unlink_only_login`): иначе пользователь потеряет единственный способ входа.
- Иначе `user.telegram_id = None`; вернуть `UserMe`.
- Опционально: инвалидировать неиспользованные `telegram_link_codes`.

### 2.6. Добавление email + пароля Telegram-аккаунту

Для пользователей, созданных через Telegram (`email_is_placeholder == true`), дать возможность получить обычный вход на сайт.

#### `POST /api/v1/users/me/email/request-code` (auth required)

Тело: `TelegramEmailRequest { email, password }`.
- Разрешено только если `is_placeholder_email(current_user.email)`; иначе `400` (`email_already_set`).
- Email нормализовать (lower/strip), проверить, что не занят другим пользователем (если занят — `400`/`409` с понятным сообщением; можно не раскрывать детали, но для UX лучше явное «email уже используется»).
- Создать/перезаписать `VerificationCode(email=email, purpose="link_email", password_hash=get_password_hash(password))` + отправить код через существующий `send_verification_email` (нужен шаблон/ветка для `purpose="link_email"` в `app/services/email.py`).
- Rate limits как у `resend-code` (IP + email).
- Если SMTP/Brevo недоступен — пробросить существующую ошибку.

#### `POST /api/v1/users/me/email/confirm` (auth required)

Тело: `TelegramEmailConfirm { email, code }`.
- Найти `VerificationCode(email, purpose="link_email")`, проверить срок и код (`verify_verification_code`), лимит попыток.
- Проверить, что `email` всё ещё не занят другим пользователем, а текущий пользователь всё ещё placeholder.
- Установить `current_user.email = email`, `current_user.hashed_password = stored.password_hash`, `current_user.is_verified = True`, удалить код.
- Вернуть `UserMe` (`email_is_placeholder=false`).
- После этого пользователь может войти на сайте по email+паролю и видеть те же данные; `telegram_id` остаётся привязан.

### 2.7. Тесты бэкенда MyLofi

Новые тесты (например `tests/test_telegram_auth.py`):

- Подпись `initData`: валидный сгенерированный набор → ok; изменён любой символ/hash → ошибка; неверный token → ошибка; отсутствует `hash`/`user` → ошибка; `auth_date` просрочен → ошибка; `auth_date` из будущего → ошибка; пустые/дополнительные поля обрабатываются корректно.
- `POST /auth/telegram`: первый вход создаёт пользователя с placeholder email и `telegram_id`, возвращает токен; повторный вход возвращает того же пользователя; деактивированный → 403; `TELEGRAM_BOT_TOKEN` не задан → 503; гонка/IntegrityError обрабатывается.
- Привязка: генерация кода только для авторизованного и не привязанного; успешная привязка при существующем email-аккаунте; повторное использование кода → ошибка; просроченный код → ошибка; Telegram уже привязан к другому аккаунту → 409; пустой авто-аккаунт удаляется; авто-аккаунт с данными → 409 без изменений.
- Email для TG-аккаунта: запрос кода + подтверждение меняет email/пароль на той же записи, `telegram_id` сохраняется; занятый email отклоняется; для обычного email-пользователя request-code → 400; после подтверждения работает обычный `/auth/login`.
- Unlink: для email-пользователя сбрасывает `telegram_id`; для placeholder-пользователя → 400.
- `forgot-password` для placeholder-email не вызывает отправку письма (мок).
- Обновить `tests/api_surface.json` (команда в docstring `tests/test_api_surface.py`) — новые эндпоинты и схемы.
- Убедиться, что существующие тесты `test_auth.py` и др. проходят.

### 2.8. CSP и заголовки

`app/main.py` `security_headers`: в `script-src` добавить `https://telegram.org` (SDK Telegram грузится с `https://telegram.org/js/telegram-web-app.js`). Остальные директивы не меняются. `X-Frame-Options`/`frame-ancestors` не мешают: Telegram открывает Mini App как обычную top-level страницу, не iframe.

---

## 3. Фронтенд MyLofi

### 3.1. Новый модуль `static/js/telegram.js`

Отдельный ES-модуль, без зависимостей от DOM-рендера:

- `isTelegramMiniApp()` — `Boolean(window.Telegram?.WebApp?.initData)`.
- `getInitData()` — `window.Telegram.WebApp.initData`.
- `getStartParam()` / `getLinkCode()` — `new URLSearchParams(location.search).get('link_code')` (fallback из `Telegram.WebApp.initDataUnsafe.start_param`, если решим использовать `startapp`).
- `init()`:
  - `tg.ready()`;
  - `tg.expand()`;
  - если доступен `tg.requestFullscreen` и `tg.isVersionAtLeast('8.0')` — опционально попробовать full-screen с fallback (не обязательно для v1);
  - `tg.disableVerticalSwipes?.()` — не критично, учесть UX скролла;
  - тема: по умолчанию применить `tg.colorScheme` (`dark`/`light`) через существующий `Theme`, подписаться на `themeChanged`; ручной выбор пользователя (localStorage `theme`) имеет приоритет;
  - safe-area: прокинуть `tg.safeAreaInset`/`tg.contentSafeAreaInset` (и события `safeAreaChanged`/`contentSafeAreaChanged`) в CSS-переменные, чтобы верх/низ не перекрывались шапкой Telegram;
  - `BackButton`: опционально показать на вложенных экранах (если не успеваем — v1.1).
- `authenticate()` → `API.post('/auth/telegram', { init_data, link_code })`, возвращает `{ access_token }`; cookies выставляются сервером.
- `disableServiceWorker()` — если TMA, снять существующие регистрации SW (`navigator.serviceWorker.getRegistrations()` → `unregister`) и не регистрировать новый.

### 3.2. Подключение SDK и service worker

- `static/index.html`:
  - в `<head>` добавить `<script src="https://telegram.org/js/telegram-web-app.js"></script>` (обычный блокирующий скрипт, чтобы `window.Telegram` был готов к моменту выполнения inline-скрипта и модуля `app.js`);
  - в inline-скрипте регистрации SW добавить guard: если `window.Telegram?.WebApp?.initData` — не регистрировать, а снять существующие регистрации (либо вызывать `Telegram.disableServiceWorker()` из модуля — главное, чтобы inline-регистрация не успела создать новый SW);
  - обновить `?v=` у `app.js` (и других изменённых скриптов).
- `static/sw.js`:
  - добавить `/static/js/telegram.js` (и новые profile-модули) в `SHELL_ASSETS`;
  - поднять `SHELL_CACHE`/`RUNTIME_CACHE`/`CATALOG_CACHE` (v174 → v175).
- `static/js/app.js`:
  - импортировать `Telegram` из `./telegram.js`;
  - в `init()` до стандартной логики токенов/refresh: если `Telegram.isTelegramMiniApp()`:
    1. `Telegram.init()`;
    2. определить `link_code`;
    3. если нет локального access-токена, либо токен невалиден, либо есть `link_code`, либо refresh-cookie не сработал → `POST /auth/telegram` и сохранить токены (существующие методы `loadTokens`/`saveTokens`/`clearTokens`);
    4. загрузить `/users/me`, инициализировать БД/SyncEngine, показать main и `loadStateAndShowPage()`, **не показывая landing**;
    5. при ошибке авторизации показать понятный экран с кнопкой «Повторить» (и, опционально, ссылкой «Войти по email» — но обычный landing с email-формой внутри Telegram не обязателен).
  - если TMA есть, но `initData` пустой/невалиден — не пытаться авторизоваться молча, показать ошибку/обычный экран входа.
- `static/js/app/sync.js` и `static/js/app/actions.js`: при необходимости учесть, что в TMA SW нет (офлайн-очередь IndexedDB продолжает работать через `navigator.onLine`/sync при возврате сети; фоновый sync от SW просто не вызывается).

### 3.3. Профиль: блок «Telegram» и «Email и пароль»

Файлы: `static/js/profile/render.js`, новый `static/js/profile/telegram.js` (или секция в существующем профиле — по стилю текущих модулей), `static/js/profile.js` (подключение).

Показывать в профиле секцию «Вход и аккаунт»:

1. **Статус Telegram**: «Telegram привязан» / «Не привязан».
2. Если не привязан (email-пользователь):
   - Кнопка «Привязать Telegram» → `POST /users/me/telegram/link-code` → показать код и кнопку/ссылку «Открыть бота в Telegram» (`deep_link`, `target="_blank"` или `location.href`). Текст: «Откройте бота, нажмите синюю кнопку — аккаунт привяжется автоматически. Код действует 10 минут.»
   - При желании — кнопка «Скопировать код».
3. Если привязан и есть обычный email: кнопка «Отвязать Telegram» (с подтверждением) → `DELETE /users/me/telegram`.
4. Если `email_is_placeholder == true` (аккаунт создан через Telegram):
   - Форма «Добавить email и пароль»: email + пароль → `POST /users/me/email/request-code` → ввод 6-значного кода → `POST /users/me/email/confirm`.
   - После успеха обновить `state.user` и показать, что теперь можно входить на сайте по email.
   - Кнопка «Отвязать Telegram» скрыта/недоступна.
5. В Mini App обработка `?link_code=...`: после успешного `/auth/telegram` с `link_code` убрать параметр из URL, показать toast «Telegram привязан к аккаунту», обновить `state.user`.
6. Стили — в `static/css/styles.css` в стиле существующих карточек/форм; строки на русском, как в остальном UI.

### 3.4. Тесты фронтенда

- Если в проекте есть JS-тесты (`tests/js/`) — добавить unit-тесты для парсинга `link_code`/определения TMA (при наличии инфраструктуры); иначе проверить lint-командами из `AGENTS.md`:
  - `node -c static/js/telegram.js`
  - `node -c static/js/app.js` и т.д.
- Ручная проверка в браузере (обычный режим) — регрессия не сломана: landing, email-логин, PWA/SW, офлайн-очередь.

---

## 4. Бот InspectorAI

Минимальные изменения, SQLite и модули не трогаем.

### 4.1. Конфиг

- `config.py`:
  ```python
  MYLOFI_WEBAPP_URL = os.getenv("MYLOFI_WEBAPP_URL", "https://mylofi.live").rstrip("/")
  ```
- `.env.example`: добавить `MYLOFI_WEBAPP_URL=https://mylofi.live`.
- Учесть, что токен бота в этом проекте читается из env-переменной `InspectorGPT` (`config.BOT_TOKEN`); в MyLofi-сервере тот же токен кладётся в `TELEGRAM_BOT_TOKEN`.

### 4.2. Кнопка Mini App в главном меню

`handlers/menu_handlers.py`:

- В `main_menu_view(user_id)` добавить строку:
  ```python
  [
      InlineKeyboardButton(
          "🌐 Открыть MyLofi",
          web_app=WebAppInfo(url=config.MYLOFI_WEBAPP_URL),
      )
  ]
  ```
  (кнопки `web_app` разрешены Telegram только в приватных чатах; меню бота и так приватное — при необходимости проверять `update.effective_chat.type == "private"` в `show_main_menu`).
- Кнопка не должна ломать существующие callback-и и тесты (`tests/test_pro_requests.py`, `tests/test_admin_panel.py` проверяют `callback_data`; у `web_app`-кнопки `callback_data=None` — убедиться, что тесты проходят, и добавить проверку наличия кнопки с корректным `web_app.url`).

### 4.3. Постоянная кнопка меню чата

`main.py` → `post_init(application)`:

- После `set_my_commands` добавить:
  ```python
  await application.bot.set_chat_menu_button(
      menu_button=MenuButtonWebApp(
          text="MyLofi",
          web_app=WebAppInfo(url=config.MYLOFI_WEBAPP_URL),
      )
  )
  ```
  в `try/except` с логированием, чтобы ошибка Telegram не валила старт бота.
- Импортировать `MenuButtonWebApp, WebAppInfo` из `telegram`.

### 4.4. Deep-link для привязки аккаунта

`handlers/base.py` → `start()`:

- После проверки доступа и до показа обычного меню:
  ```python
  args = getattr(context, "args", None) or []
  payload = (args[0] if args else "").strip()
  if payload.startswith("link_"):
      code = payload[5:]
      if re.fullmatch(r"[A-Za-z0-9_-]{4,64}", code):
          url = f"{config.MYLOFI_WEBAPP_URL}/?link_code={quote(code)}"
          await update.effective_message.reply_text(
              "🔗 Нажмите кнопку ниже, чтобы привязать Telegram к аккаунту MyLofi.",
              reply_markup=InlineKeyboardMarkup([[
                  InlineKeyboardButton("🔗 Привязать Telegram", web_app=WebAppInfo(url=url))
              ]]),
          )
          return
  ```
- Обычный `/start`, `/menu`, остальные команды и диалоги работают без изменений.
- Никаких записей в SQLite бота и вызовов MyLofi API из бота не требуется.

### 4.5. Тесты бота

- Новый тест: `main_menu_view` содержит кнопку `web_app` с URL из конфига.
- Тест deep-link: `start` с `context.args=["link_ABC123"]` отвечает сообщением с `web_app`-кнопкой, URL содержит `?link_code=ABC123`; невалидный payload не ломает старт.
- Существующие тесты бота проходят: `python -m pytest tests/ -q` (учесть, что часть тестов может требовать `PYTHONPATH`/venv — запускать из директории `InspectorAI/InspectorAI`).

---

## 5. Порядок реализации (этапы)

### Этап 1. Бэкенд: модель, миграция, проверка `initData`, `/auth/telegram`

- [ ] `User.telegram_id` + `TelegramLinkCode` в моделях, миграция `047_telegram_auth.py` (up/down проверить на тестовой БД).
- [ ] Настройки в `config.py`, `.env.example`.
- [ ] `app/services/telegram.py` (валидация `initData`, хелперы placeholder email, генерация кодов).
- [ ] `POST /api/v1/auth/telegram` (без link-ветки сначала), выдача токенов/cookies, rate limit, автосоздание пользователя.
- [ ] Хелпер установки auth-cookies (убрать дублирование при желании).
- [ ] Тесты валидации и эндпоинта; обновить `tests/api_surface.json`.

### Этап 2. Бэкенд: привязка Telegram ↔ email

- [ ] Модель/эндпоинты `users/me/telegram/link-code`, `DELETE users/me/telegram`.
- [ ] Логика `link_code` в `/auth/telegram` (включая удаление пустого авто-аккаунта и 409 при данных).
- [ ] Эндпоинты `users/me/email/request-code` и `/confirm`, purpose `link_email` в письмах, блокировка `forgot-password` для placeholder.
- [ ] Расширение `UserMe` (`telegram_linked`, `email_is_placeholder`) и `_user_me`.
- [ ] Тесты всех веток, обновить API snapshot.

### Этап 3. Фронтенд: SDK, авто-авторизация, профиль

- [ ] CSP в `app/main.py` (`https://telegram.org`), SDK в `index.html`.
- [ ] `static/js/telegram.js`, guard для service worker, обновление `sw.js` (assets + версия кэша).
- [ ] Авто-вход в `App.init()` с TMA, пропуск landing, обработка `link_code`.
- [ ] Секция профиля: статус, привязка, добавление email/пароля, отвязка.
- [ ] Проверка `node -c` для изменённых JS, регрессия в обычном браузере.

### Этап 4. Бот InspectorAI

- [ ] `MYLOFI_WEBAPP_URL` в `config.py`/`.env.example`.
- [ ] Кнопка `web_app` в `main_menu_view`.
- [ ] `MenuButtonWebApp` в `post_init`.
- [ ] Deep-link `link_<code>` в `start()`.
- [ ] Тесты и прогон существующего набора тестов бота.

### Этап 5. Настройка окружения и деплой

1. MyLofi (прод):
   - прописать в `.env`:
     - `TELEGRAM_BOT_TOKEN=<токен бота InspectorAI>`
     - `TELEGRAM_BOT_USERNAME=<username бота без @>`
     - `TELEGRAM_WEBAPP_URL=https://mylofi.live`
     - `TELEGRAM_AUTH_MAX_AGE_SECONDS=600`
     - убедиться, что `ENVIRONMENT=production` (тогда cookies `Secure`);
   - `alembic upgrade head`;
   - задеплоить код и статику, перезапустить приложение;
   - проверить `https://mylofi.live/health`, `/api/v1/auth/telegram` с пустым телом (ожидаем 422/400).
2. InspectorAI (бот):
   - `MYLOFI_WEBAPP_URL=https://mylofi.live` в `.env`;
   - задеплоить/перезапустить бота (бот должен работать 24/7, чтобы кнопка меню и `/start` были доступны).
3. Проверить, что токен бота в обоих сервисах совпадает (при ротации токена обновить в двух местах).

### Этап 6. QA

Матрица ручной проверки:

- [ ] Telegram iOS / Android / Desktop: меню бота → «Открыть MyLofi» и постоянная кнопка меню открывают `https://mylofi.live`, приложение разворачивается, контент не перекрыт шапкой/жестами.
- [ ] Первый вход: аккаунт создаётся без email/пароля, открывается основной экран (не landing); фото еды/тренировка/статистика/профиль работают, запросы идут с JWT, refresh после истечения access-токена работает.
- [ ] Второй вход: тот же пользователь, те же данные.
- [ ] Обычный браузер/PWA: регрессия не сломана, SW регистрируется как раньше, офлайн-режим работает.
- [ ] Привязка: email-пользователь на сайте генерирует код → открывает deep-link → в боте кнопка «Привязать Telegram» → Mini App открывается и привязывается к тому же аккаунту; данные с сайта видны; повторный код/просроченный код отклоняются.
- [ ] TG-пользователь добавляет email и пароль → выходит на сайте по email+паролю → видит тот же аккаунт.
- [ ] Отвязка: email-пользователь может отвязать; TG-only — нет.
- [ ] Бот: все прежние команды/меню/модули работают, базы не изменились; группы не затронуты.
- [ ] Безопасность: запрос `/auth/telegram` с подделанным `initData`/просроченным `auth_date` → 401/400; в HTML/JS нет bot token.

---

## 6. Критерии готовности (Definition of Done)

1. Из бота InspectorAI можно открыть Mini App `https://mylofi.live` двумя способами: кнопка в меню и постоянная кнопка меню чата.
2. Пользователь в Telegram автоматически авторизован по `initData`; аккаунт создаётся при первом входе; повторный вход ведёт в тот же аккаунт.
3. Сайт/PWA работает как раньше; PWA и Mini App используют одну базу MyLofi.
4. Реализована привязка Telegram ↔ существующий email-аккаунт через код из профиля + deep-link через бота; реализовано добавление email+пароля Telegram-аккаунту.
5. SQLite-база и функциональность бота InspectorAI не изменены (кроме добавления UI-кнопок и обработки `start` payload).
6. Все существующие тесты MyLofi и InspectorAI проходят; добавлены новые тесты (backend + bot); обновлён `tests/api_surface.json`; JS проходит `node -c`.
7. Документация/env обновлены; деплой и QA по чек-листу выполнены.

---

## 7. Риски и ограничения

| Риск | Митигация |
|---|---|
| Cookies в WebView Telegram на некоторых клиентах | Проверить refresh на iOS/Android/Desktop; access-токен уже хранится в localStorage и шлётся Bearer. Если cookie-refresh не работает — рассмотреть отдельный сценарий обновления токена (только после теста; не хранить refresh в localStorage без необходимости) |
| `initData` фиксируется при открытии Mini App и через `N` минут протухает | JWT/refresh живут дольше; при истечении refresh-сессии пользователь переоткрывает Mini App. `TELEGRAM_AUTH_MAX_AGE_SECONDS` — компромисс между удобством и окном replay |
| Старый service worker в WebView отдаёт устаревший shell | В TMA SW не регистрируется, существующие регистрации снимаются; поднять версию кэша в `sw.js` и `?v=` в `index.html` |
| Гонки при первом входе/привязке | Уникальный индекс на `telegram_id`, `IntegrityError` → повторный SELECT/409; условное потребление `link_code` в транзакции |
| Общий bot token в двух сервисах | Хранить только в серверных `.env`; при компрометации перевыпустить токен в BotFather и обновить в обоих местах |
| Автосозданный TG-аккаунт с данными при попытке привязки к email | Не сливать автоматически: вернуть 409 с понятным текстом; пустой авто-аккаунт удаляется |
| Плейсхолдер-email `tg_<id>@telegram.example` в письмах/сбросе пароля | `forgot-password` для placeholder не отправляет письмо; в UI явно предлагать добавить email |
| Bot token/`initData` в логах | Не логировать `init_data`, `hash`, токены; в ошибках только коды причин |
| Две разные сущности (бот/сайт) | Явно зафиксировано в § 1.2: данные и PRO/лимиты не синхронизируются в v1 |

---

## 8. Что осознанно не делаем в v1

- Не переносим и не синхронизируем данные из SQLite бота (`nutrition.db`, `workouts.db`, `finance.db`) в PostgreSQL MyLofi.
- Не объединяем два уже существующих аккаунта MyLofi (email-аккаунт и Telegram-автоаккаунт с данными) — только привязка при пустом автоаккаунте или через код с сайта.
- Не делаем отдельного брендированного бота MyLofi (используем существующего InspectorAI; при желании легко переключить на другой `BOT_TOKEN`/username позже).
- Не делаем платежи/подписки и не синхронизируем PRO-статусы бота и MyLofi.
- Не добавляем обязательный full-screen API (`requestFullscreen`) — базовый `expand()` достаточен; можно добавить после проверки на клиентах.
- Не меняем существующую логику auth (email/пароль, refresh-ротация, rate limits) — только расширяем.

---

## 9. Затрагиваемые файлы (сводно)

**MyLofi — backend:**
- `app/models/__init__.py`
- `alembic/versions/047_telegram_auth.py` (новый)
- `app/core/config.py`, `.env.example`
- `app/services/telegram.py` (новый)
- `app/api/v1/routes/telegram.py` (новый) и/или `auth.py`, `users.py`
- `app/api/v1/routes/__init__.py`
- `app/schemas/__init__.py`
- `app/services/email.py` (purpose `link_email`)
- `app/main.py` (CSP)
- `tests/test_telegram_auth.py` (новый), `tests/api_surface.json`

**MyLofi — frontend:**
- `static/index.html`
- `static/sw.js`
- `static/js/telegram.js` (новый)
- `static/js/app.js`, `static/js/app/sync.js` (при необходимости)
- `static/js/profile/telegram.js` (новый), `static/js/profile/render.js`, `static/js/profile.js`
- `static/css/styles.css`

**InspectorAI (бот):**
- `config.py`, `.env.example`
- `handlers/menu_handlers.py`
- `handlers/base.py`
- `main.py`
- `tests/` (новые проверки кнопки и deep-link)

---

## 10. Связанные документы

- `docs/full-audit-2026-12-22.md` — общий аудит MyLofi
- `README.md` (MyLofi) — актуальные тарифы/возможности
- `../../../InspectorAI/InspectorAI/README.md` — функциональность бота
- `../../../InspectorAI/InspectorAI/docs/ROADMAP.md` — планы бота
