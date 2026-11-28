begin;
select no_plan();
\ir support/draft-fixtures/draft-fixtures.inc
-- Text made only of Unicode spaces is blank in the publish-readiness and
-- main-image gates, not just ASCII whitespace. [[:space:]] depends on the
-- database locale, so on some servers these checks pass only with the explicit set.
create function pg_temp.body(t text) returns jsonb language sql as $$
  select jsonb_build_object('format','gavel-draft','version',1,'document',jsonb_build_object('type','doc','content',
    jsonb_build_array(jsonb_build_object('type','paragraph','content',jsonb_build_array(
      jsonb_build_object('type','text','text',t))))));
$$;
create temp table fx as
select (public.create_article_draft('95000000-0000-0000-0000-000000000001',pg_temp.draft_input())->>'articleId')::uuid id;
grant select on fx to authenticated;
insert into public.media_assets(id,article_id,uploader_user_id,request_id,object_key,status,byte_size,width,height,sha256,finalized_at)
select '65000000-0000-0000-0000-000000000001',id,'00000000-0000-0000-0000-000000000002','95100000-0000-0000-0000-000000000001',
  'review/95.webp','finalized',1234,120,90,repeat('c',64),now() from fx;
insert into public.article_main_images(article_id,asset_id,alt_text,credit)
select id,'65000000-0000-0000-0000-000000000001','Alt','Credit' from fx;

select is(private.draft_is_blank(U&'\00A0\2003\3000'),true,'Unicode spaces are blank');
select is(private.draft_is_blank(U&'a\00A0'),false,'text with a letter is not blank');
select ok(private.is_publication_ready((select id from fx),pg_temp.draft_input(jsonb_build_object('content',pg_temp.body('Story')))),
  'a story with text and a main image is ready');
select ok(not private.is_publication_ready((select id from fx),pg_temp.draft_input(jsonb_build_object('content',pg_temp.body(U&'\00A0\00A0')))),
  'a body of only no-break spaces is not ready');
-- (The table's own CHECK also uses [[:space:]], so stored alt and credit cannot be set blank here.)
set local role authenticated;
select is(public.set_article_main_image((select id from fx),1,'95200000-0000-0000-0000-000000000001',
  '65000000-0000-0000-0000-000000000001',U&'\00A0','Credit')->>'code','invalid_input','a no-break-space alt text is refused');
select is(public.set_article_main_image((select id from fx),1,'95200000-0000-0000-0000-000000000002',
  '65000000-0000-0000-0000-000000000001','Alt',U&'\3000')->>'code','invalid_input','an ideographic-space credit is refused');
select is(public.set_article_main_image((select id from fx),1,'95200000-0000-0000-0000-000000000003',
  '65000000-0000-0000-0000-000000000001','Alt text','Credit text')->>'ok','true','ordinary alt text and credit still work');
reset role;
select * from finish();
rollback;
