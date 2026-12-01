-- One-time content update, requested by the owner on 2026-11-30.
--
--   1. Renames two Features categories. Their web addresses do not change:
--      "On Campus" to "On-Campus", and "Outside of BC" to "Off-Campus".
--   2. Moves the 17 articles that came from the demo's News section out of
--      Features: 12 to News > National and 5 to News > International. Two of
--      the 5 were International. The other 3 had no category, and the owner
--      chose International for them.
--
-- Run it in the Supabase SQL editor after a database backup. It is one
-- statement, so every change is saved or none is.
--   * apply = false (the default) makes and checks every change, then undoes
--     them all. It always ends with an error: "TEST PASSED" is a good result.
--   * apply = true saves them. Running it again stops without changing anything.
--
-- It stops if an article has moved, or if anything except its section and
-- category would change. Each version number and update time also changes.
do $update$
declare
  apply constant boolean := false;
  actor constant uuid := 'PASTE-YOUR-ADMIN-USER-ID';
  -- This article has no main photo, so the normal save refuses to change it.
  -- The owner asked to move it now and add the photo later.
  no_photo constant text := 'the-unprecedented-redistricting-of-u-s-states-0705ee';
  target record; category record; saved jsonb; news uuid; features uuid; old_category uuid;
  before_state jsonb; after_state jsonb; article public.articles%rowtype; article_count integer := 0;
  has_photo boolean;
