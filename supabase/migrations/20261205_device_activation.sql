-- Привязка десктоп-приложения к одному ПК директора по аппаратному ID (MachineGuid hash).

create table if not exists public.director_devices (
  id serial primary key,
  device_name varchar,
  device_id varchar unique,
  is_active boolean default true,
  current_pin varchar(6) null,
  pin_expires_at timestamp null,
  session_token_hash varchar(64) null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz null
);

alter table public.director_devices enable row level security;

-- Доступ только через service_role (Edge Functions / backend). Никаких политик для anon/authenticated.
revoke all on table public.director_devices from anon, authenticated;
grant all on table public.director_devices to service_role;
grant usage, select on sequence public.director_devices_id_seq to service_role;

-- Проверка сессии директора по заголовкам запроса.
-- Читает x-device-id и x-session-token из заголовков PostgREST (request.headers).
create or replace function public.is_valid_director_session()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.director_devices d
    where d.is_active = true
      and d.device_id = nullif(current_setting('request.headers', true)::json->>'x-device-id', '')
      and d.session_token_hash = encode(
        extensions.digest(
          convert_to(nullif(current_setting('request.headers', true)::json->>'x-session-token', ''), 'UTF8'),
          'sha256'
        ),
        'hex'
      )
  );
$$;

revoke all on function public.is_valid_director_session() from public;
grant execute on function public.is_valid_director_session() to anon, authenticated;

-- Совместимость: алиас, если где-то уже используется старое имя.
create or replace function public.has_director_session()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_valid_director_session();
$$;

revoke all on function public.has_director_session() from public;
grant execute on function public.has_director_session() to anon, authenticated;

-- Защита таблиц отчётов (transactions) и категорий (categories) от прямых anon-запросов.
-- SELECT остаётся по fund isolation (публичный сайт/дашборд чтение), а мутации только по валидной сессии директора.

drop policy if exists "categories_fund_isolation" on public.categories;
create policy "categories_select_fund" on public.categories
  for select to anon, authenticated
  using (fund_id = public.current_fund_id());
create policy "categories_insert_director" on public.categories
  for insert to anon, authenticated
  with check (fund_id = public.current_fund_id() and public.is_valid_director_session());
create policy "categories_update_director" on public.categories
  for update to anon, authenticated
  using (fund_id = public.current_fund_id() and public.is_valid_director_session())
  with check (fund_id = public.current_fund_id() and public.is_valid_director_session());
create policy "categories_delete_director" on public.categories
  for delete to anon, authenticated
  using (fund_id = public.current_fund_id() and public.is_valid_director_session());

drop policy if exists "transactions_fund_isolation" on public.transactions;
create policy "transactions_select_fund" on public.transactions
  for select to anon, authenticated
  using (fund_id = public.current_fund_id());
create policy "transactions_insert_director" on public.transactions
  for insert to anon, authenticated
  with check (fund_id = public.current_fund_id() and public.is_valid_director_session());
create policy "transactions_update_director" on public.transactions
  for update to anon, authenticated
  using (fund_id = public.current_fund_id() and public.is_valid_director_session())
  with check (fund_id = public.current_fund_id() and public.is_valid_director_session());
create policy "transactions_delete_director" on public.transactions
  for delete to anon, authenticated
  using (fund_id = public.current_fund_id() and public.is_valid_director_session());
