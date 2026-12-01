begin;
select no_plan();
\ir support/draft-fixtures/draft-fixtures.inc

select ok(not has_function_privilege(role_name,fn,'execute'),role_name||' cannot run '||fn)
  from unnest(array['anon','service_role']) role_name, unnest(array[
    'public.get_invited_author_page(uuid)','public.create_invited_author_page(uuid,integer,uuid,boolean,boolean)',
    'public.remove_invited_author_page(uuid,integer,uuid)','public.search_credit_people(text)']) fn;
select ok(not has_function_privilege(role_name,fn,'execute'),role_name||' cannot run '||fn)
  from unnest(array['anon','authenticated','service_role']) role_name, unnest(array[
    'private.change_invited_author_page(text,uuid,integer,uuid,boolean)','private.listed_author_slug(uuid)',
    'private.merge_invited_author_page(uuid,uuid)','private.erase_invited_author_pages(uuid,text)',
    'private.former_author_page(uuid)','private.author_page_for(uuid,boolean)']) fn;

-- A typed credit already uses the address jane-doe.
insert into public.profiles(id,display_name,slug) values
  ('a0000000-0000-4000-8000-000000000001','Jane Doe','jane-doe');
insert into private.guest_credit_provenance(profile_id) values('a0000000-0000-4000-8000-000000000001');
insert into public.articles(id,owner_profile_id,section_id,title,slug,status,published_at,content)
select ('a1000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'10000000-0000-0000-0000-000000000003',
  '20000000-0000-0000-0000-000000000051','Invited story '||n,'invited-story-'||n,'published',
  '2099-01-01T00:00:00Z'::timestamptz+n*interval '1 hour',
  '{"format":"gavel-draft","version":1,"document":{"type":"doc","content":[{"type":"paragraph"}]}}'
from generate_series(1,2) n;
insert into public.article_contributors(article_id,profile_id,contribution_role)
  values('a1000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','writer');
insert into private.membership_invitations(id,email,role,display_name,invited_by) values
  ('a2000000-0000-4000-8000-000000000001','jane.page@bc.edu','administrator','Jane Doe','00000000-0000-0000-0000-000000000004'),
  ('a2000000-0000-4000-8000-000000000002','no.name@bc.edu','author',null,'00000000-0000-0000-0000-000000000004'),
  ('a2000000-0000-4000-8000-000000000003','plain@bc.edu','author','Plain Person','00000000-0000-0000-0000-000000000004');

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claim.sub',case when length(p)=1 then '00000000-0000-0000-0000-00000000000'||p else p end,true);
$$;
create function pg_temp.inv(n int) returns uuid language sql as $$
  select ('a2000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function pg_temp.ver(n int) returns int language sql security definer as $$
  select edit_version from private.membership_invitations where id=pg_temp.inv(n);
$$;
create function pg_temp.make(n int, v int default null, r uuid default gen_random_uuid(),
  informed boolean default true, reuse boolean default false) returns jsonb language sql as $$
  select public.create_invited_author_page(pg_temp.inv(n),coalesce(v,pg_temp.ver(n)),r,informed,reuse);
$$;
create function pg_temp.remove(n int, v int default null, r uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.remove_invited_author_page(pg_temp.inv(n),coalesce(v,pg_temp.ver(n)),r);
$$;
create function pg_temp.page(n int) returns uuid language sql security definer as $$
  select profile_id from private.membership_invitations where id=pg_temp.inv(n);
$$;
create function pg_temp.connect(n int) returns jsonb language sql as $$
  select public.connect_author_credit(pg_temp.inv(n),'a0000000-0000-4000-8000-000000000001',
    public.list_credit_articles('a0000000-0000-4000-8000-000000000001')->>'version',gen_random_uuid());
$$;
create function pg_temp.byline(n int) returns text language sql security definer as $$
  select string_agg((c->>'displayName')||':'||coalesce(c->>'slug','-'),', ' order by o)
  from jsonb_array_elements(public.get_public_article('invited-story-'||n)#>'{article,contributors}') with ordinality x(c,o);
$$;
create function pg_temp.sitemap(n int) returns text language sql security definer as $$
  select i->>'authors' from jsonb_array_elements(public.list_public_sitemap_articles(null,null,1000)->'items') i
  where i->>'slug'='invited-story-'||n;
$$;
create function pg_temp.found(q text) returns text language sql as $$
  select coalesce(string_agg((i->>'slug')||':'||(i->>'pending'),',' order by i->>'slug'),'')
  from jsonb_array_elements(public.search_credit_people(q)->'items') i;
$$;
-- What a visitor can read directly, through the row policy.
create function pg_temp.visible(p_slug text) returns int language plpgsql as $$
declare n int;
begin
  set local role anon;
  select count(*)::int into n from public.profiles where slug=p_slug;
  reset role;
  return n;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
select is(result->>'code','forbidden','user '||n||' cannot use '||label) from unnest(array['2','3']) n,
  lateral (select pg_temp.as_user(n)) who, lateral (values
    ('page details',public.get_invited_author_page(pg_temp.inv(1))),
    ('create',pg_temp.make(1)),('remove',pg_temp.remove(1))) calls(label,result);
select pg_temp.as_user('4');
select is(result->>'code',code,label) from (values
  ('invalid_input','the person must be told first',pg_temp.make(1,informed=>false)),
  ('invalid_input','an unanswered confirmation is refused',pg_temp.make(1,informed=>null)),
  ('invalid_input','a missing request ID',pg_temp.make(1,r=>null)),
  ('invalid_input','a missing reuse choice',pg_temp.make(1,reuse=>null)),
  ('conflict','an old version',pg_temp.make(1,v=>9)),
  ('conflict','reusing a page that does not exist',pg_temp.make(1,reuse=>true)),
  ('name_required','a person without a name',pg_temp.make(2)),
  ('not_found','an unknown invitation',pg_temp.make(99,v=>1))) cases(code,label,result);
select is(pg_temp.remove(3)->>'changed','false','removing a page that never existed changes nothing');
select is(public.get_invited_author_page(pg_temp.inv(1)),
  '{"ok":true,"version":1,"displayName":"Jane Doe","slug":null,"hasFormerPage":false}'::jsonb,'there is no page yet');
select is(pg_temp.found('jane'),'','and the person cannot be credited yet');

-- Create. The exact request is safe to repeat.
select is(pg_temp.make(1,1,'a3000000-0000-4000-8000-000000000001'),
  '{"ok":true,"version":2,"changed":true,"replayed":false,"slug":"jane-doe-2"}'::jsonb,
  'a page gets its own address');
select is(pg_temp.make(1,1,'a3000000-0000-4000-8000-000000000001')->>'replayed','true','the same request is replayed');
select is(pg_temp.make(1,2,'a3000000-0000-4000-8000-000000000001')->>'code','request_conflict',
  'a request ID cannot carry a different change');
select is(pg_temp.make(1)->>'changed','false','creating it again changes nothing');
select is(public.get_invited_author_page(pg_temp.inv(1)),
  '{"ok":true,"version":2,"displayName":"Jane Doe","slug":"jane-doe-2","hasFormerPage":false}'::jsonb,
  'a page in use is shown, and is not offered for reuse');
select is(pg_temp.found('jane'),'jane-doe-2:true','editors can credit the person, marked as not signed in');
select is((select count(*)::int from jsonb_array_elements(public.search_contributors('jane')->'items')),0,
  'the older search is unchanged');
reset role;
select is((select concat_ws(':',auth_user_id is null,biography is null,photo_updated_at is null,display_name)
  from public.profiles where id=pg_temp.page(1)),'t:t:t:Jane Doe','the page has only a name');
select is(pg_temp.visible('jane-doe-2'),1,'visitors can read the page');
select is(pg_temp.visible('jane-doe'),0,'the typed credit still has none');
select ok(not public.is_author_page_listed('jane-doe-2'),'search engines are told not to list it');
select is((select detail from public.audit_events where action='profile.page_created' and resource_id=pg_temp.page(1)),
  '{"reused":false,"invitationId":"a2000000-0000-4000-8000-000000000001","personInformed":true}'::jsonb,
  'one event records that the person was told, without a name or email');

-- Credits use the page, but the sitemap leaves it out.
insert into public.article_contributors(article_id,profile_id,contribution_role)
  values('a1000000-0000-4000-8000-000000000002',pg_temp.page(1),'writer');
set local role authenticated;
select is(public.list_author_credits(pg_temp.inv(1),'suggested')#>>'{items,0,id}',
  'a0000000-0000-4000-8000-000000000001','the typed credit is suggested');
select is(pg_temp.connect(1)->>'changed','true','and can be connected');
select is(pg_temp.connect(3)->>'code','not_found','a person without a page cannot gain credits');
reset role;
select is(pg_temp.byline(1),'Jane Doe:jane-doe-2','the typed byline links to the page');
select is(pg_temp.byline(2),'Jane Doe:jane-doe-2','so does a direct credit');
select ok(pg_temp.sitemap(1) not like '%jane-doe%' and pg_temp.sitemap(2) not like '%jane-doe%',
  'the sitemap leaves the page out');
select is((select count(*)::int from jsonb_array_elements(
  public.list_public_articles('author','jane-doe-2',null,10,null)->'items')),2,'the page lists both articles');

-- A page is never an account, even for a future administrator.
select pg_temp.as_user(pg_temp.page(1)::text);
select ok(not private.is_active_administrator(),'a page is not an administrator');
select is((select count(*)::int from public.current_profile()),0,'a page is not a member');
set local role authenticated;
select is(public.search_credit_people('jane')->>'code','forbidden','a page cannot search');
select is(public.create_article_draft(gen_random_uuid(),pg_temp.draft_input())->>'code','forbidden','a page cannot write');
select ok(not public.claim_invitation(),'a page cannot accept an invitation');
select pg_temp.as_user('4');
reset role;
select is((select count(*)::int from public.memberships m join public.profiles p on p.id=pg_temp.page(1)
  and m.user_id=p.auth_user_id),0,'a page has no membership');

-- A corrected name updates the page. Its address stays.
update private.membership_invitations set display_name='Jane Q. Doe' where id=pg_temp.inv(1);
select is((select display_name||':'||slug from public.profiles where id=pg_temp.page(1)),'Jane Q. Doe:jane-doe-2',
  'a corrected name updates the page but not its address');

-- Remove, then reuse only when asked.
set local role authenticated;
select is(pg_temp.remove(1,r=>'a3000000-0000-4000-8000-000000000002')->>'changed','true','a page can be removed');
select is(pg_temp.remove(1,1,'a3000000-0000-4000-8000-000000000002')->>'code','request_conflict','its request ID is used');
select is(public.get_invited_author_page(pg_temp.inv(1))->>'hasFormerPage','true','it can be reused');
select is(pg_temp.found('jane'),'','and can no longer be credited');
select is(pg_temp.connect(1)->>'code','not_found','a removed page cannot gain credits');
select is(public.list_author_credits(pg_temp.inv(1),'connected')->>'code','not_found','or list them');
reset role;
select is(pg_temp.visible('jane-doe-2'),0,'the page is gone');
select is(pg_temp.byline(1)||', '||pg_temp.byline(2),'Jane Doe:-, Jane Q. Doe:-','its bylines are plain text');
select is((select count(*)::int from private.profile_credit_links),0,'its credits are disconnected');
create temp table first_page as select pg_temp.page(1) id;
set local role authenticated;
select is(pg_temp.make(1,reuse=>true)->>'slug','jane-doe-2','reusing it keeps its address');
select is(pg_temp.connect(1)->>'changed','true','its credits must be connected again');
-- Removing the invitation also removes the page.
select is(public.remove_invitation(pg_temp.inv(1),pg_temp.ver(1),gen_random_uuid())->>'ok','true','the invitation is removed');
reset role;
select is(pg_temp.page(1),(select id from first_page),'it was the same page');
select is(pg_temp.visible('jane-doe-2'),0,'removing the invitation removes the page');
select is((select count(*)::int from private.profile_credit_links),0,'and disconnects its credits');
update private.membership_invitations set page_public=true where id=pg_temp.inv(1);
select ok(not (select page_public from private.membership_invitations where id=pg_temp.inv(1)),
  'a removed invitation can never make its page public');

-- Invited again: the former page is offered, then taken over at first sign-in.
insert into private.membership_invitations(id,email,role,display_name,invited_by)
  values(pg_temp.inv(4),'jane.page@bc.edu','author','Jane Doe','00000000-0000-0000-0000-000000000004');
set local role authenticated;
select is(public.get_invited_author_page(pg_temp.inv(4))->>'hasFormerPage','true','a new invitation can reuse the page');
select is(pg_temp.make(4,reuse=>true)->>'slug','jane-doe-2','with the same address');
select is(pg_temp.connect(4)->>'changed','true','and its credits are confirmed again');
select is(pg_temp.make(3)->>'slug','plain-person','another person gets their own page');
reset role;
insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
  ('a4000000-0000-4000-8000-000000000001','Jane.Page@bc.edu',now(),'{"provider":"google","providers":["google"]}','{"full_name":"Google Name"}'),
  ('a4000000-0000-4000-8000-000000000002','no.name@bc.edu',now(),'{"provider":"google","providers":["google"]}','{"full_name":"No Page"}'),
  ('a4000000-0000-4000-8000-000000000003','plain@bc.edu',now(),'{"provider":"google","providers":["google"]}','{}');
create temp table profiles_before as select count(*) n from public.profiles;
select pg_temp.as_user('a4000000-0000-4000-8000-000000000001');
set local role authenticated;
select ok(public.claim_invitation(),'the person signs in for the first time');
select ok(not public.claim_invitation(),'a second sign-in claims nothing');
reset role;
select is((select concat_ws(':',id=(select id from first_page),slug,display_name) from public.profiles
  where auth_user_id='a4000000-0000-4000-8000-000000000001'),'t:jane-doe-2:Jane Q. Doe',
  'their account takes over the same page, with its address and name');
select is((select count(*) from public.profiles),(select n from profiles_before),'no second profile is created');
select is(pg_temp.visible('jane-doe-2'),1,'the page is still public');
select is(pg_temp.byline(1),'Jane Doe:jane-doe-2','its credits are still connected');
select ok(public.is_author_page_listed('jane-doe-2'),'search engines can now list it');
select ok(pg_temp.sitemap(1) like '%jane-doe-2%','and the sitemap includes it');
select is((select role::text from public.memberships where user_id='a4000000-0000-4000-8000-000000000001'),'author',
  'the role comes from the invitation they accepted');
select pg_temp.as_user('4');
set local role authenticated;
select is(pg_temp.found('jane'),'jane-doe-2:false','search shows that they have signed in');
select is(public.get_invited_author_page(pg_temp.inv(4))->>'code','not_found','the invitation is finished');
select is(pg_temp.remove(4)->>'code','conflict','its page cannot be removed through the invitation');
reset role;
insert into private.membership_invitations(id,email,role,display_name,invited_by)
  values(pg_temp.inv(6),'jane.page@bc.edu','author','Jane Doe','00000000-0000-0000-0000-000000000004');
set local role authenticated;
select is(public.get_invited_author_page(pg_temp.inv(6))->>'hasFormerPage','false','a page with an account is never offered');
select is(pg_temp.make(6,reuse=>true)->>'code','conflict','and can never be reused');
reset role;
delete from private.membership_invitations where id=pg_temp.inv(6);
set local role authenticated;
select pg_temp.as_user('a4000000-0000-4000-8000-000000000002');
select ok(public.claim_invitation(),'a person without a page still signs in');
reset role;
select is((select display_name from public.profiles where auth_user_id='a4000000-0000-4000-8000-000000000002'),'No Page',
  'and gets a new profile, as before');

-- An unexpected existing profile keeps its account and gains the page's credits.
insert into public.profiles(id,auth_user_id,display_name,slug) values
  ('a0000000-0000-4000-8000-000000000009','a4000000-0000-4000-8000-000000000003','Existing','existing-person');
create temp table plain_page as select pg_temp.page(3) id;
insert into public.profiles(id,display_name,slug) values('a0000000-0000-4000-8000-000000000008','Plain P.','plain-credit');
insert into private.guest_credit_provenance(profile_id) values('a0000000-0000-4000-8000-000000000008');
insert into private.profile_credit_links(credit_profile_id,page_profile_id)
  select 'a0000000-0000-4000-8000-000000000008',id from plain_page;
select pg_temp.as_user('a4000000-0000-4000-8000-000000000003');
set local role authenticated;
select ok(public.claim_invitation(),'an account with a profile signs in');
reset role;
select is((select string_agg(credit_profile_id::text,',' order by credit_profile_id) from private.profile_credit_links
  where page_profile_id='a0000000-0000-4000-8000-000000000009'),
  (select string_agg(id,',' order by id) from (select id::text from plain_page
    union all select 'a0000000-0000-4000-8000-000000000008') x),'its profile gains the page and its credits');
select is(private.author_page_slug((select id from plain_page)),'existing-person','the page''s credits use that profile');

-- Deactivating a member retires a new invitation for the same email, and its page.
insert into public.profiles(id,display_name,slug) values
  ('a0000000-0000-4000-8000-000000000007','Jane Unclaimed','jane-unclaimed');
insert into private.membership_invitations(id,email,role,display_name,invited_by,profile_id,page_public)
  values(pg_temp.inv(5),'jane.page@bc.edu','author','Jane Unclaimed','00000000-0000-0000-0000-000000000004',
    'a0000000-0000-4000-8000-000000000007',true);
insert into public.article_contributors(article_id,profile_id,contribution_role)
  values('a1000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000007','editor');
select is(pg_temp.visible('jane-unclaimed'),1,'the unused page is public');
select pg_temp.as_user('4');
set local role authenticated;
select is(public.deactivate_membership('a4000000-0000-4000-8000-000000000001',
  1,gen_random_uuid())->>'ok','true','the member is deactivated');
reset role;
select is(pg_temp.visible('jane-unclaimed'),0,'deactivation removes the unused page');
select is(pg_temp.visible('jane-doe-2'),0,'and hides the member''s page');

-- Erasure also clears a page that was never taken over.
select lives_ok($$delete from auth.users where id='a4000000-0000-4000-8000-000000000001'$$,'the account is erased');
select is((select string_agg(display_name||':'||(slug='erased-'||id)::text,', ') from public.profiles
  where id in ((select id from first_page),'a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000007')),
  'Gavel contributor:true, Gavel contributor:true, Gavel contributor:true',
  'the page, its connected credit and the unused page are all anonymous');
select is((select count(*)::int from private.membership_invitations
  where profile_id in ((select id from first_page),'a0000000-0000-4000-8000-000000000007')),0,
  'no invitation still points to them');
select is((select display_name from public.profiles where id='a0000000-0000-4000-8000-000000000008'),'Plain P.',
  'another person''s credit is not touched');
select * from finish();
rollback;
