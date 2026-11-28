/**
 * Capture real saved pages in the exact payload shape the bookmarklet / Anchor
 * Tab sends: { url, title, innerText, jsonLd: string[] }.
 *
 * Usage:
 *   npx tsx scripts/capture-fixtures.ts
 *   npx tsx scripts/capture-fixtures.ts --force
 *
 * Add harder pages to URLS over time. Review every generated `expected` block
 * by hand before trusting the 90% gate.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeHtmlEntities } from "../lib/html";

const URLS = [
  {
    slug: "remotive-wordpress-theme-plugin",
    url: "https://remotive.com/remote-jobs/software-development/wordpress-theme-plugin-developer-2091179",
    note: "Remotive JSON-LD; contract, USD yearly range, Americas/LATAM/Canada/USA.",
  },
  {
    slug: "remotive-german-support",
    url: "https://remotive.com/remote-jobs/customer-service/produktspezialist-in-german-speaking-2091212",
    note: "Remotive JSON-LD; Europe/EMEA/Germany, full-time, no salary.",
  },
  {
    slug: "remotive-content-reviewer-us",
    url: "https://remotive.com/remote-jobs/all-others/content-reviewer-united-states-2091177",
    note: "Remotive JSON-LD; USA-only, part-time, USD hourly.",
  },
  {
    slug: "remotive-fullstack-contract",
    url: "https://remotive.com/remote-jobs/software-development/full-stack-developer-2091165",
    note: "Remotive JSON-LD; worldwide, contract, USD monthly range.",
  },
  {
    slug: "remotive-office-assistant",
    url: "https://remotive.com/remote-jobs/marketing/remote-office-assistant-1680495",
    note: "Remotive JSON-LD; worldwide, full-time, USD yearly range.",
  },
  {
    slug: "remotive-rails-tech-lead",
    url: "https://remotive.com/remote-jobs/software-development/tech-lead-full-stack-rails-engineer-2069746",
    note: "Remotive JSON-LD; USA/Canada, full-time, USD yearly range.",
  },
  {
    slug: "remotive-freelance-writer",
    url: "https://remotive.com/remote-jobs/writing/freelance-writer-1185979",
    note: "Remotive JSON-LD; worldwide, freelance, USD hourly range.",
  },
  {
    slug: "ashby-openai-account-associate",
    url: "https://jobs.ashbyhq.com/openai/fa49d49e-0a9b-4927-898e-2e3faa6be981",
    note: "Ashby JSON-LD; hybrid, full-time.",
  },
  {
    slug: "greenhouse-anthropic-applied-scientist",
    url: "https://job-boards.greenhouse.io/anthropic/jobs/5468939008",
    note: "Greenhouse without JSON-LD; text-only path.",
  },
  {
    slug: "greenhouse-anthropic-fellows",
    url: "https://job-boards.greenhouse.io/anthropic/jobs/5183044008",
    note: "Greenhouse without JSON-LD; text-only path, title contains 'Job Application for'.",
  },
  {
    slug: "remoteok-lemon-senior-data-engineer",
    url: "https://remoteOK.com/remote-jobs/remote-senior-data-engineer-lemon-io-1138229",
    note: "RemoteOK; one malformed JSON-LD chunk and no JobPosting, text-only fallback.",
  },
];

const dir = join(process.cwd(), "tests", "fixtures", "jobs");
const force = process.argv.includes("--force");

function bodyText(html: string): string {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  return decodeHtmlEntities(
    body
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
      .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|ul|ol|blockquote)>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 30_000);
}

function jsonLdChunks(html: string): string[] {
  return [
    ...html.matchAll(
      /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ].map((match) => match[1].trim());
}

function pageTitle(html: string): string {
  const raw = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  return decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
}

function jsonLdSummary(chunks: string[]): unknown[] {
  return chunks.map((chunk) => {
    try {
      const parsed = JSON.parse(chunk);
      const records = Array.isArray(parsed) ? parsed : parsed["@graph"] ?? [parsed];
      return records
        .filter((record: any) => String(record?.["@type"] ?? "").toLowerCase().includes("jobposting"))
        .map((record: any) => ({
          title: record.title,
          company: record.hiringOrganization?.name,
          employmentType: record.employmentType,
          baseSalary: record.baseSalary,
          jobLocation: record.jobLocation,
          applicantLocationRequirements: record.applicantLocationRequirements,
          jobLocationType: record.jobLocationType,
          validThrough: record.validThrough,
        }));
    } catch {
      return "MALFORMED_JSON";
    }
  });
}

async function main() {
  mkdirSync(dir, { recursive: true });

  for (const entry of URLS) {
    const file = join(dir, `${entry.slug}.json`);
    if (existsSync(file) && !force) {
      console.log(`skip ${entry.slug} (exists)`);
      continue;
    }

    const response = await fetch(entry.url, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
        accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
    const html = await response.text();
    const payload = {
      url: response.url || entry.url,
      title: pageTitle(html),
      innerText: bodyText(html),
      jsonLd: jsonLdChunks(html),
    };

    const fixture = {
      name: entry.slug,
      source: new URL(entry.url).hostname,
      capturedAt: new Date().toISOString().slice(0, 10),
      note: entry.note,
      httpStatus: response.status,
      payload,
      // Hand-verify these values. Do not trust the capture blindly.
      expected: {
        title: null,
        company: null,
        needsReview: null,
        payUsdMonth: null,
        hiresEthiopia: null,
        contractType: null,
      },
    };

    writeFileSync(file, JSON.stringify(fixture, null, 2) + "\n", "utf8");
    console.log(
      `captured ${entry.slug} status=${response.status} bytes=${html.length} text=${payload.innerText.length} jsonLd=${payload.jsonLd.length}`,
    );
    console.log("  title:", payload.title);
    console.log("  jsonld:", JSON.stringify(jsonLdSummary(payload.jsonLd)).slice(0, 800));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
