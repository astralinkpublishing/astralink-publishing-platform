# Astralink Admin 30 — Batch 2 Engineering Handover
## Author Submission & Publishing Automation

**Repository:** `ASTRALINK-ADMIN-30` (`astralink-admin@0.12.0`)  
**Scope:** Extend Publishing Management workspace for upcoming Author Portal integration while preserving existing Publishing workflows and all 13 M04 Bookstore Management modules untouched.  
**Status:** Frontend workflows, domain contracts, validation guardrails, idempotent automation engine, and unit tests implemented and verified in preview/synthetic mode. Live backend upload transport, external notification delivery, and standalone Author Portal integration remain deferred to backend wiring.

---

## 1. Completed Modules

1. **Manuscript Submission Management** (`ProjectsWorkspace` → `Files & versions` tab)
2. **Author Profile Self-Service Review & Optional Photo Crop** (`AuthorsWorkspace` → `Profile updates & photo` tab inside Author 360°)
3. **Author Cover Design Brief & Reference Samples** (`ProjectsWorkspace` → `Design & Proofs` tab, strictly separated from final publisher design proofs)
4. **Project Communication** (`ProjectsWorkspace` → `Discussions` tab, Author-Visible vs Private Internal Team Notes)
5. **Central Author Submission Queue** (`Today` → `Author submissions` contextual subnav at `#/dashboard/submissions`)
6. **Workflow Automation Foundation** (8-event idempotent automation engine with task deduplication and zero auto-approval)
7. **Policy-Governed Submission Settings** (`Settings` → `Author submission policy & guardrails`)
8. **Automated Test Suite** (`tests/authorSubmissionsAutomation.test.ts`)

---

## 2. Implemented Functionality

### Manuscript Submission Management
- Supports **Direct File Upload** (drag-and-drop + picker) and **External HTTPS Link Submission** (Google Drive, Dropbox, OneDrive/SharePoint, Box, WeTransfer, and general HTTPS links).
- Enforces the exact **20 MB (`20,000,000` bytes)** per-file direct upload cap for **DOCX, PDF, and TXT** files. Files exceeding `20,000,000` bytes are rejected with a one-click prompt to switch to External HTTPS Link submission.
- Displays file name, byte size, format, submission date, author, project, submission notes, editorial assignee, and version history.
- Provides in-app file preview modal, synthetic download receipt action, safe `rel="noopener noreferrer"` external link opening (never auto-downloads external URLs), external link accessibility status (`Accessible`, `Requires Access`, `Unchecked`, `Broken`), editorial review start, revision requests with feedback, and manual final manuscript approval linked directly into existing `Project.versions` and `selectFinal`.

### Author Profile Management
- Supports author self-service public profile updates: **pen name**, **biography**, **public author introduction**, **public visibility toggle** (`showOnOurAuthors`), and **optional profile photograph** (never mandatory).
- Accepts **JPG, PNG, and WebP** within **20,000,000 bytes** when an author opts to upload/replace a photo.
- Includes an interactive **Image Preview & Crop** workbench (1:1 / 4:5 aspect toggle, zoom `1.0x–2.4x`, horizontal/vertical pan) paired with an `ImageOptimizationPipelineContract` prepared for future server-side WebP resizing and thumbnail variants (`160x160`, `400x400`, `800x800`).
- Supports **Approve**, **Request Changes**, and **Reject** editorial decisions with complete profile update history.
- Enforces strict privacy isolation: `extractPublicAuthorSyncPayload` exposes only approved public fields; email, phone, portal email, agreements, and bank details remain private and untouched.

### Author Cover Design Brief
- Captures optional author preferences before cover design begins: concept & description, preferred design style, colors, typography preferences, cover title & subtitle requirements, front & back cover instructions, additional instructions, multiple reference file attachments (**JPG, PNG, WebP, PDF** ≤ 20 MB each), external HTTPS reference links, assigned designer, revision history, acknowledgment, and clarification requests.
- Strictly separated from final publisher-created cover files (`front_cover`, `print_cover`) and the existing `Current-version proof approvals` workflow (`requestProof`, `simulateProofDecision`).

