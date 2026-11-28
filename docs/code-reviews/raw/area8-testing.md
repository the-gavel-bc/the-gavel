# Area 8 testing review: profiles and one-off credits

Code root: /private/tmp/the-gavel-uiux. Read-only; no suites run. Prefix TEST-. Read-policy findings C-10/C-11 not repeated.

## Findings

TEST-001 | High | High | Confirmed
Title: No pgTAP proves a credit-only slug is null in article detail, cards, homepage, tag/section pages or search
Where: supabase/migrations/20261116020000_one_off_credits.sql:70-110 (regex/replace patch of every function that mentions article_contributors); tests 035, 036, 040, 041, 046 have no credit-only fixture
Problem: the migration rewrites function bodies with `regexp_replace`/`replace` and only checks counts (`detail<1 or cards<2 ...`). Only 042 (author archive) and 047 (sitemap) assert credit-only behaviour. A later migration that recreates `get_public_article`, `list_public_articles`, `get_public_homepage` or `search_public_articles` from an older copy would silently re-expose `slug` for credit-only people, and nothing fails.
Path to failure: any later `create or replace` of these functions copied from a pre-20261116 definition.
Checked and not mitigated by: grep of supabase/tests for `auth_user_id|credit.only|guest` in 035/036/040/041/044/046/049 shows only "no private fields" regex checks.
Impact: dead /authors links (404) and, if the policy and slug drift apart, credit-only names become linkable again.
Fix: none needed in code.
Test: pgTAP, one shared fixture (credit-only writer on a published article). For each of `get_public_article`, `list_public_articles('section'|'category'|'tag'|'author')`, `get_public_homepage`, `search_public_articles`, `search suggestions`: assert `(w->'slug')='null'::jsonb` for that writer and that `displayName` is present.
Complexity: Small   Regression risk: Low

TEST-002 | High | High | Confirmed
Title: Browser spec for public authors still seeds a credit-only guest and expects an author page
Where: e2e/public-authors/public-authors.spec.ts:49 (`'${id(302)}',null,'Guest Writer ...'`), :75 test "credit links open escaped guest biographies"
Problem: the profile has `auth_user_id` null; since 20261116020000 the anon policy requires `auth_user_id is not null`, so the page is 404. The spec asserts the opposite of the new rule; it is red (known, C-27) and so gives no protection.
Path to failure: suite is not in the gating path; stays red.
Impact: no end-to-end proof that an account-less credit has no page, no link, and still shows its name.
Fix: update fixture.
Test: Playwright: article with one account-less credit shows the name as plain text (no `a[href^="/authors/"]`), `GET /authors/<its slug>` is 404 with `noindex`, and `/sitemap.xml` has no such URL. Keep the member-biography escaping case with `auth_user_id` set.
Complexity: Medium   Regression risk: Low

TEST-003 | High | Medium | Probable
Title: Guards that block publishing/relinking with an inactive profile have no direct test
Where: supabase/migrations/20261106020200_contributor_publication_guard.sql (`guard_published_profile_references`, raises 23514, sets `slug_frozen`); no pgTAP has `throws_ok(... '23514' ...)` for it
Problem: tests set `slug_frozen` only incidentally (042:54, 027:48). Nothing asserts that publishing an article whose owner or credit is inactive fails, that adding an inactive credit to a published article fails, or that the credit trigger freezes a profile's slug when a credit is added to an already published article. 034 and 042 build legacy inactive credits by updating profiles after the fact, which bypasses the guard by design.
Path to failure: regression in the trigger, or in lock order with `save_own_public_profile`.
Impact: published article points to an inactive person (page hole) or a published author's URL changes.
Fix: none needed in code.
Test: pgTAP: (a) inactive owner, publish -> throws 23514; (b) published article, insert `article_contributors` with an inactive profile -> 23514; (c) insert an active credit-only/member credit on a published article -> `slug_frozen` becomes true; (d) a draft with inactive credit publishes only after the credit is removed.
Complexity: Small   Regression risk: Low

TEST-004 | Medium | Medium | Probable
Title: No test that an author cannot attach someone else's credit-only profile, or an inactive one, via a draft save
Where: supabase/tests/013_create_validation.test.sql:16, 014_save_noop.test.sql:27 (inactive profile only); create_guest_contributor docs say "never shared"
Problem: `create_guest_contributor` makes a new row every time, but draft save accepts any active `profileId`. No test proves what happens when author B saves a credit pointing at author A's credit-only row (shared credit, and A's article later publishing freezes B's reuse), or when the profile id is a member who is inactive. Behaviour is undefined by tests.
Impact: one-off credits can be shared contrary to the stated rule, or the rule is unenforced silently.
Fix: decide the rule first (DECISION), then assert.
Test: pgTAP 013/014: author B creates draft with `profileId` of a credit-only row created by A -> expected `invalid_input` (or documented accept); record the result.
Complexity: Small   Regression risk: Low

