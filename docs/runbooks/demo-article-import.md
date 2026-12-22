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

The import put the demo's national and international News articles in Features → Outside of BC, because Gavel had no News section then. On 2026-11-30 the owner moved those 17 articles to News (12 to National and 5 to International) and renamed the Features categories to On-Campus and Off-Campus. The categories' web addresses did not change. They used [this one-time script](../../scripts/content-updates/2026-11-30-news-articles.sql) in the production Supabase SQL editor, after a new backup and a successful test run. Checks of the public site then found all 17 articles in the right places and both new names. **Do not run the script again.** It is kept as a record.

It is not a migration, because it only changed production content. New databases still get `On Campus` and `Outside of BC` from `20261112020000_live_site_taxonomy.sql`. The rule against renaming or deleting Outside of BC matches that name, so it stopped covering the category once it was renamed.

Later that day, the owner moved the five imported articles still in Features to News: three to On-Campus, one to National and one to International. They then deleted On-Campus and Off-Campus from Features in the dashboard, leaving Authentic Eagles as its only category. The two old category addresses redirect to Features. When checked afterward, these 22 imported articles were in News: 13 in National, 6 in International and 3 in On-Campus.

When checked before the move, `the-unprecedented-redistricting-of-u-s-states-0705ee` had no main photo. The owner asked to move it anyway and add one later. The limits in the section above apply until then.

Leave `scripts/demo-import/taxonomy-map.json` as it is. Changing it would make a later import report these articles as changed. With the current map, articles that were already imported and have not changed are still skipped. On production, the import refuses new demo articles mapped to either deleted Features category with `unknown category`. Decide where those articles should go before importing them.
