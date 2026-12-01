# Auth account erasure

Use this procedure for an approved hard deletion of an Auth account. Ordinary membership deactivation is reversible and hides the public author page. Prefer deactivation when access needs to be suspended.

## Before erasure

- Verify the subject’s Auth UUID and record approval in the appropriate administrative process.
- Verify that another eligible active administrator remains if the subject is an administrator.
- Confirm point-in-time recovery for the applicable production database. Rehearse the same procedure on a synthetic local account before production use.
- Deactivate the member first through the dashboard when they still have access. This retires an open invitation and refreshes the public shell.

- Check for connected credits. Erasing the account permanently erases the name on each one. **This cannot be undone, so disconnect any credit that is not theirs first.** With the subject's Auth UUID, run this in the Supabase SQL editor after the author credit and invited page migrations are applied. It only reads data:

  ```sql
  select credit.id, credit.display_name, count(distinct c.article_id) as articles
  from private.profile_credit_links l
  join public.profiles page on page.id = l.page_profile_id
  join public.profiles credit on credit.id = l.credit_profile_id
  left join public.article_contributors c on c.profile_id = credit.id
  where page.auth_user_id = '<auth-user-uuid>'
    or (page.auth_user_id is null and page.id in (
      select i.profile_id from private.membership_invitations i
      where i.claimed_user_id = '<auth-user-uuid>'
        or i.email = (select lower(email) from auth.users where id = '<auth-user-uuid>')))
  group by credit.id, credit.display_name;
  ```

## Erase and verify

Use the authorized Supabase Auth hard-delete operation for the verified UUID. On SQLSTATE `55P03`, another writer holds an editorial lock. Retry after the transaction clears. The database refuses deletion of the last eligible administrator.

Verify that the Auth account and actor-owned receipts and quotas are gone. The article owner profile keeps its ID and receives an anonymous display name and slug. Its public page and photo disappear. A page made for the same person that they never took over is also made anonymous, along with its connected credits. Each connected credit also becomes "Gavel contributor" with an anonymous address and no link. Its name is removed from saved replies and the demo import's list. Current articles and revision snapshots stay in place. Audit rows keep every existing field except the actor ID, which the Auth foreign key clears. Existing audit details and editorial copy are retained under their separate retention policies.

If hard deletion succeeded and recovery is required, follow the database recovery procedure. Account erasure has no application undo.
