# Пожертвования через СБП (ЮKassa API v3)

Фронтенд: `src-site/index.html` → кнопка «Оплатить через СБП» вызывает
`create-yookassa-payment` и редиректит на `confirmation_url`. ЮKassa сама
показывает выбор банка на телефоне и QR-код на компьютере.

## 1. Подготовка Supabase

1. Выполнить `supabase/migrations/20261129120000_yookassa_sbp.sql` в SQL Editor
   (или `supabase db push`). Миграция:
   - добавляет `payment_method = 'sbp'` и `data_source = 'yookassa'`;
   - создаёт категорию «СБП» для публичного отчёта;
   - создаёт таблицу черновиков `yookassa_payments`.
2. В `Project Settings → Edge Functions → Secrets` задать:
   - `YOOKASSA_SHOP_ID`
   - `YOOKASSA_SECRET_KEY`
3. Задеплоить функции:

   ```bash
   supabase functions deploy create-yookassa-payment
   supabase functions deploy yookassa-webhook --no-verify-jwt
   ```

   Файл `supabase/config.toml` уже отключает JWT для webhook-а.

## 2. Webhook ЮKassa

В личном кабинете ЮKassa добавить URL:

```
https://ybgxfewbhjvtgdklzihr.supabase.co/functions/v1/yookassa-webhook
```

Событие: `payment.succeeded`.

Функция **не доверяет** телу уведомления: она делает `GET
https://api.yookassa.ru/v3/payments/{id}` и записывает операцию только если
`status === 'succeeded'` и `paid === true`.

## 3. Что попадает в отчёт

При успешном платеже в `transactions` создаётся строка:

- `type = income`
- `sender_name = donor_name` (имя для отчёта)
- `description = comment` (комментарий, виден в таблице отчёта)
- `category = СБП`
- `payment_method = sbp`, `data_source = yookassa`
- `bank_transaction_id = yookassa:<payment_id>` — защита от дублей

Публичный отчёт (`public_transactions` → `public-site/data.json`) обновляется
обычным скриптом `npm run` / `node scripts/sync-public-data.mjs`.

## 4. Важно

- Блок `receipt` в запросе намеренно отсутствует: пожертвования не облагаются
  НДС, чеки 54-ФЗ не формируются (освобождение по 54-ФЗ).
- Create-функция доступна с анонимным ключом Supabase (это ожидаемо для
  публичной формы), поэтому сумма проверяется на сервере: минимум 50 ₽.
- Windows-задача автосинка Сбера должна оставаться отключённой, чтобы локальный
  демон не перезаписал `data.json` после webhook-а.