TEST-005 | Medium | High | Confirmed
Title: Creation cap of one-off credits is tested only at the rate limit, not per article; contributor cap UI 5 vs server 32 is untested at the server
Where: supabase/tests/058_guest_contributors.test.sql:49-51 (30-attempt limit); src/frontend/features/contributors/components/draft-contributor-fields/draft-contributor-fields.test.tsx:80,100 (cap 5); src/shared/articles/draft-contract/draft-contract.ts:336 (`> 32`); migrations 20261109020000:54 and 20261112070000:183 also use 32
Problem: the only hard server bound is 32 credits; the interface cap of 5 exists only in React. A direct server action call with 6 to 32 credits is accepted, and no test pins either number. The shared rate limiter (`draft_write_limits`) is consumed by every draft write, so a credit-creation burst also locks out saving; 058 does not assert that interplay.
Impact: bylines of up to 32 names on public pages; cap drift between layers goes unnoticed.
Fix: pick one cap and enforce it server-side.
Test: draft-contract Vitest + pgTAP 013: 33 credits -> `invalid_input`; and (after the owner chooses) 6 credits -> `invalid_input`. 058: after 30 attempts, `save_*` returns `rate_limited` (documents the shared budget).
Complexity: Small   Regression risk: Low

TEST-006 | Medium | High | Confirmed
Title: Role denial tests for `create_guest_contributor` and `search_contributors` and the own-profile actions stop at "inactive/ineligible/pending"
Where: supabase/tests/058:5-16; src/backend/contributors/guest-contributor/guest-contributor-actions.test.ts:24; src/backend/profiles/own-profile/own-profile-actions.test.ts:46 (only `status: "pending"`)
Problem: AGENTS.md requires role and ownership denial. There is no case for a revoked member (`active=false`), an author vs editor vs administrator matrix (all should be allowed), an unauthenticated server-action call (not just anon SQL privilege), or `save_own_public_profile` for a role-less account. 027 covers inactive membership, ineligible and administrator, but never an editor.
Impact: regression that gates creation on role (or drops a gate) passes.
Fix: none.
Test: Vitest actions: parametrize `status` in {unauthenticated, pending, deactivated} -> `forbidden` and `rpc` not called, and {author, editor, administrator} -> rpc called. pgTAP 027: editor reads and saves only their own row.
Complexity: Small   Regression risk: Low

TEST-007 | Medium | Medium | Probable
Title: Own-profile stale-version and replay cases are not covered through the interface, and the cross-actor request-ID case is missing
Where: supabase/tests/027:30-41; scripts/draft-concurrency/own-profile-races/own-profile-races.test.ts (2 tests only); src/frontend/features/profiles/components/profile/own-profile-form.test.tsx (denied retry, conflict)
Problem: race suite covers revocation-while-saving and rename-while-publishing. Missing: two tabs saving with the same `expectedVersion` (one wins, one `conflict`), the same `request_id` used by two different actors (receipts keyed by actor and request id), and a lost response replay after the version moved on (replayed result vs conflict). 027 checks replay only when the version has not advanced since.
Impact: a lost-response retry after a second edit could report an old success or overwrite.
Fix: none needed in code until a test fails.
Test: concurrency: A and B both `save_own_public_profile(1,...)` with different ids -> exactly one `ok`, one `conflict`. pgTAP 027: save v1 (req X), save v2 (req Y), retry X -> assert documented result (`replayed` true with old version, not an overwrite); actor 3 reusing X -> normal save, not `replayed`.
Complexity: Medium   Regression risk: Low

TEST-008 | Medium | High | Confirmed
Title: Slug freezing is tested only for the owner path
Where: supabase/tests/027:43-48; 042:54; own-profile-races second test
Problem: 027 freezes via an owner-published article. No test for freezing via a credit (member credited on a published article) in the own-profile path, nor that an unfrozen member's slug is regenerated collision-free when a leftover `own-writer` exists, nor that a rename never changes `slug` after the freeze when the name differs only by case.
Impact: a published author's URL could change, breaking inbound links.
Fix: none.
Test: pgTAP 027: credit-only-via-credit case, member credited as editor on a published article, rename to "Renamed" -> `slug` unchanged and `slug_frozen` true; rename case-only on unfrozen -> slug follows.
Complexity: Small   Regression risk: Low

