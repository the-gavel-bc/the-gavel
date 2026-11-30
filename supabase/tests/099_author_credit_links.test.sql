begin;
select no_plan();
\ir support/draft-fixtures/draft-fixtures.inc

select ok(not has_table_privilege(role_name,'private.profile_credit_links','SELECT,INSERT,UPDATE,DELETE'),
  role_name||' cannot touch the links') from unnest(array['anon','authenticated','service_role']) role_name;
select ok(not has_function_privilege(role_name,fn,'execute'),role_name||' cannot run '||fn)
  from unnest(array['anon','service_role']) role_name, unnest(array[
    'public.list_author_credits(uuid,text,text,text,uuid)','public.list_credit_articles(uuid,uuid)',
    'public.connect_author_credit(uuid,uuid,text,uuid)','public.disconnect_author_credit(uuid,uuid,uuid)']) fn;
select ok(not has_function_privilege(role_name,fn,'execute'),role_name||' cannot run '||fn)
  from unnest(array['anon','authenticated','service_role']) role_name, unnest(array[
    'private.author_page_slug(uuid)','private.author_profile_ids(text)','private.credit_review_version(uuid)',
    'private.change_author_credit(text,uuid,uuid,text,uuid)','private.erase_connected_credits(uuid)']) fn;

-- User 2 is the member. Credits 1 and 2 have the member's name.
update public.profiles set display_name='Jane  Doe',slug='jane-page',public_page_hidden=false,active=true
  where id='10000000-0000-0000-0000-000000000002';
insert into public.profiles(id,display_name,slug) values
  ('99000000-0000-0000-0000-000000000001','jane doe','jane-doe'),
  ('99000000-0000-0000-0000-000000000002','Jane Doe','jane-doe-9'),
  ('99000000-0000-0000-0000-000000000003','Janie D. Other','janie-other'),
  ('99000000-0000-0000-0000-000000000004','Jane Doe','jane-unused'),
  ('99000000-0000-0000-0000-000000000005','Jane Doe','jane-unmarked'),
  ('99000000-0000-0000-0000-000000000006','Jane Doe','jane-owner');
insert into private.guest_credit_provenance(profile_id)
  select id from public.profiles where slug in ('jane-doe','jane-doe-9','janie-other','jane-unused','jane-owner');
insert into private.demo_import_profiles(kind,display_name,profile_id)
  values('writer','jane doe credit fixture','99000000-0000-0000-0000-000000000001');
insert into public.articles(id,owner_profile_id,section_id,title,slug,status,published_at,content)
select ('99100000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
  case when n=4 then '99000000-0000-0000-0000-000000000006'::uuid else '10000000-0000-0000-0000-000000000003'::uuid end,
  '20000000-0000-0000-0000-000000000051','Credit story '||n,'credit-story-'||n,
  case when n=3 then 'draft' else 'published' end::public.article_status,
  case when n=3 then null else '2026-01-01T00:00:00Z'::timestamptz+n*interval '1 hour' end,
  '{"format":"gavel-draft","version":1,"document":{"type":"doc","content":[{"type":"paragraph"}]}}'
from generate_series(1,4) n;
insert into public.article_contributors(article_id,profile_id,contribution_role,display_order) values
  ('99100000-0000-0000-0000-000000000001','99000000-0000-0000-0000-000000000001','writer',0),
  ('99100000-0000-0000-0000-000000000002','99000000-0000-0000-0000-000000000001','writer',0),
  ('99100000-0000-0000-0000-000000000003','99000000-0000-0000-0000-000000000001','editor',0),
  -- The same person, credited by name and by account, and in another role.
  ('99100000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','writer',1),
  ('99100000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','editor',2),
  ('99100000-0000-0000-0000-000000000001','99000000-0000-0000-0000-000000000002','editor',1),
  ('99100000-0000-0000-0000-000000000001','99000000-0000-0000-0000-000000000003','creative',2),
  ('99100000-0000-0000-0000-000000000004','99000000-0000-0000-0000-000000000005','writer',0),
  ('99100000-0000-0000-0000-000000000004','99000000-0000-0000-0000-000000000006','writer',1);

-- Everything a connection must leave alone, and everything readers see.
create function pg_temp.untouched() returns text language sql as $$
  select md5(concat((select jsonb_agg(to_jsonb(a) order by a.id) from public.articles a),
    (select jsonb_agg(to_jsonb(c) order by c.article_id,c.profile_id,c.contribution_role) from public.article_contributors c),
    (select jsonb_agg(to_jsonb(r) order by r.id) from public.article_revisions r),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p)));
