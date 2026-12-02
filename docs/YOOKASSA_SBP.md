# Пожертвования через СБП (ЮKassa API v3)

Фронтенд: `src-site/index.html` → кнопка «Оплатить через» + логотип СБП вызывает
`create-yookassa-payment` и редиректит на `confirmation_url`. ЮKassa сама
показывает выбор банка на телефоне и QR-код на компьютере.

## 1. Подготовка Supabase

1. Выполнить `supabase/migrations/20261129120000_yookassa_sbp.sql` в SQL Editor
   (или `supabase db push`). Миграция:
   - добавляет `payment_method = 'sbp'` и `data_source = 'yookassa'`;
   - создаёт категорию «СБП» для публичного отчёта;
   - создаёт таблицу черновиков `yookassa_payments`.
2. В `Project Settings → Edge Functions → Secrets` задать:
   - `YOOKASSA_SHOP_ID` — идентификатор магазина ЮKassa;
   - `YOOKASSA_SECRET_KEY` — секретный ключ ЮKassa (Basic Auth);
   - `SITE_URL` — домен сайта для возврата после оплаты, например
     `https://fond-urakhinskogo.ru`.
3. Задеплоить функции:

   ```bash
   supabase functions deploy create-yookassa-payment
   supabase functions deploy yookassa-webhook --no-verify-jwt
   ```

   Файл `supabase/config.toml` уже отключает JWT для webhook-а.

`SUPABASE_URL` и `SUPABASE_SERVICE_ROLE_KEY` задавать не нужно — Supabase
подставляет их автоматически.

## 2. Webhook ЮKassa

В личном кабинете ЮKassa добавить URL:

```
https://ybgxfewbhjvtgdklzihr.supabase.co/functions/v1/yookassa-webhook
```

Событие: `payment.succeeded`.

Функция **не доверяет** телу уведомления: она делает `GET
https://api.yookassa.ru/v3/payments/{id}` и записывает операцию только если
`status === 'succeeded'` и `paid === true`.

## 3. Тестовый магазин до подписания договора

Тестовый магазин можно создать до договора, но в нём **недоступна СБП** —
только банковские карты и ЮMoney. Поэтому для теста:

1. Взять `shopId` и secret key тестового магазина в кабинете ЮKassa и задать их
   в Supabase Secrets (или в локальном `.env` для `supabase functions serve`).
2. Добавить секрет `YOOKASSA_PAYMENT_METHOD=bank_card`. Без него функция шлёт
   `type: 'sbp'`, и тестовый магазин отвергнет платёж.
3. Оплатить тестовой картой `5555555555554444` (любой CVC, любая будущая дата).
4. Платежи тестового магазина приходят с `test: true`. Webhook по умолчанию их
   **игнорирует** и не записывает в публичный отчёт. Если нужно увидеть запись
   в БД, временно добавь `ALLOW_TEST_PAYMENTS=true` и обязательно убери его
   после проверки.

После подписания договора: убрать `YOOKASSA_PAYMENT_METHOD` (вернётся `sbp`),
убрать `ALLOW_TEST_PAYMENTS`, заменить ключи на боевые и передеплоить функции.

## 4. Что попадает в отчёт

Webhook сначала помечает платёж в `public.yookassa_payments`
(`status = 'succeeded'`, `paid = true`, `paid_at = now()`), и только потом
отвечает ЮKassa `200 OK`. Публичные вьюхи (`public_transactions`,
`public_stats`, `public_monthly`) читают оплаченные платежи прямо из этой
таблицы, поэтому платёж виден в отчёте даже если запись в `transactions`
не удалась (например, в `user_funds` нет владельца фонда).

Дополнительно webhook best-effort создаёт строку в `transactions`:

- `type = income`
- `sender_name = donor_name` (имя для отчёта)
- `description = comment` (комментарий, виден в таблице отчёта)
- `category_id = СБП`
- `payment_method = sbp`, `data_source = yookassa`
- `bank_transaction_id = yookassa:<payment_id>` — защита от дублей

Строки `transactions` с `data_source = 'yookassa'` исключены из публичных
вьюх, чтобы не задвоить платёж: источником истины для ЮKassa остаётся
`yookassa_payments`.

Публичный отчёт (`public_transactions` → `public-site/data.json`) обновляется
скриптом `node scripts/sync-public-data.mjs`. Дополнительно сайт сам
подмешивает оплаченные платежи ЮKassa из Supabase, не дожидаясь обновления
статического `data.json`.

## 5. Важно

- Блок `receipt` в запросе намеренно отсутствует: пожертвования не облагаются
  НДС, чеки 54-ФЗ не формируются (освобождение по 54-ФЗ).
- Create-функция доступна с анонимным ключом Supabase (это ожидаемо для
  публичной формы), поэтому сумма проверяется на сервере: от 10 до 1 000 000 ₽.
  На клиенте тоже проверяются сумма и галочка согласия; на время запроса кнопка
  блокируется и показывает «Переход к оплате...».
- **Автосинк Сбера:** входящие поступления от НКО «ЮМани» / ЮKassa
  (ИНН `7750005725`) исключаются в `electron/sber-api/sync.ts`
  (`buildTransactionRows`), иначе выписка Сбера добавила бы те же платежи в
  реестр повторно. Если банк не прислал ИНН, фильтр дополнительно проверяет
  название контрагента («ЮМани», «ЮKassa»).
