-- Administrator title search as one checked RPC. Row level security evaluated
-- per row made the title filter a scan; the RPC checks the administrator once
-- and lets a trigram index serve the literal, case-insensitive match.
create extension if not exists pg_trgm with schema extensions;

create index articles_title_lower_trgm_idx on public.articles
  using gin (pg_catalog.lower(title) extensions.gin_trgm_ops);

create function public.search_admin_articles(
  p_search text, p_status text default null, p_limit integer default 21,
  p_before_updated_at timestamptz default null, p_before_id uuid default null
) returns table(
  id uuid, title text, slug text, status text, edit_version integer,
  updated_at timestamptz, published_at timestamptz, archived_at timestamptz,
  owner_name text, section_name text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_administrator() or not exists (
    select 1 from public.profiles p where p.auth_user_id=auth.uid() and p.active
  ) then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 51
    or (p_before_updated_at is null) <> (p_before_id is null)
    or (p_before_updated_at is not null and not pg_catalog.isfinite(p_before_updated_at))
    or (p_status is not null and p_status not in ('draft','published','archived'))
    or p_search is null or pg_catalog.char_length(p_search) not between 1 and 80
    or p_search ~ U&'[\0001-\001F\007F-\009F]' then
    raise exception 'Invalid admin article request.' using errcode='22023';
  end if;
  return query
    select a.id,a.title,a.slug,a.status::text,a.edit_version,a.updated_at,
      a.published_at,a.archived_at,o.display_name,s.name
    from public.articles a
    join public.profiles o on o.id=a.owner_profile_id
    join public.sections s on s.id=a.section_id
    where pg_catalog.lower(a.title) like
        '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
          pg_catalog.lower(p_search),'\','\\'),'%','\%'),'_','\_') || '%'
      and (p_status is null or a.status::text=p_status)
      and (p_before_id is null or (a.updated_at,a.id)<(p_before_updated_at,p_before_id))
    order by a.updated_at desc,a.id desc limit p_limit;
end;
$$;
revoke all on function public.search_admin_articles(text,text,integer,timestamptz,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.search_admin_articles(text,text,integer,timestamptz,uuid)
  to authenticated;
