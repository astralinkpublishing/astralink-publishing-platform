# Phase 01 — Design System & Safe Foundation

## 1. Baseline Audit

- **Target Workspace**: Astralink PPMS Admin & Author Portal (`astralink-admin@0.12.0`, React 19 + TypeScript 5.7 + Vite 6 + Tailwind CSS v4 + Firebase).
- **Branch / VCS Note**: The AI Studio workspace snapshot does not contain `.git` metadata; changes are kept minimal, additive, and reviewable for commit/branch tracking by the owner.
- **Baseline Admin Routes (unchanged)**:
  1. `#/dashboard` — Daily publishing queue, agreements, production and support
  2. `#/authors` — Authors & CRM (Author 360°, leads, portal binding, payout details)
  3. `#/projects` — Publishing Projects (versions, tasks, proofs, editions, publishing journey)
  4. `#/agreements` — Agreements 2.0 (14-clause e-sign, SignaturePadCanvas, PDF, anti-tamper unlock)
  5. `#/books` — Printing & Copies (print runs, author copies, dispatch, ISBN/publication records)
  6. `#/royalties` — Sales & Royalties (Paperback + eBook calculator, UTR settlements)
  7. `#/support` — Author Support (author-visible thread + internal staff notes)
  8. `#/settings` — External portals (Zoho Invoice & Medusa), appearance, and Firebase status
- **Baseline Author Portal Entrypoints (unchanged)**:
  - Embedded preview route: `#/portal` (`src/features/portal/AuthorPortal.tsx`)
  - Standalone Author Portal build: `author/index.html` + `author/main.tsx` (`npm run build:author`)
- **Preserved Guardrails**:
  - Original Astralink horizontal logo (`/brand/astralink-horizontal.svg`) and wordmark unchanged.
  - Zero changes to Firestore collections, `firestore.rules`, Firebase Auth, 15-minute admin inactivity lock, agreement e-sign logic, royalty math, or security boundaries.

---

## 2. Shared CSS Tokens (`src/styles/design-tokens.css`)

Imported via `src/styles/workspace.css`, which powers both Admin and Author Portal builds.

| Category | Token | Value | Purpose |
| --- | --- | --- | --- |
| Surface | `--ds-canvas` | `#F5F6F8` | Neutral workspace canvas (60%) |
| Surface | `--ds-surface` | `#FFFFFF` | Quiet structural panels & dialogs (30%) |
| Text | `--ds-text` | `#1D1D1F` | Primary headings and body prose |
| Text | `--ds-slate` | `#53647C` | Secondary labels, captions, and icons |
| Brand | `--ds-navy` | `#0A2A66` | Single clear primary action, active nav, focus rings |
| Brand | `--ds-copper` | `#CE6C2F` | Warm accent & editorial highlight |
| Brand | `--ds-copper-shadow` | `#AD5528` | Deep copper contrast / border |
| Brand | `--ds-copper-highlight` | `#E99E65` | Subtle dark-surface editorial kicker |
| Borders | `--ds-border` / `--ds-border-subtle` | `#E0E5EC` / `#EDF0F5` | Hairline 1px separation |
| Spacing | `--space-1` … `--space-12` | `4px` … `48px` | Strict 4/8px spacing rhythm |
| Radii | `--radius-control` / `--radius-control-lg` / `--radius-panel` | `8px` / `12px` / `16px` | 8–12px controls, up to 16px panels |
| Motion | `--motion-fast` / `--motion-base` / `--motion-panel` | `150ms` / `200ms` / `240ms` | Compositor-safe transitions with `prefers-reduced-motion: reduce` and `[data-motion="reduced"]` overrides |

---

## 3. Reusable Primitives (`src/design-system/`)

Built on the existing React/TypeScript/Tailwind v4 stack with license-checked primitives from `@base-ui/react`, `shadcn/ui`, `@coss` (`cosscom/ui`), `motion` (`motion-primitives`), and `lucide-react`:

1. **`Button`** — `primary`, `secondary`, `ghost`, `destructive`; sizes `sm` (36px), `md` (40px), `lg` (44px), `icon`; `loading` spinner + `aria-busy`, `disabled`, keyboard focus ring.
2. **`Input`** — Accessible label, required indicator, leading icon, hint, `role="alert"` inline error with `aria-invalid` & `aria-describedby`, disabled state.
3. **`Select`** — Backed by `@base-ui/react/select`, full keyboard navigation, accessible label/error/hint/disabled states.
4. **`Dialog`** — Backed by `@base-ui/react/dialog`, 16px panel radius, Escape & backdrop dismissal, focus management.
5. **`Tabs`** — Backed by `@base-ui/react/tabs`, `segmented` (macOS segmented control) and `underline` variants, keyboard arrow navigation.
6. **`Status`** — Never hue-only: pairs explicit text label + Lucide icon across `neutral`, `info`, `success`, `warning`, `danger`, and `blocked` tones (boxed or quiet inline).
7. **`Progress`** — Backed by `@base-ui/react/progress` (`@coss/progress`), supports `linear` and `battery` variants with accessible `aria-valuetext` and `tabular-nums`.
8. **`Table`** — Horizontal scroll containment, compact rows, right-aligned `tabular-nums`, built-in `loading` skeletons, `empty` state, and `error` recovery.
9. **`EmptyState`** — Backed by `@coss/empty`, Lucide icon, crisp heading, quiet explanation, and single action slot.
10. **`PageHeader`** — Balanced title (`text-wrap: balance`), optional kicker, quiet unboxed metadata (`·` separators), and single clear primary action slot.
11. **`Section`** — 16px panel with 1px hairline border, restrained shadow, built-in `loading`/`error` states, and optional progressive disclosure via `motion-primitives` `Disclosure` (`reducedMotion="user"`).

---

## 4. Representative Controls Replaced in Phase 01

Only representative controls in `SettingsView` (`src/app/App.tsx`) were migrated in Phase 01 to prove drop-in parity without touching any workflow or business logic:
- External portals form (`DsSection`, `DsInput`, `DsButton`, `DsStatus`)
- Firebase connection status badge and action buttons (`DsStatus`, `DsButton`)

---

## 5. Synthetic Component Gallery & Preview Instructions

- **Route**: `#/design-system` (also linked from **Settings -> Phase 01 Design System Gallery** when enabled).
- **Production Guard**: Controlled by `designSystemGalleryEnabled = import.meta.env.DEV || isolatedPreview` in `src/domain/preview.ts`. In live production builds (`npm run build`), the gallery route and link are completely disabled and lazy-loaded code is never activated.
- **Interactive Checks**:
  - Toggle **Reduced motion** in the gallery header to test zero-transition compliance.
  - Test keyboard navigation (`Tab`, `Shift+Tab`, `Arrow` keys on `Tabs`/`Select`, `Enter`/`Space` on `Disclosure`, `Escape` on `Dialog`).
  - Switch `Table` between `Populated`, `Loading`, `Empty`, and `Error` states, and test `Section` loading/error states.

---

## 6. Remaining Limitations (Expected for Phase 01)

- Remaining screens (`Dashboard` -> `Today`, `AuthorsWorkspace`, `ProjectsWorkspace`, `AuthorPortal`, `Agreements`, `Books`, `Royalties`, `Support`) intentionally remain unchanged until Phases 02–06.
- Because the sandbox lacks a `.git` repository, owner review commits/branches should be recorded externally before advancing to Phase 02.
