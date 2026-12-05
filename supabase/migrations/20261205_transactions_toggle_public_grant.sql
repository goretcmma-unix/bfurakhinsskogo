-- Кнопка-«глазик» в десктопном приложении скрывает/показывает операцию
-- на публичном сайте, переключая transactions.is_public.
--
-- Десктоп работает через anon key без логина, поэтому ему нужно право
-- обновлять эту колонку. Даём column-level UPDATE только на is_public:
-- остальные поля (сумма, дата, отправитель и т.д.) anon менять не может.
grant update (is_public) on table public.transactions to anon, authenticated;
