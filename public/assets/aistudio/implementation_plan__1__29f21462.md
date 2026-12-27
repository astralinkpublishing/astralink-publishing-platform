# Astralink Publishing — Phase 2: Publishing Onboarding, Agreements & Registration Polish

Refining Astralink's publishing plan selection, agreement review, signing, and activation journey into a calm, plain-language experience for Indian first-time authors across the Main website, My Account project card, and Author Portal — strictly UI/UX only, preserving every existing backend API, authorization gate, and payment rule.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> The four scope and product decisions below were confirmed before drafting this plan. Everything in this phase stays strictly within the presentation and client-side UX layer without changing backend APIs, Firestore schemas, authentication architecture, or payment verification rules.

- **Confirmed Scope:** **Phase 2 — Publishing Onboarding & Agreements** (Audit Section 6 + Section 14 onboarding/agreement terminology), plus the remaining **Section 2** sign-in friction fix.
- **Backend Boundary:** **Strictly UI/UX only** — all existing API endpoints, server-authoritative agreement verification, idempotency keys, Zoho/Medusa payment gates, and adaptive Author Portal menu eligibility remain completely untouched.
- **Registration Friction:** **Remove Confirm Password** from both email and mobile registration forms while keeping the 44px show/hide password toggle and upfront minimum-length guidance (`Must be at least 6 characters.`).
- **Workspace Scope:** Apply author-facing agreement, activation, and terminology refinements consistently across **both the Author Portal and the My Account publishing project card**.

---

## 1. Overview & Core Concept

- **What It Does:** Guides a first-time author from choosing a publishing plan to reviewing standard publishing terms, optionally adding customization notes, electronically signing their approved agreement, and seeing a clear activation path — without exposing internal publishing ERP or legal-ops vocabulary.
- **Target Audience / Persona:** A 35-year-old Indian first-time author (educator, working professional, creative writer, or independent researcher) who cares deeply about book quality, transparent pricing, copyright safety, and clear next steps, and often reviews agreements on a mobile phone.
- **Key Value:** Eliminates hesitation and jargon at the highest-trust moment in the customer journey (before signing and paying) while keeping the exact agreement-first legal rigor and payment safety already built into Astralink.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Streamlined Account Registration (Section 2 Polish)**
   - Both email registration and mobile registration display a single **Password** field with upfront guidance (`Must be at least 6 characters.`) and an accessible 44px visibility toggle — removing the redundant Confirm Password field so mobile users sign up faster with fewer typos.
2. **Publishing Plan Selection & Book Details (Main Website & Author Portal)**
   - Plans display consistent pricing, clear included-service checklists, complimentary author copy counts, and plain-language royalty explanations in expandable **Plan details** sections.
   - Author full legal name and phone/WhatsApp pre-fill automatically from the signed-in user's existing profile/account state when available (purely client-side pre-fill).
   - Book title accepts a working title with reassuring helper text (`A working title is fine — you can finalize it later with our editorial team.`).
   - Language input provides quick-select / searchable suggestions (`English`, `Hindi`, `Marathi`, `Bengali`, `Tamil`, `Telugu`, `Gujarati`, `Kannada`, `Malayalam`, `Punjabi`, `Urdu`, `Bilingual`, plus custom entry) so Indian authors don't have to guess formatting.
   - Draft saving remains clear and safe; **Cancel** preserves or confirms draft safety cleanly, and the final submission button uses calm human copy: **Send for review** (with upfront reassurance: `No payment is collected while our team reviews your request.`).
3. **Four-Section Publishing Agreement Review (Canonical Request Flow, Author Portal & My Account Card)**
   - All four sections keep their proven accordion architecture with warmer, customer-friendly headings and concise subtitles:
     1. **Your publishing plan** — *Services, price, and included benefits*
     2. **Publishing terms** — *Copyright, royalties, and responsibilities* (comfortable serif reading measure `max-w-[68ch]`, generous `1.85` line height)
     3. **Changes to your plan** — *Optional requests and custom services*
     4. **Changes to your agreement** — *Discuss any terms with our team*
   - Clear visual separation between **submitted conversation notes** and **unsent draft comments**, and **Request changes** automatically carries forward any draft notes already typed in Sections 3 or 4 so the author never has to type feedback twice.
   - Technical labels are translated into plain customer language (`Revision N` moved to quiet secondary metadata, `Agreement execution` → `Agreement signed`, `Approved revision` → `Approved version`, `Payment schedule` → `Upcoming payments`, `Publishing applicant` → `Your publishing request`, `Portal activation` → `Start your publishing journey`).
4. **Invitation Acceptance & Electronic Signing**
   - Secure email invitation links remain the primary flow; manual **Invitation ID** and **Invitation Code** entry is neatly tucked behind a calm secondary fallback (`Have an invitation code?`) instead of intimidating first-time authors on arrival.
   - In the **Review & Sign** modal, **Full legal name** pre-fills from the agreement's known author name (editable for confirmation), the mandatory electronic consent checkbox stays prominent, **Draw or upload signature** remains optional, and **Government ID reference** is framed strictly as optional rather than a mandatory blocker.
   - Once signed by both parties, the confirmation card shows a clear **Download signed agreement** primary button, and **Complete profile** only appears when profile completion is actually pending (never nagging already-complete authors).
   - In **My Account's Publishing Journey card** and **Author Project Workspace**, pre-activation and post-signing steps mirror the exact same calm milestone labels, status language, and clean payment/portal handoff.

