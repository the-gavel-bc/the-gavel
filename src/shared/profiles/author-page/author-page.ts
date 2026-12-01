import { z } from "@/shared/validation/zod/zod";
import { isDraftUuid } from "@/shared/articles/draft-contract/draft-contract";

const uuid = z.custom<string>(isDraftUuid);
const version = z.number().int().min(1).max(2147483647);
const reviewVersion = z.string().regex(/^[a-f0-9]{64}$/u);
const slug = z.string().min(1).max(180);
const name = z.string().min(1).max(120);

export const authorPageFailureCodes = [
  "invalid_input",
  "forbidden",
  "not_found",
  "conflict",
  "request_conflict",
  "name_required",
  "not_connectable",
  // The result is unknown. Only the same request is safe to send again.
  "unavailable",
] as const;
const failure = z.strictObject({
  ok: z.literal(false),
  code: z.enum(authorPageFailureCodes),
});
export type AuthorPageFailure = z.infer<typeof failure>;

export const invitedPageSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    version,
    displayName: name.nullable(),
    slug: slug.nullable(),
    hasFormerPage: z.boolean(),
  }),
  failure,
]);
export type InvitedPage = z.infer<typeof invitedPageSchema>;

const invitation = {
  invitationId: uuid,
  expectedVersion: version,
  requestId: uuid,
};
export const invitedPageCommandSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("create"),
    ...invitation,
    // The administrator told the person first.
    personInformed: z.literal(true),
    reuse: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("remove"), ...invitation }),
]);
export type InvitedPageCommand = z.infer<typeof invitedPageCommandSchema>;
export const invitedPageChangeSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    version,
    changed: z.boolean(),
    replayed: z.boolean(),
    slug: slug.nullable(),
  }),
  failure,
]);
export type InvitedPageChange = z.infer<typeof invitedPageChangeSchema>;

// personId is a member's user ID, or the ID of an invitation with a page.
export const creditListQuerySchema = z
  .strictObject({
    personId: uuid,
    view: z.enum(["suggested", "search", "connected"]),
    query: z.string().trim().min(1).max(120).nullable(),
    after: z.strictObject({ name, id: uuid }).nullable(),
  })
  .refine((value) => (value.view === "search") === (value.query !== null));
export type CreditListQuery = z.infer<typeof creditListQuerySchema>;
const creditSummary = z.strictObject({
  id: uuid,
  displayName: name,
  articleCount: z.number().int().min(0),
});
export type CreditSummary = z.infer<typeof creditSummary>;
export const creditListSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    hasMore: z.boolean(),
    items: z.array(creditSummary).max(20),
  }),
  failure,
]);
export type CreditList = z.infer<typeof creditListSchema>;

export const creditArticlesQuerySchema = z.strictObject({
  creditId: uuid,
  afterId: uuid.nullable(),
});
export type CreditArticlesQuery = z.infer<typeof creditArticlesQuerySchema>;
const creditArticle = z.strictObject({
  id: uuid,
  title: z.string(),
  status: z.enum(["draft", "published", "archived"]),
  roles: z.array(z.enum(["writer", "editor", "creative"])).min(1),
});
export type CreditArticle = z.infer<typeof creditArticle>;
export const creditArticlesSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    displayName: name,
    version: reviewVersion,
    total: z.number().int().min(0),
    hasMore: z.boolean(),
    items: z.array(creditArticle).max(20),
  }),
  failure,
]);
export type CreditArticles = z.infer<typeof creditArticlesSchema>;

const credit = { personId: uuid, creditId: uuid, requestId: uuid };
export const creditCommandSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("connect"),
    ...credit,
    expectedVersion: reviewVersion,
  }),
  z.strictObject({ kind: z.literal("disconnect"), ...credit }),
]);
export type CreditCommand = z.infer<typeof creditCommandSchema>;
export const creditChangeSchema = z.union([
  z.strictObject({
    ok: z.literal(true),
    connected: z.boolean(),
    changed: z.boolean(),
    replayed: z.boolean(),
  }),
  failure,
]);
export type CreditChange = z.infer<typeof creditChangeSchema>;
