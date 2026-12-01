# Plan: author pages for invited members

Status: **approved by the owner on 2026-11-30, with every recommendation below.** Slices 1 (credit links) and 2 (pages before sign-in) are live. Slice 3 (Members screens) is built. Slice 4 (live setup) has not started. No live pages are known to exist, and no live credits are known to be connected. This changes how accounts and public profiles work, so its migrations need review by another maintainer.

## Problem

Invited people who have not signed in do not have a link on their bylines. There are three causes:

1. A typed or imported name is a credit-only profile with no account. `private.has_public_author_page` requires an account with an active membership, so the name is plain text and has no page.
2. `invite_staff` does not create a profile. `claim_invitation` does that at the first sign-in, so editors cannot find an invited person in the contributor search before then.
3. `claim_invitation` always creates a new profile unless the account already has one. It never looks at credits. A rolled-back local test ended with a credit-only `synthetic-writer` that had no page, and a separate account profile, `synthetic-writer-2`, that did.

Not matching names automatically was a deliberate choice, because two people can share a name. This plan keeps that rule.

**Evidence, 2026-11-30.** None of the main bylines on the 48 live articles link to an author page. Two pages have an author link elsewhere. The other numbers are totals from a private backup made at 3:44 PM and may include drafts:

- 4 active memberships, and 80 invitations waiting for a first sign-in, all with names.
- 53 credits: 51 are credit-only and 2 are connected to accounts.
- 20 invited people have the same name as a credit-only profile, covering 29 credits. These are possible matches, not confirmed ones.
- 9 credit-only profiles are used on more than one article, and one is used on 3. The demo import used one credit for every article with the same name, so **one credit can cover two different people**.

## Goal

An administrator can give an invited person a public author page and connect credits that belong to that person. Those bylines then link to the page. At the first sign-in, the person's account takes over the same page. It keeps its address and connected credits.

## Proposed behavior

1. In Members, an administrator chooses **Create author page** for an invited person. The page shows the name from the invitation and the person's published work. It has no email, biography or photo, and gives no access to anything.
2. The panel then lists **every article** that uses a one-off credit with exactly the person's name, ignoring capitals and extra spaces, and shows their role. Nothing is selected. The administrator confirms each credit separately, and articles that share one credit connect together. There is no search (changed by the owner on 2026-12-01). For another spelling, the administrator opens the article and replaces that name with the person.
3. The connected bylines link to the page. They keep the name that was published. Articles, revisions and dates do not change.
4. Editors can find the person in the contributor search, marked "Not signed in yet", so new credits use the page.
5. At the first sign-in, the account takes over the page. Its address and connected credits stay the same.
6. Administrators can disconnect a credit at any time, or remove a page before the first sign-in. Removing the invitation also removes the page. The names become plain text again.
7. Administrators can also connect credits to members who have already signed in.

**Not included:** automatic matching, invited people editing their page before they sign in, pages for people who are not invited or members, emails to invited people, or changes to how many people can be invited.

## Decisions

| #   | Question                                                           | Recommendation                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | When do links appear?                                              | Before the first sign-in. **The owner chose this on 2026-11-30.**                                                                                                                                                                  |
| 2   | Who can create pages and connect credits?                          | Administrators only. They confirm each one.                                                                                                                                                                                        |
| 3   | Do people need to know first?                                      | Yes. Before creating a page, the administrator confirms that the person knows their name and work will appear on a public page. The site does not send anything.                                                                   |
| 4   | Can search engines list the page before the first sign-in?         | No. Until then, add `noindex` and leave it out of the sitemap. Readers can still open it from bylines. This limits the harm from a wrong match, because search engines can take time to remove a page.                             |
| 5   | Which name does a connected byline show?                           | The name that was published. The page uses its own name.                                                                                                                                                                           |
| 6   | What happens to connected names when a member's account is erased? | They change to "Gavel contributor", like the member's own credits, and are disconnected. Today, credit-only names do not change, because nothing shows whose they are. **This cannot be undone**, so the confirmation must say so. |
| 7   | What if one credit covers two people?                              | Do not connect it. First, an editor or administrator with access to the article corrects the wrong credit there. Then the rest can be connected.                                                                                   |

