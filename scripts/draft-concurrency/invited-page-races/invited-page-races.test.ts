import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { clearAuditFixtureRows } from "../../test-support/audit-fixture-cleanup";
import {
  type DatabaseSession,
  waitForLock,
} from "../database-session/database-session";
import { GUEST, beginAsActor } from "../draft-fixtures/draft-fixtures";
import {
  beginAsAdmin,
  saveCommand,
  withSaveFixtures,
} from "../save-fixtures/save-fixtures";
import { DRAFT } from "../draft-fixtures/draft-fixtures";

type Sessions = Parameters<Parameters<typeof withSaveFixtures>[0]>[0];
const INVITATION = "a2000000-0000-4000-8000-000000000751";
const PAGE = "a0000000-0000-4000-8000-000000000751";
const PERSON = "a4000000-0000-4000-8000-000000000751";
const email = "invited-page-race@bc.edu";

const remove = () =>
  `public.remove_invited_author_page('${INVITATION}'::uuid,1,'${randomUUID()}'::uuid)`;
const removeInvitation = () =>
  `public.remove_invitation('${INVITATION}'::uuid,1,'${randomUUID()}'::uuid)`;
const claim = "to_jsonb(public.claim_invitation())";
const connect = (version: string) =>
  `public.connect_author_credit('${INVITATION}'::uuid,'${GUEST}'::uuid,'${version}','${randomUUID()}'::uuid)`;
const beginAsPerson = (session: DatabaseSession) =>
  session.execute(
    `begin;set local request.jwt.claim.sub='${PERSON}';set local role authenticated;`,
  );
const state = (observer: DatabaseSession) =>
  observer.json<{
    account: boolean;
    visible: boolean;
    profiles: number;
    links: number;
  }>(`jsonb_build_object(
    'account',(select auth_user_id is not null from public.profiles where id='${PAGE}'),
    'visible',private.is_public_author_page('${PAGE}'),
    'profiles',(select count(*) from public.profiles where auth_user_id='${PERSON}'),
    'links',(select count(*) from private.profile_credit_links where page_profile_id='${PAGE}'))`);

// An invited person with a page, and a typed credit that could be theirs.
async function withPage(
  run: (sessions: Sessions & { version: string }) => Promise<void>,
) {
  await withSaveFixtures(async (sessions) => {
    const { observer, a, b, articleId } = sessions;
    try {
      await observer.execute(`begin;
        insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
          values('${PERSON}','${email}',now(),'{"provider":"google","providers":["google"]}','{}');
        insert into public.profiles(id,display_name,slug) values('${PAGE}','Invited Race','invited-race');
        insert into private.membership_invitations(id,email,role,display_name,profile_id,page_public)
          values('${INVITATION}','${email}','author','Invited Race','${PAGE}',true);
        insert into private.guest_credit_provenance(profile_id) values('${GUEST}');
        insert into public.article_contributors(article_id,profile_id,contribution_role)
          values('${articleId}','${GUEST}','writer');commit;`);
      const version = await observer.json<string>(
        `to_jsonb(private.credit_review_version('${GUEST}'::uuid))`,
      );
      await run({ ...sessions, version });
    } finally {
      await Promise.all([a.close(), b.close()]);
      await observer.execute(`begin;
        delete from private.profile_credit_links where credit_profile_id='${GUEST}';
        delete from private.profile_write_receipts where operation in ('connect_credit','create_page','remove_page');
        delete from private.membership_write_receipts where operation='remove_invitation';
        delete from private.guest_credit_provenance where profile_id='${GUEST}';
        delete from public.article_contributors where profile_id='${PAGE}';
        delete from private.membership_invitations where id='${INVITATION}';
        ${clearAuditFixtureRows(`actor_user_id='${PERSON}' or resource_id in ('${PAGE}','${INVITATION}','${PERSON}')`)}
        delete from public.memberships where user_id='${PERSON}';
        delete from public.profiles where id='${PAGE}' or auth_user_id='${PERSON}';
        delete from auth.users where id='${PERSON}';commit;`);
    }
  });
}

