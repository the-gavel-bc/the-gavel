# 0017: Save reader messages through a server-only database function

- Status: Accepted; database, dashboard inbox, daily cleanup and public form implemented and live. The first production cleanup run is not confirmed.
- Date: 2026-11-30
- Related requirements: [plan](../superpowers/plans/2026-11-30-reader-inbox.md)
- Supersedes / superseded by: none

## Context

Readers who are not signed in will send messages that include personal contact details. Every other public database function only reads. Anything the `anon` role can run can be called directly through Supabase, which skips the site's checks and any request limit on the site's address. [ADR 0011](0011-database-public-search-admission.md) accepts that for search, which shows only public content. These calls would store unwanted messages that staff have to read.

## Decision

Only `service_role` can run `submit_reader_message`. A Server Action checks the form, then calls it with the existing server-only key. The owner approved this new use of that key on 2026-11-30. The key never reaches a browser, and the function can only store one checked message: it cannot read, change or delete anything.

The database checks every field again. It stores no IP address or user agent. Under one lock, it treats a repeated request ID with the same content as the same message, refuses the ID with different content, and stores at most 5 messages in any minute and 20 in any day, across all readers (limits set by the owner on 2026-11-30). It waits at most two seconds for that lock, then asks the caller to retry.

Editors and administrators use the inbox as themselves, through separate functions that check their identity, membership and role. The service key is not used for staff actions. The daily cleanup uses that key to run `delete_expired_reader_messages`. That function deletes only expired messages and returns only a count.

## Alternatives considered

- **Let `anon` run the function:** no new use of the service key, but anyone could skip the site's checks and limits.
- **Store hashed IP addresses for per-visitor limits:** this adds personal data and another secret. A firewall rule can limit visitors without the application storing either.
- **CAPTCHA or an outside form service:** this adds a service, sends reader details to another company, and can block people who use assistive technology.

## Consequences

- The caps are shared, and the daily one is low. One sender can use all 20 daily places in about four minutes and block everyone else until older messages leave the 24-hour window. A busy news day could do the same. A short firewall window only slows one sender down: 5 per IP every 10 minutes still fills the day in about 40 minutes. The page therefore needs another way to reach staff, and staff should watch for days that reach the cap. Changing a cap needs a migration.
- Deleting messages frees room under the caps. They limit what is stored, not all abuse.
- A problem with the service key stops submissions but not the inbox.
- Backups keep deleted messages until those backups expire.

## Validation

pgTAP `096_reader_messages.test.sql`, `097_reader_inbox.test.sql`, `098_reader_message_cleanup.test.sql` and `091_admin_only_role_boundary.test.sql`, plus `scripts/draft-concurrency/reader-message-races`. The live firewall rule is checked before the form launches.
