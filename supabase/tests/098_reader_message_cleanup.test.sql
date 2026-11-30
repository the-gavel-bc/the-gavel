begin;
select no_plan();
-- Start empty, whatever the database held (rolled back at the end).
delete from private.reader_messages;

select ok(not has_function_privilege(role_name,
  'public.delete_expired_reader_messages(integer)','execute'),
  role_name||' cannot run the cleanup') from unnest(array['anon','authenticated']) role_name;
select ok(has_function_privilege('service_role',
  'public.delete_expired_reader_messages(integer)','execute'),'the server can run the cleanup');

-- The margins are an hour, so a slow run cannot change a result.
insert into private.reader_messages(request_id,kind,sender_name,sender_email,subject,body,created_at,closed_at)
select gen_random_uuid(),'question','Reader','reader@example.com',label,'Message.',
  clock_timestamp()-arrived,clock_timestamp()-closed from (values
  ('keep: new and open',interval '1 day',null::interval),
  ('keep: open, almost a year',interval '8759 hours',null),
  ('delete: open for a year',interval '8761 hours',null),
  ('keep: closed, almost 90 days',interval '3000 hours',interval '2159 hours'),
  ('delete: closed for 90 days',interval '3000 hours',interval '2161 hours'),
  ('keep: over a year old but just closed',interval '9000 hours',interval '1 hour')
) messages(label,arrived,closed);
create temp table before_cleanup as select * from private.reader_messages;
create temp table audits_before as select count(*) n from public.audit_events;

set local role service_role;
select throws_ok(format('select public.delete_expired_reader_messages(%s)',bad),'22023',
  'Invalid cleanup limit.','a limit of '||bad||' is refused')
  from unnest(array['null','0','-1','1001']) bad;
reset role;
select is((select count(*)::int from private.reader_messages),6,'a refused limit deletes nothing');

-- A different session time zone, with daylight saving, gives the same result.
set local timezone='America/New_York';
set local role service_role;
select is(public.delete_expired_reader_messages(1),'{"ok":true,"deleted":1}'::jsonb,'the limit is respected');
reset role;
select is((select count(*)::int from private.reader_messages where subject='delete: open for a year'),0,
  'the earliest arrival is deleted first');
set local role service_role;
select is(public.delete_expired_reader_messages(1000),'{"ok":true,"deleted":1}'::jsonb,
  'the next run deletes the rest and returns only a count');
select is(public.delete_expired_reader_messages(1000),'{"ok":true,"deleted":0}'::jsonb,'running it again is safe');
reset role;
select is((select array_agg(subject order by subject) from private.reader_messages),
  (select array_agg(subject order by subject) from before_cleanup where subject like 'keep:%'),
  'every message before its date is kept');
select is((select count(*)::int from (select * from private.reader_messages except select * from before_cleanup) changed),0,
  'the kept messages are unchanged');
select is((select count(*) from public.audit_events),(select n from audits_before),
  'automatic deletion records nothing about a message');

-- Reopening an old message brings back its arrival date.
update private.reader_messages set closed_at=null where subject='keep: over a year old but just closed';
set local role service_role;
select is(public.delete_expired_reader_messages(1000)->>'deleted','1','a reopened message over a year old is deleted');
reset role;
select * from finish();
rollback;
