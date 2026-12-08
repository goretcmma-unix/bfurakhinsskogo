-- Приведение уже существующих операций к правилам публичного отчёта:
--   1. отправитель (sender_name) хранится и выводится ТОЛЬКО в UPPERCASE;
--   2. технические и слишком длинные назначения платежа (реестры Сбера,
--      имена файлов .txt, текст длиннее 80 символов) не публикуются —
--      description остаётся пустым.
--
-- Выполнить один раз в Supabase → SQL Editor.
-- Скрипт идемпотентен: повторный запуск не меняет уже очищенные строки.
-- Сайт скрывает такие описания и приводит отправителя к UPPERCASE уже на
-- клиенте, поэтому для отображения старых транзакций миграция не обязательна —
-- она нужна, если хотите почистить сами данные в таблице.

begin;

-- 1. UPPERCASE для отправителя.
update public.transactions
set sender_name = upper(sender_name),
    updated_at = now()
where sender_name is not null
  and sender_name <> upper(sender_name);

-- 2. Пустое описание для технических/слишком длинных назначений.
update public.transactions
set description = '',
    updated_at = now()
where description is not null
  and description <> ''
  and (
    length(description) > 80
    or upper(description) like '%ПРИНЯТЫМ ПЛАТЕЖАМ%'
    or upper(description) like '%ЭЛ.РЕЕСТР%'
    or upper(description) like '%РЕЕСТР%'
    or upper(description) like '%В Т.Ч.УСЛ.БАНКА%'
    or upper(description) like '%EPS%'
    or upper(description) like '%.TXT%'
  );

commit;
