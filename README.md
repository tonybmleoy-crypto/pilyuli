# Пилюли и Люцик

PWA: напоминания о таблетках и трекер ингаляций кота.

- `site/` — приложение без сборки, публикуется в ветку `gh-pages`. Данные хранятся в телефоне.
- `worker/` — сервер пушей на Cloudflare Workers + D1, раз в минуту проверяет расписание. Тесты: `cd worker && node --test`.
- `blender/render.py` — все иллюстрации: `blender -b -P blender/render.py -- site/img 1 [имя]`.

Выкладка: закоммитить изменения и запустить `./deploy.sh`. Сервер выкладывается отдельно: `cd worker && npx wrangler deploy`.
