# Phase 03 — Authors & CRM (synthetic prototype)

- Separate author and enquiry views; search by stable demo identifier, name or title.
- Create a synthetic enquiry, update stage and date, append activity notes, explicitly convert into a new or existing demo author.
- Author 360 uses explicit stable fixture IDs to link projects, billing, books, royalties and support.
- Dashboard lead count and follow-up queue use the same session state.
- Original CRM vocabulary preserved from src/features/ppms-business/model.ts. Existing server CRM supports revision tracking and verified identity binding; do not treat this in-memory model as an API or production authorization.
- No actual contact details, persistence, live Firebase, authentication, signing, financial writes, or external notifications. Session resets on page reload.
- Phase 02 and 03 must pass build, browser review and dependency audit before merge. Later integration must use trusted original API contracts, authorization, revisions, idempotency and canonical UIDs.
- Added automated model tests for duplicates, date validation, stage updates, history and conversion.
