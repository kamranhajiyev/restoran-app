-- Selling by weight (Natiq, 2026-12-16).
--
-- A dish can be ticked "Çəki ilə satılır": its price is per 1 kq and the till
-- takes a weight (0.350) as its quantity. So:
--
--   * menu_items.by_weight  — the tick.
--   * order_items.by_weight — the tick as it was when sold, so a receipt, a
--     kitchen ticket and Statistika still say "kq" after the menu changes.
--   * order_items.quantity  — integer → numeric(10,3): grams, not just pieces.
--   * Only a by-weight line may hold a fraction: 1.5 Coca-Cola is refused here,
--     not only by the till's screen (LESSONS: "does the database still refuse it?").
--
-- Everything that read quantity as a whole number is changed with it:
--   prep_lines takes and returns numeric and says whether the dish is by weight
--   ('kg' on each ticket line); remove_order_items and split_order read the
--   lines as numeric and copy by_weight onto the rows they make. Bodies below
--   are their live versions (testing, 2026-12-16) with only those changes.

alter table public.menu_items add column if not exists by_weight boolean not null default false;
alter table public.order_items add column if not exists by_weight boolean not null default false;

alter table public.order_items alter column quantity type numeric(10,3);

alter table public.order_items drop constraint if exists order_items_whole_unless_weight;
alter table public.order_items add constraint order_items_whole_unless_weight
  check (by_weight or quantity = trunc(quantity));

-- ── prep_lines: numeric, and the 'kg' flag ──────────────────────────────────

drop function if exists public.prep_lines(uuid, text, text, integer, text);

create or replace function public.prep_lines(
  p_company uuid, p_menu_item_id text, p_name text, p_qty numeric, p_modifiers text
) returns table (station_id uuid, name text, qty numeric, modifiers text, set_name text, set_qty numeric, kg boolean)
language sql stable security definer set search_path to 'public'
as $function$
  with first_station as (
    select s.id from stations s
     where s.company_id = p_company
     order by s.position, s.created_at limit 1
  ), mi as (
    select m.station_id, m.set_items, m.by_weight from menu_items m where m.id::text = p_menu_item_id
  ), parts as (
    select pm.station_id,
           pm.name || coalesce(' · ' || v.name, '') as name,
           p_qty * greatest(1, coalesce(round((p.part->>'qty')::numeric)::int, 1)) as qty
      from mi
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(mi.set_items) = 'array' then mi.set_items else '[]'::jsonb end) as p(part)
      join menu_items pm on pm.id::text = p.part->>'id'
      left join lateral (
        select x->>'name' as name
          from jsonb_array_elements(
            case when jsonb_typeof(pm.variants) = 'array' then pm.variants else '[]'::jsonb end) x
         where x->>'id' = p.part->>'variantId'
         limit 1) v on true
  ), own as (
    -- The dish's own sex; null when it has none. Only a dish no longer on the
    -- menu falls back to the first sex.
    select case when exists (select 1 from mi) then (select mi.station_id from mi)
                else (select id from first_station) end as station_id
  )
  -- A set is sold by the piece: its parts never print as kq.
  select parts.station_id, parts.name, parts.qty, p_modifiers, p_name, p_qty, false
    from parts where parts.station_id is not null
  union all
  select own.station_id, p_name, p_qty, p_modifiers, null::text, null::numeric,
         coalesce((select mi.by_weight from mi), false)
    from own
   where own.station_id is not null
     and not exists (select 1 from parts where parts.station_id is not null);
$function$;

-- Only the ticket triggers below call it, never a browser.
revoke execute on function public.prep_lines(uuid, text, text, numeric, text) from public, anon, authenticated;

-- ── The ticket triggers: carry 'kg' onto each line ──────────────────────────
-- Each builds its line with  'modifiers', pl.modifiers  exactly once; the flag
-- goes right after it. Rewritten in place from the live body, so nothing else
-- in them changes. A body that is not as expected stops the migration.

do $$
declare
  f   text;
  def text;
  n   int;
