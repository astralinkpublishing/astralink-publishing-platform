# Astralink Admin 30 — Quiet Workspace 4.0 UI Redesign Handover

## Scope & Boundary Compliance

This change implements **UI-only** updates derived from the complete Quiet Workspace 4.0 reference (`astralink-admin-30-ui-reference.html`) and brief (`astralink-admin30-ai-studio-brief.md`), covering all **9 Publishing modules and 66 exact submenus**, plus the **13 Bookstore Manager sections** and **Author Portal** links.

Preserved untouched:
- Backend handlers and Firebase foundation (`server/*`)
- Firestore and Storage security rules (`firestore.rules`, `docs/candidate-firestore.rules`, `docs/candidate-storage.rules`)
- Authentication provider and authorization checks (`src/firebase/FirebaseProvider.tsx`, `src/firebase/workspaceStore.ts`)
- Canonical domain models (`src/domain/workspace.ts`, `*Model.ts`, `src/features/commercial/types.ts`)
- Separate repositories (`Astralink-Author`, `Main 30`)

No fake login forms, passwordless/mobile bypasses, client-side secrets, or unverified production preview bypasses were introduced.

---

## Complete 9-Module / 66-Submenu Route Map (`src/app/navigationCatalog.ts`)

| Module | Submenus Implemented (Underline Navigation + Universal Search) | Implementation |
| --- | --- | --- |
| **Today** (`#/dashboard`) — 8 | `Daily queue`, `My tasks`, `Team tasks`, `Author submissions`, `Pending dues`, `Overdue services`, `Publication calendar`, `Detailed report` | `Dashboard.tsx` (with 3-metric hairline strip, queue, and 4-card Quick access grid) + `TodaySubViews.tsx` + connected/preview submissions & receivables |
| **Authors** (`#/authors`) — 6 | `Authors`, `Enquiries`, `Onboarding`, `Profile requests`, `Account & access`, `Communication` | `AuthorsWorkspace.tsx` + `ModuleSubmenuViews.tsx` |
| **Projects** (`#/projects`) — 7 | `All projects`, `Active projects`, `On hold`, `Completed`, `Editorial queue`, `Design queue`, `Service timelines` | `ProjectsWorkspace.tsx` (preserving record-level `Overview / Files / Tasks / Proofs / Discussions / Editions / History` subnav) + `ModuleSubmenuViews.tsx` |
| **Agreements** (`#/agreements`) — 6 | `All agreements`, `Needs attention`, `Executed`, `Publishing requests`, `Templates`, `Renewals & amendments` | `AgreementsDirectory.tsx` + `PublishingRequestsPanel.tsx` + `ModuleSubmenuViews.tsx` |
| **Commercial** (`#/commercial`) — 8 | `Overview`, `Publishing requests`, `Quotations`, `Payment plans`, `Receivables`, `Additional services`, `Payment history`, `Invoices & receipts` | `CommercialWorkspace.tsx` (with 3-metric strip, 4-card Agreement-first workflow grid, and connected/preview panels) |
| **Books** (`#/books`) — 8 | `All books`, `Author copies`, `Printing`, `ISBN & editions`, `Quality control`, `Dispatch`, `Publication`, `Reprints` | `BooksWorkspace.tsx` (preserving record-level `Printing / Author copies / Dispatch / Publication` subnav) + `ModuleSubmenuViews.tsx` |
| **Royalties** (`#/royalties`) — 7 | `Overview`, `Sales statements`, `Sales import`, `Reconciliation`, `Payout approvals`, `Settlements`, `Statements & exports` | `RoyaltiesWorkspace.tsx` + `ModuleSubmenuViews.tsx` (including local CSV column preview and formula-safe CSV download) |
| **Support** (`#/support`) — 7 | `Inbox`, `Awaiting author`, `Resolved`, `Assigned to me`, `Escalations`, `Saved replies`, `Help centre` | `SupportWorkspace.tsx` + `ModuleSubmenuViews.tsx` |
| **Settings** (`#/settings`) — 9 | `General`, `Appearance`, `Publishing configuration`, `Team & permissions`, `Automation`, `Integrations`, `Submission policy`, `Access & Firebase`, `Security & audit` | `SettingsView` in `src/app/App.tsx` driven directly by `AdminShell` underline tabs |
| **Bookstore Manager** (`#/bookstore/*`) — 13 | All 13 existing sections preserved under `canAccessSyntheticBookstore` guard | `BookstoreShell.tsx` + `BookstoreWorkspaceApp.tsx` |
| **Auth Gate** | MAIN-30 inspired staff sign-in, connecting, and unlinked account screens (real Firebase Google Sign-In only) | `src/app/AuthGate.tsx` |

---

## Modified & Added UI Files

- `src/styles/design-tokens.css` — Quiet Workspace 4.0 ivory canvas (`#FAFAF8`), neutral sidebar (`#F8F8F8`), hairline border (`#E3E6E4`), and Georgia serif display token.
- `src/styles/workspace.css` — 4-mode responsive ChatGPT-inspired sidebar CSS (`expanded`, `rail`, `auto`, `hidden` + overlay drawer), warm ivory canvas (preserving `[data-theme="website"]` `#F5F8FC`), reduced-motion hover contrast, and MAIN-30 auth screen layout.
- `src/design-system/PageHeader.tsx` — Added optional `serif` prop for editorial display typography on `Today`.
- `src/app/navigationCatalog.ts` — Canonical registry of all 9 Publishing modules and 66 submenus matching the HTML reference.
- `src/app/AuthGate.tsx` — MAIN-30 inspired auth gate frames and staff sign-in screen.
- `src/app/AdminShell.tsx` — 4-mode neutral sidebar, `New record`, `Search workspace` (`Ctrl K` / `⌘K` indexing all 9 modules, 66 submenus, and live records), `Workspace switcher`, `Sidebar preferences`, `Profile` dialog, and contextual underline navigation for every module and record.
- `src/features/dashboard/Dashboard.tsx` & `src/features/dashboard/TodaySubViews.tsx` — `Today` 4-card Quick access grid plus `My tasks`, `Team tasks`, `Overdue services`, and `Publication calendar`.
- `src/features/commercial/CommercialWorkspace.tsx` — Unified `Commercial` workspace with 4-card Agreement-first workflow grid and all 8 tabs.
- `src/features/workspace/ModuleSubmenuViews.tsx` — Purpose-built Quiet Workspace 4.0 submenu views for `Authors`, `Projects`, `Agreements`, `Books`, `Royalties`, and `Support`.
- `src/app/App.tsx` — Wired all 9 modules, 66 submenus, and top-bar-driven `Settings` tabs without breaking any record detail routes or Playwright contracts.
- `src/features/bookstore/BookstoreShell.tsx` — Harmonized Bookstore sidebar with Quiet Workspace 4.0 neutral sidebar tokens.

---

## Pre-Existing Backend / External Integration Dependencies (Not Modified in UI Phase)

- **Zoho Payments / Zoho Invoice live sync:** Remains read-only / `Not connected` in settings.
- **Medusa Commerce live admin sync:** Bookstore Manager remains isolated to preview mode via `canAccessSyntheticBookstore`.

---

## Verification Results

- `npm run typecheck` — Passed (0 errors)
- `npm run lint` — Passed (0 errors)
- `npm test` — Passed (all unit and hardening suites passing)
- `npm run build` — Passed
- `npm run build:author` — Passed
- `npm run build:preview` — Passed
- `npx playwright test --list` — Passed (36 browser tests listed across 16 spec files)
