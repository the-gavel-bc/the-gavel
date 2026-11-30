import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  type DatabaseSession,
  waitForLock,
} from "../database-session/database-session";
import {
  ADMIN,
  beginAsAdmin,
  withSaveFixtures,
} from "../save-fixtures/save-fixtures";

type Sessions = Parameters<Parameters<typeof withSaveFixtures>[0]>[0];
const send = (requestId: string, subject = "Synthetic race") =>
  `public.submit_reader_message('${requestId}'::uuid,'question','Race Reader','race@example.com','${subject}','Synthetic message.')`;
const setClosed = (id: string, version: number, closed = true) =>
  `public.set_reader_message_closed('${id}'::uuid,${version},${closed})`;
const remove = (id: string, version: number) =>
  `public.delete_reader_message('${id}'::uuid,${version})`;
const beginAsServer = (session: DatabaseSession) =>
  session.execute("begin;set local role service_role;");

// The caps count every stored message, so these need an empty table.
async function withInbox(run: (sessions: Sessions) => Promise<void>) {
  await withSaveFixtures(async (sessions) => {
    const { observer, a, b } = sessions;
    if (
      await observer.json<boolean>(
        "exists(select 1 from private.reader_messages)",
      )
    )
      throw new Error("Reader messages exist; refusing to change local data.");
    try {
      await run(sessions);
    } finally {
      await Promise.all([a.close(), b.close()]);
      await observer.execute(
        "delete from private.reader_messages where sender_email='race@example.com';",
      );
    }
  });
}
async function seed(observer: DatabaseSession, count = 1) {
  const id = randomUUID();
  await observer.execute(`insert into private.reader_messages(id,request_id,kind,sender_name,sender_email,subject,body)
    select case when n=1 then '${id}'::uuid else gen_random_uuid() end,gen_random_uuid(),
      'question','Race Reader','race@example.com','Seeded','Synthetic message.' from generate_series(1,${count}) n;`);
  return id;
}
const stored = (observer: DatabaseSession) =>
  observer.json<number>("(select count(*) from private.reader_messages)");

it("stores one message when the same form is sent twice at once", async () => {
  await withInbox(async ({ observer, a, b }) => {
    const requestId = randomUUID();
    await beginAsServer(a);
    expect(await a.json(send(requestId))).toEqual({
      ok: true,
      replayed: false,
    });
    await beginAsServer(b);
    const second = b.json(send(requestId));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await second).toEqual({ ok: true, replayed: true });
    await b.execute("commit;");
    expect(await stored(observer)).toBe(1);
  });
});

it("gives the last place under the cap to only one of two messages", async () => {
  await withInbox(async ({ observer, a, b }) => {
    await seed(observer, 4);
    await beginAsServer(a);
    expect(await a.json(send(randomUUID()))).toMatchObject({ ok: true });
    await beginAsServer(b);
    const second = b.json(send(randomUUID()));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await second).toEqual({ ok: false, code: "rate_limited" });
    await b.execute("commit;");
    expect(await stored(observer)).toBe(5);
  });
});

it("asks for a retry instead of queueing for long, and stores nothing", async () => {
  await withInbox(async ({ observer, a, b }) => {
    await beginAsServer(a);
    await a.json(send(randomUUID()));
    await beginAsServer(b);
    expect(await b.json(send(randomUUID()))).toEqual({
      ok: false,
      code: "retryable",
    });
    await b.execute("commit;");
    await a.execute("commit;");
    expect(await stored(observer)).toBe(1);
  });
});

it.each([
  ["a close", setClosed, remove, "conflict", 1],
  ["a deletion", remove, setClosed, "not_found", 0],
] as const)(
  "%s that comes first decides the other change",
  async (_name, first, second, code, left) => {
    await withInbox(async ({ observer, a, b }) => {
      const id = await seed(observer);
      await beginAsAdmin(a);
      expect(await a.json(first(id, 1))).toMatchObject({ ok: true });
      await beginAsAdmin(b);
      const waiting = b.json(second(id, 1));
      await waitForLock(observer, b);
      await a.execute("commit;");
      expect(await waiting).toEqual({ ok: false, code });
      await b.execute("commit;");
      expect(await stored(observer)).toBe(left);
    });
  },
);

it("refuses a change when the caller's access is removed while it waits", async () => {
  await withInbox(async ({ observer, a, b }) => {
    const id = await seed(observer);
    await a.execute(
      `begin;update public.memberships set active=false,revoked_at=now() where user_id='${ADMIN}';`,
    );
    await beginAsAdmin(b);
    const waiting = b.json(remove(id, 1));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "forbidden" });
    await b.execute("commit;");
    expect(await stored(observer)).toBe(1);
  });
});

const cleanup = "public.delete_expired_reader_messages(1000)";
// Closed long enough ago to delete. Once reopened, it is kept until a year
// after it arrived.
async function seedExpired(observer: DatabaseSession) {
  const id = await seed(observer);
  await observer.execute(
    `update private.reader_messages set created_at=now()-interval '100 days',closed_at=now()-interval '91 days' where id='${id}';`,
  );
  return id;
}

it("skips a message that staff are reopening, then keeps it", async () => {
  await withInbox(async ({ observer, a, b }) => {
    const id = await seedExpired(observer);
    await beginAsAdmin(a);
    expect(await a.json(setClosed(id, 1, false))).toMatchObject({ ok: true });
    // Returns at once: it does not wait for the staff change.
    await beginAsServer(b);
    expect(await b.json(cleanup)).toEqual({ ok: true, deleted: 0 });
    await b.execute("commit;");
    await a.execute("commit;");
    await beginAsServer(b);
    expect(await b.json(cleanup)).toEqual({ ok: true, deleted: 0 });
    await b.execute("commit;");
    expect(await stored(observer)).toBe(1);
  });
});

it("tells staff a message is gone when cleanup comes first", async () => {
  await withInbox(async ({ observer, a, b }) => {
    const id = await seedExpired(observer);
    await beginAsServer(a);
    expect(await a.json(cleanup)).toEqual({ ok: true, deleted: 1 });
    await beginAsAdmin(b);
    const waiting = b.json(setClosed(id, 1, false));
    await waitForLock(observer, b);
    await a.execute("commit;");
    expect(await waiting).toEqual({ ok: false, code: "not_found" });
    await b.execute("commit;");
    expect(await stored(observer)).toBe(0);
  });
});

it("lets only one of two cleanups at once delete a message", async () => {
  await withInbox(async ({ observer, a, b }) => {
    await seedExpired(observer);
    await beginAsServer(a);
    expect(await a.json(cleanup)).toEqual({ ok: true, deleted: 1 });
    await beginAsServer(b);
    expect(await b.json(cleanup)).toEqual({ ok: true, deleted: 0 });
    await b.execute("commit;");
    await a.execute("commit;");
    expect(await stored(observer)).toBe(0);
  });
});
