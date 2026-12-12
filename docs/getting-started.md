# Getting Started

This guide gets you from a fresh clone to running tests, editing code, and serving the dashboard locally.

## Prerequisites

- **Node.js 24+** (verified on `v24.18.0`): Required so `npm test` can execute `src/lib/usage.test.ts` directly with Node's native TypeScript type-stripping (`process.features.typescript === "strip"`) without `tsx` or `ts-node`.
- **npm** (comes with Node.js).

## First-Time Setup

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Available Scripts (`package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `next dev` | Runs Next.js 16 Turbopack dev server on port `3000`. |
| `build` | `next build` | Compiles app, runs TypeScript (`tsc`), and prerenders static routes. |
| `start` | `next start` | Serves the production build from `.next/`. |
| `lint` | `eslint` | Runs `eslint-config-next/core-web-vitals` and `typescript`. |
| `test` | `node --test src/lib/usage.test.ts` | Executes the data sanitization and dashboard rollup test suite. |

## Important Project Conventions

### 1. Next.js 16 (`16.5.1`) Breaking Differences
Per `AGENTS.md`, this repo uses Next.js 16 with `cacheComponents: true` and `partialPrefetching: true` enabled in `next.config.ts`. Before changing routing, caching, or Server Component behavior, check the local version-matched docs inside `node_modules/next/dist/docs/`.

Key practical rules for this repo:
- **Do not export `export const dynamic = ...`** in Route Handlers or pages. It is unsupported when `cacheComponents: true` is enabled.
- Dynamic `GET` Route Handlers (like `src/app/api/usage/route.ts`) automatically opt into request-time execution when they read `new URL(request.url).searchParams`.

### 2. Offline-Safe Font Configuration
`src/app/layout.tsx` intentionally does **not** use `next/font/google` because Google Fonts fetches fail during offline or sandboxed builds. Instead, `src/app/globals.css` defines system UI sans and monospace stacks via `--font-sans` and `--font-mono`.

### 3. `.ts` Extensions in `src/lib/usage.test.ts`
`tsconfig.json` enables `"allowImportingTsExtensions": true` alongside `"noEmit": true`. That lets `src/lib/usage.test.ts` import `./usage.ts` with an explicit `.ts` extension, which Node 24's built-in test runner requires for ESM relative imports, while keeping Next.js and `tsc` happy.

Note that `package.json` does not set `"type": "module"`, so `node --test` prints a harmless `MODULE_TYPELESS_PACKAGE_JSON` reparsing notice when running `usage.test.ts`.
