-- Keep every action other migrations allowed; add connecting and disconnecting
-- a credit. Their events hold IDs, never names or emails.
do $$ declare previous_expression text; begin
  select pg_catalog.pg_get_expr(conbin,conrelid) into strict previous_expression
    from pg_catalog.pg_constraint where conrelid='public.audit_events'::regclass
      and conname='audit_events_action_resource_check';
  alter table public.audit_events drop constraint audit_events_action_resource_check;
  execute pg_catalog.format('alter table public.audit_events add constraint audit_events_action_resource_check check ((%s) or (resource_type = %L and action = any (array[%L,%L]))) not valid',
    previous_expression,'profile','profile.credit_connected','profile.credit_disconnected');
  alter table public.audit_events validate constraint audit_events_action_resource_check;
end $$;
alter table private.profile_write_receipts drop constraint profile_write_receipts_operation_check;
alter table private.profile_write_receipts add constraint profile_write_receipts_operation_check
  check (operation in ('create','save','deactivate','save_own','create_guest_author','moderate',
    'connect_credit','disconnect_credit'));

-- A typed or imported name that is credited somewhere. The creation marker
-- leaves out former members and erased people, who also have no account.
create function private.is_connectable_credit(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p
    join private.guest_credit_provenance g on g.profile_id=p.id
    where p.id=p_profile_id and p.active and p.auth_user_id is null
      and exists(select 1 from public.article_contributors c where c.profile_id=p.id)
      and not exists(select 1 from public.articles a where a.owner_profile_id=p.id or a.published_by_profile_id=p.id)
      and not exists(select 1 from private.profile_credit_links l where l.page_profile_id=p.id));
$$;

-- Changes whenever the credit's name, articles or roles do, drafts included.
create function private.credit_review_version(p_profile_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(p.display_name,
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.article_id,c.contribution_role)
      order by c.article_id,c.contribution_role::text collate "C")
      from public.article_contributors c where c.profile_id=p.id))::text,'UTF8')),'hex')
  from public.profiles p where p.id=p_profile_id;
$$;
create function private.plain_name(p_name text)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(p_name,'\s+',' ','g')));
$$;
revoke all on function private.is_connectable_credit(uuid), private.credit_review_version(uuid),
  private.plain_name(text) from public, anon, authenticated, service_role;

-- At most 20 credits by name. "suggested" has the member's exact name, "search"
-- contains the query, and "connected" is already on the member's page.
create function public.list_author_credits(p_user_id uuid, p_view text, p_query text default null,
  p_after_name text default null, p_after_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare page public.profiles%rowtype; items jsonb;
begin
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  if p_user_id is null or p_view is null or p_view not in ('suggested','search','connected')
    or (p_view='search')<>(p_query is not null)
    or (p_query is not null and (pg_catalog.btrim(p_query)='' or pg_catalog.char_length(p_query)>120))
    or (p_after_name is null)<>(p_after_id is null)
    or pg_catalog.char_length(p_after_name)>120 then
    return '{"ok":false,"code":"invalid_input"}'::jsonb;
  end if;
  select p.* into page from public.profiles p join public.memberships m on m.user_id=p.auth_user_id
    where p.auth_user_id=p_user_id;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',x.id,'displayName',x.display_name,
      'articleCount',(select pg_catalog.count(distinct c.article_id) from public.article_contributors c
        where c.profile_id=x.id)) order by x.display_name collate "C",x.id) into items
    from (
      select p.id,p.display_name from public.profiles p
      left join private.profile_credit_links l on l.credit_profile_id=p.id
      where case p_view
          when 'connected' then l.page_profile_id=page.id
          when 'suggested' then l.page_profile_id is null and p.auth_user_id is null
            and private.plain_name(p.display_name)=private.plain_name(page.display_name)
            and private.is_connectable_credit(p.id)
          else l.page_profile_id is null and p.auth_user_id is null
            and pg_catalog.strpos(private.plain_name(p.display_name),private.plain_name(p_query))>0
            and private.is_connectable_credit(p.id) end
        and (p_after_id is null or p.display_name collate "C">p_after_name collate "C"
          or (p.display_name=p_after_name and p.id>p_after_id))
      order by p.display_name collate "C",p.id limit 21
    ) x;
  items := coalesce(items,'[]'::jsonb);
  return pg_catalog.jsonb_build_object('ok',true,'hasMore',pg_catalog.jsonb_array_length(items)>20,
    'items',case when pg_catalog.jsonb_array_length(items)>20 then items-20 else items end);
end;
$$;

-- Every article a credit covers, 20 at a time. All pages must report the same
-- version. That version is what connecting the credit requires.
create function public.list_credit_articles(p_credit_id uuid, p_after_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare items jsonb; credit_name text;
begin
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  if p_credit_id is null then return '{"ok":false,"code":"invalid_input"}'::jsonb; end if;
  select p.display_name into credit_name from public.profiles p where p.id=p_credit_id
    and (private.is_connectable_credit(p.id)
      or exists(select 1 from private.profile_credit_links l where l.credit_profile_id=p.id));
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',x.id,'title',x.title,'status',x.status,
      'roles',x.roles) order by x.id) into items
    from (
      select a.id,a.title,a.status,pg_catalog.jsonb_agg(c.contribution_role
          order by c.contribution_role::text collate "C") roles
      from public.article_contributors c join public.articles a on a.id=c.article_id
      where c.profile_id=p_credit_id and (p_after_id is null or a.id>p_after_id)
      group by a.id,a.title,a.status order by a.id limit 21
    ) x;
  items := coalesce(items,'[]'::jsonb);
  return pg_catalog.jsonb_build_object('ok',true,'displayName',credit_name,
    'version',private.credit_review_version(p_credit_id),
    'total',(select pg_catalog.count(distinct c.article_id) from public.article_contributors c
      where c.profile_id=p_credit_id),
    'hasMore',pg_catalog.jsonb_array_length(items)>20,
    'items',case when pg_catalog.jsonb_array_length(items)>20 then items-20 else items end);
