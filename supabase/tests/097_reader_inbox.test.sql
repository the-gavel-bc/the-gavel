begin;
select no_plan();
delete from private.reader_messages;
update auth.users set email='inbox-'||right(id::text,1)||'@bc.edu',email_confirmed_at=now(),
  raw_app_meta_data='{"provider":"google","providers":["google"]}'::jsonb
  where id in ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000004');
update public.memberships set role='editor',active=true where user_id='00000000-0000-0000-0000-000000000003';
-- 1 to 3 are open (2 and 3 arrived together), 4 is closed.
insert into private.reader_messages(id,request_id,kind,sender_name,sender_email,subject,body,created_at,closed_at)
select ('97000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,gen_random_uuid(),'letter',
  'Private Name '||n,'private'||n||'@example.com','Private subject '||n,'Private body '||n,
  timestamptz '2026-11-01 12:00:00.123456+00'+case when n=1 then interval '0' else interval '1 hour' end,
  case when n=4 then timestamptz '2026-11-02 12:00:00+00' end from generate_series(1,4) n;

create function pg_temp.act_as(p_user integer) returns void language sql as $$
  select set_config('request.jwt.claim.sub',case when p_user is null then ''
    else '00000000-0000-0000-0000-'||lpad(p_user::text,12,'0') end,true);
$$;
create function pg_temp.msg(n integer) returns uuid language sql as $$
  select ('97000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid; $$;
grant execute on function pg_temp.act_as(integer), pg_temp.msg(integer) to authenticated;

select ok(not has_function_privilege('anon',signature,'execute')
  and not has_function_privilege('service_role',signature,'execute')
  and has_function_privilege('authenticated',signature,'execute'),signature||' is for signed-in members only')
from unnest(array['public.list_reader_messages(boolean,integer,timestamptz,uuid)',
  'public.count_open_reader_messages()','public.get_reader_message(uuid)',
  'public.set_reader_message_closed(uuid,integer,boolean)',
  'public.delete_reader_message(uuid,integer)']) signature;

-- Everyone who must be refused gets the same answers, for real and missing rows.
create function pg_temp.refused(who text) returns setof text language plpgsql as $$
begin
  return next throws_ok('select * from public.list_reader_messages(false)','42501',null,who||' cannot list');
  return next throws_ok('select public.count_open_reader_messages()','42501',null,who||' cannot count');
  return next throws_ok('select * from public.get_reader_message(pg_temp.msg(1))','42501',null,who||' cannot read');
  return next throws_ok('select * from public.get_reader_message(pg_temp.msg(99))','42501',null,who||' cannot probe');
  return next is(public.set_reader_message_closed(pg_temp.msg(1),1,true)->>'code','forbidden',who||' cannot close');
  return next is(public.delete_reader_message(pg_temp.msg(1),1)->>'code','forbidden',who||' cannot delete');
  return next is(public.delete_reader_message(pg_temp.msg(99),1)->>'code','forbidden',who||' cannot probe deletion');
end;
$$;
grant execute on function pg_temp.refused(text) to authenticated;
set local role authenticated;
select pg_temp.act_as(null); select pg_temp.refused('a caller with no identity');
select pg_temp.act_as(2); select pg_temp.refused('an author');
reset role;
update public.memberships set active=false where user_id='00000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.act_as(3); select pg_temp.refused('an inactive editor');
reset role;
update public.memberships set active=true where user_id='00000000-0000-0000-0000-000000000003';
update public.profiles set active=false where auth_user_id='00000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.refused('an editor with an inactive profile');
reset role;
update public.profiles set active=true where auth_user_id='00000000-0000-0000-0000-000000000003';
update auth.users set raw_app_meta_data='{"provider":"google","providers":["google","email"]}'::jsonb
  where id='00000000-0000-0000-0000-000000000003';
set local role authenticated;
select pg_temp.refused('an editor with an ineligible identity');
reset role;
update auth.users set raw_app_meta_data='{"provider":"google","providers":["google"]}'::jsonb
  where id='00000000-0000-0000-0000-000000000003';
select is((select count(*)::int from private.reader_messages where edit_version=1),4,'refusals change nothing');

set local role authenticated;
select pg_temp.act_as(3);
select results_eq('select id from public.list_reader_messages(false)',
  'select pg_temp.msg(n) from unnest(array[3,2,1]) n','an editor lists open messages, newest first, ties by ID');
select results_eq('select id from public.list_reader_messages(true)','select pg_temp.msg(4)','closed messages are separate');
select results_eq($$select id from public.list_reader_messages(false,21,'2026-11-01 13:00:00.123456+00',pg_temp.msg(3))$$,
  'select pg_temp.msg(n) from unnest(array[2,1]) n','the next page continues through a tie without a gap or repeat');
select ok((select to_jsonb(l)::text not like '%private1@example.com%' and to_jsonb(l)::text not like '%Private body%'
  from public.list_reader_messages(false) l where l.id=pg_temp.msg(1)),'lists leave out the email and message');
select is(public.count_open_reader_messages(),3,'an editor counts open messages');
select is((select (sender_email,body,edit_version)::text from public.get_reader_message(pg_temp.msg(1))),
  ('private1@example.com'::text,'Private body 1'::text,1)::text,'an editor reads one message');
select is_empty('select * from public.get_reader_message(pg_temp.msg(99))','a missing message returns nothing');
select throws_ok(query,'22023',null,'a bad page request is refused: '||query) from unnest(array[
  'select * from public.list_reader_messages(null)','select * from public.list_reader_messages(false,0)',
  'select * from public.list_reader_messages(false,52)','select * from public.list_reader_messages(false,21,now(),null)',
  $$select * from public.list_reader_messages(false,21,'infinity',pg_temp.msg(1))$$]) query;

select is(public.set_reader_message_closed(pg_temp.msg(1),null,true)->>'code','invalid_input','a version is required');
select is(public.set_reader_message_closed(pg_temp.msg(99),1,true)->>'code','not_found','a missing message cannot be closed');
select is(public.set_reader_message_closed(pg_temp.msg(1),2,true)->>'code','conflict','a stale version cannot close');
select is(public.set_reader_message_closed(pg_temp.msg(1),1,true),
  '{"ok":true,"version":2,"closed":true,"changed":true}'::jsonb,'an editor closes a message');
select is(public.set_reader_message_closed(pg_temp.msg(1),1,true),
  '{"ok":true,"version":2,"closed":true,"changed":false}'::jsonb,'repeating a close whose reply was lost is safe');
select is(public.set_reader_message_closed(pg_temp.msg(1),1,false)->>'code','conflict','a stale page cannot reopen it');
select is(public.count_open_reader_messages(),2,'a closed message leaves the open count');
select isnt((select closed_at from public.get_reader_message(pg_temp.msg(1))),null,'closing records when');
select is(public.set_reader_message_closed(pg_temp.msg(1),2,false)->>'version','3','an editor reopens it');
select is((select closed_at from public.get_reader_message(pg_temp.msg(1))),null,'reopening clears when it was closed');
select is(public.delete_reader_message(pg_temp.msg(1),3)->>'code','forbidden','an editor cannot delete');

select pg_temp.act_as(4);
select is(public.count_open_reader_messages(),3,'an administrator can use the inbox');
select is(public.delete_reader_message(pg_temp.msg(1),null)->>'code','invalid_input','deletion needs a version');
select is(public.delete_reader_message(pg_temp.msg(1),2)->>'code','conflict','a stale page cannot delete');
select is(public.delete_reader_message(pg_temp.msg(1),3)->>'ok','true','an administrator deletes a message');
select is(public.delete_reader_message(pg_temp.msg(1),3)->>'code','not_found','deleting again finds nothing');
reset role;

select results_eq($$select action,right(actor_user_id::text,1) from public.audit_events
    where resource_id=pg_temp.msg(1) order by action$$,
  $$values ('reader_message.closed','3'),('reader_message.deleted','4'),('reader_message.reopened','3')$$,
  'each real change is audited once, with who made it');
select ok((select bool_and(to_jsonb(e)::text !~* 'private|example\.com') from public.audit_events e
  where e.resource_type='reader_message'),'audit events hold none of the reader''s details');
select throws_ok($$insert into public.audit_events(actor_user_id,action,resource_type,resource_id)
  values('00000000-0000-0000-0000-000000000004','reader_message.read','reader_message',gen_random_uuid())$$,
  '23514',null,'other inbox audit actions are refused');
select * from finish();
rollback;
