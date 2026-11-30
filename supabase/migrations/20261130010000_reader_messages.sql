-- Messages readers send from the How to Submit page (ADR 0017). They hold
-- personal contact details, so no role can touch the table directly and no IP
-- address or user agent is stored. A null closed_at means the message is open.
create table private.reader_messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  -- From the form, so sending the same form twice stores one message.
  request_id uuid not null unique,
  kind text not null check (kind in ('letter','question','correction')),
  sender_name text not null check (pg_catalog.char_length(sender_name) between 1 and 120),
  sender_email text not null check (private.is_valid_contact_email(sender_email)),
  subject text not null check (pg_catalog.char_length(subject) between 1 and 160),
  body text not null check (pg_catalog.char_length(body) between 1 and 5000),
  edit_version integer not null default 1 check (edit_version > 0),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  closed_at timestamptz
);
-- Serves both the newest-first lists and the submission caps.
create index reader_messages_created_idx on private.reader_messages(created_at desc, id desc);
alter table private.reader_messages enable row level security;
revoke all on table private.reader_messages from public, anon, authenticated, service_role;

-- The caller trims text and converts line endings to \n. Multi-line text may
-- also hold line breaks and tabs. Emoji joiners are allowed; control and
-- bidirectional formatting characters are not.
create function private.is_reader_text(p_value text, p_max integer, p_multiline boolean)
returns boolean language sql immutable set search_path = '' as $$
  select p_value is not null and pg_catalog.char_length(p_value) between 1 and p_max
    and not private.draft_is_blank(p_value)
    and not private.draft_is_blank(pg_catalog.left(p_value,1))
    and not private.draft_is_blank(pg_catalog.right(p_value,1))
    and private.is_safe_editorial_text(p_value)
    and pg_catalog.strpos(p_value,E'\r')=0
    and (p_multiline or p_value !~ U&'[\0009\000A\2028\2029]');
$$;
revoke all on function private.is_reader_text(text,integer,boolean)
  from public, anon, authenticated, service_role;

-- Only the server may call this. An anonymous grant would let anyone skip the
-- site's checks and request limits by calling the API directly.
create function public.submit_reader_message(p_request_id uuid, p_kind text, p_name text,
  p_email text, p_subject text, p_body text)
returns jsonb language plpgsql volatile security definer
set search_path = '' set lock_timeout = '2s' as $$
declare existing private.reader_messages%rowtype; received timestamptz;
begin
  if p_request_id is null or p_kind is null or p_kind not in ('letter','question','correction')
    or not private.is_reader_text(p_name,120,false)
    or not private.is_valid_contact_email(p_email)
    or not private.is_reader_text(p_subject,160,false)
    or not private.is_reader_text(p_body,5000,true) then
    return '{"ok":false,"code":"invalid_input"}'::jsonb;
  end if;
  -- One submission at a time, so the caps and retry check cannot race.
  begin
    perform pg_catalog.pg_advisory_xact_lock(72300320261130::bigint);
  exception when lock_not_available then
    return '{"ok":false,"code":"retryable"}'::jsonb;
  end;
  select * into existing from private.reader_messages where request_id=p_request_id;
  if found then
    if (existing.kind,existing.sender_name,existing.sender_email,existing.subject,existing.body)
      is distinct from (p_kind,p_name,p_email,p_subject,p_body) then
      return '{"ok":false,"code":"request_conflict"}'::jsonb;
    end if;
    return '{"ok":true,"replayed":true}'::jsonb;
  end if;
  -- Site-wide caps bound what is stored, not general abuse. Deleting messages
  -- frees room. Per-visitor limits belong at the edge, where no IP is stored.
  received:=pg_catalog.clock_timestamp();
  if (select pg_catalog.count(*) from private.reader_messages
      where created_at>received-interval '1 minute')>=5
    or (select pg_catalog.count(*) from private.reader_messages
      where created_at>received-interval '1 day')>=20 then
    return '{"ok":false,"code":"rate_limited"}'::jsonb;
  end if;
  insert into private.reader_messages(request_id,kind,sender_name,sender_email,subject,body,created_at)
    values(p_request_id,p_kind,p_name,p_email,p_subject,p_body,received);
  return '{"ok":true,"replayed":false}'::jsonb;
end;
$$;
revoke all on function public.submit_reader_message(uuid,text,text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_reader_message(uuid,text,text,text,text,text) to service_role;