begin
  -- Act as the administrator, so the normal checks and history apply.
  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
  perform pg_advisory_xact_lock(72300320261107::bigint);
  if not private.is_active_administrator() then
    raise exception 'STOPPED: that ID is not an active administrator.';
  end if;

  select id into strict features from public.sections where slug = 'features' and active for share;
  select id into strict news from public.sections where slug = 'news' and active for share;

  -- 1. Rename the categories.
  select * into strict category from public.categories
    where section_id = features and slug = 'on-campus' and active;
  if category.name <> 'On Campus' then
    raise exception 'STOPPED: the On Campus category is now named "%".', category.name;
  end if;
  saved := public.update_category_taxonomy(category.id, category.edit_version, gen_random_uuid(),
    'On-Campus', category.navigation_order, category.active);
  if (saved->>'ok')::boolean is not true then
    raise exception 'STOPPED: On Campus could not be renamed: %', saved;
  end if;

  -- The normal rename refuses this one name, which was locked until the owner
  -- chose its final wording. That has now happened.
  select * into strict category from public.categories
    where section_id = features and slug = 'outside-of-bc' and active for update;
  if category.name <> 'Outside of BC' then
    raise exception 'STOPPED: the Outside of BC category is now named "%".', category.name;
  end if;
  old_category := category.id;
  update public.categories set name = 'Off-Campus', edit_version = edit_version + 1
    where id = old_category;
  insert into public.audit_events(actor_user_id, action, resource_type, resource_id, correlation_id)
    values (actor, 'category.updated', 'category', old_category, gen_random_uuid());

  -- 2. Move the articles.
  for target in
    select v.slug, v.category_slug, c.id as category_id
    from (values
      -- News > National
      ('aoc-2028-presidential-candidacy-18429e', 'national'),
      ('how-the-massachusetts-ballot-questions-reveal-partisan-division-e8ad08', 'national'),
      ('jensen-huang-under-investigation-by-nvidia-board-after-relationship-with-possible-foreign-operative-ac71f7', 'national'),
      ('katie-zacharia-s-short-stint-as-white-house-press-secretary-c05902', 'national'),
      ('ramaswamy-s-ad-featuring-acton-s-mother-sparks-bipartisan-outrage-4080c2', 'national'),
      ('seeing-double-in-alaska-inside-the-fight-for-alaska-s-senate-seat-01e1e6', 'national'),
      ('the-dummymandering-of-the-republican-party-024957', 'national'),
      ('the-unprecedented-redistricting-of-u-s-states-0705ee', 'national'),
      ('trump-administration-rescinds-biden-s-title-ix-sex-discrimination-laws-54cc3d', 'national'),
      ('updates-on-u-s-gun-violence-trends-and-policy-d57a03', 'national'),
      ('voters-expand-and-preserve-abortion-rights-in-2026-midterms-24f58f', 'national'),
      ('who-gets-to-build-the-ai-future-0dc34d', 'national'),
      -- News > International
      ('a-new-conflict-in-ethiopia-9f252b', 'international'),
      ('bosnia-and-herzegovina-a-complicated-electoral-system-015f41', 'international'),
      -- News with no category on the demo; the owner chose International
      ('did-benjamin-netanyahu-know-about-october-7-investigating-the-negligence-of-the-netanyahu-administration-leading-up-to-the-october-7-attacks-decf88', 'international'),
      ('france-s-school-protests-deepen-political-crisis-as-2027-elections-loom-6b9a76', 'international'),
      ('in-a-close-race-brazil-s-lula-defends-against-a-right-wing-resurgence-a46871', 'international')
    ) v(slug, category_slug)
    left join public.categories c
      on c.section_id = news and c.slug = v.category_slug and c.active
    order by v.slug
  loop
    if target.category_id is null then
      raise exception 'STOPPED: News has no active "%" category.', target.category_slug;
    end if;
    perform 1 from public.categories where id = target.category_id for share;
    select * into article from public.articles where slug = target.slug for update;
    if not found or article.status <> 'published' or article.section_id <> features
      or (select array_agg(category_id) from public.article_categories where article_id = article.id)
        is distinct from array[old_category] then
      raise exception 'STOPPED: "%" is missing, not published, or already moved.', target.slug;
    end if;
    select exists (select 1 from public.article_main_images where article_id = article.id) into has_photo;
    select jsonb_build_object(
      'article', to_jsonb(a) - array['section_id', 'edit_version', 'updated_at'],
      'tags', (select jsonb_agg(tag_id order by tag_id) from public.article_tags where article_id = a.id),
      'credits', (select jsonb_agg(to_jsonb(x) order by x.profile_id, x.contribution_role)
        from public.article_contributors x where x.article_id = a.id),
      'photo', (select to_jsonb(i) from public.article_main_images i where i.article_id = a.id),
      'bodyImages', (select jsonb_agg(to_jsonb(b) order by b.asset_id)
        from public.article_body_images b where b.article_id = a.id))
      into before_state from public.articles a where a.id = article.id;

    if has_photo or target.slug <> no_photo then
      -- The same save the editor uses, changing only the section and category.
      select public.save_published_article(article.id, article.edit_version, gen_random_uuid(),
        ((s->'article') - array['id', 'ownerProfileId', 'status', 'publishedAt', 'archivedAt',
          'createdAt', 'updatedAt', 'editVersion', 'slug'])
        || jsonb_build_object('schemaVersion', 1, 'tagIds', s->'tagIds', 'contributors', s->'contributors',
          'sectionId', news, 'categoryIds', jsonb_build_array(target.category_id)))
        into saved from (select private.capture_draft_snapshot(article.id) as s) snapshot;
      if (saved->>'ok')::boolean is not true or (saved->>'changed')::boolean is not true then
        raise exception 'STOPPED: "%" could not be moved: %', target.slug, saved;
      end if;
    else
      -- What that save does, without its photo check.
      delete from public.article_categories where article_id = article.id;
      update public.articles set section_id = news, edit_version = edit_version + 1
        where id = article.id;
      insert into public.article_categories(article_id, category_id, section_id)
        values (article.id, target.category_id, news);
      insert into public.article_revisions(article_id, actor_user_id, snapshot)
        values (article.id, actor, private.capture_draft_snapshot(article.id));
      insert into public.audit_events(actor_user_id, action, resource_type, resource_id, correlation_id)
        values (actor, 'article.updated', 'article', article.id, gen_random_uuid());
    end if;

    select jsonb_build_object(
      'article', to_jsonb(a) - array['section_id', 'edit_version', 'updated_at'],
      'tags', (select jsonb_agg(tag_id order by tag_id) from public.article_tags where article_id = a.id),
      'credits', (select jsonb_agg(to_jsonb(x) order by x.profile_id, x.contribution_role)
        from public.article_contributors x where x.article_id = a.id),
      'photo', (select to_jsonb(i) from public.article_main_images i where i.article_id = a.id),
      'bodyImages', (select jsonb_agg(to_jsonb(b) order by b.asset_id)
        from public.article_body_images b where b.article_id = a.id))
      into after_state from public.articles a where a.id = article.id;
    if before_state is distinct from after_state then
      raise exception 'STOPPED: something else on "%" would change.', target.slug;
    end if;
    if not exists (select 1 from public.articles a join public.article_categories ac on ac.article_id = a.id
        where a.id = article.id and a.section_id = news and ac.category_id = target.category_id
          and a.edit_version = article.edit_version + 1)
      or (select count(*) from public.article_categories where article_id = article.id) <> 1 then
      raise exception 'STOPPED: "%" did not end up in the right place.', target.slug;
    end if;
    article_count := article_count + 1;
  end loop;

  if article_count <> 17 then
    raise exception 'STOPPED: expected 17 articles but found %.', article_count;
  end if;
  if not apply then
    raise exception 'TEST PASSED: 2 categories would be renamed and 17 articles moved (12 National, 5 International). Nothing was changed.';
  end if;
end;
$update$;

-- After a real run, this shows the result: 12 National and 5 International.
select s.name as section, c.name as category, count(ac.article_id) as articles
from public.categories c
join public.sections s on s.id = c.section_id
left join public.article_categories ac on ac.category_id = c.id
where s.slug in ('features', 'news')
group by s.name, c.name, s.navigation_order, c.navigation_order
order by s.navigation_order, c.navigation_order;
