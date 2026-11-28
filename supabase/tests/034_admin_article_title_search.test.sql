begin;
select no_plan();
select has_function('public','search_admin_articles',
  array['text','text','integer','timestamptz','uuid'],'admin title search exists');
select ok(not has_function_privilege('anon','public.search_admin_articles(text,text,integer,timestamptz,uuid)','EXECUTE'),
  'anonymous cannot execute title search');
select ok(has_function_privilege('authenticated','public.search_admin_articles(text,text,integer,timestamptz,uuid)','EXECUTE'),
  'authenticated may call the checked function');
update auth.users set email='tsearch-'||right(id::text,1)||'@bc.edu',email_confirmed_at=now(),
  raw_app_meta_data='{"provider":"google"}'::jsonb
  where id in ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004');
update public.memberships set role='editor', active=true where user_id='00000000-0000-0000-0000-000000000003';
insert into public.sections(id,name,slug) values('84000000-0000-0000-0000-000000000001','Search section','search-section');
insert into public.articles(id,owner_profile_id,section_id,title,slug,status,published_at,updated_at)
  select ('84000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,
    '10000000-0000-0000-0000-000000000002','84000000-0000-0000-0000-000000000001',
    title,'tsearch-'||n,status::public.article_status,
    case when status='published' then '2090-01-01'::timestamptz end,
    '2090-01-01'::timestamptz+n*interval '1 minute'
  from (values (1,'Budget 100% plan','draft'),(2,'Budget 100X plan','draft'),
    (3,'snake_case a_b','draft'),(4,'snakeXcase aXb','draft'),
    (5,'Back\slash','draft'),(6,'BackXslash','draft'),
    (7,'MIXED Case Title','published'),(8,'mixed case title two','draft'),
    (9,'mixed case three','draft')) t(n,title,status);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select throws_ok($$ select * from public.search_admin_articles('mixed') $$,'42501',null,'inactive member denied');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select throws_ok($$ select * from public.search_admin_articles('mixed') $$,'42501',null,'author denied');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select throws_ok($$ select * from public.search_admin_articles('mixed') $$,'42501',null,'editor denied');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
select is((select count(*) from public.search_admin_articles('mixed CASE')),3::bigint,'case-insensitive substring');
select is((select count(*) from public.search_admin_articles('mixed case','published')),1::bigint,'status filter');
select is((select array_agg(title) from public.search_admin_articles('100%')),array['Budget 100% plan'],'percent literal');
select is((select array_agg(title) from public.search_admin_articles('a_b')),array['snake_case a_b'],'underscore literal');
select is((select array_agg(title) from public.search_admin_articles('k\s')),array['Back\slash'],'backslash literal');
select is((select owner_name from public.search_admin_articles('mixed case title two')),
  (select display_name from public.profiles where id='10000000-0000-0000-0000-000000000002'),'owner name returned');
select is((select array_agg(title order by updated_at desc,id desc) from public.search_admin_articles('mixed',null,2)),
  array['mixed case three','mixed case title two'],'page one newest first');
select is((select array_agg(title) from public.search_admin_articles('mixed',null,2,
  (select updated_at from public.articles where slug='tsearch-8'),'84000000-0000-0000-0000-000000000008')),
  array['MIXED Case Title'],'cursor continues after page one');
select throws_ok($$ select * from public.search_admin_articles('') $$,'22023',null,'empty search rejected');
select throws_ok($$ select * from public.search_admin_articles('x','bogus') $$,'22023',null,'bad status rejected');
select throws_ok($$ select * from public.search_admin_articles('x',null,52) $$,'22023',null,'oversized page rejected');
reset role;
select ok(exists(select 1 from pg_indexes where indexname='articles_title_lower_trgm_idx'
  and indexdef like '%gin%gin_trgm_ops%'),'trigram index exists');
select * from finish();
rollback;
