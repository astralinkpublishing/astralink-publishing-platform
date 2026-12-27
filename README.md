# Astralink experimental monorepo

This repository combines the Main website, Admin workspace, and independent Author Portal build.

## Source commits

| Source `main` | Commit | Imported location |
| --- | --- | --- |
| `isrmayank/ASTRALINK-MAIN-30` | `6a7ce5ef8aee046b5865cf909223eccf473d054d` | `apps/main` |
| `isrmayank/ASTRALINK-ADMIN-30` | `8b6cbb97a5e9e0f02be8dc4e301205627ced4392` | `apps/admin`, including `apps/admin/author` |

The source trees were imported by Git. The imported workflows remain under their original app directories as references. npm Workspaces uses a root lockfile with nested installations. The app lockfiles, `apps/main/Astralink-Commerce`, and `apps/admin/server` retain their own installation boundaries.

## Develop and build

Use Node.js 24 and run `npm ci` from this directory. Run `npm run dev` on `PORT` (default `3000`) to preview Main (`/`), Admin (`/admin/`), and Author Portal (`/author-portal/`). Legacy `/bookstore` paths redirect to `/authors`. Run `npm run dev:check` for a dependency-free route smoke test.

| Application | Selective build | Output |
| --- | --- | --- |
| Main | `npm run build:main` | `apps/main/dist` |
| Admin | `npm run build:admin` | `apps/admin/dist` |
| Author | `npm run build:author` | `apps/admin/dist-author` |

`npm run build` builds Main, Admin, and Author Portal using each application's defaults. `npm run test:main` and `npm run test:admin` select the corresponding unit suites. Keep Vite env files in the app root or in `apps/admin/author` for Author. Use the filtered build when exporting app-specific environment variables.

## Firebase hosting boundaries

The same-origin account uses `/account`, `/author-portal/`, and `/admin/`. Build the mounted portal with `npm run build:author:mounted`. Main's monorepo server serves those separate outputs when present. The standalone Author build remains available through `npm run build:author`. Use the existing trusted publishing API origin in the Main and Author build environments for Author entitlement.

| Application | Configuration | Hosting input |
| --- | --- | --- |
| Main | `apps/main/apphosting.yaml` | `apps/main` App Hosting root with the Vite bundle and packaged Express server |
| Admin | `apps/admin/firebase.hosting.admin.json` | `admin` Firebase Hosting target and `dist` |
| Author | `apps/admin/firebase.hosting.author.json` | `author` Firebase Hosting target and `dist-author` |

Main's server keeps the existing `/api` routes. Admin and Author keep their existing API configuration and deployable static outputs. Hosting target bindings, backend environment variables, and secrets belong to their respective Firebase environments. The imported Firestore, Storage, and emulator configurations remain app-scoped. Existing deployment workflows were not enabled, and no cloud rollout or Firebase resource changes were performed.

## Migration verification

- Node.js 24.22.3 and npm 11.21.3 installed the workspace lockfile. Package resolution was checked from each workspace.
- All three builds passed. Each filtered build scheduled exactly one task and hit the local Turbo cache on its repeat run. The app builds emitted CSS optimization and chunk size warnings.
- Each launcher selection returned its own page and Vite entry point. A loopback smoke check for the packaged Main server confirmed the app and its API routing.
- Firebase rollout, live AI Studio verification, and full browser and emulator suites were deferred.
