# Career Brain migration

This branch replaces the UI but keeps the existing Next.js/Prisma/Neon backend,
`/api/jobs/intake`, `/api/mcp`, Basic Auth and the legacy `API_TOKEN`.

## 1. Safety net

- The old UI is preserved on `main` and on the annotated tag `careeros-classic`.
- The new work lives on `feat/career-brain`.
- The old UI is also reachable at `/classic` after cutover.

## 2. Create a Neon branch first

Do not run `db:push` against production. Create a Neon branch and use its
connection strings for both `DATABASE_URL` (pooled) and `DIRECT_URL` (direct).

Dashboard: Neon → Project → Branches → Create branch → copy connection strings.

CLI:

```bash
neonctl branches create --name career-brain-migration
neonctl connection-string career-brain-migration --pooled
neonctl connection-string career-brain-migration
```

Put the branch values in `.env` locally or in a throwaway `.env.migration`.

## 3. Backfill duplicate URLs before the unique index

The schema adds a unique `dedupeKey`. If the target database already has two
jobs with the same normalised URL, `prisma db push` will fail while creating
that index. The prepush script:

1. adds the nullable `dedupeKey` column if needed,
2. normalises every job URL (tracking params, LinkedIn job id, Indeed `jk`),
3. merges duplicate rows (oldest wins, kits are re-versioned),
4. writes the hashes.

```bash
npm run db:prepush
```

It is safe to run more than once. It never deletes the last remaining row for a
URL and never touches jobs whose URL is missing or unparseable.

## 4. Inspect the push before applying it

```bash
npx prisma db push --skip-generate
```

Read every warning. Expected additions:

- `Job`: `contact`, `deadline`, `payUsdMonth`, `tzGapHours`, `hiresEthiopia`,
  `contractType`, `notes`, `needsReview`, `source`, `isDemo`, `dedupeKey`,
  `extraction`, `updatedAt` and the new indexes.
- `Profile`: `baseCv`, `cvFormat`, `skills`, `settings`, `updatedAt`.
- `ApiToken` table.
- `Ghosted` is a string status value, not a database enum, so no data rewrite
  is needed.

Do not accept a warning that says a column or table will be dropped. Stop and
compare against `prisma/schema.prisma`.

### The `updatedAt` NOT NULL trap

`@updatedAt` is emitted as `TIMESTAMP(3) NOT NULL` with **no default**. Adding
that to a **non-empty** table fails in Postgres (`column contains null values`).
`Job` is usually empty on first migration, but `Profile` almost never is.

Pre-create both columns with a default before the push (idempotent):

```sql
ALTER TABLE "Profile" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Job"     ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
```

`db push` then reconciles the default away. Without this step the push can fail
partway (Job altered, Profile untouched).

### The `dedupeKey` unique-index warning

`prisma db push` reports "data loss" for the new unique index on `dedupeKey`.
That is only a real failure if two rows already share a normalised URL. The
prepush backfills and merges duplicates first, so run it, confirm zero
duplicates, then apply with:

```bash
npx prisma db push --accept-data-loss
```

Then apply and generate:

```bash
npm run db:push
npx prisma generate
```

## 5. Verify on the branch

```bash
npm run typecheck
npm test
npm run dev
```

Smoke test:

1. Add a job by pasting a description.
2. Add the same URL again with tracking parameters; it must merge into one row.
3. Change a status to `Applied`; the applied date is stamped once.
4. Create a token in Settings, copy it once, revoke it, and confirm 401.
5. Run `tools/list` and `get_progress` through `/api/mcp`.
6. Load sample data, confirm the sample badge appears, then confirm goal,
   follow-up, pipeline, "Up next" and MCP counts do **not** change.
7. Clear sample data.

## 6. Tokens

`API_TOKEN` still works and is treated as a legacy `*` token. New tokens are
created in Settings → API tokens:

- raw value is shown exactly once,
- only a SHA-256 hash and the visible prefix are stored,
- scopes are `intake:write`, `jobs:read`, `jobs:write`, `mcp`,
- `lastUsedAt` is updated at most once per minute,
- revoked tokens return 401 immediately.

No token is stored in `Profile.settings`, localStorage or Anchor config. The
bookmarklet and Anchor snippets contain `__PASTE_TOKEN_FROM_TOKEN_MANAGER__`.

## 7. Sample data

No sample rows are seeded automatically. "Load sample data" creates jobs with
`isDemo = true` and reserved `.invalid` URLs. They are excluded from:

- weekly goal progress,
- follow-ups due,
- "Up next",
- pipeline counts,
- every MCP tool.

They remain visible in the Pipeline with a sample badge so you can inspect the
UI. "Clear sample data" deletes them and cascades their kits.

## 8. Rollback

- UI only: check out `main` or `careeros-classic`, or use `/classic`.
- Schema: the changes are additive. Rolling back the code does not require
  dropping the new columns, but do not drop `dedupeKey` while the unique index
  exists without a backup.
- Database: restore the Neon branch or use Neon's point-in-time restore.

## 9. Location eligibility (composite matrix)

The old binary `hiresEthiopia` gate is replaced by a composite location check
driven by three additive columns on `Job`:

- `locationCountry String @default("")` — the locked country/region, display only.
- `locationScope String?` — `ethiopia | global | restricted_other | unknown`.
- `offersRelocation Boolean?` — three-state (`true` / `false` / `null` = silence).

The hunt setting `requireHiresEthiopia` is renamed `enforceLocationEligibility`.
`parseHuntSettings` still accepts the old key as a silent alias, so stored
settings keep working.

Eligibility is computed by the pure module `lib/eligibility.ts`:

- `ethiopia` → eligible across Remote / Hybrid / On-Site.
- `global` + `Remote` → eligible.
- `restricted_other` + `offersRelocation === true` → eligible across **all** work
  modes, including `Remote` (relocation sponsorship unlocks a locked region).
- `restricted_other` without relocation → blocked, for any work mode.
- any unknown signal (`locationScope` unknown/null, or an unknown work mode for a
  `global` scope) → `null`, reported as an unknown and surfaced for review,
  never auto-rejected.

**No backfill is performed.** Existing rows keep `locationScope = null`, which
resolves to `unknown` → unknown → "needs review" in the UI, never a silent
auto-reject. `hiresEthiopia` is retained as a legacy compat column; the new
fields drive filtering and scoring.

The columns are nullable / defaulted, so `prisma db push` only *adds* them. Run
the usual prepush (if duplicates are possible) then push:

```bash
npm run db:prepush
npm run db:push
```

`locationScope` is a plain string (no Postgres enum), so no data rewrite is
needed.
