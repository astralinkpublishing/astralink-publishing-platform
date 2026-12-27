# Astralink experimental monorepo

- Main lives in `apps/main`. Admin and the independent Author Portal entry point live in `apps/admin`. Read the affected app's guidance before editing it.
- For performance, interface, motion, or mobile work, read [.agents/skills/astralink-experience/SKILL.md](.agents/skills/astralink-experience/SKILL.md).
- Keep changes within the requested application. Preserve Author's distinct `author/` entry point and `dist-author/` output. Keep the nested Medusa and Admin server packages on their own lockfiles.
- Use Node.js 24 and `npm ci` at the root. Run only the relevant `build:main`, `build:admin`, or `build:author` npm script and focused tests. Use the Turbo cache and defer full browser suites unless the task requires them.
- Run `npm run dev` to preview Main (`/`), Admin (`/admin/`), and Author Portal (`/author-portal/`). Legacy `/bookstore` routes redirect to `/authors`.
- Keep runtime environment files and credentials outside Git and scoped to each application. Preserve Firebase rules, API boundaries, and independent hosting roots. This experiment does not authorize deployments or changes to live Firebase resources.
