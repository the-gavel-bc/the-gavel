-- Connects a typed or imported credit to its author's page (ADR 0018). The
-- credit and its articles never change, so removing the link undoes it. Links
-- are made only by an administrator, one at a time, and never by name alone.
create table private.profile_credit_links (
  credit_profile_id uuid primary key references public.profiles(id) on delete cascade,
  page_profile_id uuid not null references public.profiles(id) on delete restrict,
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default pg_catalog.now(),
  check (credit_profile_id<>page_profile_id)
);
create index profile_credit_links_page_idx on private.profile_credit_links(page_profile_id);
alter table private.profile_credit_links enable row level security;
revoke all on table private.profile_credit_links from public, anon, authenticated, service_role;

-- The public page for a credited profile, or null. A connected credit uses its
-- author's page, so hiding or deactivating that page also hides the link.
-- These helpers run once per credit, so they use PL/pgSQL, which can reuse its
-- query plan between calls.
create function private.author_page_slug(p_profile_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  return (select page.slug from public.profiles credit
    left join private.profile_credit_links l on l.credit_profile_id=credit.id
    join public.profiles page on page.id=coalesce(l.page_profile_id,credit.id)
    where credit.id=p_profile_id and credit.active
      and private.has_public_author_page(page.auth_user_id,page.active,page.public_page_hidden));
end;
$$;

-- Every profile whose credits belong on a public page.
create function private.author_profile_ids(p_slug text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  with page as (
    select p.id from public.profiles p where p.slug=p_slug
      and private.has_public_author_page(p.auth_user_id,p.active,p.public_page_hidden)
  )
  select id from page
  union all
  select l.credit_profile_id from private.profile_credit_links l
    join page on page.id=l.page_profile_id
    join public.profiles credit on credit.id=l.credit_profile_id and credit.active;
$$;

-- True when an earlier credit on the article, in the same role, has the same
-- page. Readers then see that person once. Other roles still appear.
create function private.is_repeated_credit(p_article_id uuid, p_profile_id uuid, p_role public.contribution_role)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  -- Two profiles can share a page only through a link, so compare those first.
  return exists(
    select 1 from public.article_contributors mine
      join public.profiles me on me.id=mine.profile_id
      left join private.profile_credit_links my_link on my_link.credit_profile_id=mine.profile_id
      join public.article_contributors other on other.article_id=mine.article_id
        and other.contribution_role=mine.contribution_role and other.profile_id<>mine.profile_id
      left join private.profile_credit_links their_link on their_link.credit_profile_id=other.profile_id
      join public.profiles them on them.id=other.profile_id and them.active
    where mine.article_id=p_article_id and mine.profile_id=p_profile_id
      and mine.contribution_role=p_role
      and coalesce(my_link.page_profile_id,mine.profile_id)=coalesce(their_link.page_profile_id,other.profile_id)
      and (other.display_order,them.slug)<(mine.display_order,me.slug))
    and private.author_page_slug(p_profile_id) is not null;
end;
$$;
revoke all on function private.author_page_slug(uuid), private.author_profile_ids(text),
  private.is_repeated_credit(uuid,uuid,public.contribution_role)
  from public, anon, authenticated, service_role;

-- Use those rules in each public result. The functions are patched in place, as
-- in 20261116020000, so the rest of each one stays exactly as released. Every
-- replacement must match exactly once, or the migration stops.
do $patch$
declare item record; def text; matches integer;
begin
  for item in select * from (values
    ('public.get_public_article', 1,
      $a$'slug',case when private.has_public_author_page(p.auth_user_id,p.active,p.public_page_hidden) then p.slug end,
          'role',ac.contribution_role$a$,
      $a$'slug',private.author_page_slug(p.id),
          'role',ac.contribution_role$a$),
    ('public.get_public_article', 2,
      $a$where ac.article_id=article.id and p.active$a$,
      $a$where ac.article_id=article.id and p.active
        and not private.is_repeated_credit(ac.article_id,ac.profile_id,ac.contribution_role)$a$),
    ('public.list_public_articles', 3,
      $a$'slug',case when private.has_public_author_page(cp.auth_user_id,cp.active,cp.public_page_hidden) then cp.slug end)$a$,
      $a$'slug',private.author_page_slug(cp.id))$a$),
    ('public.list_public_articles', 4,
      $a$where ac.article_id=pg.id and ac.contribution_role='writer'$a$,
      $a$where ac.article_id=pg.id and ac.contribution_role='writer'
           and not private.is_repeated_credit(ac.article_id,ac.profile_id,ac.contribution_role)$a$),
    ('public.list_public_articles', 5,
      $a$select 1 from public.article_contributors ac join public.profiles cp on cp.id=ac.profile_id
          where ac.article_id=a.id and private.has_public_author_page(cp.auth_user_id,cp.active,cp.public_page_hidden) and cp.slug=p_primary)$a$,
      $a$select 1 from public.article_contributors ac
          where ac.article_id=a.id and ac.profile_id in (select private.author_profile_ids(p_primary)))$a$),
    ('private.homepage_card_map', 6,
      $a$'slug',case when private.has_public_author_page(cp.auth_user_id,cp.active,cp.public_page_hidden) then cp.slug end)$a$,
      $a$'slug',private.author_page_slug(cp.id))$a$),
    ('private.homepage_card_map', 7,
      $a$where ac.article_id=a.id and ac.contribution_role='writer'$a$,
      $a$where ac.article_id=a.id and ac.contribution_role='writer'
          and not private.is_repeated_credit(ac.article_id,ac.profile_id,ac.contribution_role)$a$),
    ('public.list_public_sitemap_articles', 8,
      $a$select cp.slug from public.article_contributors ac
          join public.profiles cp on cp.id=ac.profile_id and private.has_public_author_page(cp.auth_user_id,cp.active,cp.public_page_hidden)
          where ac.article_id=pg.id$a$,
      $a$select pages.slug from public.article_contributors ac
          cross join lateral (select private.author_page_slug(ac.profile_id) slug offset 0) pages
          where ac.article_id=pg.id and pages.slug is not null$a$)
  ) patches(fn, step, old_text, new_text) order by step
  loop
    def := pg_catalog.pg_get_functiondef(item.fn::regproc);
    matches := (pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,item.old_text,'')))
      /pg_catalog.length(item.old_text);
    if matches<>1 then
      raise exception 'Credit link patch % for % matched % times.', item.step, item.fn, matches;
    end if;
    execute pg_catalog.replace(def,item.old_text,item.new_text);
  end loop;
end $patch$;

-- The helper calls raise PostgreSQL's cost estimate enough to compile these
-- short queries first (JIT), which took longer than running them. It depends on
-- table statistics, which small tables can lack, so turn it off only here.
alter function public.get_public_article(text) set jit = off;
alter function public.list_public_articles(text,text,text,integer,jsonb) set jit = off;
alter function public.list_public_sitemap_articles(timestamptz,uuid,integer) set jit = off;
alter function private.homepage_card_map(uuid[]) set jit = off;