## Design

**Keep credits separate, and link them.** Use a new table, `private.profile_credit_links`:

- `credit_profile_id` is the primary key, so each credit connects to at most one page.
- `page_profile_id` is the page it connects to.
- The table also stores who connected it and when.
- It has RLS on and no grants. The cleanup of unused credits also deletes their links.

Only a credit-only profile can be connected. It must not have an account, own articles, have a live page or be a page that other credits connect to, so links never form a chain. The profile that owns imported articles can never be connected.

**Why not change the credits or reuse the old credit profile?**

- **Rewriting each credit** would change articles and their versions, conflict with unsaved edits and make undo difficult. Older revisions would still point to the old profile, so restoring one would bring the problem back.
- **Giving the old credit profile to the account** would connect every article that uses it. After the first sign-in, undoing a wrong match would mean separating the account, its articles and its credits. Links can be undone by deleting one row.

**Pages before sign-in.** Add a nullable `profile_id` to `private.membership_invitations`, with at most one live invitation per page. **Create author page** creates a separate profile with no account and connects it to the invitation.

- A page is public only if its profile is active and not hidden, and it has either an active membership or a live invitation. Removing the invitation removes the page in the same transaction.
- Replace `has_public_author_page(user, active, hidden)` with one shared rule that takes a profile ID. Use it in both `profiles` read policies, `get_public_article`, `list_public_articles`, `list_public_sitemap_articles` and `homepage_card_map`. Keep the photo check that requires a membership.
- Having a page never counts as having an account. Access checks still require a signed-in identity, an active membership and a linked profile.

**Finding the page for a credit.** Add one private helper that returns the page for a credit profile, or null. Article credits, article cards, author archives, homepage cards and the sitemap use it, so they cannot disagree. If an article credits both the typed name and the page in the same role, readers see that person once, in the earlier position. Different roles still appear separately. Public results never include internal IDs or show whether a credit is connected. Keep limits and queries bounded: cards must not run one query per credit.

**Page addresses.** A credit-only profile may already use the best address, such as `jane-doe`, although its page has never been public. When its first credit is connected, a new page can take that address, and the credit gets a private one. This happens only if neither the new page's address nor the credit's address has ever been public. Otherwise the page keeps its own address. Before building this, confirm how to prove that an address was never public, because frozen addresses also affect credit order. **If this cannot be proved, use `jane-doe-2`.** Once a page has been public, its address never changes, and undoing a connection does not change it.

**First sign-in.** `claim_invitation` locks the invitation and its page before it creates a profile:

- **No profile yet:** attach the account to the existing page in the same transaction that creates the membership, so the page never disappears. If the person was given no page, keep today's behavior.
- **The account already has a profile:** keep that profile. Move the page's links to it, connect the page as a credit and redirect the old page address. Design this redirect in slice 2, because author addresses do not have redirects today. If the profile is inactive, keep today's refusal and change nothing.
- **Name:** the page keeps its name. The person can change it after signing in, as they can now.

**Removing a page and inviting someone again.** Removing a page before sign-in deletes its links and detaches it from the invitation. The profile stays, because articles may credit it directly, and its name becomes plain text. If the person is invited again, an administrator can choose to reuse their old page, but credits must be confirmed again. Nothing is reused automatically.

**Commands.** Add checked, administrator-only commands to preview matches, create or remove a page, and connect or disconnect credits. Changes follow the existing pattern:

- They check that the administrator is eligible and active, and check again after waiting for locks.
- They require the current version. An old version returns `conflict`, and the page offers a reload.
- They use request receipts, so repeating a request whose reply was lost is safe. Reusing its ID for a different change is refused.
- They use the existing membership lock, then the profile lock. Account erasure still gives up quickly if it cannot get them.

A change affects every credit in the request or none of them. Audit events record the administrator, page, credit and action, but not emails or names. The preview is limited to 20 credits at a time, with bounded article lists that can load the rest. **Connect** is unavailable until all of a credit's articles have loaded.

## Risks