### Central Submission Queue
- Consolidated Publishing Management queue at `#/dashboard/submissions` projecting all 7 required categories:
  1. New manuscript submissions (`new_manuscript`)
  2. Revised manuscripts (`revised_manuscript`)
  3. Cover design briefs (`cover_brief`)
  4. Cover reference attachments (`cover_references`)
  5. Profile update requests (`profile_update`)
  6. External links requiring access (`external_link_access`)
  7. Pending author responses (`pending_author_response`)
- Provides KPI summary cards, search, category/status/assignee filters, sorting (`Newest`, `Oldest`, `High priority`), pagination, inline assignee reassignment, deep links back to `#/projects/<id>/<tab>` and `#/authors/<id>`, plus live automation notification and execution logs.

### Project Communication
- Project-linked `Discussions` tab supporting `manuscript`, `cover_design`, `clarification`, `revision_feedback`, and `general` topics.
- Unmistakable visual and structural separation between **Author-Visible Messages** and **Internal Team Notes (Private)**.
- `getAuthorVisibleMessages(messages, projectId)` strictly filters out `internal_only` notes; author-authored messages are always forced to `author_visible`.
- Supports attachment references (≤ 20 MB), validated HTTPS link references, unread indicators, and mark-read actions.

### Workflow Automation Foundation
- Deterministic, pure, idempotent `dispatchAutomationEvent` engine processing all 8 automation events:
  - `manuscript_submitted` → creates `editorial_review` task (deduplicated) + notifies editorial team
  - `revised_manuscript_submitted` → reopens/updates existing `editorial_review` task without creating duplicates
  - `cover_brief_submitted` → creates `cover_design` task (deduplicated) + notifies design team
  - `cover_references_updated` → notifies assigned designer
  - `profile_update_submitted` → queues profile review request + notifies editorial operations
  - `external_link_inaccessible` → queues access request notification to author
  - `revision_requested` → notifies author + updates active project stage to `revision_required`
  - `submission_approved` → advances non-publishing workflow milestone when permitted (never sets `publishedDemo = true`)
- **Governance guarantee:** Automation **never** auto-approves manuscripts, cover designs, or publication decisions.

### Submission Settings
- Read-only, policy-governed `SubmissionPolicySection` inside `SettingsView` documenting exact 20 MB (`20,000,000` bytes) cap, server-enforcement lock, unchanged publisher production file limits, supported formats, external HTTPS link rules, optional photo policy, and manual review governance.

---

## 3. Changed Files

### New Files Created
- `src/features/submissions/types.ts`
- `src/features/submissions/validation.ts`
- `src/features/submissions/syntheticData.ts`
- `src/features/submissions/submissionsStore.ts`
- `src/features/submissions/components/ManuscriptSubmissionsPanel.tsx`
- `src/features/submissions/components/CoverDesignBriefPanel.tsx`
- `src/features/submissions/components/AuthorProfileUpdatesPanel.tsx`
- `src/features/submissions/components/ProjectDiscussionsPanel.tsx`
- `src/features/submissions/components/CentralSubmissionQueue.tsx`
- `src/features/submissions/components/SubmissionPolicySection.tsx`
- `tests/authorSubmissionsAutomation.test.ts`
- `docs/AUTHOR_SUBMISSION_AUTOMATION_HANDOVER.md`

### Existing Files Modified
- `src/app/AdminShell.tsx` (added `Author submissions` subnav under `Today` and `Discussions` subnav under `Projects`)
- `src/app/App.tsx` (held `submissions` state, wired `CentralSubmissionQueue`, `SubmissionPolicySection`, `AuthorsWorkspace`, and `ProjectsWorkspace`)
- `src/features/projects/ProjectsWorkspace.tsx` (mounted `ManuscriptSubmissionsPanel` in `files`, `CoverDesignBriefPanel` in `proofs`, and `ProjectDiscussionsPanel` in `discussions`)
- `src/features/authors/AuthorsWorkspace.tsx` (mounted `AuthorProfileUpdatesPanel` in Author 360° `profile-updates` tab)

### Preserved Untouched
- M04 Bookstore Management workspace (`src/features/bookstore/*`) — all 13 modules intact
- `src/domain/workspace.ts` (exact 8 Publishing modules preserved)
- Firebase auth & security rules (`src/firebase/*`, `firestore.rules`, `firebase-blueprint.json`)
- Publishing Agreements, Royalties, Billing, Support, Books/Distribution, and Standalone Author Portal (`author/*`)

