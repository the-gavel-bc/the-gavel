# Import the demo site's articles

Use to copy the demo site's articles into a Gavel database. Plan and decisions: [demo article import](../superpowers/plans/2026-11-24-demo-article-import.md); design: [ADR 0015](../decisions/0015-demo-article-import.md).

1. Apply migrations through `20261124030000_demo_article_import.sql` (it needs the corrections migration `20261124020000`).
2. Export the demo to a folder outside the repository:
   `DEMO_SUPABASE_URL=https://<demo-ref>.supabase.co DEMO_SUPABASE_KEY=<key> node scripts/demo-import/export.mjs <folder>`.
   The demo's publishable key returns published articles only; drafts need the demo service key. Review `<folder>/demo-export.json`.
3. Dry run (writes nothing): `GAVEL_SUPABASE_URL=<target url> GAVEL_SERVICE_ROLE_KEY=<target service key> node scripts/demo-import/import.mjs <folder> --actor <administrator user id>`. Fix every "Skipped" or "Refused" line (usually `scripts/demo-import/taxonomy-map.json`) before going on.
4. Hosted target only: take a database backup first and get the owner's approval. Add `--confirm <target project ref>`.
5. Import: the same command with `--apply`. It is safe to run again; already imported articles are skipped and changed demo articles are reported, never overwritten.
6. Check a few articles at `/articles/<slug>`, a section page, search, and the review queue for imported drafts. Pick demo "featured" stories for the homepage by hand (the report lists them).

Rollback: local, reset the database. Hosted, restore the backup, or archive and delete the imported articles listed in `private.demo_import_ledger` as an administrator (deletion is permanent; get approval first).

## Published articles without a main photo

The import can publish articles that have no photo; the importer prints a "Without a main photo" count. Such articles are readable, but they cannot be restored after archiving, and body edits are refused until an editor attaches a main photo (with alt text and credit) through the normal editor, because `private.is_publication_ready` requires one (`supabase/migrations/20261104010000_published_article_edit.sql`). Attach photos before archiving any of them.

Read-only list of imported published articles with no main photo, run as an administrator in the Supabase SQL editor:

```sql
select a.id, a.slug, a.title
from private.demo_import_ledger l
join public.articles a on a.id = l.article_id
left join public.article_main_images i on i.article_id = a.id
where a.status = 'published' and i.article_id is null
order by a.title;
```

The article_main_images columns and ledger columns above match the migrations; the query itself has not been run against production.

## Move the demo's News articles into News

The import put the demo's national and international News articles in Features → Outside of BC, because Gavel had no News section then. On 2026-11-30 the owner asked to move those 17 articles to News (12 to National and 5 to International). They also asked to rename the Features categories to On-Campus and Off-Campus, without changing their web addresses. [The one-time script](../../scripts/content-updates/2026-11-30-news-articles.sql) does this. It was tested on a local copy of the imported articles and has not been run on production.

It is not a migration, because it only changes production content. New databases still get `On Campus` and `Outside of BC` from `20261112020000_live_site_taxonomy.sql`. The rule against renaming Outside of BC matches that name, so after the script runs, administrators can rename or delete Off-Campus like any other category.

1. Take a new database backup. Do not archive, move or edit these articles until you finish.
2. Paste the script into the Supabase SQL editor. Replace `PASTE-YOUR-ADMIN-USER-ID` with your administrator user ID, but do not save the ID in the repository.
3. Run it with `apply` set to `false`. `TEST PASSED` appears as an error because that is how the script undoes its changes. If you see any other error, stop.
4. Set `apply` to `true` and run it again. The results should show 12 National and 5 International articles.
5. After about a minute, check the menu, both Features categories, News and a few articles. Article addresses do not change.

`the-unprecedented-redistricting-of-u-s-states-0705ee` moves without a main photo, as the owner asked. The limits in the section above still apply until someone adds one.

Leave `scripts/demo-import/taxonomy-map.json` as it is. Changing it would make a later import report these articles as changed. A later import would still put any new demo News articles in Outside of BC, so move those by hand.