end;
$$;

-- Both changes share this. Saving a credit on an article takes the second lock,
-- so the article list cannot change between the version check and the commit.
create function private.change_author_credit(p_operation text, p_user_id uuid, p_credit_id uuid,
  p_expected_version text, p_request_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid := auth.uid(); fingerprint text; receipt private.profile_write_receipts%rowtype;
  page public.profiles%rowtype; linked_page uuid; changed boolean := false; result jsonb;
begin
  if p_user_id is null or p_credit_id is null or p_request_id is null
    or (p_operation='connect_credit')<>(p_expected_version is not null)
    or (p_expected_version is not null and p_expected_version !~ '^[a-f0-9]{64}$') then
    return '{"ok":false,"code":"invalid_input"}'::jsonb;
  end if;
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  perform pg_catalog.pg_advisory_xact_lock(72300320261107::bigint);
  perform pg_catalog.pg_advisory_xact_lock(72300320261106::bigint);
  -- Access may have been removed while this waited.
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;

  fingerprint := private.membership_payload_hash(pg_catalog.jsonb_build_object('operation',p_operation,
    'userId',p_user_id,'creditId',p_credit_id,'expectedVersion',p_expected_version));
  select * into receipt from private.profile_write_receipts
    where actor_user_id=actor and request_id=p_request_id for update;
  if found then
    if receipt.payload_hash<>fingerprint then return '{"ok":false,"code":"request_conflict"}'::jsonb; end if;
    return pg_catalog.jsonb_set(receipt.result,'{replayed}','true'::jsonb);
  end if;

  select p.* into page from public.profiles p where p.auth_user_id=p_user_id
    and exists(select 1 from public.memberships m where m.user_id=p_user_id
      and (m.active or p_operation='disconnect_credit'))
    and (p.active or p_operation='disconnect_credit') for no key update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  -- Not "for update": saving an article holds a key lock on each credited
  -- profile while it waits for the second lock above, so that would deadlock.
  perform 1 from public.profiles p where p.id=p_credit_id for no key update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  select l.page_profile_id into linked_page from private.profile_credit_links l
    where l.credit_profile_id=p_credit_id for update;

  if linked_page is not null and linked_page<>page.id then
    return '{"ok":false,"code":"conflict"}'::jsonb;
  elsif p_operation='connect_credit' and linked_page is null then
    if not private.is_connectable_credit(p_credit_id) then
      return '{"ok":false,"code":"not_connectable"}'::jsonb; end if;
    if private.credit_review_version(p_credit_id)<>p_expected_version then
      return '{"ok":false,"code":"conflict"}'::jsonb; end if;
    insert into private.profile_credit_links(credit_profile_id,page_profile_id,connected_by)
      values(p_credit_id,page.id,actor);
    changed := true;
  elsif p_operation='disconnect_credit' and linked_page is not null then
    delete from private.profile_credit_links where credit_profile_id=p_credit_id;
    changed := true;
  end if;
  if changed then
    insert into public.audit_events(actor_user_id,action,resource_type,resource_id,correlation_id,detail)
      values(actor,case when p_operation='connect_credit' then 'profile.credit_connected'
        else 'profile.credit_disconnected' end,'profile',page.id,p_request_id,
        pg_catalog.jsonb_build_object('creditProfileId',p_credit_id));
  end if;
  result := pg_catalog.jsonb_build_object('ok',true,'connected',p_operation='connect_credit',
    'changed',changed,'replayed',false);
  insert into private.profile_write_receipts(actor_user_id,request_id,operation,profile_id,payload_hash,result)
    values(actor,p_request_id,p_operation,page.id,fingerprint,result);
  return result;
end;
$$;
create function public.connect_author_credit(p_user_id uuid, p_credit_id uuid,
  p_expected_version text, p_request_id uuid)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select private.change_author_credit('connect_credit',p_user_id,p_credit_id,p_expected_version,p_request_id);
$$;
create function public.disconnect_author_credit(p_user_id uuid, p_credit_id uuid, p_request_id uuid)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select private.change_author_credit('disconnect_credit',p_user_id,p_credit_id,null,p_request_id);
$$;
revoke all on function private.change_author_credit(text,uuid,uuid,text,uuid),
  public.list_author_credits(uuid,text,text,text,uuid), public.list_credit_articles(uuid,uuid),
  public.connect_author_credit(uuid,uuid,text,uuid), public.disconnect_author_credit(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.list_author_credits(uuid,text,text,text,uuid),
  public.list_credit_articles(uuid,uuid), public.connect_author_credit(uuid,uuid,text,uuid),
  public.disconnect_author_credit(uuid,uuid,uuid) to authenticated;
