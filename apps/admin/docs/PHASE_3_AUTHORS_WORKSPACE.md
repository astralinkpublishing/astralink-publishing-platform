# Phase 03 — Authors & Record-First Workspace

## Overview

Phase 03 refines the **Author 360°** workspace into a calm, Finder/Mail-inspired master-detail flow while preserving every existing author, enquiry, portal binding, agreement, project, book, royalty, and support capability.

## Changed Files

- `src/features/authors/authorScope.ts` (new):
  - `sanitizeAuthorListPreview(author)`: strictly projects non-sensitive directory fields (`id`, `name`, `penName`, `title`, `plan`, `category`, `location`, `portalEmail`, `portalLinked`, `photo`, `displayOrder`, `showOnOurAuthors`) and omits `bankDetails`, `payoutInfo`, and any government-ID fields.
  - `scopeAuthorWorkspaceData(...)`: isolates `activeProject`, `projectAgreements`, `projectFiles`, `projectApprovals`, `projectRuns`, `projectIncludedCopies`, `projectShipments`, `projectCatalogue`, `projectRoyalties`, `projectSupport`, and `nextAction` strictly to the active project under the selected author, keeping author-level rollups separate and preventing cross-project or cross-author leakage.
- `src/features/authors/AuthorDialogs.tsx` (new):
  - `AuthorProfileDialog`: Phase 1 `Dialog` preserving full author creation & editing (identity, portrait ≤ 640px JPEG compression, protected bank/UPI details, public bio & ordering).
  - `NewEnquiryDialog`: Phase 1 `Dialog` for creating inbound enquiries.
  - `ProjectQuickInspector`: right-hand slide-over inspector drawer (`Sheet`) for fast per-book inspection (stage, editions, agreement, current proofs, print runs, shipments, royalties) without leaving Author 360°.
- `src/features/authors/AuthorsWorkspace.tsx` (updated):
  - **Three-pane desktop experience**: works alongside `AdminShell`'s compact rail with a sticky 336px searchable directory pane and right-hand Author 360° detail pane.
  - **Full-width focus mode**: desktop toggle (`Focus mode` / `Show directory`, persisted locally) hides the directory pane and exposes a quick `Switch author` selector.
  - **Single-pane tablet & mobile (< 1024px)**: renders either the directory or the selected record with clear **Back to directory** / **Back to enquiries** and **Switch author** controls.
  - **Fast search & filters**: searches author ID, name, pen name, primary and project book titles, authorized portal email, mobile number, plan, genre, and location; filters by portal linkage and multi-book status; hides directory reorder arrows behind an explicit `Order` toggle.
  - **Progressive disclosure**: concise identity header, derived `Next action`, active book/project switcher, compact `WorkflowBattery` progress with expandable `Disclosure` milestone breakdown (`AuthorProcessStrip`), collapsed-by-default protected bank/UPI disclosure, and focused `Overview`, `Books & Projects`, `Agreements`, `Activity`, and `Royalties & Support` tabs.
- `tests/authorScope.test.ts` (new): unit tests verifying multi-project switching isolation (`DEMO-A01` across `DEMO-P01` and `DEMO-P03`), cross-author project isolation (`DEMO-P02` blocked for `DEMO-A01`), and zero private data leakage in `sanitizeAuthorListPreview`.

## Acceptance Check Verification

1. **Multi-project switching & isolation**: `DEMO-A01` owns `DEMO-P01` ("The Quiet River") and `DEMO-P03` ("Little Discoveries"). Switching books in the **Active book scope** selector updates files, current proofs, editions, print runs, shipments, agreements, project activity, royalties, and support strictly to the chosen book.
2. **Privacy & permissions**: Directory previews no longer display `payoutInfo` or `bankDetails`. Bank/UPI coordinates remain inside a collapsed-by-default disclosure in the `Overview` tab and in `AuthorProfileDialog`.
3. **Preserved workflows**: Author creation, profile edit, photo compression, Google portal email binding (`onBindAuthorPortalEmail` sync), WhatsApp invite, copy portal link, directory ordering, enquiry creation/update/conversion, agreement deep-links, and royalty/support access all work as before.

## Preview Instructions

1. Open the Admin app (`#/authors` or `#/authors/DEMO-A01`).
2. Test desktop three-pane navigation, search/filters, **Focus mode** toggle, **Quick inspect** drawer, and **Add / Edit profile** dialogs.
3. On `DEMO-A01`, switch between **The Quiet River (`DEMO-P01`)** and **Little Discoveries (`DEMO-P03`)** and verify that Files, Proofs, Agreements, Activity, Royalties, and Support remain isolated per book.
4. Resize below `1024px` to confirm single-pane directory → detail navigation with **Back to directory** and **Switch author**.

## Environment & Remaining Scope

- **Branch / Commit**: Workspace runs in AI Studio preview environment without a `.git` repository; no merge, live deployment, or Firestore rule change was performed.
- **Next Phase (awaiting owner approval)**: Phase 04 — Publishing journey & battery progress.
