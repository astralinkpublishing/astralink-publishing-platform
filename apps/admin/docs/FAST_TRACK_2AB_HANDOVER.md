# Fast Track 2AB handover

Repository: `isrmayank/ASTRALINK-ADMIN-30`
Baseline: `3c4f983d5c482291c8d8a2282a3e79b059d9eccf`

## Delivered

- Fixed the Fast Track 1C workspace emulator regression. The portal now uses bounded queries with explicit ordering supported by the Firebase adapter. CI run [32](https://github.com/isrmayank/ASTRALINK-ADMIN-30/actions/runs/47858346512) had returned HTTP 400 from the workspace endpoint after successful activation.
- Added private file reservation, upload, retry, quarantine, staff clearance, revision lineage and two-minute authenticated downloads. The first commit preserves the storage and submission backend checkpoint.
- Connected manuscript, biography and optional photo, cover brief, author corrections and supporting files to the existing submission and project modules. Submission records preserve the first submission and each revision. Staff can assign a reviewer, send author-visible feedback, maintain private notes and explicitly select an approved version.
- Extended the existing `projects` documents with coordinator and department assignments, milestone state and revision, current approved manuscript, progress and intervention flags. Existing preview project and journey models continue to support the synthetic UI.
- Connected Today and the submission queue to bounded operational queries. The dashboard presents pending work, deadlines, author approvals, overdue tasks, intervention and coordinator workload. Counts are for the bounded result windows and overflow is indicated.
- Removed email-only portal lookup and Firestore read fallback. Connected portal profile and workspace loads use validated Firebase UID, reverse identity link, active entitlement, authorized project IDs and response projections.

## Backend contract

All routes use `Authorization: Bearer <Firebase ID token>`. Mutating commands with durable effects use `Idempotency-Key` and review or workflow commands additionally require the current revision. Responses are private and uncached.

| Route under `/api/v1` | Behavior |
| --- | --- |
| `GET /author-portal/profile`, `GET /author-portal/workspace` | Author profile and workspace. `projectCursor` pages project records. `actionRequired` contains owned author actions. |
| `GET /author-portal/projects/:id` | Authorized project projection including milestones and current approved design or author proof file IDs. |
| `POST /publishing-projects`, `GET /publishing-projects/:id` | Authorized staff project creation after verified author activation and scoped staff project detail. |
| `PATCH /publishing-projects/:id/assign`, `/schedule`, `/advance` | Revision-checked staffing, dates and priorities, and explicit milestone decisions. The author may decide the current pending proof. |
| `GET /publishing-projects/:id/history` | Staff project activity with cursor pagination. |
| `GET /publishing-operations/dashboard` | Staff-only bounded project and task queues. |
| `GET/POST /publishing-projects/:id/files` | List scoped metadata or reserve an upload with `name`, `size`, `category` and optional `previousFileId`. Department staff specify `category` for their scoped lists. |
| `PUT /publishing-projects/:id/files/:fileId/content` | Send raw `application/octet-stream` bytes. Retry the same reserved file ID and bytes after an interrupted transfer. |
| `PATCH /publishing-projects/:id/files/:fileId/review` | Explicit clearance or rejection of quarantined data by authorized staff. |
| `POST /publishing-projects/:id/files/:fileId/download-grant`, `GET .../content` | Obtain a two-minute grant and pass it as `X-Download-Grant` alongside the Firebase token. Use the response as an attachment. Expired, invalid and unauthorized grants fail closed. |
| `GET/POST /publishing-projects/:id/submissions/:kind` | Bounded history, latest and selected versions, or creation for `manuscript`, `cover_brief`, `profile_update` or `author_correction`. Resubmission references the previous version and its revision. |
| `PATCH /publishing-projects/:id/submissions/:kind/:submissionId` | Reviewer assignment and validated review decisions. Rejection and correction requests require author-visible feedback. External references require manual verification before selection. |

## Data and lifecycle

- **`private_publishing_files` / `private_publishing_file_heads`** hold metadata and version lineage. Server-generated object keys follow `private/publishing/{authorId}/{projectId}/{fileId}`. The object store is private. The adapter pins the generation and creates immutable objects. SHA-256 checks bind bytes to their metadata and allow recovery if the upload succeeds before metadata commits.
- **`author_submissions` / `submission_heads`** hold immutable submitted content, per-version review state and the selected approved version pointer. A submission and its pending review entry commit together. Staff move the record to under review, corrections requested, approved or rejected. Author corrections can enter a resubmission cycle. Approval is always explicit.
- **`projects`** remains the PPMS source of truth. Workflow approval can advance manuscript review, editing, proofreading, cover design, interior typesetting, author proof, final production, printing readiness and publication readiness. Dependent tasks are created transactionally. Revised manuscript selection resets dependent approvals while retaining previous submissions and audit events.
- **`publishing_tasks` / `automationEvents` / `publishing_notifications` / `publishing_operations_audit`** record task state, notifications and append-only activity. Task IDs derive from the project milestone or submission stream. Events and responses commit with source changes and existing transaction/idempotency records. No notifier sends to an external channel.
- **`ppms_trusted_completion_evidence`** remains the source for contract scope and trusted payment checks. A workspace entitlement is independent of unpaid installments. Readiness requires an authorized, executed contract and trusted Zoho Payments evidence when payment is required. Zoho Books remains the accounting provider. Readiness does not perform print or publication.

## Security boundaries

The direct file cap is 20,000,000 bytes, enforced on metadata and the HTTP body. The server checks allowed extensions, actual byte length, supported content structure, hashes and storage generations. Structural validation is not malware scanning. Large files use validated external HTTPS references. The backend does not fetch those links and does not store binary uploads in Firestore. Quarantined data is unavailable to authors and reviewers via download until a staff member clears the file.

Candidate Firestore rules prevent client reads of raw project and other confidential portal records and deny writes to backend-owned workflow records. Candidate Storage rules deny direct client access. The Admin SDK routes mediate all file transfers. These files and the candidate indexes are for emulator and security review. Hosted rules, IAM and data were untouched.

The standalone HTTP runtime is emulator-only and uses Auth 9099, Firestore 8080 and Storage 9199 on loopback with `demo-astralink-admin-41a`. Run the runtime on port 3101 with the local emulator environment and use Vite mode `ppms-emulator` for localhost browser development. Synthetic preview uses the existing isolated fixtures and ignores the connected publishing endpoint. A missing Storage adapter returns `STORAGE_UNAVAILABLE`. Download grants are process-local and expire on restart. A future multi-instance runtime needs a shared signing secret or centralized grant storage.

## Verification

| Check | Result |
| --- | --- |
| TypeScript and lint | Passed locally |
| Unit and integration tests | 186 passed, including the 182 existing tests |
| Live rules snapshot tests | 7 passed |
| Candidate Firestore rules lint | Passed |
| Local Auth, Firestore and Storage emulator integration | 9 passed, including private Storage access denial, quarantine, authorized transfer, submission approval, project activation and task dependency checks |
| Admin, author and isolated offline preview builds | Passed locally |
| Playwright browser regressions | 36 passed locally using Chromium 158. The preinstalled wrapper lacked its executable. |

## Downstream and Fast Track 2C

The separate `Astralink-Author` repository should use the UID profile, workspace, project, submission and private-file contract above. Use Firebase ID tokens, support cursor and revision handling, respect missing storage and access errors, and display only projected author data. Adopt the backend proof decision endpoint for current proofs. The candidate Firestore read changes need coordinated cutover of any downstream clients still reading raw Firestore documents. No downstream repository was modified here.

Before any hosted rollout, review candidate rules and indexes, current agreement/approval data compatibility, runtime credential and bucket configuration, and publication-grade malware scanning. The runtime remains locally isolated in this batch.

Fast Track 2C owns Author Copies, inventory and allocation, receivables, commercial reconciliation and Zoho Payments/Zoho Books production integration. It must supply trusted payment and scope evidence to PPMS without coupling author workspace access to installment completion.
