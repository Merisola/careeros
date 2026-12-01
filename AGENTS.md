# AGENTS.md

Next.js 14 App Router + Prisma 5 + Neon Postgres + Tailwind. Personal job-hunt tool ("CareerOS"). Node 26.x.

## Commands
- `npm run dev` / `npm run build` (build runs `prisma generate && next build`)
- `npm test` (vitest run) · `npm run typecheck` (tsc --noEmit)
- Single test: `npx vitest run lib/dedupe.test.ts` (tests are colocated as `lib/*.test.ts`)
- `npm run db:push` · `npm run db:prepush` · `npm run fixtures:capture` · `npm run gen:html`

## Architecture gotchas
- **The root `/` is NOT a React page.** It is a single-file HTML/JS app ("Career Brain")
  served by `app/route.ts`, which injects API token + origin into `career-brain.html`.
  `lib/career-brain-html.ts` is AUTO-GENERATED from that HTML via `npm run gen:html` —
  never edit it by hand. There is no `app/page.tsx`.
- The old React UI (`components/careeros/`) is only reachable at `/classic`.
  `app/actions.ts` server actions are used by both shells.
- **Auth is session-cookie based, not Basic Auth** (README is stale on this).
  `middleware.ts` gates all non-`/api/*` routes with a signed 30-day cookie
  (`careeros_session`). Login: `/login` → `POST /api/auth/login` with
  `{username: "meron", password: APP_PASSWORD}`; cookie is HMAC-signed with
  `AUTH_SECRET` (falls back to `APP_PASSWORD`).
- `/api/*` is exempt from middleware. Each API route calls `requireApiAuth`
  (`lib/auth.ts`) for bearer tokens: legacy `API_TOKEN` env (scope `*`) or DB
  `ApiToken` rows (SHA-256 hash + prefix, scoped). Raw token is shown once.

## Database
- **No `prisma/migrations`** — schema is applied with `prisma db push`.
- Single `Profile` row (handle `meron`, upserted by `getProfile()` in `lib/db.ts`).
- `Kit` rows are immutable snapshots, unique per `(jobId, version)`.
- Before pushing to a DB that may have duplicate job URLs, run `npm run db:prepush`
  first — the unique `dedupeKey` index will fail on duplicates.
- `@updatedAt` columns must be pre-created with a `DEFAULT` on non-empty tables
  (Postgres "column contains null values"). See `docs/MIGRATION.md`.

## Paths & tooling
- `@/*` resolves to the repo root (tsconfig + vitest config).
- Scripts load `.env` via `loadEnvConfig(process.cwd())` from `@next/env`.
- `Anchor ex d3/` is a separate Chrome extension (own `.git`); excluded from
  tsconfig, not part of the Next app.
- `opencode.json` is gitignored but contains a real Cloudflare API key — don't commit it.

## Testing quirks
- `lib/extract.test.ts` reads `tests/fixtures/jobs/*.json` and enforces ≥10 fixtures
  and a 90% title/company accuracy gate. Captured fixtures ship with `expected: null`;
  run `npm run fixtures:capture` and hand-fill the `expected` fields or these tests fail.
- `scripts/smoke-test.ts` is stale (still tests Basic Auth, expects `/` behind Basic
  auth) and is not wired into any npm script. Don't trust it as a source of truth.
