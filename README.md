# Пилюли и Люцик

PWA: напоминания о таблетках и трекер ингаляций кота.

- `site/` — приложение без сборки, публикуется в ветку `gh-pages`. Данные хранятся в телефоне.
- `worker/` — сервер пушей на Cloudflare Workers + D1, раз в минуту проверяет расписание. Тесты: `cd worker && node --test`.
- `blender/render.py` — все иллюстрации: `blender -b -P blender/render.py -- site/img 1 [имя]`.

Выкладка: `git push origin main && git subtree push --prefix site origin gh-pages`.
При изменении картинок или шрифтов поднимите версию `V` в `site/sw.js`.
