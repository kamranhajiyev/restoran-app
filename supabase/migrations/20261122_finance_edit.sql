-- Maliyyə: a line the owner typed can be corrected, not only deleted.
--
-- A wrong amount or account could only be deleted and typed again (Xan İzqara
-- 2, 2026-12-06). Now the owner may change a line's amount, account(s),
-- category, note and date. Its kind stays (an expense stays an expense), and
-- every change is written on the line by the database itself, with the name of
-- the signed-in user, so the browser cannot skip it or sign another name.
-- A deleted line, and a line in a closed month, cannot be changed. Lines a
-- shift brings are not rows here: they are corrected in Kassa.

alter table public.finance_transactions
  add column if not exists edits jsonb not null default '[]'::jsonb;

-- Still never erased, and the history (edits), kind, company and author are
-- never written from the browser.
grant update (account_id, to_account_id, amount, category, note, happened_at)
  on public.finance_transactions to authenticated;

create or replace function public.finance_transaction_trace()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text := coalesce((select name from profiles where id = auth.uid()), 'server');
  e jsonb := '[]'::jsonb;
  gone_by text;
begin
  if old.deleted_at is not null then
    -- Deleted stays deleted, and as it was.
    return old;
  end if;
  if new.deleted_at is not null then
    -- A line is deleted as it stands: nothing else changes in the same breath.
    gone_by := coalesce((select name from profiles where id = auth.uid()), new.deleted_by);
    new := old;
    new.deleted_at := now();
    new.deleted_by := gone_by;
    return new;
  end if;
  if new.amount is distinct from old.amount then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'amount', 'from', old.amount, 'to', new.amount);
  end if;
  if new.account_id is distinct from old.account_id then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'account_id', 'from', old.account_id, 'to', new.account_id);
  end if;
  if new.to_account_id is distinct from old.to_account_id then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'to_account_id', 'from', old.to_account_id, 'to', new.to_account_id);
  end if;
  if new.category is distinct from old.category then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'category', 'from', old.category, 'to', new.category);
  end if;
  if new.note is distinct from old.note then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'note', 'from', old.note, 'to', new.note);
  end if;
  if new.happened_at is distinct from old.happened_at then
    e := e || jsonb_build_object('at', now(), 'by', who, 'field', 'happened_at', 'from', old.happened_at, 'to', new.happened_at);
  end if;
  new.edits := old.edits || e;
  return new;
end $$;

-- A closed month takes no new line, loses none, and has none changed; and no
-- line is moved into one.
create or replace function public.finance_closed_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  closed timestamptz := (select max(until) from finance_closings where company_id = new.company_id);
begin
  if closed is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.happened_at < closed then
      raise exception 'finance month is closed' using errcode = 'FN001';
    end if;
  elsif old.deleted_at is null and new.deleted_at is not null then
    if old.happened_at < closed then
      raise exception 'finance month is closed' using errcode = 'FN001';
    end if;
  elsif (new.account_id, new.to_account_id, new.amount, new.category, new.note, new.happened_at)
        is distinct from (old.account_id, old.to_account_id, old.amount, old.category, old.note, old.happened_at)
        and (old.happened_at < closed or new.happened_at < closed) then
    raise exception 'finance month is closed' using errcode = 'FN001';
  end if;
  return new;
end $$;

-- A line moved to another account may not be moved to a deleted one.
drop trigger if exists finance_transaction_account_alive_update on public.finance_transactions;
create trigger finance_transaction_account_alive_update
  before update of account_id, to_account_id on public.finance_transactions
  for each row
  when (new.account_id is distinct from old.account_id or new.to_account_id is distinct from old.to_account_id)
  execute function public.finance_account_alive();

revoke all on function public.finance_transaction_trace() from public, anon, authenticated;
revoke all on function public.finance_closed_guard() from public, anon, authenticated;
