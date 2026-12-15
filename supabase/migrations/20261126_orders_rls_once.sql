-- Orders and their lines: the company check runs once per read, not per row.
--
-- The rules were "company_id = get_my_company_id()". Postgres runs that
-- function again for every row, so six months of İXLAS CAFE (10,265 orders,
-- 16,766 lines) took 5.2 s in Statistika as the owner and 0.4 s without the
-- rules; with the 8 s limit a busy moment ended in "Statistika yüklənmədi"
-- (testing, 2026-12-15). Wrapped in "(select ...)" the function runs once and
-- the same read takes 0.8 s.
--
-- Who may do what is unchanged: the same functions, the same "or superadmin".

alter policy orders_select on public.orders
  using ((company_id = (select public.get_my_company_id())) or (select public.is_superadmin()));

alter policy orders_insert on public.orders
  with check ((company_id = (select public.get_my_company_id())) or (select public.is_superadmin()));

alter policy orders_update on public.orders
  using ((company_id = (select public.get_my_company_id())) or (select public.is_superadmin()));

alter policy orders_delete on public.orders
  using ((company_id = (select public.get_my_owner_company_id())) or (select public.is_superadmin()));

alter policy order_items_select on public.order_items
  using ((exists (select 1 from public.orders
                  where orders.id = order_items.order_id
                    and orders.company_id = (select public.get_my_company_id())))
         or (select public.is_superadmin()));

alter policy order_items_insert on public.order_items
  with check ((public.order_company(order_id) = (select public.get_my_company_id())) or (select public.is_superadmin()));
