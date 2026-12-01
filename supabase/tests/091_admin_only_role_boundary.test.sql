begin;
select no_plan();
-- Administrator-only functions refuse an author and an editor, even when called
-- directly over the API. Each call names its exact refusal, and the
-- administrator must get a different answer to the same call. A call that fails
-- the same way for everyone (a typo, a missing row) therefore fails this test
-- instead of passing as "refused". Add new administrator-only functions here.
update auth.users set email='boundary-'||right(id::text,1)||'@bc.edu',email_confirmed_at=now(),
  raw_app_meta_data='{"provider":"google","providers":["google"]}'::jsonb
  where id in ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000004');
update public.memberships set role='author',active=true where user_id='00000000-0000-0000-0000-000000000002';
update public.memberships set role='editor',active=true where user_id='00000000-0000-0000-0000-000000000003';

-- Functions that hide a row with not_found need a real row to tell roles apart.
insert into public.sections(id,name,slug) values
  ('91000000-0000-0000-0000-000000000001','Boundary fixture','boundary-fixture');
insert into public.articles(id,owner_profile_id,section_id,title,slug,status,published_at,archived_at) values
  ('91000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',
    '91000000-0000-0000-0000-000000000001','Boundary archive','boundary-archive','archived',now(),now());
insert into public.media_assets(id,article_id,uploader_user_id,request_id,object_key,status,
  byte_size,width,height,sha256,finalized_at) values
  ('91000000-0000-0000-0000-000000000003','91000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000002',gen_random_uuid(),'boundary/3.webp','finalized',
    120,12,8,repeat('a',64),now());

-- What a caller sees: the SQLSTATE of an error, the row count of a read, or the
-- result code of a write ("ok", a failure code, "null" or "value").
create function pg_temp.outcome(kind text, call text) returns text language plpgsql as $$
declare result jsonb; n integer;
begin
  if kind='read' then
    execute 'select count(*) from '||call||' x' into n;
    return n||' rows';
  end if;
  execute 'select to_jsonb(('||call||'))' into result;
  return case when result is null then 'null' when result->>'ok'='true' then 'ok'
    else coalesce(result->>'code','value') end;
exception when others then return sqlstate;
end;
$$;
grant execute on function pg_temp.outcome(text,text) to authenticated;

