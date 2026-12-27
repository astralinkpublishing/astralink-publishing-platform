# Phase 04 — Publishing Journey & Battery Progress

## Overview

Phase 04 simplifies the presentation of Astralink's evidence-derived publishing workflow and project workspace while strictly preserving agreement-first purchasing, current-version proof invalidation, trusted backend final closure, and honest external integration status.

## Changed Files

- `src/features/projects/publishingJourney.ts` (updated):
  - Added 5 explicit non-color-only step states (`completed`, `current`, `blocked`, `not_applicable`, `upcoming`) and `stepStatusLabels`.
  - Updated `workflowProgress(steps)` to exclude `not_applicable` / `required === false` steps from denominators and return safe `0%` on zero-task cases. Never uses elapsed time or manually invented percentages.
  - Added `detectStaleProofs(project)` to detect proof approvals invalidated by newer manuscript or design file revisions.
  - Added `summarizePublishingJourney(project, agreements, ops, demo)` exposing overall required-task progress, current milestone, single meaningful next action, blocker reasons, stale proof alerts, honest external provider states (**Zoho Payments**, **Zoho Books**, **Medusa Commerce**), and the locked trusted backend final review gate (`ppms_trusted_completion_evidence` → `ppms_final_reviews`).
- `src/features/workflow/WorkflowBattery.tsx` (updated):
  - Preserved `role="meter"` and `.workflow-battery` selectors while adding `aria-valuetext` (percentage, required task ratio, blocked count, status label) and `data-tone` attributes (`default`, `complete`, `blocked`, `empty`).
- `src/features/workflow/AuthorProcessStrip.tsx` (updated):
  - Displays current milestone and required/blocked/N/A counts first; reveals detailed step status text, blocker reasons, and linked evidence references on click, hover, or keyboard focus.
- `src/features/authors/AuthorJourneyBar.tsx` (updated):
  - Aligned required-task and blocked counts with the upgraded battery and journey summary.
- `src/features/projects/ProjectsWorkspace.tsx` (updated):
  - Organized Project Detail around **Overview**, **Agreement**, **Payment & Integrations**, **Files & versions**, **Production tasks**, **Proofs**, **Editions & ISBN**, **Printing & publication**, **History**, and **Author preview**.
  - Preserved all existing workflows (task assignment, due dates, editing, proofreading, cover, typesetting, eBook, ISBN review, current-version proofs, final manuscript selection, and agreement-first project creation).
  - Surfaces stale proof warnings, blocker reasons, honest demo vs. live mode labels, pending Zoho Payments / Zoho Books / Medusa states, and never provides a client-side override for final project closure.
- `src/app/App.tsx` & `src/styles/workspace.css` (minor updates):
  - Passed `externalTools` into `ProjectsWorkspace` for authorized external Zoho Books / Medusa Admin links; added subtle `data-tone="blocked"` and `data-tone="empty"` battery styles.
- `tests/publishingJourneyPhase4.test.ts` (new):
  - Tests zero-task cases, multi-edition Paperback + eBook progress (`not_applicable` exclusion), stale proof invalidation after newer manuscript or design file uploads, and final review / provider transport honesty.

## Acceptance Check Verification

1. **Required tasks, multi-edition progress, zero-task cases & stale proofs**: Verified in `tests/publishingJourneyPhase4.test.ts` alongside all existing `tests/ppms-migration.test.ts` checks.
2. **Final review & security boundaries**: Final closure remains locked to the trusted backend reviewer (`server/ppms/final-review.mjs` + `ppmsFinalReviewer` claim); no client button override, schema relaxation, or Firestore rules change was introduced.

## Preview Instructions

1. Open `#/projects` to see evidence-derived battery progress and current milestone on every project row.
2. Open `DEMO-P01` (**The Quiet River**) and inspect **Overview** (next action, interactive milestones on hover/focus/click, blockers & final closure gate), **Payment & Integrations** (Zoho Payments, Zoho Books, Medusa honest states), **Files & versions**, **Production tasks**, **Proofs**, **Editions & ISBN**, and **Printing & publication**.
3. Try approving a cover proof in **Proofs**, then register a newer cover or manuscript version in **Files & versions** to see the automatic stale proof invalidation warning and blocker.

## Environment & Remaining Scope

- **Branch / Commit**: Workspace runs in AI Studio preview environment without a `.git` repository; no merge, live deployment, or Firestore rule change was performed.
- **Next Phase (awaiting owner approval)**: Phase 05 — Author Portal: mobile-first experience.
