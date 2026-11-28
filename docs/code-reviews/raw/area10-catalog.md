# Area 10 catalog snapshot (local database, read-only)

## Tables: RLS enabled / forced, and policies
private.article_deletion_receipts|f|f
private.article_id_registry|f|f
private.article_revision_media_refs|t|f
private.draft_write_limits|t|f
private.draft_write_receipts|t|f
private.homepage_write_receipts|f|f
private.media_cleanup_ledger|f|f
private.media_cleanup_probe|f|f
private.media_cleanup_runtime|f|f
private.media_key_registry|f|f
private.media_write_receipts|t|f
private.membership_invitations|f|f
private.membership_write_receipts|f|f
private.profile_photos|t|f
private.profile_write_receipts|f|f
private.retired_article_ids|f|f
private.retired_article_slugs|f|f
private.site_information_receipts|f|f
private.taxonomy_write_receipts|f|f
private.upload_processing_limits|t|f
public.article_body_images|t|f
public.article_categories|t|f
public.article_contributors|t|f
public.article_main_images|t|f
public.article_revisions|t|f
public.article_tags|t|f
public.articles|t|f
public.audit_events|t|f
public.categories|t|f
public.homepage_curation|t|f
public.homepage_selections|t|f
public.media_assets|t|f
public.memberships|t|f
public.profiles|t|f
public.sections|t|f
public.site_information|t|f
public.tags|t|f

## Policies
public.article_body_images|article_body_images_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.article_categories|article_categories_article_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.article_contributors|article_contributors_article_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.article_main_images|article_main_images_owner_or_admin_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.article_revisions|article_revisions_article_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.article_tags|article_tags_article_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.articles|articles_owner_or_admin_read|SELECT|{authenticated}|private.can_read_article(id)
public.audit_events|audit_events_administrator_read|SELECT|{authenticated}|( SELECT private.is_active_administrator() AS is_active_administrator)
public.categories|categories_anon_read|SELECT|{anon}|(active AND (EXISTS ( SELECT 1
   FROM sections s
  WHERE ((s.id = categories.section_id) AND s.active))))
