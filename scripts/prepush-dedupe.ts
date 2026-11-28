/**
 * Run this BEFORE `prisma db push` whenever the target database may contain
 * duplicate job URLs. It:
 *   1. adds the nullable "dedupeKey" column if it does not exist
 *   2. normalises every URL and computes a stable hash
 *   3. merges duplicate rows (oldest row wins, kits are re-versioned)
 *   4. writes the dedupe keys
 *
 * Only then is it safe for Prisma to create the unique index on "dedupeKey".
 *
 * Usage: npm run db:prepush
 */
import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { dedupeKeyForUrl } from "../lib/dedupe";

loadEnvConfig(process.cwd());

type JobRow = {
  id: number;
  url: string;
  title: string;
  company: string;
  status: string;
  appliedAt: Date | null;
  createdAt: Date;
  jdText: string;
  salary: string;
  workMode: string;
  keywords: string[];
  missing: string[];
};

type KitRow = { id: number; jobId: number; version: number };

const db = new PrismaClient();

function union(a: string[], b: string[]): string[] {
  return [...new Set([...(a ?? []), ...(b ?? [])].filter(Boolean))];
}

function earlier(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() <= b.getTime() ? a : b;
}

function chooseStatus(keeper: string, duplicate: string): string {
  // The oldest row wins, except that a still-Saved row yields to progress.
  return keeper === "Saved" && duplicate !== "Saved" ? duplicate : keeper;
}

async function ensureColumn() {
  const columns = await db.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'Job' AND column_name = 'dedupeKey'`,
  );
  if (columns.length === 0) {
    await db.$executeRawUnsafe(`ALTER TABLE "Job" ADD COLUMN "dedupeKey" TEXT`);
    console.log('Added nullable "Job"."dedupeKey" column.');
  } else {
    console.log('"Job"."dedupeKey" already exists.');
  }
}

async function main() {
  await ensureColumn();

  const jobs = await db.$queryRawUnsafe<JobRow[]>(
    `SELECT id, url, title, company, status, "appliedAt", "createdAt", "jdText",
            salary, "workMode", keywords, missing
     FROM "Job" ORDER BY id ASC`,
  );
  console.log(`Scanning ${jobs.length} job(s)...`);

  // Reset first so a partially completed previous run cannot violate the
  // unique index while we merge.
  await db.$executeRawUnsafe(`UPDATE "Job" SET "dedupeKey" = NULL`);

  const groups = new Map<string, JobRow[]>();
  let noUrl = 0;
  for (const job of jobs) {
    const key = dedupeKeyForUrl(job.url ?? "");
    if (!key) {
      noUrl += 1;
      continue;
    }
    const list = groups.get(key) ?? [];
    list.push(job);
    groups.set(key, list);
  }

  let duplicateCount = 0;
  let mergedCount = 0;

  for (const [key, group] of groups) {
    const [keeper, ...duplicates] = group;
    if (duplicates.length === 0) {
      await db.$executeRawUnsafe(`UPDATE "Job" SET "dedupeKey" = $1 WHERE id = $2`, key, keeper.id);
      continue;
    }

    duplicateCount += duplicates.length;
    await db.$transaction(async (tx) => {
      let merged = { ...keeper };

      for (const duplicate of duplicates) {
        merged = {
          ...merged,
          status: chooseStatus(merged.status, duplicate.status),
          appliedAt: earlier(merged.appliedAt, duplicate.appliedAt),
          createdAt: earlier(merged.createdAt, duplicate.createdAt) ?? merged.createdAt,
          jdText:
            (duplicate.jdText?.length ?? 0) > (merged.jdText?.length ?? 0)
              ? duplicate.jdText
              : merged.jdText,
          salary: merged.salary || duplicate.salary,
          workMode: merged.workMode || duplicate.workMode,
          keywords: union(merged.keywords, duplicate.keywords),
          missing: union(merged.missing, duplicate.missing),
        };

        const kits = await tx.$queryRawUnsafe<KitRow[]>(
          `SELECT id, "jobId", version FROM "Kit" WHERE "jobId" = $1 ORDER BY version ASC`,
          duplicate.id,
        );
        const keeperKits = await tx.$queryRawUnsafe<KitRow[]>(
          `SELECT id, "jobId", version FROM "Kit" WHERE "jobId" = $1 ORDER BY version ASC`,
          keeper.id,
        );
        let nextVersion = Math.max(0, ...keeperKits.map((kit) => kit.version));
        for (const kit of kits) {
          nextVersion += 1;
          await tx.$executeRawUnsafe(
            `UPDATE "Kit" SET "jobId" = $1, version = $2 WHERE id = $3`,
            keeper.id,
            nextVersion,
            kit.id,
          );
        }

        await tx.$executeRawUnsafe(`DELETE FROM "Job" WHERE id = $1`, duplicate.id);
        mergedCount += 1;
      }

      await tx.$executeRawUnsafe(
        `UPDATE "Job"
         SET status = $1, "appliedAt" = $2, "createdAt" = $3, "jdText" = $4,
             salary = $5, "workMode" = $6, keywords = $7, missing = $8, "dedupeKey" = $9
         WHERE id = $10`,
        merged.status,
        merged.appliedAt,
        merged.createdAt,
        merged.jdText,
        merged.salary,
        merged.workMode,
        merged.keywords,
        merged.missing,
        key,
        keeper.id,
      );
    });
  }

  console.log(
    `Done. ${groups.size} unique URL(s), ${duplicateCount} duplicate row(s) merged, ` +
      `${noUrl} row(s) without a usable URL left with a null dedupeKey.`,
  );
  if (mergedCount !== duplicateCount) {
    console.log(`Note: ${mergedCount} merge(s) reported inside transactions.`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
