-- Дедупликация transactions по (fund_id, bank_transaction_id).
--
-- Причина: частичный уникальный индекс (WHERE bank_transaction_id IS NOT NULL)
-- нельзя вывести из ON CONFLICT (fund_id, bank_transaction_id) без указания
-- предиката. PostgREST/PostgREST-js предикат не передают, поэтому любой upsert
-- с onConflict: 'fund_id,bank_transaction_id' падал с ошибкой 42P10
-- «there is no unique or exclusion constraint matching the ON CONFLICT specification».
--
-- Полный уникальный индекс ведёт себя так же для непустых bank_transaction_id,
-- а строки с bank_transaction_id = NULL по-прежнему не конфликтуют между собой
-- (NULL-ы в уникальном индексе считаются различными).

drop index if exists public.transactions_sber_dedup_idx;

create unique index if not exists transactions_sber_dedup_idx
  on public.transactions (fund_id, bank_transaction_id);
