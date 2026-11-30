-- Keep every action other migrations allowed; add the inbox actions. Their
-- events never hold a reader's details or message.
do $$ declare previous_expression text; begin
  select pg_catalog.pg_get_expr(conbin,conrelid) into strict previous_expression
    from pg_catalog.pg_constraint where conrelid='public.audit_events'::regclass
      and conname='audit_events_action_resource_check';
  alter table public.audit_events drop constraint audit_events_action_resource_check;
  execute pg_catalog.format('alter table public.audit_events add constraint audit_events_action_resource_check check ((%s) or (resource_type = %L and action = any (array[%L,%L,%L]))) not valid',
    previous_expression,'reader_message','reader_message.closed','reader_message.reopened','reader_message.deleted');
  alter table public.audit_events validate constraint audit_events_action_resource_check;
end $$;

-- The caller's role if they may use the inbox, otherwise null.
create function private.reader_inbox_role()
returns public.app_role language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m
    join public.profiles p on p.auth_user_id=m.user_id and p.active
    where m.user_id=auth.uid() and m.active and m.role in ('editor','administrator')
      and private.has_eligible_identity();
$$;

-- The same check for changes. The locks make a change wait for a concurrent
-- removal of the caller's access, and the check then sees the result.
create function private.lock_reader_inbox_role()
returns public.app_role language plpgsql volatile security definer set search_path = '' as $$
begin
  perform id from auth.users where id=auth.uid() for share;
  perform user_id from public.memberships where user_id=auth.uid() for share;
  perform id from public.profiles where auth_user_id=auth.uid() for share;
  return private.reader_inbox_role();
end;
$$;
revoke all on function private.reader_inbox_role(), private.lock_reader_inbox_role()
  from public, anon, authenticated, service_role;

-- Newest first, without the sender's email or the message itself.
create function public.list_reader_messages(p_closed boolean, p_limit integer default 21,
  p_before_at timestamptz default null, p_before_id uuid default null)
returns table(id uuid, kind text, sender_name text, subject text,
  created_at timestamptz, closed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.reader_inbox_role() is null then
    raise exception 'Editor access required.' using errcode='42501'; end if;
  if p_closed is null or p_limit is null or p_limit not between 1 and 51
    or (p_before_at is null)<>(p_before_id is null)
    or (p_before_at is not null and not pg_catalog.isfinite(p_before_at)) then
    raise exception 'Invalid reader message request.' using errcode='22023'; end if;
  return query select r.id,r.kind,r.sender_name,r.subject,r.created_at,r.closed_at
    from private.reader_messages r
    where (r.closed_at is not null)=p_closed
      and (p_before_id is null or (r.created_at,r.id)<(p_before_at,p_before_id))
    order by r.created_at desc,r.id desc limit p_limit;
end;
$$;

create function public.count_open_reader_messages()
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if private.reader_inbox_role() is null then
    raise exception 'Editor access required.' using errcode='42501'; end if;
  return (select pg_catalog.count(*)::integer from private.reader_messages r where r.closed_at is null);
end;
$$;

create function public.get_reader_message(p_id uuid)
returns table(id uuid, kind text, sender_name text, sender_email text, subject text,
  body text, edit_version integer, created_at timestamptz, closed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.reader_inbox_role() is null then
    raise exception 'Editor access required.' using errcode='42501'; end if;
  return query select r.id,r.kind,r.sender_name,r.sender_email,r.subject,r.body,
    r.edit_version,r.created_at,r.closed_at from private.reader_messages r where r.id=p_id;
end;
$$;

-- Asking for the state a message already has succeeds and changes nothing, so
-- repeating a request whose reply was lost is safe.
create function public.set_reader_message_closed(p_id uuid, p_expected_version integer, p_closed boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare message private.reader_messages%rowtype;
begin
  if private.lock_reader_inbox_role() is null then
    return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  if p_id is null or p_expected_version is null or p_expected_version<1 or p_closed is null then
    return '{"ok":false,"code":"invalid_input"}'::jsonb; end if;
  select * into message from private.reader_messages r where r.id=p_id for update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  if (message.closed_at is not null)=p_closed then
    return jsonb_build_object('ok',true,'version',message.edit_version,'closed',p_closed,'changed',false);
  end if;
  if message.edit_version<>p_expected_version or message.edit_version=2147483647 then
    return '{"ok":false,"code":"conflict"}'::jsonb; end if;
  update private.reader_messages r set edit_version=r.edit_version+1,
    closed_at=case when p_closed then pg_catalog.clock_timestamp() end
    where r.id=p_id;
  insert into public.audit_events(actor_user_id,action,resource_type,resource_id,correlation_id)
    values(auth.uid(),case when p_closed then 'reader_message.closed' else 'reader_message.reopened' end,
      'reader_message',p_id,pg_catalog.gen_random_uuid());
  return jsonb_build_object('ok',true,'version',message.edit_version+1,'closed',p_closed,'changed',true);
end;
$$;

-- Permanent. A repeat after a lost reply gets not_found.
create function public.delete_reader_message(p_id uuid, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare message private.reader_messages%rowtype;
begin
  if private.lock_reader_inbox_role() is distinct from 'administrator'::public.app_role then
    return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  if p_id is null or p_expected_version is null or p_expected_version<1 then
    return '{"ok":false,"code":"invalid_input"}'::jsonb; end if;
  select * into message from private.reader_messages r where r.id=p_id for update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  if message.edit_version<>p_expected_version then
    return '{"ok":false,"code":"conflict"}'::jsonb; end if;
  delete from private.reader_messages r where r.id=p_id;
  insert into public.audit_events(actor_user_id,action,resource_type,resource_id,correlation_id)
    values(auth.uid(),'reader_message.deleted','reader_message',p_id,pg_catalog.gen_random_uuid());
  return '{"ok":true}'::jsonb;
end;
$$;

revoke all on function public.list_reader_messages(boolean,integer,timestamptz,uuid),
  public.count_open_reader_messages(), public.get_reader_message(uuid),
  public.set_reader_message_closed(uuid,integer,boolean),
  public.delete_reader_message(uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.list_reader_messages(boolean,integer,timestamptz,uuid),
  public.count_open_reader_messages(), public.get_reader_message(uuid),
  public.set_reader_message_closed(uuid,integer,boolean),
  public.delete_reader_message(uuid,integer) to authenticated;
