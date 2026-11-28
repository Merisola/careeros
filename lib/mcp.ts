import { db, getProfile, type Block } from "@/lib/db";
import { verifyCv } from "@/lib/guardrails";
import { createJobDetailed, fetchJobPage, getProgress, pendingFollowUps } from "@/lib/jobs";
import { mergeHuntSettings } from "@/lib/settings";
import { isJobStatus, JOB_STATUSES } from "@/lib/statuses";

export { JOB_STATUSES } from "@/lib/statuses";

const str = (d: string) => ({ type: "string", description: d });

export const MCP_TOOLS = [
  {
    name: "get_master_profile",
    description:
      "Full structured experience. Tailor ONLY from these facts; reference blocks by id and bullets by index.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "save_job_target",
    description:
      "Save a job. Give jdText, or just url to try reading the page (falls back to an error asking for pasted text).",
    inputSchema: {
      type: "object",
      properties: {
        title: str("Role title"),
        company: str("Company"),
        url: str("Job link"),
        jdText: str("Full job description"),
        workMode: str("Remote | Hybrid | On-Site"),
        salary: str("Compensation"),
      },
      required: ["title", "company"],
    },
  },
  {
    name: "get_job",
    description: "Read a saved job (JD text, keywords, gaps, fit score, latest kit).",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "number" } },
      required: ["job_id"],
    },
  },
  {
    name: "save_application_kit",
    description:
      "Save a new versioned kit. cv = { headline, summary, skills: string[], blocks: [{ blockId, bullets: [{ text, src }] }] }. Each bullet must rephrase master bullet #src and may not add new numbers; violations are rejected.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        cv: { type: "object" },
        coverLetter: str("Cover letter"),
        portfolioAngle: str("Which projects to lead with and why"),
        dm: str("3-sentence LinkedIn DM"),
        followUp5: str("Day-5 follow-up"),
        followUp12: str("Day-12 follow-up"),
      },
      required: ["job_id", "cv"],
    },
  },
  {
    name: "list_pending_followups",
    description:
      "Jobs Applied/Follow-up for at least N Addis Ababa calendar days (default 5). Demo jobs are excluded.",
    inputSchema: {
      type: "object",
      properties: { days: { type: "number" } },
    },
  },
  {
    name: "update_job_status",
    description: "Move a job through the pipeline. Setting Applied stamps the applied date.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        status: { type: "string", enum: [...JOB_STATUSES] },
      },
      required: ["job_id", "status"],
    },
  },
  {
    name: "set_goal",
    description: "Set the weekly application goal (1-100).",
    inputSchema: {
      type: "object",
      properties: { weekly_goal: { type: "number" } },
      required: ["weekly_goal"],
    },
  },
  {
    name: "get_progress",
    description:
      "Weekly goal progress, active pipeline, interviews and follow-ups due. Demo jobs are excluded.",
    inputSchema: { type: "object", properties: {} },
  },
];

