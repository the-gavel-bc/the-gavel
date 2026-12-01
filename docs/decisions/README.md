# Architecture decision records

Use a short record for significant decisions, such as framework choice, authentication, storage, or an API compatibility policy. Routine implementation details do not need a record.

Copy [template.md](template.md) to `0001-descriptive-title.md`, increasing the number for each new record. Mark proposed decisions clearly; preserve accepted records and link replacements when a decision changes.

## Index

- [0001: Use a server-first Next.js, Vercel, and Supabase architecture](0001-server-first-nextjs-vercel-supabase.md) — Accepted
- [0002: Standardize the application foundation](0002-foundation-tooling.md) — Accepted

- [0003: Enforce trusted identity alongside membership](0003-trusted-membership-identity.md) — Accepted

- [0004: Wait for dependency audit remediation](0004-wait-for-dependency-audit-remediation.md) — Superseded by 0005

- [0005: Temporarily ignore the development braces advisory in CI](0005-temporary-ci-audit-exception.md) — Retired (2026-10-23)

- [0006: Store structured content behind a closed write boundary](0006-content-foundation-storage-boundary.md) — Accepted; data-only storage implemented

- [0007: Use a constrained editor and atomic private draft mutations](0007-private-draft-editor-and-mutations.md) — Accepted; validators and draft create/save implemented; editor pending

- [0008: Use checked editorial lifecycle operations](0008-checked-editorial-lifecycle.md) — Accepted for Phase 4 planning; implementation pending

- [0009: Promote validated private images on the server](0009-private-image-promotion-and-retention.md) — Accepted for Phase 4 Task 3

- [0010: Use private native lexeme indexes with live labels](0010-private-search-lexeme-indexes.md) — Accepted for Phase 5 Task 16; public search endpoint pending

- [0011: Admit public search inside the database](0011-database-public-search-admission.md) — Accepted for Phase 5 Task 17; hosted timeout/capacity proof pending
- [0012: Editor role and review as draft state](0012-editor-role-and-review-state.md) — Accepted
- [0013: Publication date as an optional Eastern calendar date](0013-publication-date.md) — Accepted
- [0014: Decisions from the code reviews](0014-review-follow-up-decisions.md) — Accepted
- [0015: Import demo articles through a service-only database function](0015-demo-article-import.md) — Accepted
- [0016: Resize public images on request](0016-resize-public-images-on-request.md) — Accepted
- [0017: Save reader messages through a server-only database function](0017-reader-message-submission.md) — Accepted; implemented and live
- [0018: Link credits to author pages without changing them](0018-author-credit-links.md) — Accepted; credit links and pages before sign-in live; Members screens implemented
