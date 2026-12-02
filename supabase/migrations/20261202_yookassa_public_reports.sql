-- Оплаченные пожертвования ЮKassa в публичных отчётах.
-- Выполнить один раз в Supabase → SQL Editor (или `supabase db push`).
--
-- Источник истины для ЮKassa — public.yookassa_payments. Строки
-- public.transactions с data_source = 'yookassa' исключены из публичных
-- вьюх, чтобы оплата не задвоилась (webhook пишет и туда, и туда).

begin;

-- 1. public_transactions: банковские операции + оплаченные платежи ЮKassa.
drop view if exists public.public_transactions;
create view public.public_transactions as
select
  t.id,
  to_char(t.transaction_date, 'YYYY-MM-DD') as date,
  substring(t.transaction_date::text from 12 for 5) as time,
  t.type,
  t.category_id,
  c.name as category,
  t.description,
  t.sender_name as donor,
  t.amount,
  t.document_name as doc,
  t.document_status,
  t.payment_method,
  t.is_public
from public.transactions t
left join public.categories c on c.id = t.category_id
where t.is_public = true
  and coalesce(t.data_source, '') <> 'yookassa'

union all

select
  y.id,
  to_char(coalesce(y.paid_at, y.created_at) at time zone 'Europe/Moscow', 'YYYY-MM-DD') as date,
  to_char(coalesce(y.paid_at, y.created_at) at time zone 'Europe/Moscow', 'HH24:MI') as time,
  'income'::text as type,
  null::uuid as category_id,
  'Благотворительные пожертвования'::text as category,
  coalesce(
    nullif(y.comment, ''),
    nullif(y.description, ''),
    'Благотворительное пожертвование через СБП'
  ) as description,
  coalesce(nullif(y.donor_name, ''), 'Частное лицо') as donor,
  y.amount,
  null::text as doc,
  'missing'::text as document_status,
  'sbp'::text as payment_method,
  true as is_public
from public.yookassa_payments y
where y.paid = true
  and y.status = 'succeeded';

-- 2. public_stats: итоги по банку + оплаченные платежи ЮKassa.
drop view if exists public.public_stats;
create view public.public_stats as
with all_rows as (
  select t.type, t.amount
  from public.transactions t
  where t.is_public = true
    and coalesce(t.data_source, '') <> 'yookassa'

  union all

  select 'income'::text as type, y.amount
  from public.yookassa_payments y
  where y.paid = true
    and y.status = 'succeeded'
)
select
  coalesce(sum(case when type = 'income'  then amount else 0 end), 0) as donations,
  coalesce(sum(case when type = 'expense' then amount else 0 end), 0) as expenses,
  coalesce(sum(case when type = 'income'  then amount else -amount end), 0) as balance,
  count(*) as operations
from all_rows;

-- 3. public_monthly: график по месяцам с учётом ЮKassa.
drop view if exists public.public_monthly;
create view public.public_monthly as
with all_rows as (
  select t.transaction_date as happened_at, t.type, t.amount
  from public.transactions t
  where t.is_public = true
    and coalesce(t.data_source, '') <> 'yookassa'

  union all

  select
    coalesce(y.paid_at, y.created_at) as happened_at,
    'income'::text as type,
    y.amount
  from public.yookassa_payments y
  where y.paid = true
    and y.status = 'succeeded'
)
select
  to_char(
    date_trunc('month', happened_at at time zone 'Europe/Moscow'),
    'YYYY-MM'
  ) as month,
  coalesce(sum(case when type = 'income'  then amount else 0 end), 0) as donations,
  coalesce(sum(case when type = 'expense' then amount else 0 end), 0) as expenses
from all_rows
group by 1
order by 1;

-- 4. Доступ для сайта (anon) и авторизованных пользователей.
grant select on public.public_transactions to anon, authenticated;
grant select on public.public_stats        to anon, authenticated;
grant select on public.public_monthly      to anon, authenticated;

-- Вьюхи должны читать базовые таблицы от имени владельца, иначе RLS
-- yookassa_payments скроет строки от anon.
alter view public.public_transactions set (security_invoker = false);
alter view public.public_stats        set (security_invoker = false);
alter view public.public_monthly      set (security_invoker = false);

commit;
