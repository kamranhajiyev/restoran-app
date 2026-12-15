-- Superadmin Hesabat (2026-12-12): "Son N saatda sifariş yoxdur" disappeared
-- once the last order was more than 8 days old (Şaurma, last order 23 Nov, no
-- line on 9 Dec). Now every active restaurant with no order for 24 hours shows,
-- however long ago; one that never had an order still does not. A restaurant
-- that really closed is switched off in superadmin.

create or replace function public.health_check_restaurants()
returns table (company text, problem text, order_number integer, at timestamptz, count integer)
language sql
stable
set search_path = public
as $$
  with c as (select id, name, expires_at from companies where active and trashed_at is null)

  -- A cash shift nobody closed for a day: the next day's money lands in it.
  select c.name, 'shift open > 24h', null::integer, s.opened_at, null::integer
  from cash_shifts s join c on c.id = s.company_id
  where s.closed_at is null and s.opened_at < now() - interval '24 hours'

  union all

  -- Kitchen tickets from the last day that never printed (failed, or still
  -- waiting after 10 minutes): the kitchen never saw those dishes.
  select c.name, 'tickets not printed', null, max(j.created_at), count(*)::integer
  from print_jobs j join c on c.id = j.company_id
  where j.status in ('failed', 'pending')
    and j.created_at > now() - interval '25 hours'
    and j.created_at < now() - interval '10 minutes'
  group by c.name

  union all

  -- The paid-until date ends within a week.
  select c.name, 'expires soon', null, c.expires_at, null
  from c
  where c.expires_at is not null and c.expires_at > now() and c.expires_at < now() + interval '7 days'

  union all

  -- Nothing sold in the last day, however long ago the last order was.
  -- at = the last order, count = whole hours since it.
  select c.name, 'no orders today', null, l.last_at,
         floor(extract(epoch from now() - l.last_at) / 3600)::integer
  from c
  join lateral (select max(o.created_at) as last_at from orders o where o.company_id = c.id) l on true
  where l.last_at <= now() - interval '24 hours'
$$;

revoke all on function public.health_check_restaurants() from public, anon, authenticated;