export async function callTool(name: string, a: any): Promise<unknown> {
  switch (name) {
    case "get_master_profile":
      return getProfile();

    case "save_job_target": {
      let jd = typeof a.jdText === "string" ? a.jdText.trim() : "";
      let extracted: Awaited<ReturnType<typeof fetchJobPage>> = null;

      if (!jd) {
        if (!a.url) {
          throw new Error(
            "Provide jdText or a url. If the page is blocked, ask the user to paste the job description.",
          );
        }
        extracted = await fetchJobPage(String(a.url));
        if (!extracted) {
          throw new Error(
            "Could not read that page (blocked, login wall, or unsafe URL). Ask the user to paste the job description.",
          );
        }
        jd = extracted.extraction.jdText;
      }

      if (!jd || jd.length < 20) {
        throw new Error("The job description is too short to save.");
      }

      const { job, duplicate } = await createJobDetailed({
        url: a.url ? String(a.url) : undefined,
        title: String(a.title ?? extracted?.extraction.title ?? "Untitled role"),
        company: String(a.company ?? extracted?.extraction.company ?? "Unknown"),
        jdText: jd,
        workMode: a.workMode ?? extracted?.extraction.workMode,
        salary: a.salary ?? extracted?.extraction.salary,
        deadline: extracted?.extraction.deadline ?? null,
        payUsdMonth: extracted?.extraction.payUsdMonth ?? null,
        tzGapHours: extracted?.extraction.tzGapHours ?? null,
        hiresEthiopia: extracted?.extraction.hiresEthiopia ?? null,
        contractType: extracted?.extraction.contractType ?? null,
        needsReview: extracted?.extraction.needsReview ?? false,
        source: extracted?.extraction.source ?? "",
        extraction: extracted?.extraction.extraction,
      });

      return {
        job_id: job.id,
        fitScore: job.fitScore,
        matched: job.keywords,
        gaps: job.missing,
        needsReview: job.needsReview,
        duplicate,
      };
    }

    case "get_job": {
      const job = await db.job.findFirst({
        where: { id: a.job_id, isDemo: false },
        include: { kits: { orderBy: { version: "desc" }, take: 1 } },
      });
      if (!job) throw new Error("Job not found");
      return job;
    }

    case "save_application_kit": {
      const job = await db.job.findFirst({ where: { id: a.job_id, isDemo: false } });
      if (!job) throw new Error("Job not found");

      const p = await getProfile();
      const errors = verifyCv(a.cv, p.blocks as Block[]);
      if (errors.length) {
        throw new Error("Fact-lock rejected the kit:\n- " + errors.join("\n- "));
      }
      const last = await db.kit.findFirst({
        where: { jobId: a.job_id },
        orderBy: { version: "desc" },
      });
      const kit = await db.kit.create({
        data: {
          jobId: a.job_id,
          version: (last?.version ?? 0) + 1,
          cv: a.cv,
          coverLetter: a.coverLetter ?? "",
          portfolioAngle: a.portfolioAngle ?? "",
          dm: a.dm ?? "",
          followUp5: a.followUp5 ?? "",
          followUp12: a.followUp12 ?? "",
        },
      });
      // Only the first save moves Saved -> Tailored. Every save is a new version.
      await db.job.updateMany({
        where: { id: a.job_id, status: "Saved", isDemo: false },
        data: { status: "Tailored" },
      });
      return { kit_id: kit.id, version: kit.version };
    }

    case "list_pending_followups": {
      const jobs = await pendingFollowUps(a.days ?? 5);
      return jobs.map((job) => ({
        id: job.id,
        title: job.title,
        company: job.company,
        appliedAt: job.appliedAt,
        daysSinceApplied: job.daysSinceApplied,
        status: job.status,
        url: job.url,
      }));
    }

    case "update_job_status": {
      if (!isJobStatus(a.status)) throw new Error("Invalid status");
      const existing = await db.job.findFirst({
        where: { id: a.job_id, isDemo: false },
        select: { appliedAt: true },
      });
      if (!existing) throw new Error("Job not found");
      return db.job.update({
        where: { id: a.job_id },
        data: {
          status: a.status,
          ...(a.status === "Applied" && !existing.appliedAt
            ? { appliedAt: new Date() }
            : {}),
        },
        select: { id: true, status: true, appliedAt: true },
      });
    }

    case "set_goal": {
      const goal = Number(a.weekly_goal);
      if (!Number.isFinite(goal)) throw new Error("weekly_goal must be a number");
      const profile = await getProfile();
      const settings = mergeHuntSettings(profile.settings, {
        weeklyGoal: goal,
      });
      await db.profile.update({
        where: { handle: profile.handle },
        data: { settings },
      });
      return { weeklyGoal: settings.weeklyGoal };
    }

    case "get_progress":
      return getProgress();
  }
  throw new Error("Unknown tool " + name);
}

export type RpcResult = { body: unknown; status: number };

export async function handleRpc(m: any): Promise<RpcResult | null> {
  const ok = (result: unknown): RpcResult => ({
    body: { jsonrpc: "2.0", id: m.id, result },
    status: 200,
  });

  if (typeof m?.method === "string" && m.method.startsWith("notifications/")) return null;

  if (m.method === "initialize") {
    return ok({
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "careeros", version: "2.0.0" },
    });
  }
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: MCP_TOOLS });
  if (m.method === "tools/call") {
    try {
      return ok({
        content: [
          {
            type: "text",
            text: JSON.stringify(await callTool(m.params.name, m.params.arguments ?? {}), null, 2),
          },
        ],
      });
    } catch (e: any) {
      return ok({ isError: true, content: [{ type: "text", text: e.message }] });
    }
  }

  return {
    body: {
      jsonrpc: "2.0",
      id: m?.id,
      error: { code: -32601, message: "Method not found" },
    },
    status: 200,
  };
}