---

## 4. Proposed Data Contracts

Defined in `src/features/submissions/types.ts`:
- `ManuscriptSubmission` (`id`, `projectId`, `authorId`, `linkedVersionId`, `versionNumber`, `method`, `fileName`, `format`, `sizeBytes`, `storagePath`, `externalUrl`, `externalProvider`, `externalLinkStatus`, `reviewStatus`, `assignedEditor`, `submissionNotes`, `reviewNotes`, `isRevision`, `approvedAt`, `approvedBy`)
- `AuthorProfileUpdateRequest`, `PhotoCropSpec`, `ImageOptimizationPipelineContract`, `ProfileUpdateHistoryEntry`, `PublicAuthorSyncPayload`
- `CoverDesignBrief`, `CoverBriefAttachment`, `CoverBriefExternalLink`, `CoverBriefRevision`
- `ProjectDiscussionMessage`, `MessageReference` (`visibility: 'author_visible' | 'internal_only'`)
- `CentralSubmissionQueueItem` (7 `QueueCategory` projections)
- `AutomationEvent`, `AutomationNotification`, `AutomationLogEntry`
- `SubmissionPolicyConfig` (`AUTHOR_MAX_UPLOAD_BYTES = 20_000_000`)

---

## 5. Required Backend Endpoints

1. `POST /api/submissions/upload-url` — Issue short-lived signed upload URL enforcing server-side `Content-Length <= 20_000_000` and MIME/extension allowlists.
2. `POST /api/projects/:projectId/manuscripts` — Persist manuscript metadata (direct upload key or validated HTTPS link) and emit `manuscript_submitted` / `revised_manuscript_submitted`.
3. `PATCH /api/projects/:projectId/manuscripts/:submissionId/review` — Record editorial review decision (`in_review`, `revision_requested`, `approved`), assignee changes, and external link accessibility status.
4. `GET /api/projects/:projectId/manuscripts/:submissionId/download-url` — Issue time-limited authenticated download/preview URL (private bucket only, never public URLs).
5. `PUT /api/projects/:projectId/cover-brief` & `POST /api/projects/:projectId/cover-brief/references` — Persist cover brief revisions, attachments, and HTTPS reference links; emit `cover_brief_submitted` / `cover_references_updated`.
6. `PATCH /api/projects/:projectId/cover-brief/review` — Record designer acknowledgment or clarification request.
7. `POST /api/authors/:authorId/profile-updates` & `PATCH /api/authors/:authorId/profile-updates/:requestId/review` — Queue and review public author profile updates; trigger approved-only Main 30 / Bookstore public sync.
8. `GET /api/projects/:projectId/discussions` & `POST /api/projects/:projectId/discussions` — Role-filtered thread API enforcing server-side exclusion of `internal_only` notes for author tokens.
9. `GET /api/submissions/queue` — Paginated, filterable central submission queue endpoint.

---

## 6. Storage Integration Requirements

- **Private Bucket Isolation:** Manuscripts (`private/projects/{projectId}/manuscripts/v{n}/{fileName}`) and cover reference uploads (`private/projects/{projectId}/cover-brief/{fileName}`) must reside in private Cloud Storage / S3 buckets with zero public ACLs.
- **Server-Side 20 MB Cap:** Enforce exact `20,000,000` bytes (`content-length-range: [1, 20000000]`) inside signed-URL policy conditions and upload middleware; reject oversized direct uploads with HTTP `413` directing clients to external HTTPS link submission.
- **Author Photo Optimization Pipeline:** Process optional author profile photos through an async image worker reading `PhotoCropSpec` (`zoom`, `offsetX`, `offsetY`, `aspectRatio`) to generate sanitized WebP variants (`160x160`, `400x400`, `800x800`) and strip EXIF metadata before publishing approved portraits to public CDN storage.
- **External Links:** Never fetch, proxy, or auto-download author-supplied external URLs on the server (SSRF protection). Store validated HTTPS URLs as metadata only.

---

## 7. Automation Event Contracts