TEST-009 | Medium | High | Confirmed
Title: Public author page unit test mocks the whole archive reader; account-less and deactivated slugs are never exercised end to end
Where: src/app/(public)/authors/[slug]/page.test.tsx:12-16 (`vi.mock(...public-author-archive...)`), src/backend/public-articles/public-author-archive/public-author-archive.test.ts:58
Problem: the page test only proves notFound is propagated from a mock. The archive test mocks the RPC, so "inactive and account-less are notFound" is proven only by 042's SQL (and its `anon` cases). Nothing covers: article page JSON-LD omitting credit-only people (src/backend/reader/public-metadata/public-metadata.ts:139 skips `!person.slug`, no test with `slug: null`), `article-header.tsx` (no test file) with a null slug, or `article-card` writers with null slug.
Impact: a null slug in a card or metadata could render `/authors/null` or throw on parse (card schema `slug.nullable()` at article-card-schema.ts:38).
Fix: none.
Test: Vitest: public-metadata with writers `[{displayName:'A',slug:null}]` -> no author url, no `undefined`/`null` in output; article-card and article-header render plain text for slug null; card-schema parses `slug:null` and rejects absent `slug`.
Complexity: Small   Regression risk: Low

TEST-010 | Medium | Medium | Confirmed
Title: Deactivated or inactive-profile coverage on public pages is limited to archives and sitemap
Where: supabase/tests/034 (private articles, storage), 042:34-36, 047
Problem: inactive *member* profile on a published article: `search_public_articles`, tag, section pages and homepage cards are not tested for the inactive credited profile. 046 covers inactive owner and section only. After the profile policy change (C-10/C-11 open) the interplay is untested.
Impact: an inactive person's name or link could appear in cards or search.
Fix: none.
Test: pgTAP 046 and 041: inactive credited member -> card still lists name with `slug` null (or omits, per decision), never the slug; `search_public_articles` by that name does not match when the profile is inactive (or documented).
Complexity: Small   Regression risk: Low

TEST-011 | Medium | High | Confirmed
Title: 027 and 058 depend on leftover local data (the known failure) and so cannot detect their own regressions on a used database
Where: 027:20-24 and :47 (fixed profile ids `10000000-...-02/03`), :46 (`own-writer`), :39-40 (count of audit rows for profile 0002 = 1), :48 (slug frozen); 058:34 (`new-guest-3`), :46 (`count(...) where display_name='New Guest' ... = 1`), :39 (`'searchable'` match count = 1), :41 (`'ew gu'` count = 0), :9-12 (ids ...0001, ...0002 states)
Problem: assertions that fail on a used DB: slug suffix (`own-writer`, `new-guest-3`) when earlier profiles hold those slugs; absolute counts of profiles by display name, search hits and audit rows tied to fixed IDs; the state of the seeded profile 0002 (frozen by an earlier published article) changes whether the slug follows the name. 058's rate-limit `update ... where actor_user_id=auth.uid()` silently updates zero rows if the actor row is missing. These are Probable causes; settling needs `pnpm test:db:clean` on a reset database.
Impact: red on any used database trains people to ignore it.
Fix: use per-file unique names and slugs (`gen_random_uuid()` suffix) and relative counts.
Test: change to relative assertions: slug `like 'own-writer%'` unique to a generated name; count rows created in this transaction only.
Complexity: Small   Regression risk: Low

TEST-012 | Low | Medium | Confirmed
Title: Assertion in 058 cannot fail for the right reason
Where: supabase/tests/058:44-45 (`insert ... 'Bounded Guest '||n` 12 rows then `search ... = 0`), :40 and :44
Problem: "credit-only rows are not searchable" is already proven earlier (`ew gu` = 0); the Bounded block inserts 12 names and asserts 0, so it passes if search is simply broken (returns nothing for any query). The positive control (member found) is one name, earlier. Also `search exposes only public fields` runs only after one hit, not for the limit of 10.
Impact: a search that always returns empty passes the negative cases.
Fix: none.
Test: pgTAP: create 12 members named `Bounded Member n` -> `jsonb_array_length(search(...)) = 10` (the cap) and ordered by name.
Complexity: Small   Regression risk: Low

## Handoffs
- src/backend/reader/public-metadata/public-metadata.ts:139 drops credit-only writers from JSON-LD authors entirely (they appear in no author field); confirm intent with the SEO owner.
- Area 8 remove-contributor migration 20261116020100 leaves no guard test for "cannot remove credits of a published article" because the editing paths on published articles are admin-only; see area 4 reviewers.

## Decision challenges
None.

## Examined with no findings
- pgTAP 064 (profile photos): skimmed only (reviewed under media).
- Vitest own-profile command schema and own-profile reader: read, adequate for forged fields and multiple rows.

## Not examined
Playwright own-profile spec beyond a read of its two tests (it is not in the gating path); `profile_write_receipts` retention; hosted RLS state.

## Top five
TEST-001, TEST-003, TEST-002, TEST-004, TEST-005