begin
  foreach f in array array[
    'public.enqueue_print_jobs_insert()',
    'public.enqueue_print_jobs_delete()',
    'public.enqueue_print_jobs_ghost()',
    'public.enqueue_print_jobs_removed()',
    'public.enqueue_print_jobs_table_move()',
    'public.enqueue_print_jobs_order_cancel()'
  ] loop
    def := pg_get_functiondef(f::regprocedure);
    if def like '%''kg'', pl.kg%' then continue; end if;   -- already done
    n := (select count(*) from regexp_matches(def, '''modifiers'', pl\.modifiers', 'g'));
    if n <> 1 then raise exception 'sell_by_weight: % has % ticket lines, expected 1', f, n; end if;
    execute replace(def, '''modifiers'', pl.modifiers', '''modifiers'', pl.modifiers, ''kg'', pl.kg');
  end loop;
end $$;

-- ── remove_order_items: numeric lines, ghost keeps by_weight ────────────────

create or replace function public.remove_order_items(p_order_id text, p_lines jsonb, p_by text default null::text, p_company uuid default null::uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  ord     public.orders%rowtype;
  cid     uuid;
  who     text := coalesce(nullif(p_by, ''), 'Satıcı');
  ts      timestamptz := now();
  ln      record;
  cur     public.order_items%rowtype;
  removed jsonb := '[]'::jsonb;
begin
  -- The server route calls this with the service key and names the company it
  -- has already checked the terminal token against. Anyone else is scoped to
  -- their own session's company, whatever they pass.
  cid := case when auth.role() = 'service_role' then p_company else get_my_company_id() end;
  if cid is null then raise exception 'not_allowed'; end if;

  select * into ord from orders where id = p_order_id and company_id = cid for update;
  if ord.id is null then raise exception 'not_found'; end if;
  if ord.status in ('ödənilib', 'ləğv edildi', 'silinib') then raise exception 'closed'; end if;

  perform set_config('app.batch_removal', 'on', true);

  for ln in
    select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb))
      as x(id uuid, quantity numeric, "ghostId" uuid)
  loop
    select * into cur from order_items
     where id = ln.id and order_id = p_order_id and removed_at is null
     for update;
    if cur.id is null then continue; end if;

    if coalesce(ln.quantity, 0) <= 0 then
      update order_items set removed_at = ts, removed_by = who where id = cur.id;
      removed := removed || jsonb_build_object(
        'id', cur.id, 'name', cur.menu_item_name, 'qty', cur.quantity, 'modifiers', cur.modifiers,
        'menuItemId', cur.menu_item_id, 'noPrint', cur.no_print);
    elsif ln.quantity < cur.quantity then
      update order_items set quantity = ln.quantity where id = cur.id;
      insert into order_items (id, order_id, menu_item_id, menu_item_name, menu_item_price,
                               modifiers, modifiers_detail, variant_id, no_print, by_weight,
                               quantity, removed_at, removed_by)
      values (coalesce(ln."ghostId", gen_random_uuid()), p_order_id, cur.menu_item_id,
              cur.menu_item_name, cur.menu_item_price, cur.modifiers, cur.modifiers_detail,
              cur.variant_id, cur.no_print, cur.by_weight, cur.quantity - ln.quantity, ts, who)
      on conflict (id) do nothing;
      removed := removed || jsonb_build_object(
        'id', cur.id, 'name', cur.menu_item_name, 'qty', cur.quantity - ln.quantity, 'modifiers', cur.modifiers,
        'menuItemId', cur.menu_item_id, 'noPrint', cur.no_print);
    end if;
    cur := null;
  end loop;

  perform set_config('app.batch_removal', 'off', true);

  -- One slip per station, holding everything taken off there. Same rules as the
  -- triggers: nothing for a line the kitchen never got, nothing for an order the
  -- kitchen never saw.
  insert into print_jobs (company_id, station_id, order_id, kind, payload)
  select ord.company_id, st.id, ord.id, 'cancel',
         build_ticket(ord, st.name, jsonb_agg(jsonb_build_object(
           'name', pl.name, 'qty', pl.qty, 'modifiers', pl.modifiers, 'kg', pl.kg,
           'set', pl.set_name, 'setQty', pl.set_qty, 'setKey', r.id
         ) order by pl.name), 'cancel')
    from jsonb_to_recordset(removed)
      as r(id uuid, name text, qty numeric, modifiers text, "menuItemId" text, "noPrint" boolean)
    cross join lateral prep_lines(ord.company_id, r."menuItemId", r.name, r.qty, r.modifiers) pl
    join stations st on st.id = pl.station_id
   where not coalesce(r."noPrint", false)
     and exists (select 1 from print_jobs pj
                  where pj.order_id = ord.id and pj.kind in ('new','append'))
   group by st.id, st.name;
end $function$;

-- ── split_order: numeric lines, the moved part keeps by_weight ──────────────

create or replace function public.split_order(p_order_id text, p_parts jsonb, p_company uuid default null::uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  ord   public.orders%rowtype;
  cid   uuid;
  part  record;
  ln    record;
  cur   public.order_items%rowtype;
  moved int := 0;
  num   int;
begin
  -- The server route calls this with the service key and names the company it
  -- has already checked the terminal token against. Anyone else is scoped to
  -- their own session's company, whatever they pass.
  cid := case when auth.role() = 'service_role' then p_company else get_my_company_id() end;
  if cid is null then raise exception 'not_allowed'; end if;

  select * into ord from orders where id = p_order_id and company_id = cid for update;
  if ord.id is null then raise exception 'not_found'; end if;
  if ord.status in ('ödənilib', 'ləğv edildi', 'silinib') then raise exception 'closed'; end if;

  perform set_config('app.splitting', 'on', true);

  for part in
    select * from jsonb_to_recordset(coalesce(p_parts, '[]'::jsonb))
      as x("orderId" text, "orderNumber" int, "tillNumber" smallint, lines jsonb)
  loop
    if part."orderId" is null or part."orderId" = p_order_id then raise exception 'bad_request'; end if;
    -- Already made: this is the same split sent again.
    if exists (select 1 from orders where id = part."orderId") then continue; end if;
    -- Nothing it names is still on the bill (removed meanwhile, or taken by an
    -- earlier guest): no empty bill on the table.
    if not exists (
      select 1 from jsonb_to_recordset(coalesce(part.lines, '[]'::jsonb)) as y(id uuid, quantity numeric)
        join order_items oi on oi.id = y.id
       where oi.order_id = p_order_id and oi.removed_at is null and coalesce(y.quantity, 0) > 0
    ) then continue; end if;

    -- The exe's number, unless the server already has that number from that
    -- till: then it numbers the bill itself, as add-order's clash retry does.
    -- Refusing would drop the replay and lose the split the restaurant saw.
    num := part."orderNumber";
    if num is not null and exists (
      select 1 from orders o
       where o.company_id = ord.company_id and o.order_number = num
         and coalesce(o.till_number, 1) = coalesce(part."tillNumber", 1)
    ) then num := null; end if;

    insert into orders (id, company_id, table_id, waiter_name, staff_id, status, created_at,
                        order_type, order_type_name, service_charge_percent,
                        order_number, till_number)
    values (part."orderId", ord.company_id, ord.table_id, ord.waiter_name, ord.staff_id,
            ord.status, ord.created_at, ord.order_type, ord.order_type_name,
            ord.service_charge_percent,
            num, case when num is not null then part."tillNumber" end);

    for ln in
      select * from jsonb_to_recordset(coalesce(part.lines, '[]'::jsonb))
        as y(id uuid, quantity numeric, "newId" uuid)
    loop
      select * into cur from order_items
       where id = ln.id and order_id = p_order_id and removed_at is null
       for update;
      if cur.id is null or coalesce(ln.quantity, 0) <= 0 then cur := null; continue; end if;

      if ln.quantity >= cur.quantity then
        update order_items set order_id = part."orderId" where id = cur.id;
      else
        update order_items set quantity = cur.quantity - ln.quantity where id = cur.id;
        insert into order_items (id, order_id, company_id, menu_item_id, menu_item_name,
                                 menu_item_price, menu_price, quantity, modifiers,
                                 modifiers_detail, variant_id, no_print, by_weight,
                                 printed_station_id, printed_station_ids, created_at)
        values (coalesce(ln."newId", gen_random_uuid()), part."orderId", cur.company_id,
                cur.menu_item_id, cur.menu_item_name, cur.menu_item_price, cur.menu_price,
                ln.quantity, cur.modifiers, cur.modifiers_detail, cur.variant_id, cur.no_print,
                cur.by_weight, cur.printed_station_id, cur.printed_station_ids, cur.created_at);
      end if;
      moved := moved + 1;
      cur := null;
    end loop;
  end loop;

  perform set_config('app.splitting', 'off', true);

  -- The first guest keeps the original bill: it may not be emptied by a split.
  if moved > 0 and not exists (select 1 from order_items where order_id = p_order_id and removed_at is null) then
    raise exception 'empty_original';
  end if;
end $function$;

-- ── The QR menu: the guest sees "/ kq" beside a weighed dish's price ────────
-- A new return column means drop and create; the grants are set again exactly
-- as 20261115_menu_ingredients.sql left them.

drop function if exists public.get_public_menu_items(uuid);

create function public.get_public_menu_items(p_company_id uuid)
 returns table(id uuid, name text, price numeric, category text, available boolean, qr_visible boolean, variants jsonb, cost_price numeric, image text, cooking_station text, pos integer, ingredients text, by_weight boolean)
 language sql
 security definer
 set search_path to 'public'
as $function$
  -- cost_price stays null: guests never see what the dish costs (20261008_hide_cost_price.sql).
  select id, name, price, category, available, qr_visible, variants, null::numeric, image, cooking_station, "position", ingredients, by_weight
  from menu_items where company_id = p_company_id order by "position";
$function$;

revoke execute on function public.get_public_menu_items(uuid) from public;
grant execute on function public.get_public_menu_items(uuid) to authenticated, service_role;
-- by_weight only says the price is per kq, which the guest is meant to see.
-- anon: the QR menu lists its dishes (same door as 20261009_close_anon_doors.sql).
grant execute on function public.get_public_menu_items(uuid) to anon;

-- ── Each line's money to the qəpik, as the till counts it ───────────────────
-- 2.70 ₼ × 0.350 kq = 0.945: the till rounds every line half up (lib/weight
-- lineMoney) and adds the lines, so Statistika and a return must add the same
-- rounded lines, or they drift from the till by half-qəpiks. For pieces this
-- changes nothing: a price times a whole number is whole qəpiks already.
-- Rewritten in place from the live bodies; a body not as expected stops here.

do $$
declare
  f    text;
  def  text;
  n    int;
  want int;
begin
  foreach f in array array['public.stats_report(uuid, timestamptz, timestamptz, date, date, text, int)',
                           'public.record_return'] loop
    if f = 'public.record_return' then
      select p.oid::regprocedure::text into f from pg_proc p join pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public' and p.proname = 'record_return';
    end if;
    def := pg_get_functiondef(f::regprocedure);
    if def like '%round(oi.menu_item_price * oi.quantity, 2)%' then continue; end if;   -- already done
    n := (select count(*) from regexp_matches(def,
      '([a-z]+\.menu_item_price \* [a-z]+\.quantity|[a-z]+\.quantity \* [a-z]+\.menu_item_price)', 'g'));
    want := 2;
    if n <> want then raise exception 'sell_by_weight: % has % line sums, expected %', f, n, want; end if;
    def := regexp_replace(def, '([a-z]+)\.menu_item_price \* ([a-z]+)\.quantity', 'round(\1.menu_item_price * \2.quantity, 2)', 'g');
    def := regexp_replace(def, '([a-z]+)\.quantity \* ([a-z]+)\.menu_item_price', 'round(\1.quantity * \2.menu_item_price, 2)', 'g');
    execute def;
  end loop;
end $$;