| Risk                                                       | Handling                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Someone gets credit for another person's work              | Nothing is selected automatically. Show every article before confirming. Connect credits separately, and let administrators undo them with one action.                                                                                                                                                               |
| The credit gains articles after it is reviewed             | The server returns a version that covers the full article list. Connecting checks it again under lock, and returns `conflict` if it changed. Before and after that check, credit changes use the same profile lock. Drafts count too. After a credit is connected, show administrators any new articles that use it. |
| Someone has a public page they did not expect              | An administrator confirms that they know. The page has no email, biography or photo, stays out of search engines and can be removed.                                                                                                                                                                                 |
| A page gives access by mistake                             | Pages have no account or membership. Test that each access check still refuses them.                                                                                                                                                                                                                                 |
| Sign-in races with removing the page or connecting credits | Use the same locks and recheck after waiting. Only one result wins, and every link points to the result or is removed.                                                                                                                                                                                               |
| The account holder is not the intended person              | The existing rules for an eligible BC identity and an exact email match do not change.                                                                                                                                                                                                                               |
| A hidden or inactive member's work still links             | Connected credits use the page's current rule, so their names become plain text.                                                                                                                                                                                                                                     |
| Erasing an account leaves connected names                  | Change and disconnect them in the same transaction. A wrong connection could change someone else's credit, so the confirmation explains this. Article history and backups follow the existing erasure runbook; check whether it covers connected credits.                                                            |
| Pages disagree or become slow                              | Use one helper and bounded queries. Test every public result, and compare query plans on a large synthetic set.                                                                                                                                                                                                      |
| Older app versions break during a deploy                   | Keep existing response formats. Add new functions before the app uses them, and remove old ones later.                                                                                                                                                                                                               |

## Build order

Use separate PRs from `main`, not stacked, with commits of at most 300 changed lines. Apply each reviewed migration before deploying code that needs it. No slice changes existing credits or creates pages automatically.

1. **Connect credits for current members:** link table, public results, checked commands, audit events, account erasure, generated types, tests and ADR 0018. No pages before sign-in yet.
2. **Pages before sign-in:** invitation link, shared visibility rule, first sign-in, removal, `noindex`, sitemap, contributor search, page addresses and redirects. No page can be created from the dashboard yet.
3. **Members screens:** create or remove a page, review and connect credits, undo, and warnings.
4. **Live setup:** make a backup, then start with one person who has agreed. Check their page and links, removal and undo. Then review the other possible matches in small groups. Never connect all 20 at once.

Slices 1 and 2 may each need more than one small PR. Update the data model, API contracts, permissions, product requirements, component hierarchy, design system and runbooks in the slice that changes them.

**Rollback:** remove the affected pages and links through the checked commands, then turn off the screens. Keep the tables and audit history. Do not roll back the shared visibility rule or `claim_invitation` while any page depends on them. Dropping the tables needs separate approval.

## Acceptance criteria

- Connecting a credit links its byline on articles and lists its articles on the author page. Any place that already links authors uses the same page. Disconnecting it reverses this. Article content, versions, revisions, dates and credit rows do not change.
- Nothing is ever connected automatically or selected in advance. A changed credit or stale version is refused, and nothing is saved.
- An invited person's page works before sign-in and is `noindex`. Removing the page or invitation makes it a real 404 and removes its links.
- Once the first sign-in finishes, the same page belongs to the new account, with the same address and connected credits. The page works throughout, and no second profile is created.
- Before sign-in, a page cannot sign in, read private data or make changes, or count as a member or administrator.
- Visitors, authors, editors and inactive administrators cannot preview, create, connect, disconnect or remove anything, including through direct calls.
- A hidden, deactivated, removed or erased person's connected names follow the rules above everywhere.
- Every screen works with a keyboard and at 320 px, and dialogs return focus correctly. People review every article before they confirm.

## Validation

