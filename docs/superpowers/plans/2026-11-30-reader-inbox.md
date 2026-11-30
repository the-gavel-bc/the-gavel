# Plan: reader contact form and dashboard inbox

Status: approved by the owner on 2026-11-30 with every recommendation below, including the new use of the service key. Slices 1 (database) and 2 (dashboard inbox) are live. Slice 3 (automatic deletion) is merged and its migration is live, but its first production run is not confirmed. Slice 4 (public form) has been live since 2026-11-30. It was merged before two launch checks were confirmed, and the owner chose to keep it live while they are finished. The owner has approved the wording and confirmed the contact email, the Boston College rules and that staff know to check the inbox. The rest of the [launch checklist](#launch-checklist) is still needed.

## Goal

Readers send a message from `/letters/how-to-submit`. Editors and administrators read it on a new dashboard page, **Reader inbox**. "A new tab" is taken to mean a new item in the dashboard navigation, not a new browser tab.

Today the live page says "Submission instructions are not available yet." It is also left out of search indexing and the sitemap, because the stored instructions are blank.

## First version

**Public form:** type, name, email, subject and message. Plain text only. It works without JavaScript, keeps what the reader typed after an error, and confirms only after the message is saved. The URL does not change.

**Reader inbox** (`/dashboard/inbox`): Open and Closed lists, newest first, with paging, plus one page per message. Staff can close or reopen a message and reply from their own email app. Administrators can permanently delete one after confirming. Navigation shows the number of open messages; if that count fails to load, the rest of the dashboard still works.

**Not included:** attachments, reader accounts, replies sent by the site, email alerts, assignments, internal notes, search, and turning a letter into a draft. Email alerts need a new service.

## Decisions

| #   | Question                    | Recommendation                                                                                                                                                                        |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | What can readers send?      | Letter to the Editor, Question or feedback, and Correction request. No "anonymous tip" type: the form asks for identity and is not a secure channel for sources.                      |
| 2   | Who can read messages?      | Editors and administrators. Authors cannot.                                                                                                                                           |
| 3   | Who can delete?             | Administrators. Editors can close and reopen.                                                                                                                                         |
| 4   | How long are messages kept? | Delete 90 days after closing, or one year after arrival if never closed. Backups keep copies until they expire.                                                                       |
| 5   | Letter rules                | Name and email required, up to 5,000 characters. The newsroom supplies its length, editing and publication rules, and the consent wording. Submitting does not guarantee publication. |
| 6   | Privacy wording             | A short notice by the Send button: what is collected, why, who reads it, and how long it is kept. Confirm Boston College privacy and records rules before launch.                     |
| 7   | Other ways to reach staff   | A monitored contact email on the page, for anyone who cannot use the form.                                                                                                            |

## Design

**Submit path.** A Server Action validates the form, then calls `submit_reader_message`. Only `service_role` can run that function. If `anon` could run it, anyone could bypass the action's checks and the edge limit by calling Supabase directly. This is a new use of the service key for public input, so it needs approval and ADR 0017. The browser never receives the key. The action accepts nothing on preview deployments.

**Data.** `private.reader_messages` has RLS on and no grants. It stores the fields, a unique request ID, a version, and when the message arrived and was closed. A null closing time means it is open, so there is no status column. Retries compare the stored fields, so there is no content hash. Audit events already record who closed a message, so the table does not. It does not store IP addresses or user agents. The database enforces the same limits as the form.

**Retries.** Each form carries a request ID. Sending the same content again returns the first result instead of a duplicate. Reusing the ID with different content is refused. If the result is uncertain, the retry sends the original ID and content. A new message gets a new ID.

**Staff functions.** Separate checked functions list summaries, read one message, count open messages, change status and delete. Each rechecks the member's identity, active membership, profile and role. Status changes and deletion lock the row and require its current version; a stale page gets a conflict and a Reload option. Asking for the state a message already has succeeds without a change, so a lost reply can be retried without stored receipts. People without access are refused before any message is looked up. Audit events record the actor, action and message ID, never the reader's details or message.

**Retention.** A `service_role` function deletes expired messages in batches and can safely run again. A new daily route uses the existing cron check. A reopened message loses its closed date, so it is kept by its arrival date; explain this before reopening an old message. The cron schedule must be confirmed against the Vercel plan.

## Risks

| Risk                              | Handling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spam                              | (1) A Vercel Firewall rate limit on `POST /letters/how-to-submit`; confirm the plan's limits in the dashboard. Many students share campus IP addresses, so a low limit can block several real readers at once. Start near 5 per IP per 10 minutes and turn it on before launch. It was tested with 429 instead of a Log mode trial (see the [launch checklist](#launch-checklist)), so check for blocked readers after launch. This slows one sender but cannot stop them: at that rate they could still use all 20 daily places in about 40 minutes. (2) A hidden "Leave this field blank" field. If filled, show an error rather than false success, so a real message is never silently lost. (3) Database caps, counted under a lock: 5 a minute and 20 a day across all readers (set by the owner on 2026-11-30). No CAPTCHA at first; it harms accessibility and adds a service. |
| Someone uses up the database caps | Readers see "Try again later" and the contact email. The caps limit stored data, not all abuse. The edge limit reduces this but cannot stop a distributed attack.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Harmful content or phishing       | Show messages as escaped plain text, with no clickable links, images or HTML. Label the sender "Email not verified". Build the reply link with the existing `contactMailto` helper. Refuse control and bidirectional characters, but allow ordinary line breaks, accents and emoji.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Personal data leaks               | No message data in URLs, logs, analytics, audit details or shared caches. Summaries leave out the message body and email. Message pages use `no-store` and `noindex`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Cross-site or forged posts        | Keep the Next.js origin check, but treat the action as a public endpoint and validate everything on the server. It uses no cookies or sign-in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Lost input                        | Keep the values after every failure, including without JavaScript. React 19 can reset a form after an action, so the action returns the values to show.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Build order

Use separate PRs from `main`, not stacked ones, with commits of at most 300 changed lines. The form ships **last**, so messages cannot arrive before staff can read them and cleanup works. Apply each migration before deploying the code that needs it.

1. **Database:** table, functions, limits, audit actions, generated types, pgTAP and concurrency tests, ADR 0017, and updates to product requirements, data model, API contracts and permissions.
2. **Reader inbox:** navigation, list, message page, open count and staff actions.
3. **Retention:** cleanup function, cron route and tests.
4. **Public form:** form, notices and fallback contact. Update the page metadata and sitemap so the page can be indexed even with no stored instructions. Set up the firewall rule before release.

**Rollback:** remove the form first and leave the inbox and cleanup running. Keep the table until its messages are handled; dropping it would permanently delete them and needs approval.

## Acceptance criteria

- Readers can send each message type on desktop and phone, with or without JavaScript. Success appears only after the message is saved.
- Labels, errors, focus, status messages and 320 px layouts meet `docs/design-system.md`. Errors do not clear the form.
- Two sends with the same request ID store one message. Reusing the ID with different content, or going over a cap, stores nothing.
- `anon` and signed-in users cannot run the submit or cleanup functions or access the table.
- Active editors and administrators can read messages. Authors, inactive members and signed-out visitors cannot, through pages or direct database calls. Only administrators can delete.
- If two staff members change the same message, one change is saved and the other gets a conflict.
- HTML, links, control characters and long text cannot run code, break the layout or become clickable.
- Logs, audit events and URLs contain no reader details. Cleanup deletes only expired messages.

## Validation

- **Unit:** validation, every failure, retained input, retries, plain-text display and role checks, including editors.
- **pgTAP:** grants, all roles, field limits, status versions, retries, caps, audit details, account erasure and retention dates. Add deletion to `091_admin_only_role_boundary`. Test editor and administrator access separately.
- **Concurrency:** duplicate sends, the last slot under each cap, status change against deletion, and cleanup against reopening.
- **Browser:** send, read, close, reopen and delete; blocked roles; no JavaScript; keyboard use; 320 px. Run through the real local API, because pgTAP does not load `safeupdate`. Tag tests that use the shared caps `@exclusive`.
- **Before launch:** run the documented checks. On the live site, send one labeled test message, confirm the firewall rule, run cleanup, then delete the test message. Have someone test with a screen reader.

## Launch checklist

Merging slice 4 opens the form to readers. Do not merge it until all of these are done:

- [ ] Slice 3 is live, and the daily cleanup has returned a 200 response on production.
- [x] The owner approved the Letter to the Editor wording as drafted in `reader-message-notices.tsx`, with no extra letter rules (2026-11-30).
- [x] The owner approved the deletion times: 90 days after closing, or one year after arrival while open (2026-11-30).
- [x] The owner approved the rest of the privacy notice as drafted in `reader-message-notices.tsx` (2026-11-30).
- [x] The owner confirmed that any Boston College privacy or records rules have been checked, including for the deletion times (2026-11-30).
- [x] The owner confirmed that the contact email on the live site is correct and that staff check it regularly (2026-11-30).
- [x] The owner confirmed that staff know to check the Reader inbox, because the site sends no email alerts (2026-11-30).
- [x] The Vercel Firewall rule for `POST /letters/how-to-submit` is on. The owner chose a 429 test before launch instead of a Log mode trial, because Log appeared to need a paid plan. Of 8 empty POST requests, the first 5 got through and the last 3 got 429. The page still opened with a 200 right after that (2026-11-30).
- [ ] Someone has tested the form with a screen reader.

After launch, send one labeled test message on the live site, find it in the inbox, then delete it.

## Later options

Add these only if the newsroom needs them: email alerts, a managed bot check, assignments, internal notes, or creating a draft from a letter.

## Verification notes

**Slice 1 (2026-11-30):** five rules were broken on purpose inside rolled-back tests: letting authors in, letting editors delete, moving the minute cap by one, and removing the deletion version check and the active-profile check. Each made the matching test fail. The hosted database has not been changed.

**Slice 2 (2026-11-30):** checking by hand at 320 px and with the keyboard found two problems, both now fixed and covered by tests. The menu's hidden count text made every dashboard page scroll sideways on narrow screens. Disabling a button while it saved moved keyboard focus to the top of the page, so the buttons use `aria-disabled` and ignore extra presses instead. Before slice 3, tell staff what reopening an old message does to its deletion date.

**Slice 3 (2026-11-30):** one year means 365 days. Both limits are counted in UTC, so daylight saving cannot change a deletion date. Eight rules were broken on purpose inside rolled-back tests: each limit one day longer and one day shorter, the year rule also deleting closed messages, the batch limit ignored, its maximum raised, and visitors allowed to run the cleanup. Each made at least one test fail, and the unchanged version passed. Through the local API, which loads `safeupdate`, a visitor was refused, and the server deleted only the expired message. Race tests cover cleanup against reopening in both orders, and two cleanups at once. The plan said to explain reopening to staff. Each message shows its deletion date, and reopening asks for confirmation if it would make that date earlier.

**Slice 4 (2026-11-30):** letter rules are not editable in the dashboard, because that setting was removed on purpose (`f7020b3`). The rules and notices are part of the page instead. Any instructions already stored still appear. Browser tests save messages through the real local API, with and without JavaScript. One lets the server save a message, then drops its reply. Retrying left one saved message. Checking the page by eye found that an incomplete form could be locked as "may have been saved" if the connection dropped. The browser now checks the fields first, so it sends only complete messages. A retry marker keeps a message locked until the database gives a definite answer.
