# PPMS selective migration

Target baseline `admin-2nd@1d223cc4d8e8901e02df477fdda3192b2e8c314b`. Changes are isolated on `codex/ppms-selective-migration`.

## Feature comparison before implementation

| Area | Source evidence | Target baseline | Migration decision and dependencies |
| --- | --- | --- | --- |
| Progress and Author 360 | Battery commit `0672daf32a60e06abd3c95c0db248f74fa112efe`, Billing v4 `docs/BATTERY_WORKFLOW_UI.md`, `docs/RECORD_WORKFLOW_V5.md`, `src/features/authors/` | Detailed profile, private payout fields, author bindings, multiple projects, inline directory | Adapt evidence-derived steps and quick record navigation. Keep updated identity and profile. Legacy invoices and contact model conflict. |
| Publishing and onboarding | Billing v4 `src/features/projects/publishingJourney.ts` | Direct author and project creation, plan snapshots, agreement templates and PDF, current-version proof requests, edition and print records | Connect the existing screens. Resolve contracted services explicitly. Keep synthetic proof and ISBN states separate from trusted evidence. |
| Approval and integrations | PR #29 `operations/server/` publishing, agreement and identity routes | Browser-written PPMS records, different collection schema, configured external links | Require independent trusted evidence and transaction authority for closure. Existing UI records cannot activate payments, authorize private files, or establish completion. |
| Work queue | Source main and Billing v4 dashboard work queue | Existing agenda, proofs, tasks, print, dispatch, royalty and support entries | Add missing evidence actions using stable IDs and record links. |
| Books and royalties | PR #29 operational code; target restore branch `backup/` | Edition records, print inspections, copy entitlements, dispatch, channel states, royalty settlements and portal | Keep current calculation, templates and portal. Medusa owns commerce and inventory. Zoho owns accounting and payments. |
| Navigation and toolchain | Billing v4 `docs/ICON_RAIL_NAVIGATION.md`, `docs/EXPERIENCE_TOOLCHAIN.md` | Existing compact rail, contextual links, responsive styles and Playwright | Keep native controls, add keyboard-accessible milestone details. Review source toolchain license; use existing tools without importing third-party scripts. |
| Preview and privacy | PR #29 private files and trusted links | Existing loopback demo, authenticated runtime initialized by demo build, unused raw TSX in public assets | Build an isolated demo identity path, preserve production auth and exclude legacy source from shipped assets. No live data or rules changes. |

Source refs read in `isrmayank/Astralink-admin`: `main@3aaa43e61823d3a9b163bd48451f194d9b483a18`, `billing-v4-development@4e1e96d0f94ce3e9b38484711d20e824a9dba3e5`, `codex/import-mission-control@e4f0ca8fadf2ad091a6e8cb9b06b8cd412b62c30` (PR #29). Target legacy reference `restore/legacy-author-royalty-agreement@1ce5e941f655d226068ec6b5e0a119c6b0d75001`.

## Implementation results

- Author 360 opens without the directory. The author switcher and per-project selection keep identity and profile separate from manuscript, agreements, royalties and support. New project creation preselects the author and opens the existing Agreement tab after saving. Existing direct profile entry, templates, signatures and PDFs are retained.
- Author and project progress use actual linked record checks. Profile steps count once. Edition milestones show a breakdown on pointer hover and keyboard focus, open on activation and link to their corresponding records. Current-file and current-project checks prevent stale proof or other-book evidence from counting. An agreement percentage summarizes recorded tasks. It cannot establish legal execution or authorize an operation.
- Common unchanged Infinity, Elite and Digital & Ebook First deliverables supply UI scope hints. Unknown or amended scope requires explicit review. The current schema does not store a canonical contracted edition list, paid obligation, print quota per edition or named sales-channel reconciliation. Those require a trusted manifest. Existing demo proof, ISBN and catalogue flags only count in synthetic progress.
- The queue adds scoped payment, manuscript and edition ISBN actions alongside existing pending agreement, revision, printing, dispatch, royalty and support tasks. Queue entries are deduplicated by record and action IDs.
- Source LeadTaskBar was reviewed. The existing enquiry lifecycle and follow-up queue already cover this role. A second progress bar for leads was omitted because stages are staff input and do not provide publishing evidence.
- Books now shows existing publication records by edition, with stale evidence and withdrawal status. Current Author Portal, agreement templates and royalty calculation/settlement logic are retained. A storefront, inventory, external channel synchronizer, live payment initiation and CRM were not introduced.
- The source's pinned UI/UX Pro Max tree is MIT licensed according to its toolchain documentation. It was not imported or executed. Existing Chromium and Playwright exercised navigation, hover/focus and network isolation. Native controls and grouped steps were reused. Vite still reports large chunks and no production performance trace was taken.
- The trusted final-review service and provider reconciliation contracts are implemented and tested in isolation. Live integration remains pending. See [PPMS architecture and integration](PPMS_ARCHITECTURE_AND_INTEGRATION.md).
