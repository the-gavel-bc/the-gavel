-- A newspaper's corrections are an accountability record: when a published
-- correction is edited or cleared, the earlier wording was overwritten and
-- the audit event carried no text. This keeps every change (previous and new
-- text, who, which request) in an append-only table. Only database
-- administrators can read it for now; a screen can be added later.
--
-- Neither article_id nor actor_user_id has a foreign key on purpose: the
-- record must survive deleting the article and the account-erasure procedure,
-- and an unresolvable UUID identifies no one. request_id is unique per actor,
-- matching how draft write receipts scope request ids.
create table private.article_correction_history (
  id bigint generated always as identity primary key,
  article_id uuid not null,
  previous_text text,
  new_text text,
  actor_user_id uuid not null,
  request_id uuid not null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (previous_text is distinct from new_text),
  unique (actor_user_id, request_id)
);
create index article_correction_history_article_idx
  on private.article_correction_history(article_id, id);
alter table private.article_correction_history enable row level security;
revoke all on table private.article_correction_history from public, anon, authenticated, service_role;

-- p_expected_correction is what the caller saw (null for none); a different
-- stored value is a conflict, so two people cannot overwrite each other. A
-- blank new correction clears it. Setting the same text again changes nothing.
create or replace function public.set_article_correction(p_article_id uuid, p_expected_correction text,
  p_request_id uuid, p_correction text)
returns jsonb language plpgsql volatile security definer set search_path = '' set "TimeZone" to 'UTC' as $$
declare
  actor uuid := auth.uid(); actor_profile uuid; new_text text; fingerprint bytea;
  receipt private.draft_write_receipts%rowtype; current_article public.articles%rowtype;
  changed boolean; stamp timestamptz;
begin
  actor_profile := private.lock_draft_actor();
  if actor_profile is null then return '{"ok":false,"code":"forbidden"}'::jsonb; end if;
  new_text := nullif(pg_catalog.btrim(p_correction, E' \t\r\n'), '');
  if p_article_id is null or p_request_id is null
    or (p_expected_correction is not null and pg_catalog.char_length(p_expected_correction) > 2000)
    or (p_correction is not null and pg_catalog.char_length(p_correction) > 4000)
    or (new_text is not null and (pg_catalog.char_length(new_text) > 2000 or new_text ~ '[<>]'
      or pg_catalog.replace(pg_catalog.replace(new_text, E'\n', ''), E'\t', '') ~ '[[:cntrl:]]'
      or private.has_unsupported_display_character(new_text))) then
    return '{"ok":false,"code":"invalid_input"}'::jsonb;
  end if;
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    'set_correction', p_article_id, p_expected_correction, new_text)::text, 'UTF8'));
  select * into receipt from private.draft_write_receipts
    where actor_user_id = actor and request_id = p_request_id;
  if receipt.request_id is not null then
    if receipt.operation = 'set_correction' and receipt.payload_hash = fingerprint
      and exists (select 1 from public.articles a where a.id = p_article_id
        and private.article_authority(a.id, actor, 'replay')) then
      return pg_catalog.jsonb_build_object('ok', true, 'articleId', receipt.article_id,
        'correctedAt', (select a.correction_updated_at from public.articles a where a.id = p_article_id),
        'changed', receipt.changed, 'replayed', true);
    end if;
    return '{"ok":false,"code":"request_conflict"}'::jsonb;
  end if;
  if not private.consume_draft_attempt(actor) then return '{"ok":false,"code":"rate_limited"}'::jsonb; end if;
  select * into current_article from public.articles a where a.id = p_article_id
    and private.article_authority(a.id, actor, 'correct') for update;
  if not found then return '{"ok":false,"code":"not_found"}'::jsonb; end if;
  if current_article.correction is distinct from p_expected_correction then
    return '{"ok":false,"code":"conflict"}'::jsonb;
  end if;
  changed := current_article.correction is distinct from new_text;
  stamp := current_article.correction_updated_at;
  if changed then
    stamp := case when new_text is null then null else pg_catalog.clock_timestamp() end;
    update public.articles set correction = new_text, correction_updated_at = stamp
      where id = p_article_id;
    insert into public.audit_events(actor_user_id, action, resource_type, resource_id, correlation_id)
      values(actor, 'article.corrected', 'article', p_article_id, p_request_id);
    -- Keep the wording this change replaced; the audit event has no text.
    insert into private.article_correction_history(article_id, previous_text, new_text, actor_user_id, request_id)
      values(p_article_id, current_article.correction, new_text, actor, p_request_id);
  end if;
  insert into private.draft_write_receipts(actor_user_id, request_id, operation, article_id,
    expected_version, payload_hash, result_version, result_updated_at, changed)
    values(actor, p_request_id, 'set_correction', p_article_id, current_article.edit_version, fingerprint,
      current_article.edit_version, pg_catalog.clock_timestamp(), changed);
  return pg_catalog.jsonb_build_object('ok', true, 'articleId', p_article_id,
    'correctedAt', stamp, 'changed', changed, 'replayed', false);
exception when serialization_failure or deadlock_detected or lock_not_available then
  return '{"ok":false,"code":"retryable"}'::jsonb;
when others then
  raise log 'set correction failed state=% request=%', sqlstate, p_request_id;
  return '{"ok":false,"code":"unavailable"}'::jsonb;
end;
$$;
revoke all on function public.set_article_correction(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.set_article_correction(uuid, text, uuid, text) to authenticated;
