-- Keep every action other migrations allowed; add creating and removing a page.
do $$ declare previous_expression text; begin
  select pg_catalog.pg_get_expr(conbin,conrelid) into strict previous_expression
    from pg_catalog.pg_constraint where conrelid='public.audit_events'::regclass
      and conname='audit_events_action_resource_check';
  alter table public.audit_events drop constraint audit_events_action_resource_check;
  execute pg_catalog.format('alter table public.audit_events add constraint audit_events_action_resource_check check ((%s) or (resource_type = %L and action = any (array[%L,%L]))) not valid',
    previous_expression,'profile','profile.page_created','profile.page_removed');
  alter table public.audit_events validate constraint audit_events_action_resource_check;
end $$;
alter table private.profile_write_receipts drop constraint profile_write_receipts_operation_check;
alter table private.profile_write_receipts add constraint profile_write_receipts_operation_check
  check (operation in ('create','save','deactivate','save_own','create_guest_author','moderate',
    'connect_credit','disconnect_credit','create_page','remove_page'));

-- An earlier page for the same email that nobody has taken over.
create function private.former_author_page(p_invitation_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select i.profile_id from private.membership_invitations mine
    join private.membership_invitations i on i.email=mine.email
    join public.profiles p on p.id=i.profile_id
    where mine.id=p_invitation_id and p.auth_user_id is null and p.active
      and not exists(select 1 from private.membership_invitations other
        where other.profile_id=p.id and other.page_public)
      and not exists(select 1 from private.profile_credit_links l where l.credit_profile_id=p.id)
    order by i.id=mine.id desc,i.created_at desc,i.id limit 1;
$$;

-- The page for a person in the staff list: a member's user ID or an
-- invitation's ID. Only an active member's page can gain credits.
create function private.author_page_for(p_person_id uuid, p_gaining boolean)
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p join public.memberships m on m.user_id=p.auth_user_id
    where p.auth_user_id=p_person_id and (not p_gaining or (p.active and m.active))
  union all
  select i.profile_id from private.membership_invitations i where i.id=p_person_id and i.page_public;
$$;

create function public.get_invited_author_page(p_invitation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare inv private.membership_invitations%rowtype;
begin
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  select * into inv from private.membership_invitations i
    where i.id=p_invitation_id and i.claimed_user_id is null and i.removed_at is null;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  return pg_catalog.jsonb_build_object('ok',true,'version',inv.edit_version,'displayName',inv.display_name,
    'slug',(select p.slug from public.profiles p where p.id=inv.profile_id and inv.page_public),
    'hasFormerPage',private.former_author_page(inv.id) is not null);
end;
$$;

create function private.change_invited_author_page(p_operation text, p_invitation_id uuid,
  p_expected_version integer, p_request_id uuid, p_reuse boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid := auth.uid(); fingerprint text; receipt private.profile_write_receipts%rowtype;
  inv private.membership_invitations%rowtype; page_id uuid; page_slug text; changed boolean := false; result jsonb;
begin
  if p_invitation_id is null or p_request_id is null or p_expected_version is null or p_expected_version<1
    or p_reuse is null then return '{"ok":false,"code":"invalid_input"}'::jsonb; end if;
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  perform pg_catalog.pg_advisory_xact_lock(72300320261107::bigint);
  perform pg_catalog.pg_advisory_xact_lock(72300320261106::bigint);
  if not private.is_active_administrator() then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;

  fingerprint := private.membership_payload_hash(pg_catalog.jsonb_build_object('operation',p_operation,
    'invitationId',p_invitation_id,'expectedVersion',p_expected_version,'reuse',p_reuse));
  select * into receipt from private.profile_write_receipts
    where actor_user_id=actor and request_id=p_request_id for update;
  if found then
    if receipt.payload_hash<>fingerprint then return '{"ok":false,"code":"request_conflict"}'::jsonb; end if;
    return pg_catalog.jsonb_set(receipt.result,'{replayed}','true'::jsonb);
  end if;

  select * into inv from private.membership_invitations where id=p_invitation_id for update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  if inv.claimed_user_id is not null or inv.removed_at is not null
    or inv.edit_version<>p_expected_version or inv.edit_version=2147483647 then
    return '{"ok":false,"code":"conflict"}'::jsonb;
  end if;
  page_id := inv.profile_id;
  if p_operation='create_page' and not inv.page_public then
    if p_reuse then
      page_id := private.former_author_page(inv.id);
      if page_id is null then return '{"ok":false,"code":"conflict"}'::jsonb; end if;
    else
      if inv.display_name is null or private.has_unsupported_display_character(inv.display_name) then
        return '{"ok":false,"code":"name_required"}'::jsonb; end if;
      page_slug := private.allocate_profile_slug(inv.display_name,null::uuid);
      if page_slug is null then return '{"ok":false,"code":"unavailable"}'::jsonb; end if;
      insert into public.profiles(display_name,slug) values(inv.display_name,page_slug) returning id into page_id;
    end if;
    update private.membership_invitations set profile_id=page_id,page_public=true,
      edit_version=edit_version+1 where id=inv.id returning * into inv;
    changed := true;
  elsif p_operation='remove_page' and inv.page_public then
    update private.membership_invitations set page_public=false,
      edit_version=edit_version+1 where id=inv.id returning * into inv;
    changed := true;
  end if;
  -- Removing a page that never existed has no profile to record a receipt for.
  if page_id is null then
    return pg_catalog.jsonb_build_object('ok',true,'version',inv.edit_version,'changed',false,
      'replayed',false,'slug',null);
  end if;
  if changed then
    insert into public.audit_events(actor_user_id,action,resource_type,resource_id,correlation_id,detail)
      values(actor,case when p_operation='create_page' then 'profile.page_created' else 'profile.page_removed' end,
        'profile',page_id,p_request_id,pg_catalog.jsonb_build_object('invitationId',inv.id)
        ||case when p_operation='create_page'
          then pg_catalog.jsonb_build_object('personInformed',true,'reused',p_reuse) else '{}'::jsonb end);
  end if;
  result := pg_catalog.jsonb_build_object('ok',true,'version',inv.edit_version,'changed',changed,'replayed',false,
    'slug',(select p.slug from public.profiles p where p.id=inv.profile_id and inv.page_public));
  insert into private.profile_write_receipts(actor_user_id,request_id,operation,profile_id,payload_hash,result)
    values(actor,p_request_id,p_operation,page_id,fingerprint,result);
  return result;
end;
$$;
-- p_person_informed records that the administrator told the person first.
create function public.create_invited_author_page(p_invitation_id uuid, p_expected_version integer,
  p_request_id uuid, p_person_informed boolean, p_reuse boolean default false)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select case when p_person_informed is true
    then private.change_invited_author_page('create_page',p_invitation_id,p_expected_version,p_request_id,p_reuse)
    else '{"ok":false,"code":"invalid_input"}'::jsonb end;
$$;
create function public.remove_invited_author_page(p_invitation_id uuid, p_expected_version integer, p_request_id uuid)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select private.change_invited_author_page('remove_page',p_invitation_id,p_expected_version,p_request_id,false);
$$;
revoke all on function private.former_author_page(uuid), private.author_page_for(uuid,boolean),
  private.change_invited_author_page(text,uuid,integer,uuid,boolean),
  public.get_invited_author_page(uuid), public.create_invited_author_page(uuid,integer,uuid,boolean,boolean),
  public.remove_invited_author_page(uuid,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_invited_author_page(uuid),
  public.create_invited_author_page(uuid,integer,uuid,boolean,boolean),
  public.remove_invited_author_page(uuid,integer,uuid) to authenticated;