All 8 events conform to `AutomationEvent` (`eventId`, `type`, `projectId`, `authorId`, `entityId`, `at`, `actor`, `assignee`, `versionId`, `summary`, `autoApproveProhibited: true`):
- `manuscript_submitted`
- `revised_manuscript_submitted`
- `cover_brief_submitted`
- `cover_references_updated`
- `profile_update_submitted`
- `external_link_inaccessible`
- `revision_requested`
- `submission_approved`

**Idempotency & Deduplication Requirements for Backend:**
- Persist unique constraint on `automation_events.event_id` (mirroring `processedEventIds`).
- Key automated editorial/cover tasks by deterministic `(project_id, task_kind)` so revised submissions reopen/update existing tasks rather than creating duplicates.
- Hard-block any automated transition into `approved` manuscript, `approved` cover proof, or `published` state.

---

## 8. Required Standalone Author Portal Changes

When integrating `Astralink-Author` (`author/*` or standalone repo):
1. Add **Manuscript Upload / External HTTPS Link** form enforcing exact `20,000,000` byte client validation with automatic prompt to switch to Google Drive / HTTPS link for larger files.
2. Add **Optional Cover Design Brief** submission screen with multi-file reference uploader (≤ 20 MB per file) and HTTPS link inputs.
3. Add **Public Profile Self-Service** form with optional JPG/PNG/WebP photo upload + crop controls (matching `PhotoCropSpec`) and pending-review status indicator.
4. Connect **Project Discussions** view querying strictly `visibility === 'author_visible'` messages and displaying editorial revision/clarification requests and external link access alerts.

---

## 9. Actual Test Results

Executed verbatim in `/app/applet` on Node.js `v22.23.5`:

| Command | Result | Details |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | `tsc --noEmit` exited `0` (0 errors) |
| `npm run lint` | **PASS** | `tsc --noEmit && eslint firestore.rules` exited `0` (0 errors) |
| `node --experimental-strip-types --test tests/authorSubmissionsAutomation.test.ts` | **PASS** | **7/7 passing**, 0 failed, 0 skipped (`412ms`) |
| `npm test` | **PASS** | **118/118 passing**, 0 failed, 0 skipped (`5475ms`) — includes all existing PPMS + M04 Bookstore + Batch 2 tests |
| `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS** | **7/7 passing**, 0 failed, 0 skipped (`298ms`) |
| `npm run build` | **PASS** | Vite production Admin build succeeded (`exit 0`) |
| `npm run build:author` | **PASS** | Vite production Author Portal build succeeded (`✓ built in 14.01s`, `exit 0`) |
| `npm run test:browser` | **FAILED (Env/Prerequisite)** | Playwright webServer exited `1`: `Cannot start preview: ENOENT: no such file or directory, stat '/app/applet/dist/.ppms-synthetic'` (requires preview synthetic build + installed Playwright browser binaries) |

---

## 10. Remaining Integration Tasks

1. Implement backend signed-URL upload endpoints with strict `20,000,000`-byte enforcement and private bucket ACLs.
2. Wire Firestore/backend persistence collections for `manuscriptSubmissions`, `coverDesignBriefs`, `authorProfileUpdateRequests`, `projectDiscussions`, and `automationEvents`.
3. Connect image resizing/WebP thumbnail worker consuming `ImageOptimizationPipelineContract`.
4. Integrate real email/in-app notification transport for `AutomationNotification` records.
5. Connect approved `PublicAuthorSyncPayload` updates to Main 30 Central Catalogue / Bookstore synchronization pipeline.
6. Implement corresponding author-facing screens in the standalone Author Portal repository.

---

## 11. Known Limitations

- **Synthetic / Preview Persistence:** In offline/preview mode, Batch 2 submission state is held in client memory initialized from `createSyntheticSubmissionsState()` and resets on page reload until backend persistence endpoints are wired.
- **Client-Side File Preview:** Direct uploads validate byte sizes and extensions accurately in-browser and generate text excerpts/receipt downloads locally; full PDF/DOCX binary rendering requires backend signed-URL storage integration.
- **Image Optimization:** Crop coordinates and target WebP dimensions are captured and previewed visually in the UI, while actual server-side resizing and thumbnail generation await backend worker deployment.
- **Playwright Browser Suite:** End-to-end browser specs could not run in this container because `dist/.ppms-synthetic` and Playwright browser binaries are not provisioned in the sandbox environment.
