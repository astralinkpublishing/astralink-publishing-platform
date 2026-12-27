# PPMS verification and preview

## Local checks

| Check | Result |
| --- | --- |
| Bun install with committed lockfile | Passed with Bun 1.4.5, 250 packages. Bun reported three dependency postinstalls were blocked by its default policy. |
| TypeScript and Firestore ESLint | Passed with `npm run lint`. |
| Unit tests | 75 passed, including 5 migration tests for record scope, newer files, edition scope, queue deduplication, provider reconciliation, authorization and review replay. |
| Existing Firestore source checks | 6 passed using `node --experimental-strip-types --test firestore.rules.test.ts`. |
| Local Firestore emulator | Current rules denied trusted evidence/review/history access to anonymous, author, and active admin browser identities. The admin token included the reviewer claim. The emulator used synthetic records only. |
| Focused browser tests | 3 passed in Chromium. Record selection, keyboard and hover inspection, direct project-to-agreement handoff, standalone Author Portal, and embedded browser documents without external requests. |
| Production builds | Both Admin and standalone Author builds passed. Vite reported chunks larger than 500 kB. |
| Full legacy browser suite | Outside the focused run. Some older specs refer to Billing 4.0 and expect a pre-PPMS dashboard. |
| Live validation | Owner-approved staging, Firebase identity, private files and sandbox provider transport remain release gates. |

The first install filled the workspace cache. Clearing generated local build and cache data allowed frozen-lockfile installation to succeed. No dependency versions or committed lockfile changed.

## Run the synthetic preview

From the repository root, use the existing Bun lockfile and Node 22+.

```sh
bun install --frozen-lockfile
npm run build:preview
node preview/serve.mjs
```

Open `http://127.0.0.1:4173/` for the launcher with both demo options or `http://127.0.0.1:4174/` for the standalone Author Portal. These loopback addresses are for the computer running this command. The preview server refuses folders without the synthetic build marker. A separate browser build mode substitutes throwing stubs for Firebase APIs and removes external application links. Loopback and offline HTML policies disable network connections.

For a setup-free download, build with `npm run build:preview:offline` and open `dist-preview-offline/Astralink-PPMS-admin.html` or `dist-preview-offline/Astralink-PPMS-author.html`. The Admin HTML can launch either application. Changes reset when the file reloads. The independent Author Portal uses its own browser state.

Focused tests:

```sh
npm run build:preview
npm run build:preview:offline
PPMS_OFFLINE_PREVIEW_DIR=dist-preview-offline npm run test:browser -- browser-tests/ppms-migration.spec.mjs
```

Use `PPMS_PLAYWRIGHT_CHROMIUM` for an existing Chromium executable if needed. The test loads the self-contained documents through Playwright route fulfillment and verifies that no external asset requests are made. The managed browser blocks `file://` navigation by policy. Direct double-click behavior on unmanaged browsers remains unverified here.

For the local Firestore emulator, start it with project `demo-astralink-ppms` and the committed `firestore.rules`, bound to `127.0.0.1`. Run `FIRESTORE_EMULATOR_HOST=127.0.0.1:8765 node --test tests/emulator/ppms.firestore.test.mjs` with the emulator listening on port 8765. The test requires a loopback address and uses an explicit demo project.
