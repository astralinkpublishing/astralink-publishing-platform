# UA01 — Unified Account route foundation

The canonical customer-facing publishing namespace is `/account/publishing/`. Main and the mounted Author bundle remain independently built. Existing `/author-portal/` documents and assets remain compatible; explicit external staging destinations remain unchanged. New same-origin links use the account namespace. Sign-in return targets are allowlisted and the existing server-verified author eligibility rules remain authoritative.

This increment adds direct publishing navigation on Main's My Account and shopping links to the mounted Author sidebar/mobile account sheet. Existing author modules, forms, payment safeguards, and preview-only admin behavior remain intact. Section and project deep links are applied only after existing verified account eligibility and author-scoped project checks pass.

**Not yet complete:** one shared header/sidebar component and dashboard, eliminating duplicate documents/profile/project-workspace surfaces, final legacy redirects, visual acceptance and end-to-end browser testing. Do not remove or disable the existing functional author modules until those migrations are verified. No production deployment command.
