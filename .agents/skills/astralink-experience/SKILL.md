---
name: astralink-experience
description: Refine or verify Astralink performance, responsive UI, accessibility, motion, and loading states across Main, My Account and sign-in, Admin, Author Portal, Bookstore, and shared components.
---

# Astralink experience

1. Read the affected app guidance and trace the normal route, data lifecycle, and shared components. Measure the relevant baseline with built output, request counts, or a browser trace.
2. Keep the approved Astralink brand, layouts, wording, and workflows. Reuse the area's current components, type scale, icons, colours, and spacing. Make labels actionable and feedback specific. Keep keyboard focus visible and preserve menu, dialog, and form semantics.
3. Keep first paint lean. Split heavy UI by route or interaction. Start independent reads together, share in-flight public reads, and reserve intent prefetch for likely navigations on healthy connections. Keep private reads scoped to the current account and server authority. Revalidate public catalogue data without creating redundant requests on focus.
4. Keep navigation, typing, and taps immediately responsive. Use short opacity or transform transitions for state cues. Keep sidebar expansion off the content layout path. Respect reduced motion and hover capability. Use the existing Astralink symbol for brief loading and its full animation only during a longer wait. Reveal content as soon as it is ready.
5. Check narrow mobile, touch targets, long labels, keyboard, reduced motion, and a throttled connection where the change affects them. Reserve media dimensions and keep wide data local to its own scroll area.
6. Run the affected application builds and relevant regression checks. Compare measurements under the same conditions. Preserve preview routes, independent builds, Firebase rules, public and authenticated API contracts, and the publishing, payment, and royalty workflows.

## References

This is original Astralink guidance informed by the following upstream projects. Their source files and examples are not bundled.

- [Vercel Agent Skills](https://github.com/vercel-labs/agent-skills) (MIT) for avoiding waterfalls, reducing startup JavaScript, and removing unnecessary renders.
- [Impeccable by Paul Bakaus](https://github.com/pbakaus/impeccable) (Apache-2.0) for refining existing design systems, responsive reflow, and accessibility.
- [Emil Kowalski's design engineering skills](https://github.com/emilkowalski/skills) (MIT) for short, purposeful and accessible interaction motion.
