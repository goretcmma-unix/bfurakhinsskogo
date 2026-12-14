# SEO-настройки сайта fond-urakhinskogo.ru

## Что где лежит

| Файл | Назначение |
|---|---|
| `src-site/robots.txt` | исходник robots.txt, копируется в `public-site/` при сборке |
| `src-site/sitemap.xml` | исходник карты сайта |
| `src-site/CNAME` | привязка GitHub Pages к домену `fond-urakhinskogo.ru` |
| `src-site/favicon.svg` | квадратная валидная SVG-иконка |
| `src-site/favicon.ico` | многоразмерный ICO: 120, 48, 32, 16 px (120 первым кадром) |
| `src-site/favicon-16.png` | 16×16 — явная иконка вкладки (прозрачный фон) |
| `src-site/favicon-32.png` | 32×32 — явная иконка вкладки/панели задач (прозрачный фон) |
| `src-site/favicon-48.png` | 48×48 для Google и браузеров |
| `src-site/favicon-120.png` | 120×120 — прямой PNG для Яндекса |
| `src-site/favicon-144.png` | 144×144 для Google и плиток Windows |
| `src-site/favicon-180.png` | 180×180 для Apple Touch Icon (белая подложка) |
| `src-site/favicon-192.png` | 192×192 для Google и Android |
| `src-site/favicon-512.png` | 512×512 для manifest / PWA |
| `src-site/yandex-logo-190x190.png` | логотип для карточки Яндекс.Бизнеса/Карт (не favicon) |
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

* отступ задаётся по назначению иконки, из него выводится масштаб значка
  (`logo_ratio = 1 − 2 × padding` в `scripts/gen-favicons.py`):
  * вкладка браузера — `favicon-16.png`, `favicon-32.png` и кадры `16×16` /
    `32×32` в `favicon.ico` без изменений: знак почти во весь холст (≈1–2 %
    поля), чтобы был крупным;
  * Google — `favicon-48/144/180/192/512.png` и `favicon.svg`: отступ 21 % с
    каждой стороны, знак занимает ≈58 % холста. Google рисует иконку в круге
    28×28 на белой подложке, поэтому внутри маски нужен воздух и кроп края не
    срезает;
  * Яндекс — `favicon-120.png`, кадр `120×120` в `favicon.ico` и
    `yandex-logo-190x190.png`: отступ 3 % с каждой стороны, знак занимает
    ≈94 % холста. Яндекс показывает иконку квадратом 16×16 без подложки и
    уменьшает её, поэтому знак должен быть максимально крупным;
* порядок кадров в `favicon.ico` — `[120, 48, 32, 16]`, кадр `120×120` строго
  первым, чтобы простые парсеры брали размер, который рекомендует Яндекс;
* `favicon.svg` отдаётся с теми же 21 %, что и растровый набор Google. В
  `<head>` он не подключён: ссылка на него убрана, чтобы Яндекс не брал
  мелкий вектор вместо крупного `favicon-120.png`. Файл остаётся на диске для
  прямых запросов `/favicon.svg`;
* `favicon.ico`, `favicon.svg`, `favicon-48/120/144/192/512.png` — на прозрачном фоне;
* `favicon-180.png` — на сплошном белом фоне, потому что iOS и macOS рисуют
  прозрачность чёрным;

Новый исходник: положить логотип без фона и без полей в
`scripts/assets/logo-master.png` (не меньше 512 px) и запустить генератор.

### Цвет системных панелей Android

Статус-панель и нижняя панель навигации в мобильном Chrome / Chrome Custom Tabs
красятся в тёмный цвет шапки `#0A0D0D`, чтобы не выделяться на фоне сайта:

* `--header-bg: #0A0D0D` — единый цвет шапки (desktop, mobile, `scrolled`);
* `<meta name="theme-color">` и `<meta name="msapplication-navbutton-color">` —
  `#0A0D0D`;
* `theme_color` / `background_color` в `site.webmanifest` и `TileColor` в
  `browserconfig.xml` — `#0A0D0D`;
* `background-color` у `html` / `body` и `color-scheme: dark` — тот же тёмный
  фон, поэтому overscroll сверху и снизу не показывает другой цвет.

Если панели остаются бирюзовыми, значит браузер/PWA держит в кэше старый
манифест (когда-то в нём был `theme_color: #40E0D0`). Нужен хард-рефреш
(`Ctrl+F5`) или переустановка PWA после смены `?v=` у ссылки на манифест.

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
