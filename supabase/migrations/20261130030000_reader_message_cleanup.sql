-- Permanently deletes reader messages that have reached their deletion date:
-- 90 days after closing, or 365 days after arrival while open. Reopening clears
-- closed_at, so a reopened message goes back to its arrival date. Days are
-- counted in UTC, so daylight saving never moves the date.
--
-- A message that staff are changing is skipped until the next run, and a change
-- made just before this one locks the row is checked again. Nothing about the
-- deleted messages is returned or recorded. Running it again is safe.
create function public.delete_expired_reader_messages(p_limit integer)
returns jsonb language plpgsql volatile security definer
set search_path = '' set "TimeZone" = 'UTC' as $$
declare checked_at timestamptz := pg_catalog.clock_timestamp(); removed integer;
begin
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Invalid cleanup limit.' using errcode='22023'; end if;
  with expired as (
    select r.id from private.reader_messages r
    where r.closed_at <= checked_at-interval '90 days'
      or (r.closed_at is null and r.created_at <= checked_at-interval '365 days')
    order by r.created_at,r.id limit p_limit
    for update skip locked
  )
  delete from private.reader_messages r using expired where r.id=expired.id;
  get diagnostics removed = row_count;
  return jsonb_build_object('ok',true,'deleted',removed);
end;
$$;
revoke all on function public.delete_expired_reader_messages(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_expired_reader_messages(integer) to service_role;
