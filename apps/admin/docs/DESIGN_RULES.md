# Astralink Design & Copy Rules

These rules are mandatory for all current and future modules across **Astralink Admin 30** and the **Integrated Author Portal**.

---

## 1. Strict No Vibe-Coded Text Policy

Interface copy must be concise, factual, and operational. Never add decorative, promotional, or AI-generated filler copy.

### Banned Patterns
Do not add:
- Decorative taglines or slogans (e.g., *"Your publishing journey starts here"*, *"Everything you need in one place"*, *"Seamlessly manage your workflow"*, *"A smarter way to publish"*, *"Welcome to your command center"*).
- Unnecessary subtitles below page headings when the heading and controls are already self-explanatory.
- Decorative eyebrow kickers above section titles unless functionally required (e.g., `Preview mode`).
- Redundant section intros that repeat the section heading.
- Congratulatory or celebratory filler text.

### Required Copy (Always Preserve)
Always keep:
- Form validation messages and inline error explanations.
- Destructive action confirmation text.
- Financial disclosures, royalty/payout notes, and audit references.
- Legal agreement clauses, execution confirmations, and security warnings.
- Accessible labels (`aria-label`, `aria-describedby`, `role="status"`).

---

## 2. Button & Action Feedback Discipline

- Primary actions use **Astralink Navy** (`variant="primary"`). Never style default submit buttons green.
- Green feedback (`status="success"`) appears **only after** a real, verified completion (`Save → Saving… → Saved`, `Approve → Approving… → Approved`, `Complete → Completing… → Completed`).
- While `loading` / `status="loading"`, disable duplicate clicks and preserve button height/layout.
- On failure (`status="error"`), display a clear retry label and accessible error message without resetting user input.

---

## 3. Progress & Task Completion Discipline

- Use `SegmentedProgress` for multi-stage production workflows (e.g., the 6 Book Production stages).
- Never replace the segmented workflow bar with circular progress rings, duplicate bars, or confetti.
- Progress indicators must reflect authoritative workflow/backend state only—never fake completion or bypass required approvals.
- Completed stages show a subtle checkmark (`320ms` draw) and muted emphasis so the next eligible or attention stage stands out clearly.
- 100% completion uses a calm `400ms` verified indicator—zero bouncing icons or celebrations.

---

## 4. Navigation & Layout Discipline

- Never add, remove, rename, or reorganize approved sidebar modules or submenus unless explicitly requested.
- Keep sidebar sizing and typography identical across every Admin module.
- Collapsed icon rail items must provide hover and keyboard-focus tooltips (`role="tooltip"`).
- Prefer the five Master Page Patterns (`DirectoryPattern`, `RecordWorkspacePattern`, `DocumentWorkspacePattern`, `DashboardPattern`, `FormGroupPattern`) rather than inventing ad-hoc page shells.

---

## 5. Future Module Compliance Checklist

Before merging any UI change:
1. All controls, inputs, tables, dialogs, tabs, statuses, and progress indicators import from `@/design-system`.
2. Colors, radii, spacing, and motion reference `src/styles/design-tokens.css` variables.
3. Zero promotional taglines, unnecessary page subtitles, or vibe-coded filler copy.
4. Keyboard navigation, focus rings, ARIA labels, and `prefers-reduced-motion` work cleanly on both desktop and mobile.
5. No business logic, Firestore security rules, financial calculations, or agreement execution rules were altered unintentionally.