$$;
create function pg_temp.byline(p_slug text) returns text language sql as $$
  select string_agg((c->>'displayName')||':'||coalesce(c->>'slug','-')||':'||(c->>'role'),', ' order by n)
  from jsonb_array_elements(public.get_public_article(p_slug)#>'{article,contributors}') with ordinality x(c,n);
$$;
create function pg_temp.card(p_slug text) returns text language sql as $$
  select string_agg((w->>'displayName')||':'||coalesce(w->>'slug','-'),', ' order by n)
  from jsonb_array_elements(public.list_public_articles('latest',null,null,24,null)->'items') i,
    jsonb_array_elements(i->'writers') with ordinality x(w,n) where i->>'slug'=p_slug;
$$;
create function pg_temp.archive() returns text language sql as $$
  select coalesce(string_agg(i->>'slug',',' order by i->>'slug'),'') from
    jsonb_array_elements(public.list_public_articles('author','jane-page',null,24,null)->'items') i;
$$;
create function pg_temp.homepage(p_id uuid) returns text language sql security definer as $$
  select string_agg((w->>'displayName')||':'||coalesce(w->>'slug','-'),', ' order by n)
  from jsonb_array_elements(private.homepage_card_map(array[p_id])#>array[p_id::text,'writers']) with ordinality x(w,n);
$$;
create function pg_temp.sitemap(p_slug text) returns text language sql as $$
  select i->>'authors' from jsonb_array_elements(public.list_public_sitemap_articles(null,null,1000)->'items') i
  where i->>'slug'=p_slug;
$$;
create function pg_temp.seen() returns text language sql as $$
  select concat_ws(' | ',pg_temp.byline('credit-story-1'),pg_temp.byline('credit-story-2'),
    pg_temp.card('credit-story-1'),pg_temp.card('credit-story-2'),
    pg_temp.homepage('99100000-0000-0000-0000-000000000002'),pg_temp.archive(),
    pg_temp.sitemap('credit-story-1'));
$$;
create temp table before as select pg_temp.untouched() untouched, pg_temp.seen() seen;
grant select on before to authenticated;
select is(pg_temp.card('credit-story-1'),'jane doe:-','a typed credit starts as plain text');
select is(pg_temp.archive(),'credit-story-2','the page starts with only its own credits');

create function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000'||n,true);
$$;
create function pg_temp.credits(p_view text, p_query text default null) returns text language sql as $$
  select coalesce(string_agg(right(i->>'id',1)||'='||(i->>'articleCount'),',' order by i->>'id'),'')
  from jsonb_array_elements(public.list_author_credits('00000000-0000-0000-0000-000000000002',p_view,p_query)->'items') i;
$$;
create function pg_temp.version(n text) returns text language sql as $$
  select public.list_credit_articles(('99000000-0000-0000-0000-00000000000'||n)::uuid)->>'version';
$$;
create function pg_temp.connect(n text, v text, r uuid default gen_random_uuid(),
  u uuid default '00000000-0000-0000-0000-000000000002') returns jsonb language sql as $$
  select public.connect_author_credit(u,('99000000-0000-0000-0000-00000000000'||n)::uuid,v,r);
$$;
create function pg_temp.disconnect(n text, r uuid default gen_random_uuid(),
  u uuid default '00000000-0000-0000-0000-000000000002') returns jsonb language sql as $$
  select public.disconnect_author_credit(u,('99000000-0000-0000-0000-00000000000'||n)::uuid,r);
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Only administrators, for every command.
set local role authenticated;
select is(result->>'code','forbidden','user '||n||' cannot use '||label) from unnest(array['2','3']) n,
  lateral (select pg_temp.as_user(n)) who, lateral (values
    ('the credit list',public.list_author_credits('00000000-0000-0000-0000-000000000002','suggested')),
    ('the article list',public.list_credit_articles('99000000-0000-0000-0000-000000000001')),
    ('connect',pg_temp.connect('1',repeat('a',64))),('disconnect',pg_temp.disconnect('1'))) calls(label,result);
select pg_temp.as_user('4');
select is(result->>'code','invalid_input',label||' is refused') from (values
  ('an unknown view',public.list_author_credits('00000000-0000-0000-0000-000000000002','all')),
  ('a search without words',public.list_author_credits('00000000-0000-0000-0000-000000000002','search')),
  ('a blank search',public.list_author_credits('00000000-0000-0000-0000-000000000002','search','  ')),
  ('half a cursor',public.list_author_credits('00000000-0000-0000-0000-000000000002','suggested',null,'a')),
  ('a missing version',pg_temp.connect('1',null)),('a malformed version',pg_temp.connect('1','nope')),
  ('a missing request ID',pg_temp.connect('1',repeat('a',64),null))) cases(label,result);

-- Suggestions need the same name. Searching finds other spellings. Neither shows
-- unused, unmarked or article-owning profiles.
select is(pg_temp.credits('suggested'),'1=3,2=1','the same name is suggested whatever its case or spacing');
select is(pg_temp.credits('search','JANIE'),'3=1','a search finds another spelling');
select is(pg_temp.credits('search','jane'),'1=3,2=1','a search leaves out profiles that cannot be connected');
select is((select string_agg((i->>'title')||':'||(i->>'status')||':'||(i->>'roles'),', ' order by i->>'title')
  from jsonb_array_elements(public.list_credit_articles('99000000-0000-0000-0000-000000000001')->'items') i),
  'Credit story 1:published:["writer"], Credit story 2:published:["writer"], Credit story 3:draft:["editor"]',
  'the review lists every article and role, drafts included');
select is(public.list_credit_articles('99000000-0000-0000-0000-000000000005')->>'code','not_found',
  'an unmarked profile cannot be reviewed');
select is(result->>'code',code,label) from (values
  ('not_connectable','an unused credit cannot be connected',pg_temp.connect('4',repeat('a',64))),
  ('not_connectable','an unmarked profile cannot be connected',pg_temp.connect('5',repeat('a',64))),
  ('not_connectable','a profile that owns articles cannot be connected',pg_temp.connect('6',repeat('a',64))),
  ('not_found','a missing credit',pg_temp.connect('9',repeat('a',64))),
  ('not_found','a person without a membership',pg_temp.connect('1',repeat('a',64),gen_random_uuid(),gen_random_uuid())),
  ('conflict','an old review',pg_temp.connect('1',repeat('a',64)))) cases(code,label,result);
reset role;
select is(pg_temp.seen(),(select seen from before),'refusals change nothing readers see');

-- A change after the review makes it old, even in a draft.
create temp table reviewed as select ''::text v;
grant select,update on reviewed to authenticated;
set local role authenticated;
update reviewed set v=pg_temp.version('1') where true;
reset role;
-- Each change keeps the number of credits the same, then is undone.
update public.article_contributors set contribution_role='creative'
  where profile_id='99000000-0000-0000-0000-000000000001' and contribution_role='editor';
set local role authenticated;
select is(pg_temp.connect('1',(select v from reviewed))->>'code','conflict','a changed role makes the review old');
reset role;
update public.article_contributors set contribution_role='editor',article_id='99100000-0000-0000-0000-000000000004'
  where profile_id='99000000-0000-0000-0000-000000000001' and contribution_role='creative';
set local role authenticated;
select is(pg_temp.connect('1',(select v from reviewed))->>'code','conflict','a different article makes the review old');
reset role;
update public.article_contributors set article_id='99100000-0000-0000-0000-000000000003'
  where profile_id='99000000-0000-0000-0000-000000000001' and contribution_role='editor';
update public.profiles set display_name='Someone Else' where id='99000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(pg_temp.connect('1',(select v from reviewed))->>'code','conflict','a changed name makes the review old');
reset role;
update public.profiles set display_name='jane doe' where id='99000000-0000-0000-0000-000000000001';
update before set untouched=pg_temp.untouched() where true;
set local role authenticated;

-- Connect. The exact request is safe to repeat.
select is(pg_temp.connect('1',(select v from reviewed),'99200000-0000-0000-0000-000000000001'),
  '{"ok":true,"connected":true,"changed":true,"replayed":false}'::jsonb,'a reviewed credit is connected');
select is(pg_temp.connect('1',(select v from reviewed),'99200000-0000-0000-0000-000000000001')->>'replayed','true',
  'the same request is replayed');
select is(pg_temp.connect('2',repeat('a',64),'99200000-0000-0000-0000-000000000001')->>'code','request_conflict',
  'a request ID cannot carry a different change');
select is(pg_temp.connect('1',(select v from reviewed))->>'changed','false','connecting it again changes nothing');
select is(pg_temp.connect('1',(select v from reviewed),gen_random_uuid(),'00000000-0000-0000-0000-000000000003')->>'code',
  'conflict','a credit has only one page');
select is(pg_temp.disconnect('1',gen_random_uuid(),'00000000-0000-0000-0000-000000000003')->>'code','conflict',
  'it cannot be disconnected from someone else');
select is(pg_temp.credits('connected'),'1=3','it moves to the connected list');
select is(pg_temp.credits('suggested'),'2=1','and is no longer suggested');
select is(public.list_credit_articles('99000000-0000-0000-0000-000000000001')->>'total','3','its articles stay reviewable');
reset role;
select is(pg_temp.untouched(),(select untouched from before),'articles, credits, revisions and profiles are unchanged');
select is(pg_temp.byline('credit-story-1'),'jane doe:jane-page:writer, Jane Doe:-:editor, Janie D. Other:-:creative',
  'only the connected credit links, and it keeps its published name');
select is(pg_temp.byline('credit-story-2'),'jane doe:jane-page:writer, Jane  Doe:jane-page:editor',
  'the same person appears once in each role, in the earlier position');
select is(pg_temp.card('credit-story-1'),'jane doe:jane-page','cards link to the page');
select is(pg_temp.card('credit-story-2'),'jane doe:jane-page','cards show the person once');
select is(pg_temp.homepage('99100000-0000-0000-0000-000000000002'),'jane doe:jane-page','homepage cards match');
select is(pg_temp.archive(),'credit-story-1,credit-story-2','the page lists the connected articles, without drafts');
select ok(pg_temp.sitemap('credit-story-1') like '%jane-page%','the sitemap lists the page');
select is(public.list_public_articles('author','jane-doe',null,24,null)->'items','[]'::jsonb,
  'the credit still has no page of its own');
select is((select string_agg(action||':'||(detail::text),',') from public.audit_events
  where resource_id='10000000-0000-0000-0000-000000000002' and action like 'profile.credit%'),
  'profile.credit_connected:{"creditProfileId": "99000000-0000-0000-0000-000000000001"}',
  'one event, with IDs only');

-- A connected credit follows its page.
update public.profiles set public_page_hidden=true where id='10000000-0000-0000-0000-000000000002';
select is(pg_temp.card('credit-story-1'),'jane doe:-','hiding the page removes the link');
select is(pg_temp.card('credit-story-2'),'jane doe:-, Jane  Doe:-','and both names show again');
select is(pg_temp.archive(),'','and the hidden page has no articles');
update public.profiles set public_page_hidden=false where id='10000000-0000-0000-0000-000000000002';
update public.memberships set active=false,revoked_at=now() where user_id='00000000-0000-0000-0000-000000000002';
select is(pg_temp.card('credit-story-1'),'jane doe:-','deactivating the member removes the link');
set local role authenticated;
select is(pg_temp.connect('2',pg_temp.version('2'))->>'code','not_found','an inactive member cannot gain credits');

-- Undo works for an inactive member, and restores everything.
select is(pg_temp.disconnect('1','99200000-0000-0000-0000-000000000002'),
  '{"ok":true,"connected":false,"changed":true,"replayed":false}'::jsonb,'a credit can be disconnected');
select is(pg_temp.disconnect('1','99200000-0000-0000-0000-000000000002')->>'replayed','true','that request is replayed');
select is(pg_temp.disconnect('1')->>'changed','false','disconnecting it again changes nothing');
reset role;
update public.memberships set active=true,revoked_at=null where user_id='00000000-0000-0000-0000-000000000002';
select is(pg_temp.seen(),(select seen from before),'undo restores everything readers see');

-- Lists are limited to 20 and continue without gaps.
insert into public.profiles(id,display_name,slug)
  select ('99300000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'Paged Credit','paged-credit-'||n from generate_series(1,23) n;
insert into private.guest_credit_provenance(profile_id) select id from public.profiles where slug like 'paged-credit-%';
insert into public.article_contributors(article_id,profile_id,contribution_role)
  select '99100000-0000-0000-0000-000000000003',id,'creative' from public.profiles where slug like 'paged-credit-%';
set local role authenticated;
select is(concat(jsonb_array_length(p->'items'),' ',p->>'hasMore'),'20 true','the first page has 20 credits')
  from public.list_author_credits('00000000-0000-0000-0000-000000000002','search','paged') p;
select is(concat(jsonb_array_length(p->'items'),' ',p->>'hasMore'),'3 false','the next page has the rest')
  from public.list_author_credits('00000000-0000-0000-0000-000000000002','search','paged','Paged Credit',
    '99300000-0000-0000-0000-000000000020') p;

-- Erasure clears the name everywhere and blocks another connection.
select is(pg_temp.connect('1',pg_temp.version('1'))->>'ok','true','the credit is connected again');
reset role;
insert into private.profile_write_receipts(actor_user_id,request_id,operation,profile_id,payload_hash,result)
  values('00000000-0000-0000-0000-000000000003',gen_random_uuid(),'create_guest_author',
    '99000000-0000-0000-0000-000000000001',repeat('b',64),
    '{"ok":true,"id":"99000000-0000-0000-0000-000000000001","displayName":"jane doe","slug":"jane-doe","created":true}');
select lives_ok($$delete from auth.users where id='00000000-0000-0000-0000-000000000002'$$,
  'deleting the member''s account erases their connected credits');
select is((select display_name from public.profiles where id='10000000-0000-0000-0000-000000000002'),'Gavel contributor',
  'the member''s own name is still erased');
select is((select display_name||':'||slug||':'||public_page_hidden from public.profiles
  where id='99000000-0000-0000-0000-000000000001'),
  'Gavel contributor:erased-99000000-0000-0000-0000-000000000001:true','the credit is anonymous');
select is((select (result->>'displayName')||':'||(result->>'slug')||':'||(result->>'created') from private.profile_write_receipts
  where profile_id='99000000-0000-0000-0000-000000000001'),
  'Gavel contributor:erased-99000000-0000-0000-0000-000000000001:true','the saved reply of whoever typed it is anonymous');
select is((select count(*)::int from private.demo_import_profiles where profile_id='99000000-0000-0000-0000-000000000001'),0,
  'the demo import forgets the name');
select is((select count(*)::int from private.profile_credit_links),0,'the link is gone');
select ok(not private.is_connectable_credit('99000000-0000-0000-0000-000000000001'),'it can never be connected again');
select is((select display_name from public.profiles where id='99000000-0000-0000-0000-000000000002'),'Jane Doe',
  'another credit with the same name is not touched');
select is((select count(*)::int from public.article_contributors
  where profile_id='99000000-0000-0000-0000-000000000001'),3,'its articles keep the credit');
select is(pg_temp.card('credit-story-1'),'Gavel contributor:-','readers see the anonymous name without a link');
select * from finish();
rollback;