### Visual Identity & Theme

- **Aesthetic Direction:** Apple Store checkout calm combined with Claude's minimalist editorial restraint, preserving Astralink's publishing identity.
- **Color Palette & 60-30-10 Discipline:**
  - *60% Neutral Canvas:* Soft paper off-white `#F6F7F9` (`--background`) and crisp white `#FFFFFF` primary document surfaces.
  - *30% Structural Surfaces:* Hairline cool borders `#E2E6EC` / `#ECEFF4`, subtle inset summary surfaces `#F8FAFC`, and Muted Slate `#53647C` secondary copy.
  - *10% Accent Budget:* Astralink Navy `#0A2A66` (`--primary`) reserved for primary CTAs, active accordion titles, and completed milestones; Signature Copper `#CE6C2F` / `#AD5528` (`--accent`) reserved strictly for current-step highlights, active focus rings, and quiet category kickers.
- **Typography & Hierarchy:** Preserve Astralink's existing sans-serif UI + editorial serif agreement body pairing (no font regressions). All prices, copy counts, dates, and GST figures enforce `tabular-nums`. Headlines use balanced wrapping (`text-wrap: balance`) with zero all-caps shouting.
- **Anti-Slop & Mobile-First Rules:**
  - Zero static pill enclosures on dates, revisions, plan tiers, or statuses (use clean unboxed text separated by `·`, keeping pills only for interactive filter buttons).
  - Zero thick colored left borders (`border-l-2` / `border-l-4`) on publisher replies or callouts — distinguish publisher vs. author messages using subtle surface contrast and clean hairline borders.
  - All inputs use `16px` (`text-base sm:text-sm`) on mobile to prevent iOS Safari zoom; all buttons, checkboxes, and accordions meet `min-h-11` (`44px+`) touch targets.

### Interactive Feedback & Motion

- Smooth `150–200ms` accordion chevron rotation and hover transitions (`prefers-reduced-motion` respected).
- Existing `AstralinkLoader` and `AstralinkBusyIcon` used for every async fetch/submission state (never generic spinners, no visible `"Loading..."` text).
- Inline validation and confirmation notices directly adjacent to the action that triggered them, preserving typed form state whenever navigating between Book Details and Agreement Review.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Unify Four-Section Terminology Without Merging Separate Flows**
  - *Chosen Approach:* Keep both existing onboarding flows (Canonical Publishing Request Flow and Author Portal Plans/Agreement Review) wired to their respective backend contracts, while unifying their visual layout, four-section titles, and customer-facing copy.
  - *Why:* Eliminates author confusion across Main and Author Portal with zero risk of breaking existing API contracts, tests, or staged rollout flags.
  - *Alternatives Considered:* Rewriting all onboarding routes into a single shared API flow — rejected because this phase is strictly UI/UX only.

- **Decision 2: Pre-Fill Request & Signing Fields Strictly on the Client**
  - *Chosen Approach:* Pre-populate Full Legal Name, Mobile/WhatsApp, and Billing Address from the already-loaded signed-in profile context on the Main flow, and pre-fill Full Legal Name in the signing modal from the loaded agreement contract.
  - *Why:* Cuts repetitive typing for Indian first-time authors immediately without adding new backend endpoints.
  - *Alternatives Considered:* Building a cross-app profile sync API — deferred to the backend phase.

- **Decision 3: Carry Draft Notes into "Request Changes" Automatically**
  - *Chosen Approach:* When an author types notes inside **Changes to your plan** or **Changes to your agreement** and clicks **Request changes**, pre-populate and summarize those unsent drafts inside the change-request confirmation modal while clearly labeling posted notes vs. unsent drafts.
  - *Why:* Prevents the frustrating double-entry gap called out in Audit Section 6 where authors type comments in the accordion and then face a blank Request Changes dialog.
  - *Alternatives Considered:* Disabling inline textareas before clicking Request Changes — rejected because inline exploration is more natural while reading the agreement.

- **Decision 4: Demote Manual Refresh & Manual Invitation Entry**
  - *Chosen Approach:* Keep window-focus/post-action automatic refreshes active and style manual **Refresh** and **Have an invitation code?** as quiet secondary controls instead of competing with primary CTAs.
  - *Why:* Keeps one dominant focal anchor per screen (**Send for review** or **Review & Sign**) while preserving full manual fallback capability for edge cases.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Hierarchy

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                   ASTRALINK PHASE 2 UI/UX LAYER (CLIENT)                  │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │
        ┌───────────────────────────┼───────────────────────────┐
        ▼                           ▼                           ▼
