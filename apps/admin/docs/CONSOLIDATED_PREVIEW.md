# Consolidated preview — review candidate

All twelve prototype phases are inherited from phase-12/release-validation at 77459eadfe0b7df39feb85b3c019a1fe7e8566aa. This branch is a single draft PR against main. Earlier stacked PRs remain unmerged for history; do not merge all stacked PRs independently. Main is unchanged.

Previous CI: 34 unit tests and both builds passed; 4/5 browser tests passed. At 390px Authors & CRM caused document width 453px. An absolutely positioned visually-hidden table label can escape its scroll container; bound those labels to their table cells and the scroll container. Verify the same mobile regression test; do not waive it.

CI uses the actual compiled builds via the dependency-free localhost preview launcher for browser tests. Artifacts: compiled review ZIP (only on successful browser validation), and test evidence (including dependency audit and generated lockfile). Launcher rejects remote host headers, traversal, non-GET/HEAD, and disables network connections in page CSP. It is a demo-only localhost static server, not an authentication boundary or production host.

Review ZIP: extract it, install Node 22+ if needed, run node preview/serve.mjs, open 127.0.0.1:4173 and :4174. No npm install required for ZIP. Author demo does not sync across sessions. No Firebase, live data, DNS or deploy changed.

Production remains blocked by dependency/lockfile review, existing backend security fixes, hosted staging, verified UID and canonical data reconciliation, full author parity, bookstore sync, backup and cutover authorization. See PHASE_11.md and PHASE_12.md.
