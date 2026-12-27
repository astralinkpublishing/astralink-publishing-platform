# Legacy Billing, Bookstore & Royalties UI Backup

This folder holds a complete backup of all non-PPMS UI components removed from the active Astralink Admin Workspace so that the Admin Panel stays focused strictly on **PPMS (Publishing Project Management System)**:

- **Invoicing, Quotations, GST, Expenses & Finance** -> handled externally via **Zoho Invoice**
- **Online Bookstore, Catalogue, Fulfillment & Sales** -> handled externally via **Medusa**

## Archived Files

- `domain/billingNavigation.ts` — Full 13-section legacy billing navigation
- `billing/BillingWorkspace.tsx` — Billing workspace with inline document chooser, ledger, and PDF downloads
- `billing/ExpenseWorkspace.tsx` — Purchases, vendors & expenses UI
- `billing/FinanceReports.tsx` — Monthly finance reports & sample bank reconciliation UI
- `billing/ProfitabilityWorkspace.tsx` — Book & author profitability snapshot UI
- `billing/InvoiceEditor.tsx` & `invoiceEditor.css` — In-app commercial invoice editor
- `billing/InvoiceDesigner.tsx` & `invoiceDesigner.css` — GST invoice layout designer
- `billing/BillingDocuments.tsx` — Quotations & Proformas UI
- `billing/ProductMaster.tsx` — In-app product & service master UI
- `billing/PublisherProfile.tsx` — Publisher profile settings UI
- `billing/GstSalesRegister.tsx` & `GstPreview.tsx` — GST sales register & preview UI
- `billing/PdfDownload.tsx` — Local PDF invoice download trigger
- `billing/IntegrationReadiness.tsx` — Legacy integration readiness view
- `books/BooksWorkspace.tsx` — Books, Author copies, Printing, Dispatch & local bookstore catalogue UI
- `royalties/RoyaltiesWorkspace.tsx` — Sales & Royalties statements and settlement UI

## Restoring

Copy any needed component back into `src/features/billing/`, `src/features/books/`, or `src/features/royalties/` and re-register its route in `src/domain/workspace.ts` and `src/app/App.tsx`. All underlying TypeScript domain models (`src/features/billing/*.ts`, `src/features/books/distributionModel.ts`, `src/features/royalties/royaltyModel.ts`) and Firestore collections/rules remain intact.