┌───────────────────┐   ┌───────────────────────┐   ┌───────────────────────┐
│   Sign-in Polish  │   │  Main Site Onboarding │   │     Author Portal     │
│  (Auth Screens)   │   │  & My Account Card    │   │  Plans & Agreements   │
├───────────────────┤   ├───────────────────────┤   ├───────────────────────┤
│ • Email & Mobile  │   │ • Plan Picker & Book  │   │ • Plan Directory      │
│   Registration    │   │   Details (pre-fill + │   │   (expandable specs)  │
│   (single password│   │   searchable language)│   │ • 4-Section Draft     │
│   + 44px eye)     │   │ • 4-Section Agreement │   │   Submission          │
│                   │   │   Draft Review        │   │ • Canonical & Local   │
│                   │   │ • Agreement & Cart    │   │   Agreement Review    │
│                   │   │   Payment Gate UI     │   │ • Review & Sign Modal │
│                   │   │ • Milestone Stepper   │   │   (pre-filled name,   │
│                   │   │ • My Account Journey  │   │   optional visual sig)│
│                   │   │   & Workspace Card    │   │ • Invitation Fallback │
└─────────┬─────────┘   └───────────┬───────────┘   └───────────┬───────────┘
          │                         │                           │
          └─────────────────────────┼───────────────────────────┘
                                    ▼
┌───────────────────────────────────────────────────────────────────────────┐
│         UNCHANGED BACKEND APIS, AUTH, AGREEMENTS & PAYMENT GATES          │
│  Firebase Auth · Firestore Profile · Publishing/Agreement API · Medusa/   │
│  Zoho Verification · Idempotency Keys · Zero-Due Internal Test Guards     │
└───────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State (Client Presentation Only)

- **Existing Authoritative Data Preserved:** Canonical plans (`planId`, `version`, `basePricePaise`, `includedServices`, `deliverables`, `includedAuthorCopies`, `royaltyTerms`, `publishingTimeline`), agreement revisions & threads, milestone progress (`Draft → Submitted → Review → Approved → Signing → Signed`), and verified payment/entitlement records remain untouched.
- **Client UI State Refinements:**
  - *Registration state:* Single `password` state in email and mobile sign-up (removing `confirmPassword` validation mismatch errors while keeping the ≥6 character check).
  - *Language selector state:* Curated Indian + international publishing language suggestions bound via native `<datalist>` / accessible quick-pick chips alongside free-text entry so any custom language still submits cleanly to the existing `language` string field.
  - *Agreement customization state:* Clear separation between persisted `planThread` / `agreementThread` entries and unsent local `planNote` / `note` drafts, surfaced cleanly inside both inline accordions and the `Request changes` dialog.
  - *Pre-fill derivation:* One-time initial default population from signed-in `userProfile` / `user` (for Main onboarding) and `review.contract.authorName` / `author.name` (for signing dialogs), never overwriting edits the user has already typed.

### Interactive Component & State Mapping

| Interactive Flow | User Trigger | State Transition & Handler Behavior |
| :--- | :--- | :--- |
| **Registration Forms** | User types password & toggles visibility | Single password input with 44px show/hide button validates length ≥ 6 and submits directly to existing `signUpWithEmail` / `signUpWithMobile`. |
| **Book Details Pre-fill & Language** | User opens publishing request or picks language | Initializes legal name, phone, and billing address from signed-in profile if no restored draft overrides them; selecting a language fills the `language` input immediately. |
| **Draft Safety & Cancel** | User toggles draft memory or steps back | Preserves form inputs when navigating between Book Details and Agreement Review; displays clear, non-technical draft status without blocking submission. |
| **4-Section Agreement Accordions** | User expands/collapses any of the 4 sections | Smoothly toggles section visibility with `aria-expanded`; displays count of saved notes vs. unsent draft indicator on Sections 3 & 4. |
| **Add Comment vs. Request Changes** | User posts a thread note or clicks **Request changes** | Posting a thread note sends immediately via existing comment API and clears only that draft; clicking **Request changes** opens the modal pre-filled with any unsent Section 3/4 draft notes and submits via existing `submitAgreementReview`. |
| **Invitation Fallback** | User clicks **Have an invitation code?** or **Accept invitation** | Opens clean modal for manual ID/code entry while keeping link-based acceptance primary; reloads agreement list on success. |
| **Electronic Signing** | User clicks **Review & Sign** → confirms name + consent → **Accept & Sign** | Pre-fills full legal name from contract; toggles optional visual signature pad cleanly; invokes existing `signAgreement` and refreshes into signed confirmation with **Download signed agreement**. |
| **My Account Project Card Sync** | User views publishing journey or workspace agreement panel | Reflects the unified customer-friendly milestone labels, stage summary, and direct **Open agreement** / **Continue to Author Portal** actions while keeping all existing workspace tabs and test-plan guards intact. |

### Targeted Verification Strategy (Post-Approval)

- Update and run targeted unit tests covering registration (`authExperience.test.ts`), publishing onboarding/agreement flows (`canonicalPublishingRequest` / `unifiedAccountJourney` / `unifiedAuthorProjectCard`), and Author Portal agreement review tests.
- Run workspace TypeScript checks and selective builds for `apps/main`, `apps/admin`, and `apps/admin` Author Portal (`build:main`, `build:author`) plus live preview verification on desktop and mobile viewports.
