-- Supabase loads safeupdate for API sessions, which rejects a DELETE without a
-- WHERE clause even inside a security definer function, so removing the About
-- image always failed in the app. Only the DELETE changes; replacing the
-- function keeps its grants.
create or replace function public.remove_site_about_image()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid := auth.uid(); removed integer;
begin
  if actor is null or not private.has_eligible_identity() then
    return '{"ok":false,"code":"forbidden"}'::jsonb;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(72300320261107::bigint);
  perform id from auth.users where id=actor for share;
  perform user_id from public.memberships where user_id=actor for share;
  if not private.is_active_administrator() or not exists(select 1 from public.profiles p
    where p.auth_user_id=actor and p.active) then
    return '{"ok":false,"code":"forbidden"}'::jsonb;
  end if;
  delete from private.site_about_image where singleton;
  get diagnostics removed = row_count;
  if removed > 0 then
    insert into public.audit_events(actor_user_id,action,resource_type,resource_id,correlation_id)
      values(actor,'site_information.image_changed','site_information',
        '00000000-0000-0000-0000-000000000002'::uuid,pg_catalog.gen_random_uuid());
  end if;
  return '{"ok":true}'::jsonb;
end;
$$;
