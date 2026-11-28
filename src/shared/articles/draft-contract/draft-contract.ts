import { draftJsonbByteLength } from "./draft-json";
import { isValidDraftLink } from "./draft-link";
import {
  isCalendarDate,
  publicationDateError,
} from "../publication-date/publication-date";
export { draftJsonbByteLength, isValidDraftLink };

/** Keep older articles editable while preventing their credit count from growing. */
export const MAX_CONTRIBUTORS = 5;
export function draftContributorLimit(savedCount = 0): number {
  return Math.max(MAX_CONTRIBUTORS, savedCount);
}

export type DraftMark =
  { type: "bold" | "italic" } | { type: "link"; attrs: { href: string } };
export type DraftInline =
  { type: "text"; text: string; marks?: DraftMark[] } | { type: "hardBreak" };
export type DraftParagraph = { type: "paragraph"; content?: DraftInline[] };
export type DraftBlock =
  | DraftParagraph
  | {
      type: "image";
      attrs: {
        assetId: string;
        alt: string;
        caption: string | null;
        /** Optional photo credit, shown after the caption. */
        credit?: string | null;
        /** Optional uploaded file name, shown only in the editor. */
        name?: string | null;
      };
    }
  | { type: "heading"; attrs: { level: 2 | 3 }; content?: DraftInline[] }
  | { type: "blockquote"; content: DraftBlock[] }
  | { type: "bulletList"; content: DraftListItem[] }
  | { type: "orderedList"; attrs: { start: number }; content: DraftListItem[] };
export type DraftListItem = {
  type: "listItem";
  content: [DraftParagraph, ...DraftBlock[]];
};
export type DraftDocument = {
  format: "gavel-draft";
  version: 1 | 2;
  document: { type: "doc"; content: DraftBlock[] };
};
export type DraftContributor = {
  profileId: string;
  role: "writer" | "editor" | "creative";
  displayOrder: number;
};
export type DraftInput = {
  schemaVersion: 1;
  title: string;
  sectionId: string;
  excerpt: string | null;
  content: DraftDocument | null;
  seoKeyphrase: string | null;
  metaDescription: string | null;
  categoryIds: string[];
  tagIds: string[];
  contributors: DraftContributor[];
  /** YYYY-MM-DD in Eastern time; absent or null means the day it is published. */
  publicationDate?: string | null;
};
export const DRAFT_ERROR_CODES = [
  "invalid_input",
  "unsupported_content",
  "forbidden",
  "not_found",
  "conflict",
  "slug_conflict",
  "request_conflict",
  "rate_limited",
  "unavailable",
  "retryable",
] as const;
export type DraftErrorCode = (typeof DRAFT_ERROR_CODES)[number];
export type DraftFailure = {
  ok: false;
  code: DraftErrorCode;
  fieldErrors?: Record<string, string>;
};
export type DraftWriteResult =
  | DraftFailure
  | {
      ok: true;
      articleId: string;
      version: number;
      updatedAt: string;
      replayed: boolean;
      changed: boolean;
    };
export type DraftCheckResult = DraftFailure | { ok: true; value: DraftInput };
export type CreateDraftCommand = { requestId: string; draft: DraftInput };
export type SaveDraftCommand = CreateDraftCommand & {
  articleId: string;
  expectedVersion: number;
};

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);
function keys(
  value: JsonObject,
  required: string[],
  optional: string[] = [],
): boolean {
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every(
      (key) => required.includes(key) || optional.includes(key),
    )
  );
}
const integer = (value: unknown, min: number): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= 2147483647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
export const isDraftUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
// Match private.is_safe_draft_scalar. Keep interior tabs and line breaks.
const EDGE_SPACE =
  /^[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]|[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/u;
const UNSAFE_SCALAR =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
export function hasUnsafeEditorialText(value: string): boolean {
  return UNSAFE_SCALAR.test(value);
}

// A lone surrogate cannot be stored in jsonb, so reject it before the save.
function isWellFormed(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}

function scalar(
  value: unknown,
  max: number,
  nullable: boolean,
  rejectUnsafeText: boolean,
): boolean {
  return (
    (nullable && value === null) ||
    (typeof value === "string" &&
      Array.from(value).length >= 1 &&
      Array.from(value).length <= max &&
      !EDGE_SPACE.test(value) &&
      isWellFormed(value) &&
      (!rejectUnsafeText || !hasUnsafeEditorialText(value)))
  );
}

export function hasValidDraftImageText(
  alt: unknown,
  caption: unknown,
  rejectUnsafeText = true,
  credit: unknown = null,
  name: unknown = null,
): boolean {
  return (
    scalar(alt, 240, false, rejectUnsafeText) &&
    scalar(caption, 500, true, rejectUnsafeText) &&
    scalar(credit, 240, true, rejectUnsafeText) &&
    scalar(name, 200, true, rejectUnsafeText)
  );
}

export function draftMetadataErrors(
  value: Record<string, unknown>,
  rejectUnsafeText = true,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!scalar(value.title, 240, false, rejectUnsafeText))
    errors.title =
      "Enter 1–240 characters. Remove edge whitespace and control characters.";
  if (!isDraftUuid(value.sectionId)) errors.sectionId = "Select a section.";
  for (const [field, max] of [
    ["excerpt", 600],
    ["seoKeyphrase", 160],
    ["metaDescription", 320],
  ] as const)
    if (!scalar(value[field], max, true, rejectUnsafeText))
      errors[field] =
        `Use up to ${max} characters. Remove edge whitespace and control characters, or leave this field empty.`;
  const dateError = publicationDateError(value.publicationDate);
  if (dateError) errors.publicationDate = dateError;
  return errors;
}

