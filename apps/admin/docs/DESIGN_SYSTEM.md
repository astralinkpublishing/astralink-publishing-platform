# Astralink Unified Design System (AUDS)

One Design System. Consistent Components. Meaningful Interactions. Zero Unnecessary Text.

This document is the authoritative visual and interaction reference for **Astralink Admin 30** and the **Integrated Author Portal**.

---

## 1. Visual Hierarchy & Brand Palette

Authoritative CSS tokens live in `src/styles/design-tokens.css` and are mirrored in `ASTRALINK_TOKENS` (`src/design-system/index.ts`).

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `--ds-canvas` | `#FAFAF8` | Calm primary workspace backdrop |
| Surface | `--ds-surface` | `#FFFFFF` | Panels, tables, dialogs, editors |
| Primary Text | `--ds-text` | `#242A30` | Headings and primary prose |
| Muted Slate | `--ds-slate` | `#53647C` | Secondary labels, icons, prose |
| Muted Meta | `--ds-text-muted` | `#606B75` | Captions, table headers, helper metadata |
| Astralink Navy | `--ds-navy` | `#0A2A66` | Primary actions, active navigation, focus rings |
| Navy Hover | `--ds-navy-hover` | `#173D78` | Primary button hover |
| Astralink Copper | `--ds-copper` | `#CE6C2F` | Restrained brand accent, active step & attention markers |
| Copper Shadow | `--ds-copper-shadow` | `#AD5528` | Deep accent contrast |
| Copper Highlight | `--ds-copper-highlight` | `#E99E65` | Subtle dark-surface accent |

### Semantic Status Pairs (WCAG AA, never hue-only)
- **Success:** `--ds-success-bg` (`#EAF6EE`) / `--ds-success-text` (`#1D5B34`) / `--ds-success-border` (`#C5E5CF`)
- **Warning:** `--ds-warning-bg` (`#FCF3E8`) / `--ds-warning-text` (`#854D17`) / `--ds-warning-border` (`#F0D5B6`)
- **Danger:** `--ds-danger-bg` (`#FDF0F0`) / `--ds-danger-text` (`#9E2222`) / `--ds-danger-border` (`#F2C6C6`)
- **Info:** `--ds-info-bg` (`#EBF1FA`) / `--ds-info-text` (`#0A2A66`) / `--ds-info-border` (`#C9D8EE`)
- **Neutral:** `--ds-neutral-bg` (`#ECEFEA`) / `--ds-neutral-text` (`#3E4F66`) / `--ds-neutral-border` (`#DCE0DC`)

---

## 2. Typography, Spacing & Radius Scale

- **Primary UI Sans:** `Plus Jakarta Sans` with system fallbacks (`--ds-font-sans`).
- **Editorial Serif:** `Georgia, 'Times New Roman', serif` (`--ds-font-serif`) — reserved exclusively for primary workspace landing headers such as `Today`.
- **Monospace:** `--ds-font-mono` for technical IDs, codes, and ISBN/UTR alignment.
- **Numeric Figures:** Always apply `tabular-nums` on currency, counts, percentages, and table numeric columns.

### Spacing Rhythm (4/8px)
`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-6: 24px`, `--space-8: 32px`, `--space-12: 48px`.

### Radii
- `--radius-control: 8px` — buttons, inputs, selects, sidebar rows, tabs.
- `--radius-control-lg: 12px` — tables, popovers, inline banners.
- `--radius-panel: 16px` — section panels, dialogs, empty containers.

---

## 3. Motion Scale & Reduced Motion

Every animation uses compositor-friendly properties (`opacity`, `transform`, `stroke-dashoffset`, `background-color`) and eases via `cubic-bezier(0.22, 1, 0.36, 1)` (`--ease-standard`).

| Token | Duration | Usage |
| :--- | :--- | :--- |
| `--motion-fast` | `150ms` | Hover, tactile press, focus rings, border feedback |
| `--motion-base` | `200ms` | Tabs, sidebar collapse/expand, disclosures, toasts |
| `--motion-panel` | `240ms` | Dialogs, overlays, drawers |
| `--motion-progress` | `320ms` | Segmented progress fill & checkmark draw |
| `--motion-milestone` | `400ms` | 100% completion milestone settle |

Both `@media (prefers-reduced-motion: reduce)` and `[data-motion="reduced"]` set all motion tokens to `0ms` and collapse animation/transition durations immediately.

---

## 4. Shared Component Library (`src/design-system/`)

Import all UI primitives from `@/design-system` (or `../../design-system`). Do not create parallel local copies.

- **Actions:** `Button` (`variant`: `primary | secondary | ghost | destructive`, `status`: `idle | loading | success | error`, `loadingLabel`, `successLabel`, `errorLabel`).
- **Forms:** `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`.
- **Navigation & Overlays:** `Tabs`, `ContextMenu`, `Dialog`, `DialogClose`.
- **Status & Progress:** `Status` (`neutral | info | warning | success | danger | blocked`), `Progress`, `SegmentedProgress`.
- **Data & Layout:** `Table` (with `selectedRowKey`, `loading`, `error`, `emptyTitle`), `Section`, `PageHeader`, `EmptyState`.
- **Feedback & Loading:** `InlineFeedback`, `ToastBanner`, `Skeleton`, `SkeletonCard`, `SkeletonList`.
- **Master Page Patterns:** `DirectoryPattern`, `RecordWorkspacePattern`, `DocumentWorkspacePattern`, `DashboardPattern`, `FormGroupPattern`.

---

## 5. Internal Astralink Design Lab

Developers can inspect and test all AUDS tokens, interactive button lifecycles, segmented progress completion, sidebar collapse/rail mode, desktop/mobile responsive frames, and reduced-motion behavior at:

`#/design-system` (available in local/preview builds; never linked in normal Admin Panel navigation; uses strictly synthetic data with zero production writes).
