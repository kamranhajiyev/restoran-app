-- A restaurant's owner, phone, address and subscription dates are its own
-- (production check, 2026-12-25).
--
-- 20261008_hide_seller_token.sql hid the till link but granted every other
-- column to anon, and companies_select showed every active restaurant to
-- everyone. So the public key listed all customers with the owner's name, phone
-- and end date, and any login (sign-up is open) could read the same.
--
-- Safe with the pages and tills already out there: none of them reads these
-- columns without a login, and a login still reads its own restaurant.

-- What is left is what the QR menu and a till link without a login read. The
-- list is also in supabase/checks/anon_reach.sql.
revoke select (owner_name, phone, address, created_at, expires_at, trashed_at, sales_warehouse_id)
  on public.companies from anon;

-- The signed-in user's restaurant and the məkans of the same group
-- (20261104_company_groups.sql): a till link of one məkan is opened on a
-- computer signed in to another. A definer function, because a rule on
-- companies cannot read companies itself. Empty for a login with no restaurant.
create or replace function public.get_my_group_company_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select c.id
  from companies me
  join companies c
    on c.id = me.id
    or c.parent_id = me.id
    or c.id = me.parent_id
    or c.parent_id = me.parent_id
  where me.id = get_my_company_id()
    and (c.id = me.id or c.active)
$$;
revoke all on function public.get_my_group_company_ids() from public, anon;
grant execute on function public.get_my_group_company_ids() to authenticated;

drop policy if exists companies_select on public.companies;
drop policy if exists companies_select_guest on public.companies;
drop policy if exists companies_select_own on public.companies;

-- anon: the QR menu finds the restaurant by its slug (public columns only).
create policy companies_select_guest on public.companies
  for select to anon using (active = true);

create policy companies_select_own on public.companies
  for select to authenticated
  using (id in (select get_my_group_company_ids()) or (select is_superadmin()));
