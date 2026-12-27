# Repository guidance

- Develop from the requested feature branch. Check the current branch and its draft PR before integrating upstream changes.
- Keep authorization, immutable agreement archives, payment verification, and financial ledger writes server-side. Preserve deny-by-default Firebase rules and the existing agreement, author, book, and project identities.
- Keep synthetic previews and staging isolated. Use synthetic test data, keep provider credentials outside Git, and preserve the explicit owner approvals for live collection, invoice issuance, signing, migrations, and release.
- Follow the commands in `.github/workflows/validate.yml` and the staging runbook in `docs/ASM_03_RELEASE_READINESS.md`. Record exact test results and deployment evidence in `IMPLEMENTATION_TRACKER.md`.

## Astralink Unified Design System (AUDS)

- Reuse shared UI primitives from `src/design-system/` and authoritative tokens from `src/styles/design-tokens.css` across both Admin Panel and Author Portal. Do not introduce parallel design systems or duplicate button/input/progress/table implementations.
- Follow `docs/DESIGN_SYSTEM.md` and `docs/DESIGN_RULES.md` for all UI work, including the Strict No Vibe-Coded Text Policy (no decorative taglines, promotional filler, or unnecessary page subtitles), verified post-completion button states (never default green), and `SegmentedProgress` without circular rings or confetti.
- Preserve existing approved sidebar modules, submenus, and backend/security boundaries unless explicitly instructed otherwise. Inspect components locally in the developer-only Design Lab at `#/design-system` without linking it in normal Admin navigation.

