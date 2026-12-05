-- Скрытие/удаление операции в десктопе должно убирать её и с публичного сайта.
--
-- Раньше public_transactions показывал все успешные платежи ЮKassa с жёстко
-- заданным is_public = true, поэтому «глазик» и удаление (они меняют
-- transactions.is_public / удаляют строку transactions) на сайте не отражались:
-- платёж продолжал приходить из yookassa_payments.
--
-- Теперь у платежа есть собственный флаг is_public, а вид скрывает платёж,
-- если связанная операция скрыта. delete_transaction() ставит этот флаг перед
-- удалением операции.

alter table public.yookassa_payments
  add column if not exists is_public boolean not null default true;

create or replace view public.public_transactions as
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
  coalesce(nullif(y.donor_name, ''), 'Перевод через СБП') as donor,
  y.amount,
  null::text as doc,
  'missing'::text as document_status,
  'sbp'::text as payment_method,
  true as is_public
from public.yookassa_payments y
where y.paid = true
  and y.status = 'succeeded'
  and y.is_public = true
  and not exists (
    select 1
    from public.transactions t
    where t.id = y.transaction_id
      and t.is_public = false
  );

grant select on public.public_transactions to anon, authenticated;

-- Итоговые цифры на сайте тоже не должны учитывать скрытые/удалённые платежи.
create or replace view public.public_stats as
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
    and y.is_public = true
    and not exists (
      select 1 from public.transactions t
      where t.id = y.transaction_id and t.is_public = false
    )
)
select
  coalesce(sum(case when type = 'income'  then amount else 0 end), 0) as donations,
  coalesce(sum(case when type = 'expense' then amount else 0 end), 0) as expenses,
  coalesce(sum(case when type = 'income'  then amount else -amount end), 0) as balance,
  count(*) as operations
from all_rows;

create or replace view public.public_monthly as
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
    and y.is_public = true
    and not exists (
      select 1 from public.transactions t
      where t.id = y.transaction_id and t.is_public = false
    )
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

create or replace function public.delete_transaction(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.yookassa_payments y
     set is_public = false
    from public.transactions t
   where t.id = p_id
     and t.fund_id = public.current_fund_id()
     and y.transaction_id = t.id;

  delete from public.transactions t
   where t.id = p_id
     and t.fund_id = public.current_fund_id();
end;
$$;

revoke all on function public.delete_transaction(uuid) from public;
grant execute on function public.delete_transaction(uuid) to anon, authenticated;
