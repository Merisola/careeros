import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { loadDemoJobs, clearDemoJobs } from "../lib/demo";
import { getProgress, listJobs } from "../lib/jobs";

loadEnvConfig(process.cwd());

const BASE = "http://localhost:3000";
const db = new PrismaClient();

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function api(
  path: string,
  opts: { method?: string; token?: string; basic?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.basic) headers.Authorization = `Basic ${opts.basic}`;
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-json */
  }
  return { status: res.status, json };
}

async function rpc(token: string, method: string, params: unknown) {
  return api("/api/mcp", { method: "POST", token, body: { jsonrpc: "2.0", id: 1, method, params } });
}

const JD = `Senior Technical Program Manager, Northwind Labs (Test)

We are looking for a Technical Program Manager to lead cross-functional delivery.

What you will do:
- Own quarterly planning across three engineering squads.
- Turn ambiguous goals into milestones, risks, and decision logs.
- Run release readiness reviews for a TypeScript, PostgreSQL, and AWS platform.

What we look for:
- 5+ years managing technical programs.
- Clear written communication.
- Comfort with APIs and CI/CD.

Remote worldwide. We hire contractors in Ethiopia and pay in USD.`;

async function main() {
  const apiToken = process.env.API_TOKEN ?? "";
  const appPassword = process.env.APP_PASSWORD ?? "";
  const basic = Buffer.from(`meron:${appPassword}`).toString("base64");
  const testUrl = `https://example.com/jobs/senior-tpm-${Date.now()}`;

  // 1. Basic Auth protects the UI.
  const home = await fetch(`${BASE}/`, { headers: { Authorization: `Basic ${basic}` } });
  const homeText = await home.text();
  record(
    "GET / requires Basic Auth and renders Career Brain shell",
    home.status === 200 && homeText.includes("Career Brain"),
    `status ${home.status}, ${homeText.length} bytes`,
  );
  const homeNoAuth = await fetch(`${BASE}/`);
  record("GET / without Basic Auth is blocked", homeNoAuth.status === 401, `status ${homeNoAuth.status}`);

  // 2. /api/jobs is token-gated.
  const anonJobs = await api("/api/jobs");
  record("GET /api/jobs without token -> 401", anonJobs.status === 401, `status ${anonJobs.status}`);

  // 3. Intake -> create job.
  const intake = await api("/api/jobs/intake", {
    method: "POST",
    token: apiToken,
    body: { url: testUrl, title: "Senior TPM", role: "Senior Technical Program Manager", company: "Northwind Labs", innerText: JD },
  });
  const created = intake.json as any;
  const createdId: number | undefined = created?.id;
  record(
    "POST /api/jobs/intake creates a job",
    intake.status === 201 && typeof createdId === "number",
    `status ${intake.status}, id ${createdId}`,
  );

  // 4. Duplicate URL with tracking params merges into the same row.
  const dupe = await api("/api/jobs/intake", {
    method: "POST",
    token: apiToken,
    body: { url: `${testUrl}?utm_source=linkedin&utm_medium=organic`, title: "Senior TPM", innerText: JD },
  });
  const dupeJson = dupe.json as any;
  record(
    "Duplicate URL (tracking params) merges into the same job",
    dupe.status === 201 && dupeJson?.duplicate === true && dupeJson?.id === createdId,
    `duplicate=${dupeJson?.duplicate}, id ${dupeJson?.id}`,
  );

  // 5. List returns the single merged job.
  const list = await api("/api/jobs", { token: apiToken });
  const listed = (list.json as any)?.jobs as Array<{ id: number; isDemo: boolean }>;
  const realCount = listed?.filter((j) => !j.isDemo).length ?? 0;
  record("GET /api/jobs lists the merged job once", list.status === 200 && realCount === 1, `status ${list.status}, real jobs ${realCount}`);

  // 6. Status change -> Applied stamps appliedAt.
  const patch = await api(`/api/jobs/${createdId}`, { method: "PATCH", token: apiToken, body: { status: "Applied" } });
  const patched = patch.json as any;
  record(
    "PATCH /api/jobs/[id] moves to Applied and stamps appliedAt",
    patch.status === 200 && patched?.status === "Applied" && !!patched?.appliedAt,
    `status ${patch.status}, appliedAt ${patched?.appliedAt}`,
  );

  // 7. MCP tools/list.
  const tools = await rpc(apiToken, "tools/list", {});
  const toolList = (tools.json as any)?.result?.tools as Array<{ name: string }> | undefined;
  record("MCP tools/list returns tools", tools.status === 200 && Array.isArray(toolList) && toolList.length > 0, `${toolList?.length ?? 0} tools`);

  // 8. MCP get_progress (demo excluded).
  const progressBefore = await rpc(apiToken, "tools/call", { name: "get_progress", arguments: {} });
  const progressText = (progressBefore.json as any)?.result?.content?.[0]?.text;
  record("MCP get_progress returns progress", !!progressText, progressText?.slice(0, 80));

  // 9. Demo isolation: load samples, confirm MCP/list/progress exclude them.
  const { jobs: demos, created: demoCreated } = await loadDemoJobs();
  const listWithDemo = await api("/api/jobs", { token: apiToken });
  const realAfterDemo = ((listWithDemo.json as any)?.jobs ?? []).filter((j: any) => !j.isDemo);
  const demoInDefaultList = ((listWithDemo.json as any)?.jobs ?? []).filter((j: any) => j.isDemo);
  const progress = await getProgress();
  record(
    "Demo jobs are excluded from default /api/jobs and getProgress",
    demoCreated > 0 && demoInDefaultList.length === 0 && realAfterDemo.length === 1 && progress.activePipeline === 1,
    `demo loaded ${demoCreated}, real in list ${realAfterDemo.length}, activePipeline ${progress.activePipeline}`,
  );

  // 10. Cleanup: clear demo rows and delete the test job.
  await clearDemoJobs();
  await db.job.deleteMany({ where: { url: { startsWith: "https://example.com/jobs/senior-tpm-" } } });
  const finalJobs = await db.job.count();
  const finalDemos = await db.job.count({ where: { isDemo: true } });
  record(
    "Cleanup restored empty state",
    finalJobs === 0 && finalDemos === 0,
    `jobs ${finalJobs}, demo ${finalDemos}`,
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed.`);
  if (failed.length) {
    console.log("Failures:");
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("Smoke test error:", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
