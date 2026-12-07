# SEO-настройки сайта fond-urakhinskogo.ru

## Что где лежит

| Файл | Назначение |
|---|---|
| `src-site/robots.txt` | исходник robots.txt, копируется в `public-site/` при сборке |
| `src-site/sitemap.xml` | исходник карты сайта |
| `src-site/CNAME` | привязка GitHub Pages к домену `fond-urakhinskogo.ru` |
| `src-site/favicon.svg` | квадратная валидная SVG-иконка |
| `src-site/favicon.ico` | многоразмерный ICO: 16, 32, 48, 64, 128, 256 px |
| `scripts/assets/logo-master.png` | исходный логотип на прозрачном фоне (1600 px, без отступов) |
| `scripts/gen-favicons.py` | генератор всех иконок из `scripts/assets/logo-master.png` |
| `deploy/apache/.htaccess` | настройки для Apache (при переезде с GitHub Pages) |
| `deploy/nginx/fond-urakhinskogo.ru.conf` | настройки для nginx |

## Текущий хостинг — GitHub Pages

Проверено по заголовку `Server: GitHub.com`. Это значит:

* `.htaccess` и nginx-конфиг **не применяются** на GitHub Pages;
* свои заголовки (`X-Robots-Tag` и т.п.) на GitHub Pages задать нельзя;
* HTTPS-редирект и склейка `www` уже работают на стороне Pages;
* главная, `robots.txt`, `sitemap.xml` и иконки отдают `200 OK` для
  `YandexBot` и `Googlebot` (проверено `curl`).

Файлы из `deploy/` нужны, только если сайт переедет на VPS/хостинг
с Apache или nginx. Тогда корнем сайта делается содержимое `public-site/`.

## Пересборка сайта

```bash
py scripts/gen-favicons.py   # только если менялся логотип/иконки
npm run build:site           # src-site -> public-site
```

### Правила иконок

* логотип занимает 74 % холста: отступы ~13 % сверху/снизу и ~15 % по бокам;
* `favicon.ico`, `favicon.svg`, PNG для поисковиков, браузеров и Android —
  на прозрачном фоне;
* `apple-touch-icon.png` и `apple-touch-icon-180x180.png` — на сплошном белом
  фоне, потому что iOS и macOS рисуют прозрачность чёрным;
* размер значка и отступы у Apple-иконок те же, что у остальных.

Новый исходник: положить логотип без фона и без полей в
`scripts/assets/logo-master.png` (не меньше 512 px) и запустить генератор.

## Проверка после деплоя

```bash
curl -A "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)" -I https://fond-urakhinskogo.ru/
curl -A "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)" -I https://fond-urakhinskogo.ru/favicon.ico
curl -A "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)" -I https://fond-urakhinskogo.ru/sitemap.xml
```

Ожидается `200 OK`, `Content-Type` вида `image/vnd.microsoft.icon`,
`image/png`, `image/svg+xml`, `application/xml` и отсутствие `X-Robots-Tag`.

## Про «Только для чтения» в разделе «Файлы Sitemap»

Если Sitemap добавлен через директиву `Sitemap:` в `robots.txt`, Яндекс
Вебмастер показывает его в режиме только для чтения — это штатное поведение.
Управлять таким файлом нужно через `robots.txt` и сам `sitemap.xml`.
Если нужен редактируемый из Вебмастера Sitemap, его добавляют вручную
через кнопку «Добавить Sitemap» (тот же URL `https://fond-urakhinskogo.ru/sitemap.xml`).

Важно: в `robots.txt` директива `Sitemap:` должна указывать на **XML-файл**,
а не на главную страницу. `Sitemap: https://fond-urakhinskogo.ru` без
`/sitemap.xml` заставит робота разбирать HTML и вернёт ошибку.
