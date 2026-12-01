-- For an account that somehow already has a profile. The app always creates a
-- profile with its membership and never invites members, so this should not
-- happen. The account keeps its own profile, gains the page's credits, and the
-- page becomes one of them.
create function private.merge_invited_author_page(p_page_id uuid, p_account_profile_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update private.profile_credit_links set page_profile_id=p_account_profile_id where page_profile_id=p_page_id;
  insert into private.profile_credit_links(credit_profile_id,page_profile_id)
    values(p_page_id,p_account_profile_id);
  insert into private.guest_credit_provenance(profile_id) values(p_page_id) on conflict do nothing;
end;
$$;

-- Erasing an account also erases any page made for the same person that they
-- never took over, with its credits. Articles may credit that page directly.
create function private.erase_invited_author_pages(p_user_id uuid, p_email text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare page_id uuid;
begin
  for page_id in
    select distinct p.id from private.membership_invitations i
      join public.profiles p on p.id=i.profile_id and p.auth_user_id is null
      where i.claimed_user_id=p_user_id or i.email=p_email
  loop
    perform private.erase_connected_credits(page_id);
    update public.profiles set display_name='Gavel contributor',biography=null,
      slug='erased-'||id,public_page_hidden=true where id=page_id;
    delete from private.guest_credit_provenance where profile_id=page_id;
  end loop;
  update private.membership_invitations set profile_id=null,page_public=false
    where (claimed_user_id=p_user_id or email=p_email) and profile_id is not null;
end;
$$;
revoke all on function private.merge_invited_author_page(uuid,uuid),
  private.erase_invited_author_pages(uuid,text) from public, anon, authenticated, service_role;

-- Patch each released function in place. Every replacement must match exactly
-- once, or the migration stops.
do $patch$
declare item record; def text; matches integer;
begin
  for item in select * from (values
    -- At first sign-in, the account takes over the page. It stays public,
    -- because the membership is created in the same transaction.
    ('public.claim_invitation', 1,
      $a$  if not found then
    foreach candidate in array$a$,
      $a$  if not found and inv.page_public then
    update public.profiles set auth_user_id=uid,edit_version=edit_version+1
      where id=inv.profile_id and auth_user_id is null;
    if not found then raise exception 'The invited author page is not available.' using errcode='P0001'; end if;
  elsif not found then
    foreach candidate in array$a$),
    ('public.claim_invitation', 2,
      $a$    raise exception 'Inactive profile.' using errcode='P0001';
  end if;$a$,
      $a$    raise exception 'Inactive profile.' using errcode='P0001';
  elsif inv.page_public then
    perform private.merge_invited_author_page(inv.profile_id,prof.id);
  end if;$a$),
    ('private.anonymize_erased_member', 3,
      $a$  -- Retire previously claimed and currently open invitations for this identity.$a$,
      $a$  perform private.erase_invited_author_pages(old.id,pg_catalog.lower(old.email));
  -- Retire previously claimed and currently open invitations for this identity.$a$),
    -- Credits can also be connected to an invited person's page.
    ('public.list_author_credits', 4,
      $a$select p.* into page from public.profiles p join public.memberships m on m.user_id=p.auth_user_id
    where p.auth_user_id=p_user_id;$a$,
      $a$select p.* into page from public.profiles p where p.id=private.author_page_for(p_user_id,false);$a$),
    ('private.change_author_credit', 5,
      $a$select p.* into page from public.profiles p where p.auth_user_id=p_user_id
    and exists(select 1 from public.memberships m where m.user_id=p_user_id
      and (m.active or p_operation='disconnect_credit'))
    and (p.active or p_operation='disconnect_credit') for no key update;$a$,
      $a$select p.* into page from public.profiles p
    where p.id=private.author_page_for(p_user_id,p_operation='connect_credit') for no key update;$a$)
  ) patches(fn, step, old_text, new_text) order by step
  loop
    def := pg_catalog.pg_get_functiondef(item.fn::regproc);
    matches := (pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,item.old_text,'')))
      /pg_catalog.length(item.old_text);
    if matches<>1 then
      raise exception 'Invited page patch % for % matched % times.', item.step, item.fn, matches;
    end if;
    execute pg_catalog.replace(def,item.old_text,item.new_text);
  end loop;
end $patch$;
