# Сборка фронтенда

CSS и JS собираются заранее, чтобы браузер не тянул Tailwind browser-build
(398 КБ) и не генерировал утилиты во время выполнения. Готовые файлы лежат в
`static/dist/`, поэтому для деплоя Node.js не нужен.

## Команды

```bash
npm install      # один раз: esbuild, postcss, tailwindcss
npm run build    # пересобрать static/dist, static/index.html, static/sw.js
npm run test:js  # JS-тесты
```

Запускать `npm run build` нужно после изменений в:

- `static/js/**/*.js` (кроме `telegram-web-app.js`);
- `static/css/styles.css`;
- `static/index.template.html`;
- `static/sw.template.js`;
- `tailwind.config.cjs`.

## Что генерируется

- `static/dist/css/app-<hash>.css` — скомпилированный и минифицированный
  Tailwind + `styles.css` (один файл с контент-хэшем в имени).
- `static/dist/js/app-<hash>.js`, `static/dist/js/chunk-<hash>.js` — основной
  минифицированный ES-бандл и общие чанки.
- `static/dist/js/admin-<hash>.js` — ленивый бандл админки: обычные
  пользователи его не скачивают, service worker кэширует его при первом входе.
- `static/dist/manifest.json` — список ассетов, build id и shell-кэша.
- `static/index.html` — из `static/index.template.html` с подставленными
  хэшированными URL.
- `static/sw.js` — из `static/sw.template.js` с build id и списком shell-ассетов.

## Кэширование

- Хэшированные файлы в `/static/dist/` отдаются с
  `Cache-Control: public, max-age=31536000, immutable`.
- `/`, `/static/index.html`, `/static/sw.js` и манифесты — с `Cache-Control: no-cache`.
- `BUILD_ID` в service worker вычисляется из содержимого бандлов и всех
  статических ассетов, поэтому имена кэшей меняются автоматически при каждой
  сборке — ручной бамп `v255` и `?v=` больше не нужен.
- Service worker прекеширует только базовый shell. `telegram-web-app.js`
  подгружается из `static/js/telegram.js` только внутри Telegram, а админка —
  только при открытии раздела администратора; оба попадают в runtime-кэш по
  требованию.
- Скриншоты для установки PWA перечислены в `static/manifest.json`
  (`screenshots`) и берутся из `static/images/{Black,White}/...`.