it("keeps the page when the first sign-in comes before its removal", async () => {
  await withPage(async ({ observer, a, b }) => {
    await beginAsPerson(a);
    expect(await a.json(claim)).toBe(true);
    await beginAsAdmin(b);
    const waiting = b.json(remove());
    await waitForLock(observer, b);
    // Nobody sees a moment without the page.
    expect(await state(observer)).toMatchObject({ visible: true });
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "conflict" });
    await b.execute("commit;");
    expect(await state(observer)).toEqual({
      account: true,
      visible: true,
      profiles: 1,
      links: 0,
    });
  });
});

it("gives a new profile when the page is removed before the first sign-in", async () => {
  await withPage(async ({ observer, a, b }) => {
    await beginAsAdmin(a);
    expect(await a.json(remove())).toMatchObject({ ok: true, changed: true });
    await beginAsPerson(b);
    const waiting = b.json(claim);
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toBe(true);
    await b.execute("commit;");
    expect(await state(observer)).toEqual({
      account: false,
      visible: false,
      profiles: 1,
      links: 0,
    });
  });
});

it("refuses the first sign-in when the invitation is removed before it", async () => {
  await withPage(async ({ observer, a, b, version }) => {
    await beginAsAdmin(a);
    expect(await a.json(connect(version))).toMatchObject({ changed: true });
    await a.execute("commit;");
    await beginAsAdmin(a);
    expect(await a.json(removeInvitation())).toMatchObject({ ok: true });
    await beginAsPerson(b);
    const waiting = b.json(claim);
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toBe(false);
    await b.execute("commit;");
    expect(await state(observer)).toEqual({
      account: false,
      visible: false,
      profiles: 0,
      links: 0,
    });
  });
});

it("keeps a credit connected just before the first sign-in", async () => {
  await withPage(async ({ observer, a, b, version }) => {
    await beginAsAdmin(a);
    expect(await a.json(connect(version))).toMatchObject({ changed: true });
    await beginAsPerson(b);
    const waiting = b.json(claim);
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toBe(true);
    await b.execute("commit;");
    expect(await state(observer)).toMatchObject({ account: true, links: 1 });
  });
});

it.each([
  ["the first sign-in", beginAsPerson, claim, true],
  ["removing the page", beginAsAdmin, remove(), undefined],
] as const)(
  "refuses a credit for an invitation that has ended after %s",
  async (_name, begin, change, expected) => {
    await withPage(async ({ observer, a, b, version }) => {
      await begin(a);
      const changed = await a.json(change);
      if (expected !== undefined) expect(changed).toBe(expected);
      await beginAsAdmin(b);
      const waiting = b.json(connect(version));
      await waitForLock(observer, b);
      await a.execute("commit;");
      expect(await waiting).toEqual({ ok: false, code: "not_found" });
      await b.execute("commit;");
      expect(await state(observer)).toMatchObject({ links: 0 });
    });
  },
);

it("signs in without a deadlock while an article credits the page", async () => {
  await withPage(async ({ observer, a, b, articleId }) => {
    await beginAsActor(a);
    expect(
      await a.json(
        saveCommand(articleId, 1, randomUUID(), {
          ...DRAFT,
          contributors: [{ profileId: PAGE, role: "writer", displayOrder: 0 }],
        }),
      ),
    ).toMatchObject({ ok: true });
    // The save holds a key lock on the page, which the sign-in needs to change.
    await beginAsPerson(b);
    const waiting = b.json(claim);
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toBe(true);
    await b.execute("commit;");
    expect(await state(observer)).toMatchObject({
      account: true,
      visible: true,
    });
  });
});

it("makes account erasure retry instead of waiting behind a page change", async () => {
  await withPage(async ({ observer, a, b }) => {
    await beginAsAdmin(a);
    expect(await a.json(remove())).toMatchObject({ changed: true });
    await b.execute("begin;");
    await expect(
      b.execute(`delete from auth.users where id='${PERSON}';`),
    ).rejects.toThrow();
    await a.execute("commit;");
    expect(await state(observer)).toMatchObject({ visible: false });
  });
});
