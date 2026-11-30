begin;
select no_plan();
-- Start empty, whatever the database held (rolled back at the end).
delete from private.reader_messages;

select ok(not has_function_privilege(role_name,
  'public.submit_reader_message(uuid,text,text,text,text,text)','execute'),
  role_name||' cannot submit past the site') from unnest(array['anon','authenticated']) role_name;
select ok(has_function_privilege('service_role',
  'public.submit_reader_message(uuid,text,text,text,text,text)','execute'),'the server can submit');
select ok(not has_table_privilege(role_name,'private.reader_messages','SELECT,INSERT,UPDATE,DELETE'),
  role_name||' cannot touch the table') from unnest(array['anon','authenticated','service_role']) role_name;
select is((select array_agg(column_name::text order by column_name::text) from information_schema.columns
  where table_schema='private' and table_name='reader_messages'),
  array['body','closed_at','created_at','edit_version','id','kind','request_id','sender_email','sender_name','subject'],
  'only these fields are stored: no IP address, user agent or account');

-- One call with every field valid unless a case replaces it.
create function pg_temp.send(p_request uuid default gen_random_uuid(), p_kind text default 'letter',
  p_name text default 'Reader Name', p_email text default 'reader@example.com',
  p_subject text default 'Subject', p_body text default 'Message.')
returns jsonb language sql as $$
  select public.submit_reader_message(p_request,p_kind,p_name,p_email,p_subject,p_body);
$$;
grant execute on function pg_temp.send(uuid,text,text,text,text,text) to service_role;
set local role service_role;

select is(result->>'code','invalid_input',label||' is refused') from (values
  ('a missing request ID',pg_temp.send(p_request=>null)),
  ('a missing type',pg_temp.send(p_kind=>null)),
  ('an unknown type',pg_temp.send(p_kind=>'tip')),
  ('a missing name',pg_temp.send(p_name=>null)),
  ('a Unicode-blank name',pg_temp.send(p_name=>U&'\00A0')),
  ('an untrimmed name',pg_temp.send(p_name=>' Reader')),
  ('a name ending in a no-break space',pg_temp.send(p_name=>U&'Reader\00A0')),
  ('a name with a line break',pg_temp.send(p_name=>E'Reader\nBcc: other')),
  ('a name with a line separator',pg_temp.send(p_name=>U&'Reader\2028Name')),
  ('a name over 120 characters',pg_temp.send(p_name=>repeat('a',121))),
  ('a missing email',pg_temp.send(p_email=>null)),
  ('an invalid email',pg_temp.send(p_email=>'reader@')),
  ('two email addresses',pg_temp.send(p_email=>'a@example.com,b@example.com')),
  ('an email with a line break',pg_temp.send(p_email=>E'reader@example.com\n')),
  ('a missing subject',pg_temp.send(p_subject=>null)),
  ('a subject with a tab',pg_temp.send(p_subject=>E'Sub\tject')),
  ('a subject over 160 characters',pg_temp.send(p_subject=>repeat('a',161))),
  ('a missing message',pg_temp.send(p_body=>null)),
  ('a blank message',pg_temp.send(p_body=>E' \n ')),
  ('a message with a carriage return',pg_temp.send(p_body=>E'One\r\nTwo')),
  ('a message with a control character',pg_temp.send(p_body=>E'One\x07Two')),
  ('a message with a bidirectional override',pg_temp.send(p_body=>U&'One\202ETwo')),
  ('a message over 5,000 characters',pg_temp.send(p_body=>repeat('a',5001)))
) cases(label,result);
reset role;
select is((select count(*)::int from private.reader_messages),0,'refused messages store nothing');
set local role service_role;

select is(pg_temp.send(p_name=>U&'Ren\00E9e O\2019Neil',p_email=>'desk+letters@bc.edu',
  p_body=>E'Line one.\n\n\tLine <b>two</b>. '||U&'\+01F469\200D\+01F4BB')->>'ok','true',
  'accents, markup as text, line breaks, tabs and joined emoji are accepted');
select is(pg_temp.send('96000000-0000-0000-0000-000000000001',p_name=>repeat('é',120),
  p_subject=>repeat('é',160),p_body=>repeat('😀',5000)),'{"ok":true,"replayed":false}'::jsonb,
  'limits count characters, not bytes');
select is(pg_temp.send('96000000-0000-0000-0000-000000000001',p_name=>repeat('é',120),
  p_subject=>repeat('é',160),p_body=>repeat('😀',5000)),'{"ok":true,"replayed":true}'::jsonb,
  'the same form sent twice is one message');
select is(pg_temp.send('96000000-0000-0000-0000-000000000001')->>'code','request_conflict',
  'a request ID cannot carry different content');
reset role;
select is((select count(*)::int from private.reader_messages),2,'only new messages are stored');
select ok((select bool_and(closed_at is null and edit_version=1) from private.reader_messages),'new messages are open');
select is((select count(*)::int from public.audit_events where resource_type='reader_message'),0,
  'a reader sending a message writes no audit event');

-- Five in any minute.
delete from private.reader_messages;
insert into private.reader_messages(request_id,kind,sender_name,sender_email,subject,body,created_at)
select ('96000000-0000-0000-0001-'||lpad(n::text,12,'0'))::uuid,'question','Reader','reader@example.com',
  'Subject','Message.',clock_timestamp()-interval '10 seconds' from generate_series(1,4) n;
set local role service_role;
select is(pg_temp.send('96000000-0000-0000-0000-000000000002')->>'ok','true','the fifth message in a minute is stored');
select is(pg_temp.send()->>'code','rate_limited','the sixth is refused');
select is(pg_temp.send('96000000-0000-0000-0000-000000000002')->>'replayed','true','a retry still succeeds at the cap');
select is(pg_temp.send('96000000-0000-0000-0000-000000000002',p_subject=>'Other')->>'code','request_conflict',
  'a changed retry is still a conflict at the cap');
reset role;
select is((select count(*)::int from private.reader_messages),5,'the cap stores nothing extra');
update private.reader_messages set created_at=created_at-interval '2 minutes' where created_at is not null;
set local role service_role;
select is(pg_temp.send()->>'ok','true','messages are accepted again after the minute');
reset role;

-- Twenty in any day.
delete from private.reader_messages;
insert into private.reader_messages(request_id,kind,sender_name,sender_email,subject,body,created_at)
select gen_random_uuid(),'question','Reader','reader@example.com','Subject','Message.',
  clock_timestamp()-interval '1 hour' from generate_series(1,19);
set local role service_role;
select is(pg_temp.send()->>'ok','true','the twentieth message in a day is stored');
select is(pg_temp.send()->>'code','rate_limited','the twenty-first is refused');
reset role;
update private.reader_messages set created_at=created_at-interval '1 day' where created_at is not null;
set local role service_role;
select is(pg_temp.send()->>'ok','true','messages are accepted again after the day');
reset role;
select * from finish();
rollback;
