-- Statistika's sums, added up by the database.
--
-- Statistika used to download every order in the days picked, with every
-- line, and add them up in the browser: six months of a busy restaurant is
-- ~20,000 orders and took tens of seconds (2026-12-12). This returns the same
-- sums grouped small — per day, hour, seller, place, table, dish and size —
-- a few hundred rows whatever the range.
--
-- The math is lib/stats-report.ts statsReportFromOrders, line for line: an
-- order's total is orderTotal (dishes + Xidmət haqqı − discount, to the
-- qəpik), a line's share is its part of that total less the charge, and the
-- money at the till is historyTotals' card-first split. Change one, change
-- both: tests-db/stats-report.test.ts and npm run check-money compare them.
--
-- Security invoker: it reads orders through their own row level security, so
-- it shows nobody anything they could not already read. Closed to anon.

create or replace function public.stats_report(
  p_company uuid,
  p_from timestamptz,       -- the UTC window (lib statsRangeUtc), for the index
  p_to timestamptz,
  p_from_day date,          -- the business days asked for, both included
  p_to_day date,
  p_tz text,                -- checked by the caller (lib statsTimezone): the
                            -- list of zone names is too slow to read here
  p_cutoff_min int          -- lib/business-day cutoffMinutes
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
-- Each order and each line is read once, straight from its index. Joining
-- one list made here to another (orders to their line sums) let the planner
-- guess "3 orders" and compare every order with every other: 7 s for
-- İXLAS's 4,229 (testing, 2026-12-12).
with t1 as (
  select o.id, o.created_at, o.waiter_name, o.table_id, o.table_name, o.online, o.courier_id,
         coalesce(o.discount_amount, 0) as discount,
         coalesce(o.service_charge_percent, 0) as pct,
         coalesce(o.cash_amount, 0) as cash, coalesce(o.card_amount, 0) as card,
         coalesce(o.courier_debt, 0) as courier_debt,
         coalesce(o.courier_cash, 0) as courier_cash, coalesce(o.courier_card, 0) as courier_card,
         ((o.created_at - make_interval(mins => p_cutoff_min)) at time zone p_tz)::date as day,
         extract(hour from o.created_at at time zone p_tz)::int as hour,
         -- Lines still on the order; a removed line is no sale (lib/order-items).
         (select coalesce(sum(oi.menu_item_price * oi.quantity), 0) from order_items oi
           where oi.order_id = o.id and oi.removed_at is null) as gross
  from orders o
  where o.company_id = p_company
    and o.status = 'ödənilib'
    and o.created_at >= p_from and o.created_at <= p_to
),
-- orderTotal: round2(gross + serviceAmount(round(gross), pct) - discount).
t2 as (
  select t1.*,
         case when t1.pct > 0 and round(t1.gross, 2) > 0
              then round(round(t1.gross, 2) * t1.pct / 100, 2) else 0 end as charge
  from t1
  where t1.day between p_from_day and p_to_day
),
t as materialized (
  -- Math.round: half up, also below zero.
  select t2.*, floor((t2.gross + t2.charge - t2.discount) * 100 + 0.5) / 100 as total
  from t2
),
-- historyTotals, the part paid at the till: card first, the rest cash.
pay as (
  select t.*, least(t.courier_debt, t.total) as debt,
         least(t.card, t.total - least(t.courier_debt, t.total)) as till_card
  from t
)
select jsonb_build_object(
  'orders', (select count(*) from t),
  'revenue', (select coalesce(sum(total), 0) from t),
  'service', (select coalesce(sum(charge), 0) from t),
  'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'rev', rev, 'count', n) order by day), '[]')
           from (select day, sum(total) rev, count(*) n from t group by day) x),
  'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', hour, 'rev', rev) order by hour), '[]')
            from (select hour, sum(total) rev from t group by hour) x),
  'sellers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'orders', n, 'rev', rev)), '[]')
              from (select coalesce(waiter_name, '') name, count(*) n, sum(total) rev from t group by 1) x),
  'places', (select coalesce(jsonb_agg(jsonb_build_object('table', tb, 'online', onl, 'courier', cr, 'rev', rev, 'count', n)), '[]')
             from (select coalesce(table_id, 0) <> 0 tb, coalesce(online, false) onl, courier_id is not null cr,
                          sum(total) rev, count(*) n from t group by 1, 2, 3) x),
  'tables', (select coalesce(jsonb_agg(jsonb_build_object('id', table_id, 'name', table_name, 'rev', rev, 'count', n)), '[]')
             from (select table_id, table_name, sum(total) rev, count(*) n from t
                   where coalesce(table_id, 0) <> 0 group by 1, 2) x),
  'till', (select jsonb_build_object(
             'cash', coalesce(sum(least(cash, total - debt - till_card)), 0),
             'card', coalesce(sum(till_card), 0))
           from pay),
  -- Courier orders stay one by one: whether the rider's money counts depends
  -- on the settlements read beside this (lib historyTotals paidInView).
  'courier', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'debt', debt, 'cash', courier_cash, 'card', courier_card)), '[]')
              from pay where debt > 0),
  -- One name per dish, its newest, whatever the size (lib/item-sales).
  'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.menu_item_id, 'variant', x.variant_id, 'name', n.name, 'qty', x.qty, 'rev', x.rev)), '[]')
            from (select li.menu_item_id, coalesce(li.variant_id, '') as variant_id,
                         sum(li.quantity) as qty,
                         sum(li.menu_item_price * li.quantity
                             * case when t.gross > 0 then (t.total - t.charge) / t.gross else 1 end) as rev
                  from t join order_items li on li.order_id = t.id and li.removed_at is null
                  group by 1, 2) x
            join (select distinct on (li.menu_item_id) li.menu_item_id, li.menu_item_name as name
                  from t join order_items li on li.order_id = t.id and li.removed_at is null
                  order by li.menu_item_id, t.created_at desc, li.created_at asc) n
              on n.menu_item_id = x.menu_item_id)
);
$$;

revoke all on function public.stats_report(uuid, timestamptz, timestamptz, date, date, text, int) from public, anon;
grant execute on function public.stats_report(uuid, timestamptz, timestamptz, date, date, text, int) to authenticated, service_role;
