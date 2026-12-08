-- A dish with no sex prints nowhere (2026-12-07).
--
-- A dish left without a sex used to go to the company's first sex. Its ticket
-- then failed whenever that sex's printer was off, and the seller page showed
-- the red "Sexə çıxmadı" for a dish nobody meant to print. Now no sex means no
-- ticket: a dish (or a set part) with station_id null makes no prep line.
--
-- A dish deleted from the menu since the order still goes to the first sex, so
-- its cancel slip is not lost; that part is unchanged.
--
-- lib/stations.ts resolveStationId is the same rule for the till and screens.

create or replace function public.prep_lines(
  p_company uuid, p_menu_item_id text, p_name text, p_qty integer, p_modifiers text
) returns table (station_id uuid, name text, qty integer, modifiers text, set_name text, set_qty integer)
language sql stable security definer set search_path to 'public'
as $function$
  with first_station as (
    select s.id from stations s
     where s.company_id = p_company
     order by s.position, s.created_at limit 1
  ), mi as (
    select m.station_id, m.set_items from menu_items m where m.id::text = p_menu_item_id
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
  select parts.station_id, parts.name, parts.qty, p_modifiers, p_name, p_qty
    from parts where parts.station_id is not null
  union all
  select own.station_id, p_name, p_qty, p_modifiers, null::text, null::integer
    from own
   where own.station_id is not null
     and not exists (select 1 from parts where parts.station_id is not null);
$function$;

revoke execute on function public.prep_lines(uuid, text, text, integer, text) from public, anon, authenticated;
