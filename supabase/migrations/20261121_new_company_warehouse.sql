-- Every new account starts with a warehouse called "Anbar", already chosen as
-- its satış anbarı (the user, 2026-12-01). Until now a new account had none,
-- and the first sale of a product with stock stopped at "Əvvəlcə satış anbarı
-- seçin" until the owner made one.
--
-- A trigger rather than the superadmin page, so every way a company is made —
-- the page, a script, a test — gets one. Only new companies: an account that
-- already exists keeps the warehouses it has, or none.
--
-- Not reachable by anyone: a trigger function needs no grant, and the
-- closed-by-default rule (20261008) is repeated here.

create or replace function public.new_company_warehouse()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare wh uuid;
begin
  if new.sales_warehouse_id is not null then
    return null;
  end if;
  insert into public.warehouses (company_id, name) values (new.id, 'Anbar') returning id into wh;
  update public.companies set sales_warehouse_id = wh where id = new.id and sales_warehouse_id is null;
  return null;
end;
$$;

revoke all on function public.new_company_warehouse() from public, anon, authenticated;

drop trigger if exists new_company_warehouse on public.companies;
create trigger new_company_warehouse
  after insert on public.companies
  for each row execute function public.new_company_warehouse();
