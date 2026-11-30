-- Erasing an account also erases the names on its connected credits. This
-- cannot be undone. A name can be in four places: the credit, its address, the
-- saved reply of whoever typed it, and the demo import's list of names.
-- Removing the creation marker means the credit can never be connected again.
do $patch$
declare def text; old_text constant text := $a$    delete from private.profile_photos where profile_id=target_profile;
$a$;
begin
  def := pg_catalog.pg_get_functiondef('private.anonymize_erased_member'::regproc);
  if (pg_catalog.length(def)-pg_catalog.length(pg_catalog.replace(def,old_text,'')))<>pg_catalog.length(old_text) then
    raise exception 'The account erasure patch did not match exactly once.';
  end if;
  execute pg_catalog.replace(def,old_text,old_text||$a$    perform private.erase_connected_credits(target_profile);
$a$);
end $patch$;

create function private.erase_connected_credits(p_page_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare credits uuid[];
begin
  select pg_catalog.array_agg(credit_profile_id) into credits
    from private.profile_credit_links where page_profile_id=p_page_id;
  if credits is null then return; end if;
  update public.profiles set display_name='Gavel contributor',biography=null,
    slug='erased-'||id,public_page_hidden=true where id=any(credits);
  update private.profile_write_receipts r set result=r.result
      ||pg_catalog.jsonb_build_object('displayName','Gavel contributor','slug','erased-'||r.profile_id)
    where r.profile_id=any(credits) and r.operation='create_guest_author';
  delete from private.demo_import_profiles where profile_id=any(credits);
  delete from private.guest_credit_provenance where profile_id=any(credits);
  delete from private.profile_credit_links where credit_profile_id=any(credits);
end;
$$;
revoke all on function private.erase_connected_credits(uuid)
  from public, anon, authenticated, service_role;
