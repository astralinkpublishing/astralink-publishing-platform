# Astralink Admin 30 — Book-Centric Projects Redesign Report

## 1. Completed Functionality

- **Strict Module Boundaries:** Removed Author profile cards, Agreements & contract forms, Payments & commercial panels, Royalties, CRM/enquiries, account management, integration status blocks, and technical admin controls from the Projects UI. Underlying models, Firestore rules, backend APIs, and sibling modules (Authors, Agreements, Commercial, Books, Royalties, Support, Author Portal) remain intact.
- **Clean Projects Directory:** Displays only book cover thumbnail, book title, author name (simple reference), current stage, actual progress (`X of 6 stages`), pending action, and expected completion date (when recorded). Clicking any book opens its independent full-width workspace.
- **Six-Stage Primary Navigation (Single Flat Layer):** Replaced the 28-tab / 6-group ERP navigation with six dedicated, independent full-width stages:
  1. **Manuscript** — Upload/receive submissions, open/download files, request corrections, upload revisions, approve final manuscript, collapsible history.
  2. **Book Cover** — Prominent visual cover artwork frame (with instant local image preview), author cover requirements & references, upload/revise cover designs, send for author approval, show approval or requested changes, collapsible design history.
  3. **Book Draft** — Customizable part-by-part book draft workspace (`Part 1 — Pages 1–30`, etc., customizable count/labels/page ranges), per-part upload, send for approval, author feedback, revised upload (automatically invalidates prior approval so fresh approval is required), approval progress (`X of Y parts approved`), collapsible per-part history.
  4. **ISBN** — Required book details summary and separate per-edition ISBN workflow (`Paperback`, `Hardcover`, `Ebook`) with `Prepare book information`, `Mark application submitted`, `Record received ISBN` (ISBN-13 validation), and `Notify author`.
  5. **Final Approval** — Final cover visual, complete book PDF status, plain-language checklist of pending corrections and behind-the-scenes mandatory safeguards (agreement execution, payment check, stale approvals), author's final approval status, and `"Send final book for approval"` action.
  6. **Publishing** — Four clear milestones (`Ready for printing`, `Printing`, `Published`, `Available online`), verified online purchase links, and a single handoff link to **Books** for print runs, stock, author copies, and dispatch.
- **Legacy Route Compatibility:** Existing links (`#/projects/:id/overview`, `/files`, `/proofs`, `/editions`, `/editing`, `/typesetting`, `/printing`, `/agreements`, `/payment`, etc.) map cleanly to their matching stage in the six-stage workspace.
- **Calm Design & Natural Language:** Applied the `#FAFAF8` / `#F8F8F8` / `#E9E9E9` / `#0A2A66` / `#CE6C2F` / `#242A30` / `#EAEAEA` visual palette, `32–34px` / `20–22px` / `15–16px` / `15px` / `13–14px` typographic scale, Lucide icons, and plain human language throughout.

## 2. Missing Backend Requirements (Honest Service Boundaries)

The UI intentionally avoids faking production approvals, automatic ISBN allocation, or live author notifications where backend services do not yet exist:

1. **Part-Wise Book Draft Persistence & Author Portal Sync:**
   - Current backend (`server/ppms/*` & `PublishingOperationsAdapter`) tracks a single project-level `interior_layout` + `author_proof` milestone rather than per-part draft records (`partId`, `label`, `pageRange`, `fileId`, `version`, `status`, `authorFeedback`).
   - Required backend addition: Firestore subcollection or structured document array under `projects/{projectId}/draft_parts/{partId}` with server-side version invalidation on revision upload and Author Portal projection so authors can review and approve individual parts.
2. **Per-Edition ISBN Number Storage & Application Lifecycle:**
   - Current project schema only stores `edition.isbnStatus: 'not_recorded' | 'reviewed_demo'`.
   - Required backend addition: Persist `bookInfoPrepared`, `applicationStatus` (`not_started` | `submitted` | `received`), validated `isbn13`, `submittedAt`, `receivedAt`, and audit actor per edition on `projects/{projectId}` (and sync verified ISBN to `books/{bookId}`).
3. **Live Author Notifications:**
   - No live outbound email/push/portal notification transport is currently wired for ISBN receipt, cover proofs, or per-part draft requests.
   - Required backend addition: Server-side notification dispatcher (email + Author Portal inbox entry) triggered when a publisher sends a cover, draft part, final book package, or ISBN update.
