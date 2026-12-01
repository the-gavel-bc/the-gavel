-- A public author page for an invited person, before their first sign-in (ADR
-- 0018). The page is a profile with no account, so it can never pass an access
-- check. profile_id stays after the page is removed, so it can be reused.
alter table private.membership_invitations
  add column profile_id uuid references public.profiles(id) on delete set null,
  add column page_public boolean not null default false,
  add constraint membership_invitations_page_check check (not page_public
    or (profile_id is not null and claimed_user_id is null and removed_at is null));
create unique index membership_invitations_public_page_idx
  on private.membership_invitations(profile_id) where page_public;
create index membership_invitations_profile_idx on private.membership_invitations(profile_id);

-- Every way an invitation can end passes through here, so none can leave its
-- page public. Removing it also disconnects its credits. A first sign-in keeps
-- them, because the account takes over the page.
create function private.sync_invited_author_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.claimed_user_id is not null or new.removed_at is not null then new.page_public := false; end if;
  if old.page_public and not new.page_public and new.claimed_user_id is null then
    delete from private.profile_credit_links where page_profile_id=old.profile_id;
  elsif new.page_public and old.page_public and new.display_name is distinct from old.display_name
    and new.display_name is not null then
    update public.profiles set display_name=new.display_name,edit_version=edit_version+1
      where id=new.profile_id;
  end if;
  return new;
end;
$$;
create trigger membership_invitations_sync_page before update on private.membership_invitations
  for each row execute function private.sync_invited_author_page();

-- The one rule for whether a profile has a public page.
create function private.is_public_author_page(p_profile_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists(select 1 from public.profiles p
    where p.id=p_profile_id and p.active and not p.public_page_hidden
      and case when p.auth_user_id is null
        then exists(select 1 from private.membership_invitations i where i.profile_id=p.id and i.page_public)
        else exists(select 1 from public.memberships m where m.user_id=p.auth_user_id and m.active) end);
end;
$$;
revoke all on function private.is_public_author_page(uuid), private.sync_invited_author_page()
  from public, anon, authenticated, service_role;
grant execute on function private.is_public_author_page(uuid) to anon, authenticated;

alter policy profiles_public_read on public.profiles using (private.is_public_author_page(id));
alter policy profiles_authenticated_read on public.profiles using (private.is_public_author_page(id)
  or (active and (select exists(select 1 from public.current_profile())))
  or (select private.is_active_administrator()));

-- Use that rule everywhere, patching each function in place as before. The old
-- rule is then dropped. The migration stops if any function still uses it.
do $patch$
declare f record; def text; patched text; changed integer := 0;
begin
  for f in select p.oid,p.proname from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.prosrc ~ 'has_public_author_page'
  loop
    def := pg_catalog.pg_get_functiondef(f.oid);
    patched := pg_catalog.regexp_replace(def,
      'private\.has_public_author_page\((\w+)\.auth_user_id,\1\.active,\1\.public_page_hidden\)',
      'private.is_public_author_page(\1.id)','g');
    if patched ~ 'has_public_author_page' then
      raise exception 'The public page rule was not replaced everywhere in %.', f.proname;
    end if;
    execute patched;
    changed := changed+1;
  end loop;
  if changed<>7 then raise exception 'Expected to update 7 functions, but updated %.', changed; end if;
end $patch$;
drop function private.has_public_author_page(uuid,boolean,boolean);

-- Author pages check this for every article, so compare the address first. The
-- rule then runs only for that author's articles.
do $patch$
declare def text := pg_catalog.pg_get_functiondef('public.list_public_articles'::regproc);
  old_text constant text := '(private.is_public_author_page(p.id) and p.slug=p_primary)';
begin
  if (pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,old_text,'')))<>pg_catalog.length(old_text) then
    raise exception 'The author page patch did not match exactly once.';
  end if;
  execute pg_catalog.replace(def,old_text,'(p.slug=p_primary and private.is_public_author_page(p.id))');
end $patch$;

-- Search engines list a page only after its person has signed in.
create function public.is_author_page_listed(p_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p where p.slug=p_slug
    and p.auth_user_id is not null and private.is_public_author_page(p.id));
$$;
create function private.listed_author_slug(p_profile_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  return (select p.slug from public.profiles p
    where p.slug=private.author_page_slug(p_profile_id) and p.auth_user_id is not null);
end;
$$;
revoke all on function public.is_author_page_listed(text), private.listed_author_slug(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_author_page_listed(text) to anon, authenticated;
do $patch$
declare def text := pg_catalog.pg_get_functiondef('public.list_public_sitemap_articles'::regproc);
  old_text constant text := 'select private.author_page_slug(ac.profile_id) slug';
begin
  if (pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,old_text,'')))<>pg_catalog.length(old_text) then
    raise exception 'The sitemap patch did not match exactly once.';
  end if;
  execute pg_catalog.replace(def,old_text,'select private.listed_author_slug(ac.profile_id) slug');
end $patch$;

-- Contributor search with invited people who have a page. It is separate
-- because the deployed app refuses unknown fields from search_contributors.
create function public.search_credit_people(p_query text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare items jsonb;
begin
  if private.lock_draft_actor() is null then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  if p_query is null or pg_catalog.char_length(p_query) not between 1 and 120 then
    return '{"ok":false,"code":"invalid_input"}'::jsonb; end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',x.id,'displayName',x.display_name,
      'slug',x.slug,'pending',x.auth_user_id is null) order by x.display_name,x.id),'[]'::jsonb) into items
    from (
      select p.id,p.display_name,p.slug,p.auth_user_id from public.profiles p
      where p.active and pg_catalog.strpos(pg_catalog.lower(p.display_name),pg_catalog.lower(p_query))>0
        and (p.auth_user_id is not null or exists(
          select 1 from private.membership_invitations i where i.profile_id=p.id and i.page_public))
      order by p.display_name,p.id limit 10
    ) x;
  return pg_catalog.jsonb_build_object('ok',true,'items',items);
end;
$$;
revoke all on function public.search_credit_people(text) from public, anon, authenticated, service_role;
grant execute on function public.search_credit_people(text) to authenticated;
