import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  type DatabaseSession,
  waitForLock,
} from "../database-session/database-session";
import {
  ACTOR,
  DRAFT,
  GUEST,
  PROFILE,
  beginAsActor,
} from "../draft-fixtures/draft-fixtures";
import {
  ADMIN,
  beginAsAdmin,
  saveCommand,
  withSaveFixtures,
} from "../save-fixtures/save-fixtures";

type Sessions = Parameters<Parameters<typeof withSaveFixtures>[0]>[0];
const connect = (version: string, user = ACTOR) =>
  `public.connect_author_credit('${user}'::uuid,'${GUEST}'::uuid,'${version}','${randomUUID()}'::uuid)`;
const disconnect = () =>
  `public.disconnect_author_credit('${ACTOR}'::uuid,'${GUEST}'::uuid,'${randomUUID()}'::uuid)`;
const version = (observer: DatabaseSession) =>
  observer.json<string>(
    `to_jsonb(private.credit_review_version('${GUEST}'::uuid))`,
  );
const linkedTo = (observer: DatabaseSession) =>
  observer.json<string | null>(
    `coalesce((select to_jsonb(page_profile_id) from private.profile_credit_links where credit_profile_id='${GUEST}'),'null'::jsonb)`,
  );
const credit = (role: "writer" | "editor") => ({
  ...DRAFT,
  contributors: [{ profileId: GUEST, role, displayOrder: 0 }],
});

// The guest is a typed credit, already used as the writer on one article.
async function withCredit(run: (sessions: Sessions) => Promise<void>) {
  await withSaveFixtures(async (sessions) => {
    const { observer, a, b, articleId } = sessions;
    try {
      await observer.execute(
        `insert into private.guest_credit_provenance(profile_id) values('${GUEST}');
         insert into public.article_contributors(article_id,profile_id,contribution_role) values('${articleId}','${GUEST}','writer');`,
      );
      await run(sessions);
    } finally {
      await Promise.all([a.close(), b.close()]);
      await observer.execute(
        `delete from private.profile_credit_links where credit_profile_id='${GUEST}';
         delete from private.profile_write_receipts where actor_user_id in ('${ACTOR}','${ADMIN}');
         delete from private.guest_credit_provenance where profile_id='${GUEST}';`,
      );
    }
  });
}

it("refuses a review that became old while an article save finished", async () => {
  await withCredit(async ({ observer, a, b, articleId }) => {
    const reviewed = await version(observer);
    await beginAsActor(a);
    expect(
      await a.json(saveCommand(articleId, 1, randomUUID(), credit("editor"))),
    ).toMatchObject({ ok: true });
    await beginAsAdmin(b);
    // The save holds the shared lock until it commits, so the review waits.
    const waiting = b.json(connect(reviewed));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "conflict" });
    await b.execute("commit;");
    expect(await linkedTo(observer)).toBeNull();
  });
});

it("does not deadlock with a save that already credits the profile", async () => {
  await withCredit(async ({ observer, a, b }) => {
    const reviewed = await version(observer);
    // Connecting takes the shared lock first. A save holds its key lock on the
    // profile before it waits for that lock.
    await a.execute(
      `begin;select id from public.profiles where id='${GUEST}' for key share;`,
    );
    await beginAsAdmin(b);
    expect(await b.json(connect(reviewed))).toMatchObject({
      ok: true,
      changed: true,
    });
    const waiting = a.execute(
      "select pg_advisory_xact_lock(72300320261106::bigint);",
    );
    await waitForLock(observer, a);
    await b.execute("commit;");
    await waiting;
    await a.execute("commit;");
    expect(await linkedTo(observer)).toBe(PROFILE);
  });
});

it("connects a credit to only one of two pages at once", async () => {
  await withCredit(async ({ observer, a, b }) => {
    const reviewed = await version(observer);
    await beginAsAdmin(a);
    expect(await a.json(connect(reviewed))).toMatchObject({ changed: true });
    await beginAsAdmin(b);
    const waiting = b.json(connect(reviewed, ADMIN));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "conflict" });
    await b.execute("commit;");
    expect(await linkedTo(observer)).toBe(PROFILE);
  });
});

it("applies a connection and its undo in order", async () => {
  await withCredit(async ({ observer, a, b }) => {
    await beginAsAdmin(a);
    expect(await a.json(connect(await version(observer)))).toMatchObject({
      changed: true,
    });
    await beginAsAdmin(b);
    const waiting = b.json(disconnect());
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toMatchObject({ ok: true, changed: true });
    await b.execute("commit;");
    expect(await linkedTo(observer)).toBeNull();
  });
});

it("refuses a connection when access is removed while it waits", async () => {
  await withCredit(async ({ observer, a, b }) => {
    const reviewed = await version(observer);
    await a.execute(
      "begin;select pg_advisory_xact_lock(72300320261107::bigint);",
    );
    await a.execute(
      `update public.memberships set active=false,revoked_at=now() where user_id='${ADMIN}';`,
    );
    await beginAsAdmin(b);
    const waiting = b.json(connect(reviewed));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "forbidden" });
    await b.execute("commit;");
    expect(await linkedTo(observer)).toBeNull();
  });
});

it("makes account erasure retry instead of waiting behind a connection", async () => {
  await withCredit(async ({ observer, a, b }) => {
    await beginAsAdmin(a);
    expect(await a.json(connect(await version(observer)))).toMatchObject({
      changed: true,
    });
    await b.execute("begin;");
    await expect(
      b.execute(`delete from auth.users where id='${ACTOR}';`),
    ).rejects.toThrow();
    await a.execute("commit;");
    expect(await linkedTo(observer)).toBe(PROFILE);
    expect(
      await observer.json(
        `(select to_jsonb(display_name) from public.profiles where id='${GUEST}')`,
      ),
    ).toBe("Synthetic Race Guest");
  });
});
