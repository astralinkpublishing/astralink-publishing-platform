# Phase 24 — Appearance and motion
- Classic Admin remains the default; Astralink Website uses official public-site navy, copper, ice and champagne colour tokens.
- Appearance and reduced-motion preferences persist in browser localStorage only; no Firebase or financial changes.
- Native transitions, fine-pointer hover, sticky frosted header on scroll, accessible sidebar states, system reduced-motion support. No scroll hijacking, custom cursor overlay or new runtime dependencies.
- Scope: admin shell and shared UI, not invoice PDF styling or semantic status colours.
- Browser coverage: browser-tests/appearance.spec.mjs. Verify CI and Netlify preview before relying on the new behaviour.
