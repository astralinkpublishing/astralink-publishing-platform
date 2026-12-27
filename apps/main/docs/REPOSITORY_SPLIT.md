# Astralink publishing site split

Source baseline: Astralink commit `66335f933778cc5675b0327539ae1ad25c541715`.

| Repository | Application |
| --- | --- |
| [Astralink](https://github.com/isrmayank/Astralink) | Publishing website, public forms, plan selection, and the existing Zoho Payments checkout |
| [Astralink-Bookstore](https://github.com/isrmayank/Astralink-Bookstore) | Bookstore, public author directory, author profiles, book details and order links |
| [Astralink-Author](https://github.com/isrmayank/Astralink-Author) | Author Portal and publishing agreement invitations |
| [Astralink-admin](https://github.com/isrmayank/Astralink-admin) | Mission Control, managed workspaces, Firestore infrastructure, and existing Cloud Run backend source under `operations/` |

Customer accounts, My Orders, and the Zoho Invoice integration are follow-up work. The existing Zoho checkout uses `/api/payments/zoho/*` in the publishing site's Express process. Static hosting must send those requests to that process before the SPA fallback. Finance and author permission rules are owned by the operational app during this split.

## Stage the apps before switching URLs

1. Deploy the extracted apps and the publishing site to isolated test origins backed by separate test Firebase resources. Keep `VITE_COMBINED_STAGING=true` and set `VITE_STAGING_FIREBASE_CONFIG` to the test project's JSON with `projectId`, `apiKey`, `authDomain`, and `firestoreDatabaseId`. Use test-only OAuth and Cloud Run settings. The frontend Firebase authorized domains and the backend's origin configuration must include the intended test origins.
2. Verify the standalone Bookstore, author profiles, Author Portal login, agreement invitations, and Mission Control with synthetic users. Verify that the Admin origin opens its own author preview so the existing same-origin session remains available.
3. Set `VITE_ASTRALINK_BOOKSTORE_ORIGIN`, `VITE_ASTRALINK_AUTHOR_ORIGIN`, and `VITE_ASTRALINK_ADMIN_ORIGIN` in the publishing build to the exact HTTPS origins. Set `VITE_ASTRALINK_PUBLISHING_ORIGIN` in the extracted apps for their return links. Continue serving existing URLs until the destination builds, API routing, and permissions are verified.
4. Test old `/bookstore`, `/authors/:slug`, `/author-portal`, `/agreement?id=…#invite=…`, and `/mission-control` links on staging before publishing the cutover. Missing destinations show an unavailable message. The application preserves secure agreement invitation fragments without moving them into the query string.
5. After approval, publish the destination apps first and the publishing build last. Keep the previous publishing deployment available. To roll back, restore the previous build serving the original local routes and investigate the destination independently.

The split itself needs no database export, data import, rule deployment, or permission change. The extracted apps reuse the original application and backend. Build separately with Node 24 and `npm ci --legacy-peer-deps`, then `npm run typecheck` and `npm run build`. The shared Firestore security rules and backend deployment runbooks are in the Admin repo.
