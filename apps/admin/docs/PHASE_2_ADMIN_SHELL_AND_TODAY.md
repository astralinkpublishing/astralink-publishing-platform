# Phase 02 — Admin Shell & Today Dashboard

## 1. Scope Implemented

- **macOS-inspired Admin Shell (`src/app/AdminShell.tsx`)**:
  - Compact navigation rail with exact Phase 2 labels: **Today**, **Authors**, **Projects**, **Agreements**, **Books**, **Royalties**, **Support**, and **Settings** (all 8 underlying route IDs `#/dashboard`…`#/settings` and permissions preserved).
  - Connected-app links (**Author Portal**, **Zoho Invoice**, **Medusa Admin / Store**) kept in a separate **Connected Apps** section.
  - Uses the actual official logo asset (`/brand/astralink-horizontal.svg`) in both expanded and compact icon-rail modes — no invented wordmark.
  - Desktop states persisted in `localStorage` (`astralink.admin.shell.v1`): **Pinned Expanded (248px)**, **Compact Icon Rail (68px)**, and **Full-width Workspace (hidden rail)**. Hover is never required to access or activate controls.
  - **Contextual subnavigation** bar automatically appears for Today (`Daily queue | Detailed report`), Projects (`Overview | Files | Tasks | Proofs | Editions | History`), Books (`Printing | Author copies | Dispatch | Publication`), Authors, and Agreements record views.
  - **Clickable breadcrumbs** (`Today › Module › Record › Tab`) with proper `aria-current="page"`.
  - **Mobile drawer** with backdrop dismissal, keyboard focus trap, `Escape` handling, focus return to toggle button, and a clear **Back** button when viewing a selected record.
- **Today Operational Workspace (`src/features/dashboard/Dashboard.tsx`)**:
  - Renamed dashboard label to **Today** (`#/dashboard`), with India business date (`IST`) displayed transparently.
  - Displays only 3 real, permission-scoped counts in a quiet hairline-divided summary strip: **Active projects**, **Pending approvals** (with transparent `proof · agreement` breakdown), and **Due tasks** (urgent/overdue/today items with total open tasks count).
  - Reuses the existing deduplicated `derivePpmsWorkQueue` and `ppmsSummary` directly — never manufactures metrics or marks records complete for visual effect.
  - Prioritizes items into **Needs attention**, **Due today**, **Upcoming**, and **In progress** with flat, quiet rows, hairline dividers, accessible `Status` labels, search, and module filter. Every row deep-links directly to its Author, Agreement, Project, Book, Royalty, or Support record.
  - Supports real **skeleton loading**, **empty** (both zero-queue and zero-filter-match), and **error + retry** states.
  - Detailed pipeline & operational breakdown moved to a dedicated **Detailed report** view (`#/dashboard/report`) reachable from contextual subnavigation or the queue header.

---

## 2. Changed Files

- `src/domain/workspace.ts` — Updated display titles (`Today`, `Authors`, `Projects`, `Agreements`, `Books`, `Royalties`, `Support`, `Settings`) while keeping all 8 route IDs unchanged.
- `src/app/AdminShell.tsx` — New macOS-inspired shell with collapsible rail, pin toggle, full-width mode, contextual subnavigation, clickable breadcrumbs, and mobile drawer + back button.
- `src/app/App.tsx` — Wired `AdminShell`, Phase 1 `PageHeader`, and Today `Dashboard` props (`view`, `loading`, `error`, `onRetry`).
- `src/features/dashboard/Dashboard.tsx` — Quiet Today queue + separate Detailed report view.
- `src/styles/workspace.css` — Added desktop `68px` compact icon rail CSS rules with reduced-motion guardrails.
- `docs/PHASE_2_ADMIN_SHELL_AND_TODAY.md` — Phase 02 documentation and review checks.

---

## 3. Preview & Acceptance Checks

1. **Desktop rail & pin**: Toggle between Expanded (248px), Compact Icon Rail (68px), and Full-width Workspace; test Pin/Unpin and navigate between modules to confirm state persists without needing hover.
2. **Mobile drawer & back**: Resize to `<= 720px`, open drawer, test `Tab` focus cycling and `Escape` dismissal, open any record, and use the topbar **Back** arrow.
3. **Today deep-links & states**: Click any row under **Needs attention**, **Due today**, **Upcoming**, or **In progress** to verify exact deep-linking; type a non-matching search term to inspect the empty state and **Reset filters**; switch to **Detailed report** (`#/dashboard/report`) to verify full pipeline reporting remains accessible.

---

## 4. Remaining Limitations (Expected for Phase 02)

- Authors 360° three-pane workspace, Publishing Journey refinements, Author Portal mobile-first redesign, and remaining module form/table unification are scoped for Phases 03–06.
- Existing browser tests in `browser-tests/` referencing the old `"PPMS overview"` or `"Dashboard"` link text will be updated in Phase 07 (Polish, regression & release review).