function hasValidDraftMetadata(
  value: JsonObject,
  rejectUnsafeText: boolean,
): value is JsonObject &
  Pick<
    DraftInput,
    "title" | "sectionId" | "excerpt" | "seoKeyphrase" | "metaDescription"
  > {
  return Object.keys(draftMetadataErrors(value, rejectUnsafeText)).length === 0;
}

export function isValidDraftDocument(
  value: unknown,
): value is DraftDocument | null {
  return validateDraftDocument(value, false);
}

export function isValidDraftDocumentForWrite(value: unknown): boolean {
  return validateDraftDocument(value, true);
}

function validateDraftDocument(
  value: unknown,
  rejectUnsafeText: boolean,
): value is DraftDocument | null {
  if (value === null) return true;
  const bytes = draftJsonbByteLength(value);
  if (
    bytes === null ||
    bytes > 1048576 ||
    !isObject(value) ||
    !keys(value, ["format", "version", "document"]) ||
    value.format !== "gavel-draft" ||
    (value.version !== 1 && value.version !== 2)
  )
    return false;
  const stack: {
    node: unknown;
    kind: "root" | "block" | "item" | "inline";
    depth: number;
  }[] = [{ node: value.document, kind: "root", depth: 1 }];
  let nodes = 0;
  const imageIds = new Set<string>();
  while (stack.length) {
    const { node, kind, depth } = stack.pop()!;
    if (++nodes > 5000 || depth > 16 || !isObject(node)) return false;
    const type = node.type;
    if (typeof type !== "string") return false;
    if (
      (kind === "root" && type !== "doc") ||
      (kind === "block" &&
        ![
          "paragraph",
          "heading",
          "blockquote",
          "bulletList",
          "orderedList",
          ...(value.version === 2 ? ["image"] : []),
        ].includes(String(type))) ||
      (kind === "item" && type !== "listItem") ||
      (kind === "inline" && type !== "text" && type !== "hardBreak")
    )
      return false;
    if (type === "hardBreak") {
      if (!keys(node, ["type"])) return false;
      continue;
    }
    if (type === "image") {
      if (
        !keys(node, ["type", "attrs"]) ||
        !isObject(node.attrs) ||
        !keys(node.attrs, ["assetId", "alt", "caption"], ["credit", "name"]) ||
        !isDraftUuid(node.attrs.assetId) ||
        !hasValidDraftImageText(
          node.attrs.alt,
          node.attrs.caption,
          rejectUnsafeText,
          node.attrs.credit ?? null,
          node.attrs.name ?? null,
        ) ||
        imageIds.has(node.attrs.assetId.toLowerCase())
      )
        return false;
      imageIds.add(node.attrs.assetId.toLowerCase());
      continue;
    }
    if (type === "text") {
      if (
        !keys(node, ["type", "text"], ["marks"]) ||
        typeof node.text !== "string" ||
        !node.text.length
      )
        return false;
      if (Object.hasOwn(node, "marks")) {
        if (!Array.isArray(node.marks) || node.marks.length > 3) return false;
        const seen = new Set<string>();
        for (const mark of node.marks) {
          if (
            !isObject(mark) ||
            typeof mark.type !== "string" ||
            seen.has(mark.type)
          )
            return false;
          seen.add(mark.type);
          if (mark.type === "link") {
            if (
              (rejectUnsafeText && hasUnsafeEditorialText(node.text)) ||
              !keys(mark, ["type", "attrs"]) ||
              !isObject(mark.attrs) ||
              !keys(mark.attrs, ["href"]) ||
              !isValidDraftLink(mark.attrs.href)
            )
              return false;
          } else if (
            !["bold", "italic"].includes(mark.type) ||
            !keys(mark, ["type"])
          )
            return false;
        }
      }
      continue;
    }
    const inline = type === "paragraph" || type === "heading";
    const attrs = type === "heading" || type === "orderedList";
    if (
      !keys(
        node,
        inline
          ? attrs
            ? ["type", "attrs"]
            : ["type"]
          : attrs
            ? ["type", "attrs", "content"]
            : ["type", "content"],
        inline ? ["content"] : [],
      )
    )
      return false;
    if (attrs) {
      if (!isObject(node.attrs)) return false;
      if (
        type === "heading"
          ? !keys(node.attrs, ["level"]) ||
            ![2, 3].includes(Number(node.attrs.level)) ||
            typeof node.attrs.level !== "number"
          : !keys(node.attrs, ["start"]) || !integer(node.attrs.start, 1)
      )
        return false;
    }
    if (!Object.hasOwn(node, "content")) continue;
    if (!Array.isArray(node.content) || (!inline && !node.content.length))
      return false;
    if (
      type === "listItem" &&
      (!isObject(node.content[0]) || node.content[0].type !== "paragraph")
    )
      return false;
    if (nodes + stack.length + node.content.length > 5000) return false;
    for (const child of node.content)
      stack.push({
        node: child,
        kind: inline
          ? "inline"
          : type === "bulletList" || type === "orderedList"
            ? "item"
            : "block",
        depth: depth + 1,
      });
  }
  return true;
}