public.categories|categories_authenticated_read|SELECT|{authenticated}|((active AND (EXISTS ( SELECT 1
   FROM sections s
  WHERE ((s.id = categories.section_id) AND s.active)))) OR ( SELECT private.is_active_ad
public.media_assets|media_assets_article_read|SELECT|{authenticated}|private.can_read_article(article_id)
public.memberships|memberships_self_or_admin_read|SELECT|{authenticated}|((user_id = auth.uid()) OR private.is_active_administrator())
public.profiles|profiles_authenticated_read|SELECT|{authenticated}|(active OR (auth_user_id = auth.uid()) OR private.is_active_administrator())
public.profiles|profiles_public_read|SELECT|{anon}|(active AND (auth_user_id IS NOT NULL))
public.sections|sections_anon_read|SELECT|{anon}|active
public.sections|sections_authenticated_read|SELECT|{authenticated}|(active OR ( SELECT private.is_active_administrator() AS is_active_administrator))
public.tags|tags_catalog_read|SELECT|{anon,authenticated}|true
storage.objects|article_media_finalized_read|SELECT|{authenticated}|((bucket_id = 'article-media'::text) AND storage.allow_any_operation(ARRAY['object.get_authenticated'::text, 'object.get_authenticated_info'
storage.objects|article_media_published_read|SELECT|{anon,authenticated}|((bucket_id = 'article-media'::text) AND storage.allow_only_operation('object.get_authenticated'::text) AND ((metadata ->> 'cacheControl'::t

## Table grants to anon/authenticated (non-owner)
public.article_body_images|authenticated|SELECT
public.article_categories|authenticated|SELECT
public.article_contributors|authenticated|SELECT
public.article_main_images|authenticated|SELECT
public.article_tags|authenticated|SELECT
public.articles|authenticated|SELECT
public.audit_events|authenticated|SELECT
public.categories|anon|SELECT
public.categories|authenticated|SELECT
public.media_assets|authenticated|SELECT
public.memberships|authenticated|SELECT
public.sections|anon|SELECT
public.sections|authenticated|SELECT
public.tags|anon|SELECT
public.tags|authenticated|SELECT

## Column-level grants (authenticated) on public tables
articles|archived_at,content,created_at,edit_version,excerpt,id,meta_description,owner_profile_id,publication_date,published_at,published_by_profile_id,review_note,review_requested_at,section_id,seo_keyphrase,slug,status,title,updated_at
profiles|active,biography,created_at,display_name,id,photo_updated_at,slug,updated_at

## Functions: schema.name(args) | security definer | search_path config | executable by anon / authenticated / service_role
admin_remove_profile_photo(uuid)|t|""|f|t|t
admit_article_image_upload(uuid,uuid)|t|""|f|t|t
approve_membership(uuid,uuid,app_role,text,integer)|t|""|f|t|t
archive_article(uuid,integer,uuid)|t|""|f|t|t
arm_media_cleanup_probe(uuid)|t|""|f|f|t
begin_article_image_upload(uuid,uuid)|t|""|f|f|t
change_invitation_role(uuid,integer,uuid,app_role)|t|""|f|t|t
change_membership_role(uuid,integer,uuid,app_role)|t|""|f|t|t
claim_expired_unused_uploads(interval,integer)|t|""|f|f|t
claim_invitation()|t|""|f|t|t
claim_media_cleanup(integer)|t|""|f|f|t
claim_retired_article_prefixes(integer)|t|""|f|f|t
complete_article_image_removal(uuid,uuid)|t|""|f|f|t
complete_expired_unused_upload(uuid)|t|""|f|f|t
create_article_draft(uuid,jsonb)|t|""|f|t|t
create_guest_contributor(uuid,text)|t|""|f|t|t
create_taxonomy(text,uuid,text,integer,uuid)|t|""|f|t|t
current_profile()|t|""|f|t|t
deactivate_membership(uuid,integer,uuid)|t|""|f|t|t
delete_archived_article(uuid,integer,uuid,boolean)|t|""|f|t|t
delete_taxonomy(text,uuid,uuid)|t|""|f|t|t
delete_unused_tag(uuid,uuid)|t|""|f|t|t
ensure_tag(text)|t|""|f|t|t
finalize_article_image_upload(uuid,uuid,text,integer,integer,integer)|t|""|f|f|t
finish_media_cleanup_run(uuid,boolean)|t|""|f|f|t
finish_media_cleanup(text,uuid,boolean)|t|""|f|f|t
finish_retired_article_scan_v2(uuid,uuid,integer,boolean,boolean)|t|""|f|f|t
finish_retired_article_scan(uuid,uuid,integer,boolean)|t|""|f|f|t
get_admin_homepage_curation()|t|""|f|t|t
get_media_cleanup_backlog()|t|""|f|f|t
get_media_cleanup_probe(uuid)|t|""|f|f|t
get_media_cleanup_status()|t|""|f|t|t
get_own_public_profile()|t|""|f|t|t
get_public_article_media(uuid,uuid)|t|""|t|t|t
get_public_article(text)|t|""|t|t|t
get_public_homepage()|t|""|t|t|t
get_public_profile_photo(text)|t|""|t|t|t
get_public_read_this()|t|""|t|t|t
get_public_site_navigation()|t|""|t|t|t
get_site_information()|t|""|f|t|t
invite_staff(uuid,jsonb)|t|""|f|t|t
list_admin_taxonomy(text,integer,uuid)|t|""|f|t|t
list_article_audit_events(integer,text,timestamp with time zone,uuid,text)|t|""|f|t|t
list_membership_audit_events(integer,timestamp with time zone,uuid,uuid)|t|""|f|t|t
list_public_articles(text,text,text,integer,jsonb)|t|""|t|t|t
list_public_sitemap_articles(timestamp with time zone,uuid,integer)|t|""|t|t|t
list_review_articles()|t|""|f|t|t
list_staff(integer,text,text,text,text,text)|t|""|f|t|t
list_unused_article_uploads(uuid,uuid,integer)|t|""|f|t|t
mark_article_image_for_removal(uuid)|t|""|f|t|t
merge_tags(uuid,uuid,uuid)|t|""|f|t|t
private.allocate_article_slug(text,uuid)|f|""|f|f|f
private.allocate_profile_slug(text,uuid)|f|""|f|f|f
private.allocate_profile_slug(text)|f|""|f|f|f
private.article_authority(uuid,uuid,text)|t|""|f|f|f
private.article_search_lexemes(text,text,text,jsonb)|f|""|f|f|f
private.article_slug_base(text)|f|""|f|f|f
private.body_image_ids(jsonb)|f|""|f|f|f
private.can_read_article(uuid)|t|""|f|t|f
private.can_read_published_media(text)|t|""|t|t|f
private.can_use_asset(uuid,uuid)|t|""|f|f|f
private.canonical_draft_json(jsonb)|f|""|f|f|f
private.canonical_search_text(jsonb)|f|""|f|f|f
private.capture_draft_snapshot(uuid)|f|""|f|f|f
private.capture_revision_main_image_ref()|t|""|f|f|f
private.check_body_image_assets(uuid,jsonb)|t|""|f|f|f
private.check_draft_input_with_slug(jsonb)|f|""|f|f|f
private.check_draft_input(jsonb)|f|""|f|f|f
private.check_draft_references(jsonb)|f|""|f|f|f
private.claim_public_search_budget()|f|""|f|f|f
private.claim_public_sitemap_budget()|f|""|f|f|f
private.cleanup_claim_horizon()|f|""|f|f|f
private.consume_draft_attempt(uuid)|f|""|f|f|f
private.draft_json_keys(jsonb,text[],text[])|f|""|f|f|f
private.draft_request_hash(text,uuid,integer,jsonb)|f|""|f|f|f
private.eligible_media_actor(uuid)|t|""|f|f|f
private.guard_article_delete_during_upgrade()|f|""|f|f|f
private.guard_published_profile_references()|t|""|f|f|f
private.has_eligible_identity_for(uuid)|t|""|f|f|f
private.has_eligible_identity()|t|""|f|t|f
private.homepage_card_map(uuid[])|f|""|f|f|f
private.is_active_administrator(uuid)|t|""|f|t|f
private.is_homepage_card_eligible(uuid)|f|""|f|f|f
private.is_publication_ready(uuid,jsonb)|t|""|f|f|f
private.is_valid_contact_email(text)|f|""|f|f|f
private.is_valid_draft_document(jsonb)|f|""|f|f|f
private.is_valid_draft_link(text)|f|""|f|f|f
private.is_valid_social_url(text,text)|f|""|f|f|f
private.is_valid_webp(bytea)|f|""|f|f|f
private.keep_article_id_immutable()|f|""|f|f|f
private.lock_draft_actor()|f|""|f|f|f
private.lock_media_actor(uuid)|f|""|f|f|f
private.manage_invitation(text,uuid,integer,uuid,app_role)|t|""|f|f|f
private.manage_membership(text,uuid,integer,uuid,app_role,text)|t|""|f|f|f
private.manage_tag(text,uuid,uuid,uuid,text)|t|""|f|f|f
private.media_asset_in_use(uuid)|f|""|f|f|f
private.membership_payload_hash(jsonb)|f|""|f|f|f
private.normalize_search_query(text)|f|""|f|f|f
private.profile_slug_base(text)|f|""|f|f|f
private.publication_date_allowed(date)|f|""|f|f|f
private.published_at_for(date,timestamp with time zone)|f|""|f|f|f
private.register_article_id()|t|""|f|f|f
private.register_media_key()|t|""|f|f|f
private.replace_body_image_refs(uuid,jsonb)|t|""|f|f|f
private.resolve_homepage_slots()|f|""|f|f|f
private.retire_media_key()|t|""|f|f|f
private.search_article_candidates(text[],integer,timestamp with time zone,uuid)|f|""|f|f|f
private.search_lexemes(text)|f|""|f|f|f
private.set_updated_at()|f|""|f|f|f
private.transition_article(uuid,integer,uuid,text,text)|t|""|f|f|f
private.update_existing_taxonomy(text,uuid,integer,uuid,text,integer,boolean)|t|""|f|f|f
publish_article(uuid,integer,uuid)|t|""|f|t|t
purge_article_image(uuid,uuid)|t|""|f|t|t
record_media_cleanup_health(boolean)|t|""|f|f|f
register_retired_media_key(uuid,uuid,uuid)|t|""|f|f|t
register_retired_media_keys(uuid,uuid[],uuid)|t|""|f|f|t
remove_invitation(uuid,integer,uuid)|t|""|f|t|t
remove_own_profile_photo()|t|""|f|t|t
rename_tag(uuid,uuid,text)|t|""|f|t|t
request_article_image_upload(uuid,uuid)|t|""|f|t|t
restore_article(uuid,integer,uuid)|t|""|f|t|t
return_article(uuid,integer,uuid,text)|t|""|f|t|t
save_article_draft(uuid,integer,uuid,jsonb)|t|""|f|t|t
save_homepage_selections(integer,uuid,uuid,uuid[],uuid[])|t|""|f|t|t
save_own_public_profile(integer,uuid,text,text)|t|""|f|t|t
save_published_article(uuid,integer,uuid,jsonb)|t|""|f|t|t
save_site_information(integer,uuid,text,text,text,text,text,text,text)|t|""|f|t|t
search_contributors(text)|t|""|f|t|t
search_public_articles(text,integer,jsonb)|t|""|t|t|f
set_article_main_image(uuid,integer,uuid,uuid,text,text,text)|t|""|f|t|t
set_own_profile_photo(bytea)|t|""|f|t|t
staff_summary()|t|""|f|t|t
start_media_cleanup_run()|t|""|f|f|t
submit_article(uuid,integer,uuid)|t|""|f|t|t
suggest_public_articles(text)|t|""|t|t|f
update_category_taxonomy(uuid,integer,uuid,text,integer,boolean)|t|""|f|t|t
update_section_taxonomy(uuid,integer,uuid,text,integer,boolean)|t|""|f|t|t
