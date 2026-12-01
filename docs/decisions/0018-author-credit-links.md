# 0018: Link credits to author pages without changing them

- Status: Accepted; credit links are live. Pages before sign-in are implemented but not applied. The Members screens are planned.
- Date: 2026-11-30
- Related requirements: [plan](../superpowers/plans/2026-11-30-invited-author-pages.md)
- Supersedes / superseded by: none

## Context

A typed or imported name is a credit-only profile, so it has no author page. Signing in creates a separate profile, and the person's older credits never link to it. Names are not matched automatically because two people can share one. The demo import also used one credit for every article with the same name, so one credit can cover two different people.

## Decision

`private.profile_credit_links` connects a credit-only profile to one author page. An administrator reviews every article the credit is on, drafts included, then connects it. Nothing is connected by name alone.

Public results find the page through the link. Articles, credits, revisions and published names do not change, so removing the link undoes the connection. A connected credit follows its page's visibility. If an article credits the same person twice in one role, readers see only the earlier credit.

Connecting requires a version that covers the credit's name, articles and roles. The version is checked again after taking the profile lock, which saving a credit on an article also takes. A change after the review is refused.

Only a credit with its creation marker can be connected. This leaves out former members and erased people, who also have no account.

**Erasing an account also erases the names on its connected credits. This cannot be undone.** It changes each credit's name and address, and the saved reply of whoever typed it. It also removes the name from the demo import's list, and removes the creation marker so the credit can never be connected again.

**Pages before sign-in** are separate profiles with no account, connected to an invitation. One rule decides whether any profile has a public page. A trigger on invitations removes the page however the invitation ends. At the first sign-in, the account takes over the same profile in the transaction that creates its membership, so the page never disappears. Search engines are told not to list the page before then. A page always gets its own address. There is no proof that a credit's address was never public, so it is not reused.

## Alternatives considered

- **Rewrite each credit to use the account:** this changes articles and conflicts with unsaved edits. Older revisions would still use the old profile, and undoing it would be difficult.
- **Give the account the old credit profile:** this connects every article that uses the credit. Undoing a wrong match after sign-in would mean separating the account from its articles.
- **Match names automatically:** this would credit the wrong person whenever two people share a name.

## Consequences

- A wrong match can be undone until the member's account is erased. Anyone connecting a credit must be told that erasure cannot be undone.
- If a credit covers two people, it must be corrected on the articles before it is connected.
- Four public functions now look up a page for each credit. That raised PostgreSQL's cost estimate enough for it to compile the queries first (JIT), which was slower than running them. JIT is off for those four functions only. Timed straight after a reset with 5,000 synthetic articles, 12 cards took about 9 ms (2.6 ms before), and a 1,000-article sitemap page took about 131 ms (35 ms before). An author page took about 30 ms. The old version took 21 ms but had no connected articles to return. Measure again if the site gets much larger.
- The page rule now runs once for each profile it checks. Author archives compare the address first, so the rule runs only for that author's articles. Straight after a reset with 5,000 synthetic articles, an author page took about 11 ms, a missing one 2.5 ms, 12 cards 8 ms and a 1,000-article sitemap page 118 ms.
- The migrations must be applied before the app that uses them is deployed. Without them, contributor search fails and every author page is `noindex`.
- Credit profiles are locked with `for no key update`. Saving an article holds a key lock on each credited profile while it waits for the profile lock, so a full lock would deadlock.

## Validation

pgTAP `099_author_credit_links.test.sql`, `100_invited_author_pages.test.sql` and `091_admin_only_role_boundary.test.sql`, and `scripts/draft-concurrency/author-credit-races` and `invited-page-races`. For credit links, 25 rules were broken on purpose, and for invited pages, 28. The tests caught every one. With a full profile lock put back, the deadlock test failed.