export function checkDraftInput(value: unknown): DraftCheckResult {
  return parseDraftInput(value, true);
}

// Accept legacy text in stored drafts and commands that may replay a receipt.
export function checkDraftStructure(value: unknown): DraftCheckResult {
  return parseDraftInput(value, false);
}

function parseDraftInput(
  value: unknown,
  rejectUnsafeText: boolean,
): DraftCheckResult {
  const invalid: DraftFailure = { ok: false, code: "invalid_input" };
  const bytes = draftJsonbByteLength(value);
  if (
    bytes === null ||
    bytes > 1100000 ||
    !isObject(value) ||
    !keys(
      value,
      [
        "schemaVersion",
        "title",
        "sectionId",
        "excerpt",
        "content",
        "seoKeyphrase",
        "metaDescription",
        "categoryIds",
        "tagIds",
        "contributors",
      ],
      ["publicationDate"],
    ) ||
    value.schemaVersion !== 1
  )
    return invalid;
  if (!hasValidDraftMetadata(value, rejectUnsafeText)) return invalid;
  const sortedIds: string[][] = [];
  for (const [field, cap] of [
    ["categoryIds", 32],
    ["tagIds", 64],
  ] as const) {
    const ids = value[field];
    if (!Array.isArray(ids) || ids.length > cap || !ids.every(isDraftUuid))
      return invalid;
    const canonical = ids.map((id) => id.toLowerCase());
    if (new Set(canonical).size !== ids.length) return invalid;
    sortedIds.push(canonical.sort());
  }
  if (!Array.isArray(value.contributors) || value.contributors.length > 32)
    return invalid;
  const contributors: DraftContributor[] = [];
  const pairs = new Set<string>();
  for (const credit of value.contributors) {
    if (
      !isObject(credit) ||
      !keys(credit, ["profileId", "role", "displayOrder"]) ||
      !isDraftUuid(credit.profileId) ||
      typeof credit.role !== "string" ||
      !["writer", "editor", "creative"].includes(credit.role) ||
      !integer(credit.displayOrder, 0)
    )
      return invalid;
    const profileId = credit.profileId.toLowerCase();
    const pair = profileId + ":" + credit.role;
    if (pairs.has(pair)) return invalid;
    pairs.add(pair);
    contributors.push({
      profileId,
      role: credit.role as DraftContributor["role"],
      displayOrder: credit.displayOrder,
    });
  }
  if (
    value.content !== null &&
    isObject(value.content) &&
    (value.content.format !== "gavel-draft" ||
      (value.content.version !== 1 && value.content.version !== 2))
  )
    return { ok: false, code: "unsupported_content" };
  if (
    value.publicationDate !== undefined &&
    value.publicationDate !== null &&
    !isCalendarDate(value.publicationDate)
  )
    return invalid;
  if (!validateDraftDocument(value.content, rejectUnsafeText)) return invalid;
  contributors.sort((a, b) =>
    a.profileId < b.profileId
      ? -1
      : a.profileId > b.profileId
        ? 1
        : a.role < b.role
          ? -1
          : a.role > b.role
            ? 1
            : 0,
  );
  return {
    ok: true,
    value: {
      schemaVersion: 1,
      title: value.title as string,
      sectionId: value.sectionId.toLowerCase(),
      excerpt: value.excerpt as string | null,
      content: value.content,
      seoKeyphrase: value.seoKeyphrase as string | null,
      metaDescription: value.metaDescription as string | null,
      categoryIds: sortedIds[0],
      tagIds: sortedIds[1],
      contributors,
      // Stripped when absent so the canonical form (and fingerprints) of
      // older clients' payloads do not change.
      ...(typeof value.publicationDate === "string"
        ? { publicationDate: value.publicationDate }
        : {}),
    },
  };
}