- **pgTAP:** grants; every role and refusal; each visibility state; link rules; duplicate credits; retries and conflicts; audit contents; erasure, moderation and cleanup; unchanged articles and revisions. Update `091_admin_only_role_boundary`. Break key rules on purpose to prove the tests catch them.
- **Concurrency:** first sign-in against removing a page, removing an invitation, or connecting or disconnecting credits; two connections of one credit; connecting while an article's credits change; erasure against each new command.
- **Unit:** validation, results that are missing or not recognized, retained choices, review and confirmation, conflicts and retries.
- **Browser:** from invitation to page, connected byline, first sign-in and undo; blocked roles; `noindex`, 404 and sitemap; keyboard, 320 px and no JavaScript on public pages. Use the real local API, so `safeupdate` applies.
- **Before launch:** run the documented checks, compare query plans, test with a screen reader, and try it with one person first.

## Until this is built

After someone signs in, edit each article they are credited on. Remove the typed credit, then find their account in the contributor search and add it with the same role and order. Only administrators can edit published articles. Typing the name again creates another credit-only profile.

## Verification notes

**Slice 1, database (2026-11-30):** account erasure had to clear names outside the profile too. The saved reply of whoever typed a credit and the demo import's list both keep the name. A code review found a possible deadlock with saving an article. A race test failed with the old lock and passes with the fix. On 5,000 synthetic articles, the first version took about 22 ms for 12 cards, compared with 2 ms before. JIT caused most of the difference. Changing the helpers' cost estimates seemed to fix it, but the slowdown came back straight after a reset, when tables have no statistics. Turning off JIT for four functions fixed it, and timings matched after two resets. One of the first deliberate mistakes was not caught: a review that ignored roles. After stronger tests and more mistakes, all 25 were caught. Through the real API, a visitor and an author were refused, and an administrator could review, connect and disconnect a credit. The Members screens are part of slice 3, so no one can use this in the dashboard yet.

**Slice 2, pages before sign-in (2026-11-30):**

- **Changed from the plan:** there is no redirect for an account that already has a profile. Profiles are always created with a membership, and members cannot be invited, so the app should never reach this case. If it does, the page becomes a credit on the account's profile. New pages always get their own address, such as `jane-doe-2`, because there is no proof that older credits' addresses were never public.
- **Invitations:** they can end in three database functions, plus account erasure. One trigger handles all of them, so a new way to end one cannot leave its page public.
- **Erasure:** it also had to cover pages that nobody took over, including one from an earlier invitation.
- **Deploy order:** the deployed app refuses unknown fields from `search_contributors`, so the new label has its own function.
- **Problems found:** removing a page that never existed failed because every receipt needs a profile. The new rule also ran for every article's owner before the address was checked. On 5,000 synthetic articles, that made an author page take 68 ms. Checking the address first made it 11 ms, and a missing author's page took 2.5 ms instead of 20.
- **Tests:** the first deliberate mistakes showed two missing cases: connecting a credit to a removed page, and reusing a page that had an account. All 28 mistakes are now caught. Race tests cover the first sign-in against removing the page, removing the invitation, connecting a credit and saving an article.

**Slice 3, Members screens (2026-12-01):** no migration was needed.

- **Problems found:** creating a page raises the invitation's version. The "page created" message appeared before the list had refreshed, so changing the role straight away could fail or lose the new choice. The message now waits for the refresh. In the other direction, a role change left the open panel with an old version, so removing the page would conflict. The panel now reloads when the version changes. Opening a review could also hide the only retry button.
- **Simplified:** the owner found the first design bloated and daunting. The owner then asked for a list of articles instead of search. Each credit now shows its articles straight away, and **Connect** opens the warning and checkbox below them. Every confirmation and warning is still there. Two older problems on the page were also fixed: the selected filter's label was the same color as its background, and the remove button was cut off at 320 px.
- **Paging:** the owner also asked for a way back through the Members pages. Back and Next now use page numbers. Links that held every earlier cursor would have put more emails in browser history and server logs.
- **Browser test:** it uses the real local API on desktop and mobile. An administrator creates a page at the normal width. At 320 px, mostly by keyboard, they check and connect a credit used on two articles. It also covers contributor search, disconnecting, removing and reusing a page, the first sign-in, and blocked roles.
- **Still to do:** a person has not tested this with a screen reader. Try it with one person who has agreed before using it for anyone else.
