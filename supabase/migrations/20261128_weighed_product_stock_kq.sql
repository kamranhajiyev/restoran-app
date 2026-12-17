-- Çəki ilə satılır, the stock side (Natiq, 2026-12-16: Çipura).
--
-- A Məhsul keeps its own stock row, made by sync_product_stock, always in
-- "ədəd". A weighed Məhsul sells 0.35 at a time, so Anbar showed "0.35 ədəd"
-- left. Its row is now in kq: made so, and switched when the tick changes
-- (the trigger now also fires on by_weight). Taken off, a kq row goes back to
-- ədəd; another unit the owner picked (litr, paket) is left alone.

create or replace function public.sync_product_stock(p_menu_item_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  cid  uuid;
  wh   uuid;
  nm   text;
  knd  text;
  vars jsonb;
  v    jsonb;
  sid  uuid;
  vnm  text;
  has_vars boolean;
  bw   boolean;
  u    text;
  stale record;
begin
  select company_id, name, kind, variants, coalesce(by_weight, false)
    into cid, nm, knd, vars, bw
  from menu_items where id = p_menu_item_id;
  if cid is null then return; end if;
  if knd is distinct from 'product' then return; end if;

  select sales_warehouse_id into wh from companies where id = cid;

  -- Çəki ilə satılır (20261127): a weighed product is counted in kq, one
  -- sold kq a step, as the till sells it; taken off it goes back to ədəd.
  u := case when bw then 'kq' else 'ədəd' end;

  has_vars := vars is not null and jsonb_typeof(vars) = 'array' and jsonb_array_length(vars) > 0;

  -- A product has no recipe: drop every line that is not its own row, and
  -- make its own rows take 1.
  delete from recipe_lines
  where menu_item_id = p_menu_item_id
    and not product_owns_stock(p_menu_item_id, stock_item_id);
  update recipe_lines set qty = 1
  where menu_item_id = p_menu_item_id and qty <> 1;

  -- Prune: retire product self-lines that no longer match the menu item's shape.
  for stale in
    select rl.id as line_id, rl.stock_item_id
    from recipe_lines rl
    join stock_items si on si.id = rl.stock_item_id
    where rl.menu_item_id = p_menu_item_id
      and rl.company_id = cid
      and si.type = 'product'
      and case
            when has_vars then
              rl.variant_id is null
              or not exists (
                select 1 from jsonb_array_elements(vars) e where e->>'id' = rl.variant_id
              )
            else rl.variant_id is not null
          end
  loop
    if exists (
      select 1 from recipe_lines
      where stock_item_id = stale.stock_item_id and menu_item_id <> p_menu_item_id
    ) then
      delete from recipe_lines where id = stale.line_id;
      continue;
    end if;

    delete from recipe_lines where id = stale.line_id;

    if exists (select 1 from stock_movements where stock_item_id = stale.stock_item_id)
       or exists (select 1 from stock_balances where stock_item_id = stale.stock_item_id and qty <> 0)
    then
      update stock_items set trashed_at = now()
      where id = stale.stock_item_id and trashed_at is null;
    else
      delete from stock_balances where stock_item_id = stale.stock_item_id;
      delete from stock_items where id = stale.stock_item_id;
    end if;
  end loop;

  if has_vars then
    for v in select * from jsonb_array_elements(vars) loop
      vnm := nm || ' ' || coalesce(v->>'name','');
      select stock_item_id into sid
      from recipe_lines
      where menu_item_id = p_menu_item_id and company_id = cid
        and variant_id is not distinct from (v->>'id')
      limit 1;

      if sid is null then
        if wh is null then continue; end if;
        sid := free_product_stock(cid, vnm);
        if sid is null then
          insert into stock_items (company_id, name, unit, type)
          values (cid, vnm, u, 'product')
          returning id into sid;
        end if;
        insert into recipe_lines (company_id, menu_item_id, stock_item_id, qty, variant_id)
        values (cid, p_menu_item_id, sid, 1, v->>'id');
        insert into stock_balances (warehouse_id, stock_item_id, company_id, qty)
        values (wh, sid, cid, 0)
        on conflict (warehouse_id, stock_item_id) do nothing;
      else
        update stock_items set name = vnm, trashed_at = null
        where id = sid and (name is distinct from vnm or trashed_at is not null);
      end if;
      if sid is not null then
        update stock_items set unit = u
        where id = sid and (unit = 'kq') is distinct from bw and (bw or unit = 'kq');
      end if;
    end loop;
  else
    select stock_item_id into sid
    from recipe_lines
    where menu_item_id = p_menu_item_id and company_id = cid and variant_id is null
    limit 1;

    if sid is null then
      if wh is null then return; end if;
      sid := free_product_stock(cid, nm);
      if sid is null then
        insert into stock_items (company_id, name, unit, type)
        values (cid, nm, u, 'product')
        returning id into sid;
      end if;
      insert into recipe_lines (company_id, menu_item_id, stock_item_id, qty)
      values (cid, p_menu_item_id, sid, 1);
      insert into stock_balances (warehouse_id, stock_item_id, company_id, qty)
      values (wh, sid, cid, 0)
      on conflict (warehouse_id, stock_item_id) do nothing;
    else
      update stock_items set name = nm, trashed_at = null
      where id = sid and (name is distinct from nm or trashed_at is not null);
    end if;
    if sid is not null then
      update stock_items set unit = u
      where id = sid and (unit = 'kq') is distinct from bw and (bw or unit = 'kq');
    end if;
  end if;
exception when others then
  -- A sync failure must never block a menu save.
  return;
end
$function$;

-- The tick changing re-runs it, like a new name or new sizes.
drop trigger if exists trg_sync_product_stock on public.menu_items;
create trigger trg_sync_product_stock
  after insert or update of name, variants, kind, by_weight on public.menu_items
  for each row execute function public.trg_sync_product_stock();

-- Products already ticked before this migration.
do $$
declare r record;
begin
  for r in select id from public.menu_items where kind = 'product' and by_weight loop
    perform public.sync_product_stock(r.id);
  end loop;
end $$;