create temp table calls(kind text, refusal text, label text primary key, call text);
grant select on calls to authenticated;
insert into calls values
  ('read','0 rows','site settings','public.get_site_information()'),
  ('read','42501','homepage curation','public.get_admin_homepage_curation()'),
  ('read','42501','homepage story library','public.list_homepage_eligible_stories(10,null,null,null)'),
  ('read','42501','media cleanup status','public.get_media_cleanup_status()'),
  ('read','42501','article audit','public.list_article_audit_events(10,null,null,null,null)'),
  ('read','42501','article title search','public.search_admin_articles(''story'',null,10,null,null)'),
  ('read','42501','member audit','public.list_membership_audit_events_v2(10,null,null,null)'),
  ('read','42501','older member audit','public.list_membership_audit_events(10,null,null,null)'),
  ('read','42501','staff list','public.list_staff(10,null,null,''all'',null,null)'),
  ('read','42501','staff counts','public.staff_summary()'),
  ('read','42501','section admin list','public.list_admin_taxonomy(''section'',10,null)'),
  ('write','null','profile moderation settings','public.get_member_profile_moderation(''00000000-0000-0000-0000-000000000002'')'),
  ('write','forbidden','save site settings','public.save_site_information(1,gen_random_uuid(),''Mission'',null,null,null,null,null,null)'),
  ('write','forbidden','set About image','public.set_site_about_image(''\x524946460000000057454250''::bytea,''Alt'')'),
  ('write','forbidden','remove About image','public.remove_site_about_image()'),
  ('write','forbidden','save homepage','public.save_homepage_selections(1,gen_random_uuid(),null,''{}''::uuid[],''{}''::uuid[])'),
  ('write','forbidden','create section','public.create_taxonomy(''section'',gen_random_uuid(),''Boundary section'',1,null)'),
  ('write','forbidden','update section','public.update_section_taxonomy(gen_random_uuid(),1,gen_random_uuid(),''News'',1,true)'),
  ('write','forbidden','update category','public.update_category_taxonomy(gen_random_uuid(),1,gen_random_uuid(),''News'',1,true)'),
  ('write','forbidden','delete section','public.delete_taxonomy(''section'',gen_random_uuid(),gen_random_uuid())'),
  ('write','forbidden','rename tag','public.rename_tag(gen_random_uuid(),gen_random_uuid(),''Renamed'')'),
  ('write','forbidden','merge tags','public.merge_tags(gen_random_uuid(),gen_random_uuid(),gen_random_uuid())'),
  ('write','forbidden','delete unused tag','public.delete_unused_tag(gen_random_uuid(),gen_random_uuid())'),
  ('write','forbidden','invite staff','public.invite_staff(gen_random_uuid(),''[{"email":"boundary-new@bc.edu","role":"author"}]''::jsonb)'),
  ('write','forbidden','change listed role','public.change_invitation_role(gen_random_uuid(),1,gen_random_uuid(),''administrator'')'),
  ('write','forbidden','remove listed person','public.remove_invitation(gen_random_uuid(),1,gen_random_uuid())'),
  ('write','forbidden','approve member','public.approve_membership(''00000000-0000-0000-0000-000000000003'',gen_random_uuid(),''administrator'',''Name'',1)'),
  ('write','forbidden','change member role','public.change_membership_role(''00000000-0000-0000-0000-000000000002'',1,gen_random_uuid(),''administrator'')'),
  ('write','forbidden','deactivate member','public.deactivate_membership(''00000000-0000-0000-0000-000000000002'',1,gen_random_uuid())'),
  ('write','forbidden','moderate member profile','public.moderate_member_profile(''00000000-0000-0000-0000-000000000002'',1,gen_random_uuid(),true,true,true)'),
  ('write','not_found','remove a member photo','public.admin_remove_profile_photo(''10000000-0000-0000-0000-000000000002'')'),
  ('write','not_found','purge image','public.purge_article_image(''91000000-0000-0000-0000-000000000002'',''91000000-0000-0000-0000-000000000003'')'),
  ('write','not_found','restore archived article','public.restore_article(''91000000-0000-0000-0000-000000000002'',1,gen_random_uuid())'),
  ('write','forbidden','delete reader message','public.delete_reader_message(gen_random_uuid(),1)'),
  ('write','forbidden','invited page details','public.get_invited_author_page(gen_random_uuid())'),
  ('write','forbidden','create invited page','public.create_invited_author_page(gen_random_uuid(),1,gen_random_uuid(),true,false)'),
  ('write','forbidden','remove invited page','public.remove_invited_author_page(gen_random_uuid(),1,gen_random_uuid())'),
  ('write','forbidden','author credit list','public.list_author_credits(''00000000-0000-0000-0000-000000000002'',''suggested'')'),
  ('write','forbidden','credit article list','public.list_credit_articles(gen_random_uuid())'),
  ('write','forbidden','connect credit','public.connect_author_credit(gen_random_uuid(),gen_random_uuid(),repeat(''a'',64),gen_random_uuid())'),
  ('write','forbidden','disconnect credit','public.disconnect_author_credit(gen_random_uuid(),gen_random_uuid(),gen_random_uuid())'),
  ('write','forbidden','delete archived article','public.delete_archived_article(gen_random_uuid(),1,gen_random_uuid(),true)');

create temp table seen(role text, label text, outcome text);
grant insert on seen to authenticated;
create function pg_temp.sweep(who text, role_name text) returns void language plpgsql as $$
declare c record;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000'||who,true);
  set local role authenticated;
  for c in select * from calls loop
    insert into seen values(role_name, c.label, pg_temp.outcome(c.kind,c.call));
  end loop;
  reset role;
end;
$$;
select pg_temp.sweep('2','author');
select pg_temp.sweep('3','editor');

select is((select string_agg(s.role||' '||label||': '||s.outcome||', expected '||c.refusal, '; ' order by s.role,label)
  from seen s join calls c using(label) where s.outcome is distinct from c.refusal),
  null,'authors and editors get the exact refusal from every swept function');
select is((select count(*)::int from seen),(select 2*count(*)::int from calls),'every call was swept for both roles');
-- Nothing changed underneath.
select is((select role::text from public.memberships where user_id='00000000-0000-0000-0000-000000000002'),'author','no role escalation');
select is((select role::text from public.memberships where user_id='00000000-0000-0000-0000-000000000003'),'editor','no self approval');
select ok((select active from public.memberships where user_id='00000000-0000-0000-0000-000000000002'),'no deactivation');
select is((select count(*)::int from public.sections where name='Boundary section'),0,'no section created');
select is((select count(*)::int from private.membership_invitations where email='boundary-new@bc.edu'),0,'no invitation created');
select is((select status::text from public.media_assets where id='91000000-0000-0000-0000-000000000003'),'finalized','no image purged');

-- The administrator runs last because these calls really make changes.
select pg_temp.sweep('4','administrator');
select is((select string_agg(label||': '||s.outcome, '; ' order by label)
  from seen s join calls c using(label) where s.role='administrator'
    and (s.outcome=c.refusal or s.outcome in ('42501','42883','42601','42703','42P01','22P02'))),
  null,'the administrator gets a different answer to every swept call');
select * from finish();
rollback;
