-- Readers never see the editor-only image file name, so the database now
-- removes it from the returned content at every depth instead of relying on
-- the web layer alone. The owner's photo timestamp is returned too, so the
-- page no longer needs a second read to build the photo URL.
create function private.strip_image_names(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case pg_catalog.jsonb_typeof(p)
    when 'array' then coalesce((select pg_catalog.jsonb_agg(private.strip_image_names(e.v) order by e.o)
      from pg_catalog.jsonb_array_elements(p) with ordinality e(v, o)), '[]'::jsonb)
    when 'object' then coalesce((select pg_catalog.jsonb_object_agg(e.k, private.strip_image_names(e.v))
      from pg_catalog.jsonb_each(case when p->>'type' = 'image' and pg_catalog.jsonb_typeof(p->'attrs') = 'object'
        then pg_catalog.jsonb_set(p, '{attrs}', (p->'attrs') - 'name') else p end) e(k, v)), '{}'::jsonb)
    else p end
$$;
revoke all on function private.strip_image_names(jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_article(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  article public.articles%rowtype;
  section jsonb;
  owner jsonb;
  categories jsonb;
  tags jsonb;
  contributors jsonb;
  main_image jsonb;
  body_images jsonb;
begin
  if p_slug is null or char_length(p_slug) not between 1 and 180
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    return jsonb_build_object('kind','notFound');
  end if;
  select * into article from public.articles a
    where a.slug = p_slug and a.status = 'published';
  if not found then return jsonb_build_object('kind','notFound'); end if;

  if article.content is null or not private.is_valid_draft_document(article.content) then
    return jsonb_build_object('kind','unavailable');
  end if;
  select jsonb_build_object('id',s.id,'name',s.name,'slug',s.slug)
    into section from public.sections s where s.id=article.section_id and s.active;
  select jsonb_build_object('displayName',p.display_name,'slug',case when private.has_public_author_page(p.auth_user_id,p.active,p.public_page_hidden) then p.slug end,
    'biography',case when private.has_public_author_page(p.auth_user_id,p.active,p.public_page_hidden) then p.biography end,
    'photoUpdatedAt',p.photo_updated_at)
    into owner from public.profiles p where p.id=article.owner_profile_id and p.active;
  if section is null or owner is null then
    return jsonb_build_object('kind','unavailable');
  end if;

  select coalesce(jsonb_agg(x.value order by x.name,x.id),'[]'::jsonb) into categories
    from (select c.id,c.name,jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug) value
      from public.article_categories ac join public.categories c on c.id=ac.category_id
      where ac.article_id=article.id and c.active and c.section_id=article.section_id
      order by c.name,c.id limit 33) x;
  select coalesce(jsonb_agg(x.value order by x.name,x.id),'[]'::jsonb) into tags
    from (select t.id,t.name,jsonb_build_object('id',t.id,'name',t.name,'slug',t.slug) value
      from public.article_tags atg join public.tags t on t.id=atg.tag_id
      where atg.article_id=article.id order by t.name,t.id limit 65) x;
  select coalesce(jsonb_agg(x.value order by x.display_order,x.slug,x.role),'[]'::jsonb) into contributors
    from (select ac.display_order,p.slug,ac.contribution_role::text role,
        jsonb_build_object('displayName',p.display_name,'slug',case when private.has_public_author_page(p.auth_user_id,p.active,p.public_page_hidden) then p.slug end,
          'role',ac.contribution_role,'displayOrder',ac.display_order) value
      from public.article_contributors ac join public.profiles p on p.id=ac.profile_id
      where ac.article_id=article.id and p.active
      order by ac.display_order,p.slug,ac.contribution_role limit 33) x;
  if jsonb_array_length(categories)>32 or jsonb_array_length(tags)>64
    or jsonb_array_length(contributors)>32 then
    return jsonb_build_object('kind','unavailable');
  end if;

  -- Never expose a body containing references that cannot be resolved to
  -- finalized assets attached to the current article.
  if exists (
    select 1 from private.body_image_ids(article.content) b
    where not exists (
      select 1 from public.article_body_images abi
      join public.media_assets m on m.id=abi.asset_id and m.article_id=abi.article_id
      where abi.article_id=article.id and abi.asset_id=b.asset_id and m.status='finalized'
    )
  ) then return jsonb_build_object('kind','unavailable'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'width',m.width,'height',m.height) order by m.id),'[]'::jsonb)
    into body_images from private.body_image_ids(article.content) b
    join public.media_assets m on m.id=b.asset_id and m.article_id=article.id and m.status='finalized';

  if exists(select 1 from public.article_main_images ami where ami.article_id=article.id)
    and not exists(select 1 from public.article_main_images ami
      join public.media_assets m on m.id=ami.asset_id and m.article_id=ami.article_id
      where ami.article_id=article.id and m.status='finalized') then
    return jsonb_build_object('kind','unavailable');
  end if;
  select jsonb_build_object('id',m.id,'width',m.width,'height',m.height,'alt',ami.alt_text,'credit',ami.credit,'caption',ami.caption)
    into main_image from public.article_main_images ami
    join public.media_assets m on m.id=ami.asset_id and m.article_id=ami.article_id
    where ami.article_id=article.id and m.status='finalized';

  return jsonb_build_object('kind','ok','article',jsonb_build_object(
    'id',article.id,'slug',article.slug,'title',article.title,'excerpt',article.excerpt,
    'metaDescription',article.meta_description,'publishedAt',article.published_at,
    'content',private.strip_image_names(article.content),'section',section,'owner',owner,'categories',categories,
    'tags',tags,'contributors',contributors,'mainImage',main_image,'bodyImages',body_images,
    'correction',article.correction,'correctedAt',article.correction_updated_at));
end;
$function$;
notify pgrst, 'reload schema';
