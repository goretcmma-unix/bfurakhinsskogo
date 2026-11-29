-- Приём пожертвований через ЮKassa v3 (только СБП).
-- Выполнить один раз в Supabase SQL Editor (или `supabase db push`).

create extension if not exists "pgcrypto";

-- 1. Расширяем список способов оплаты и источников данных.
alter table public.transactions
  drop constraint if exists transactions_payment_method_check;
alter table public.transactions
  add constraint transactions_payment_method_check
  check (payment_method in ('transfer', 'cash', 'spisanie', 'sbp'));

alter table public.transactions
  drop constraint if exists transactions_data_source_check;
alter table public.transactions
  add constraint transactions_data_source_check
  check (data_source in ('csv', 'sber_api', 'manual', 'yookassa'));

-- 2. Категория для публичного отчёта: источник СБП виден как отдельная строка.
insert into public.categories (id, fund_id, name, type, description, sort_order)
values (
  '00000000-0000-0000-0000-000000000090',
  '00000000-0000-0000-0000-000000000001',
  'СБП',
  'income',
  'Пожертвования через СБП (ЮKassa)',
  28
)
on conflict (id) do update
  set name = excluded.name,
      type = excluded.type,
      description = excluded.description,
      sort_order = excluded.sort_order,
      is_active = true;

-- 3. Черновики платежей: создаются до редиректа, обновляются webhook-ом.
create table if not exists public.yookassa_payments (
  id                uuid primary key default gen_random_uuid(),
  payment_id        text not null unique,
  status            text,
  paid              boolean not null default false,
  amount            numeric(14, 2) not null,
  currency          text not null default 'RUB',
  donor_name        text,
  comment           text,
  description       text,
  confirmation_url  text,
  metadata          jsonb not null default '{}'::jsonb,
  raw               jsonb,
  transaction_id    uuid references public.transactions(id) on delete set null,
  paid_at           timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists yookassa_payments_created_at_idx
  on public.yookassa_payments (created_at desc);
create index if not exists yookassa_payments_status_idx
  on public.yookassa_payments (status);

drop trigger if exists yookassa_payments_touch on public.yookassa_payments;
create trigger yookassa_payments_touch
  before update on public.yookassa_payments
  for each row execute function public.touch_updated_at();

alter table public.yookassa_payments enable row level security;
-- Политик нет намеренно: таблица доступна только service_role (Edge Functions).

grant all on public.yookassa_payments to service_role;
