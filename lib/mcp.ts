import { Prisma } from "@prisma/client";
import { db, getProfile } from "@/lib/db";
import { clearDemoJobs, loadDemoJobs } from "@/lib/demo";
import { extractJob } from "@/lib/extract";
import { verifyCv } from "@/lib/guardrails";
import { createJobDetailed, fetchJobPage, getProgress, listJobs, pendingFollowUps } from "@/lib/jobs";
import { mergeHuntSettings } from "@/lib/settings";
import { parseSkillProfile, withHuntSettings, withSkillProfile } from "@/lib/skills";
import { isJobStatus, JOB_STATUSES } from "@/lib/statuses";
import { KitError, approveAndApply, tailorJob, updateApplicationTracking } from "@/lib/tailor";
import {
  buildDraftCv,
  formatBlockPeriod,
  normalizeBlocks,
  normalizeCv,
  normalizePortfolio,
  toProfileUI,
} from "@/lib/ui";
import type { KitSource } from "@/lib/types";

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
    name: "tailor_kit",
    description:
      "Generate a brand-new draft kit version for a job (CV + letter + portfolio angle + DM + follow-ups). mode = ai (recommended, falls back to a deterministic draft) or draft. The result is always a Draft that must be approved before it can be linked to an application.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        mode: { type: "string", enum: ["ai", "draft"] },
      },
      required: ["job_id"],
    },
  },
  {
    name: "approve_kit",
    description:
      "Approve an exact kit version for a job after review. Approval snapshots the source facts; later profile edits cannot change it. Set mark_applied=true to immediately move the job to Applied linked to this kit (optionally recording applicationUrl/applicationMethod/applicationReference).",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        kit_id: { type: "number" },
        mark_applied: { type: "boolean" },
        applicationUrl: str("Where the application was submitted"),
        applicationMethod: str("company site | email | linkedin | referral | other"),
        applicationReference: str("Submission reference / confirmation id"),
      },
      required: ["job_id", "kit_id"],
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
    description:
      "Move a job through the pipeline. Setting Applied requires an approved kit unless allow_without_kit is true. Optional application tracking fields record where and how it was submitted.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        status: { type: "string", enum: [...JOB_STATUSES] },
        applied_kit_id: { type: "number" },
        allow_without_kit: { type: "boolean" },
        applicationUrl: str("Where the application was submitted"),
        applicationReference: str("Submission reference / confirmation id"),
        applicationMethod: str("company site | email | linkedin | referral | other"),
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
  {
    name: "list_jobs",
    description:
      "List saved jobs. Demo and archived rows are excluded by default; pass include_demo / include_archived to include them.",
    inputSchema: {
      type: "object",
      properties: {
        include_demo: { type: "boolean" },
        include_archived: { type: "boolean" },
      },
    },
  },
  {
    name: "fetch_job_page",
    description:
      "Read a job posting URL (reader fallback included) and return the extracted JD without saving.",
    inputSchema: {
      type: "object",
      properties: { url: str("Job posting URL") },
      required: ["url"],
    },
  },
  {
    name: "ingest_captured_tab",
    description:
      "Save a job from a captured browser tab: pass innerText, html, jsonLd, or just a url. Optional role/company/workMode/salary/contact/notes overrides.",
    inputSchema: {
      type: "object",
      properties: {
        url: str("Page URL"),
        title: str("Page title"),
        innerText: str("document.body.innerText (first 30k chars)"),
        html: str("Full page HTML"),
        jsonLd: { description: "JSON-LD script contents (array or object)" },
        role: str("Role override"),
        company: str("Company override"),
        workMode: str("Remote | Hybrid | On-Site"),
        salary: str("Compensation"),
        contact: str("Recruiter / contact email"),
        notes: str("Notes"),
      },
    },
  },
  {
    name: "update_job_details",
    description:
      "Edit a saved job's fields (title, company, url, notes, contact, salary, workMode, deadline, pay, tz gap, hiresEthiopia, contractType, locationCountry, locationScope, offersRelocation, needsReview) and application tracking fields.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "number" },
        title: str("Role title"),
        company: str("Company"),
        url: str("Job link"),
        contact: str("Recruiter / contact email"),
        notes: str("Notes"),
        salary: str("Compensation"),
        workMode: str("Remote | Hybrid | On-Site"),
        deadline: str("ISO date or null"),
        payUsdMonth: { type: "number" },
        tzGapHours: { type: "number" },
        hiresEthiopia: { type: "boolean" },
        contractType: str("Full-time | Part-time | Contract | Temporary | Internship | Freelance"),
        locationCountry: str("Locked country/region, e.g. United States"),
        locationScope: { type: "string", enum: ["ethiopia", "global", "restricted_other", "unknown"] },
        offersRelocation: { type: "boolean" },
        needsReview: { type: "boolean" },
        appliedAt: str("ISO date or null"),
        applicationUrl: str("Where the application was submitted"),
        applicationReference: str("Submission reference / confirmation id"),
        applicationMethod: str("company site | email | linkedin | referral | other"),
        appliedKitId: { type: "number" },
        allowWithoutKit: { type: "boolean" },
        archived: { type: "boolean" },
        archivedReason: str("Why the job is archived (when archived is true)"),
      },
      required: ["job_id"],
    },
  },
  {
    name: "delete_job",
    description: "Delete a saved job (demo rows are not deletable this way).",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "number" } },
      required: ["job_id"],
    },
  },
  {
    name: "save_profile",
    description:
      "Update master profile basics and skills. Omit a field to leave it unchanged.",
    inputSchema: {
      type: "object",
      properties: {
        name: str("Full name"),
        headline: str("Headline"),
        contact: str("Email / phone / LinkedIn"),
        site: str("Personal site"),
        summary: str("Professional summary"),
        education: str("Education"),
        workModePreference: str("Remote (Preferred) | Hybrid | On-Site"),
        targetCompensation: str("Target compensation"),
        baseCv: str("Base CV markdown"),
        cvFormat: str("CV format notes"),
        skills: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "save_hunt_settings",
    description:
      "Update hunt settings: weekly_goal and dealbreakers (enforceLocationEligibility, minPayUsdMonth, maxTzGapHours, contractTypes). The legacy requireHiresEthiopia key is still accepted.",
    inputSchema: {
      type: "object",
      properties: {
        weekly_goal: { type: "number" },
        dealbreakers: {
          type: "object",
          properties: {
            enforceLocationEligibility: { type: "boolean" },
            requireHiresEthiopia: { type: "boolean" },
            minPayUsdMonth: { type: "number" },
            maxTzGapHours: { type: "number" },
            contractTypes: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
  {
    name: "save_portfolio_links",
    description: "Replace the portfolio links list.",
    inputSchema: {
      type: "object",
      properties: {
        links: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: str("Project title"),
              url: str("Link"),
              stack: { type: "array", items: { type: "string" } },
              pitch: str("One-line pitch"),
            },
            required: ["title"],
          },
        },
      },
      required: ["links"],
    },
  },
  {
    name: "add_profile_block",
    description:
      "Add or update a structured experience block (one role with multiple bullets). Provide block_id to update an existing block.",
    inputSchema: {
      type: "object",
      properties: {
        block_id: str("Block id from get_master_profile (omit to create)"),
        employer: str("Employer / organisation"),
        title: str("Job title / role"),
        employmentType: str("Full-time | Contract | Freelance | Internship | …"),
        startDate: str("Start date (e.g. 2023-01)"),
        endDate: str("End date or leave blank for Present"),
        location: str("Location / remote"),
        summary: str("One-line role summary"),
        bullets: { type: "array", items: { type: "string" } },
        skills: { type: "array", items: { type: "string" } },
        source: str("Where these facts come from"),
        verification: { type: "string", enum: ["verified", "needs-review", "unverified"] },
      },
      required: ["title", "bullets"],
    },
  },
  {
    name: "delete_profile_block",
    description: "Remove an experience block by id.",
    inputSchema: {
      type: "object",
      properties: { block_id: str("Block id from get_master_profile") },
      required: ["block_id"],
    },
  },
  {
    name: "save_profile_json",
    description:
      "Overwrite the profile from a JSON object (same shape as the Master Brain JSON editor).",
    inputSchema: {
      type: "object",
      properties: { json: str("Full profile JSON") },
      required: ["json"],
    },
  },
  {
    name: "build_draft_cv",
    description:
      "Return the auto-generated draft CV for a job (ranked blocks, matched skills) without saving.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "number" } },
      required: ["job_id"],
    },
  },
  {
    name: "get_intake_snippet",
    description:
      "Generate the bookmarklet or Anchor Tab snippet for one-click tab capture. Provide the app origin.",
    inputSchema: {
      type: "object",
      properties: {
        kind: str("bookmarklet | anchor"),
        origin: str("App origin, e.g. https://careeros-rose-iota.vercel.app"),
      },
    },
  },
  {
    name: "load_sample_data",
    description: "Load the demo job set (idempotent).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "clear_sample_data",
    description: "Delete all demo jobs.",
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

      const {
        job,
        duplicate,
        archived,
        archivedAt,
        archivedReason,
        previouslyArchived,
      } = await createJobDetailed({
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
        locationCountry: extracted?.extraction.locationCountry ?? "",
        locationScope: extracted?.extraction.locationScope ?? null,
        offersRelocation: extracted?.extraction.offersRelocation ?? null,
        needsReview: extracted?.extraction.needsReview ?? false,
        source: extracted?.extraction.source ?? "",
        extraction: extracted?.extraction.extraction,
        archive: extracted?.extraction.archive,
        archiveReason: extracted?.extraction.archiveReason,
      });

      return {
        job_id: job.id,
        fitScore: job.fitScore,
        matched: job.keywords,
        gaps: job.missing,
        needsReview: job.needsReview,
        duplicate,
        archived,
        archivedAt,
        archivedReason,
        previouslyArchived,
      };
    }

    case "get_job": {
      const job = await db.job.findFirst({
        where: { id: a.job_id, isDemo: false },
        include: { kits: { orderBy: { version: "desc" } } },
      });
      if (!job) throw new Error("Job not found");
      return job;
    }

    case "save_application_kit": {
      const job = await db.job.findFirst({
        where: { id: a.job_id, isDemo: false },
        include: { kits: { orderBy: { version: "desc" } } },
      });
      if (!job) throw new Error("Job not found");

      const profile = toProfileUI(await getProfile());
      const cv = normalizeCv(a.cv);
      const errors = verifyCv(cv, profile.experienceBlocks, { forbiddenSkills: job.missing });
      if (errors.length) {
        throw new Error("Fact-lock rejected the kit:\n- " + errors.join("\n- "));
      }

      const selectedIds = new Set(cv.blocks.map((entry) => entry.blockId));
      const sources: KitSource[] = cv.blocks.flatMap((entry) => {
        const block = profile.experienceBlocks.find((item) => item.id === entry.blockId);
        if (!block) return [];
        return entry.bullets.flatMap((bullet) => {
          const sourceText = block.bullets[bullet.src];
          if (sourceText === undefined) return [];
          return [
            {
              blockId: block.id,
              src: bullet.src,
              text: bullet.text,
              sourceText,
              employer: block.employer,
              title: block.title,
              period: formatBlockPeriod(block),
              verification: block.verification,
            },
          ];
        });
      });

      const warnings: string[] = Array.isArray(a.warnings)
        ? a.warnings.filter((w: unknown): w is string => typeof w === "string")
        : [];

      const analysis = {
        generatedAt: new Date().toISOString(),
        generationMode: typeof a.generationMode === "string" ? a.generationMode : "ai",
        matchedSkills: job.keywords,
        missingQualifications: job.missing,
        selectedBlocks: cv.blocks.map((entry) => {
          const block = profile.experienceBlocks.find((item) => item.id === entry.blockId);
          return {
            blockId: entry.blockId,
            employer: block?.employer ?? "",
            title: block?.title ?? "",
            reason: "Selected for this job description.",
          };
        }),
        omittedBlocks: profile.experienceBlocks
          .filter((block) => !selectedIds.has(block.id))
          .map((block) => ({
            blockId: block.id,
            employer: block.employer,
            title: block.title,
            reason: "Left out to keep the CV focused.",
          })),
        sources,
        warnings,
        factLock: { passed: true, retries: 0, verifier: "deterministic" },
        sourceBlocks: profile.experienceBlocks,
        profileUpdatedAt: profile.updatedAt,
      };

      const last = await db.kit.findFirst({
        where: { jobId: a.job_id },
        orderBy: { version: "desc" },
      });
      const kit = await db.kit.create({
        data: {
          jobId: a.job_id,
          version: (last?.version ?? 0) + 1,
          status: "Draft",
          generationMode: analysis.generationMode,
          warnings,
          analysis: analysis as unknown as Prisma.InputJsonValue,
          cv: cv as unknown as Prisma.InputJsonValue,
          coverLetter: typeof a.coverLetter === "string" ? a.coverLetter : "",
          portfolioAngle: typeof a.portfolioAngle === "string" ? a.portfolioAngle : "",
          dm: typeof a.dm === "string" ? a.dm : "",
          followUp5: typeof a.followUp5 === "string" ? a.followUp5 : "",
          followUp12: typeof a.followUp12 === "string" ? a.followUp12 : "",
        },
      });
      // Only the first save moves Saved -> Tailored. Every save is a new version.
      await db.job.updateMany({
        where: { id: a.job_id, status: "Saved", isDemo: false },
        data: { status: "Tailored" },
      });
      return { kit_id: kit.id, version: kit.version, status: kit.status };
    }

    case "tailor_kit": {
      const result = await tailorJob(a.job_id, { mode: a.mode === "draft" ? "draft" : "ai" });
      return {
        kit_id: result.kit.id,
        version: result.kit.version,
        status: result.kit.status,
        job: result.job,
      };
    }

    case "approve_kit": {
      const job = await approveAndApply(a.job_id, a.kit_id, {
        markApplied: a.mark_applied === true,
        ...(a.applicationUrl !== undefined ? { applicationUrl: String(a.applicationUrl) } : {}),
        ...(a.applicationMethod !== undefined
          ? { applicationMethod: String(a.applicationMethod) }
          : {}),
        ...(a.applicationReference !== undefined
          ? { applicationReference: String(a.applicationReference) }
          : {}),
      });
      return { job_id: a.job_id, kit_id: a.kit_id, job };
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
      try {
        const job = await updateApplicationTracking(a.job_id, {
          status: a.status,
          ...(a.applied_kit_id !== undefined ? { appliedKitId: a.applied_kit_id } : {}),
          ...(a.allow_without_kit !== undefined ? { allowWithoutKit: !!a.allow_without_kit } : {}),
          ...(a.applicationUrl !== undefined ? { applicationUrl: String(a.applicationUrl) } : {}),
          ...(a.applicationReference !== undefined
            ? { applicationReference: String(a.applicationReference) }
            : {}),
          ...(a.applicationMethod !== undefined ? { applicationMethod: String(a.applicationMethod) } : {}),
        });
        return {
          id: job.id,
          status: job.status,
          appliedAt: job.appliedAt,
          appliedKitId: job.appliedKitId,
          applicationUrl: job.applicationUrl,
          applicationReference: job.applicationReference,
          applicationMethod: job.applicationMethod,
        };
      } catch (error) {
        if (error instanceof KitError) throw new Error(error.message);
        throw error;
      }
    }

    case "set_goal": {
      const goal = Number(a.weekly_goal);
      if (!Number.isFinite(goal)) throw new Error("weekly_goal must be a number");
      const profile = await getProfile();
      const settings = withHuntSettings(
        profile.settings,
        mergeHuntSettings(profile.settings, { weeklyGoal: goal }),
      );
      await db.profile.update({
        where: { handle: profile.handle },
        data: { settings: settings as Prisma.InputJsonValue },
      });
      return { weeklyGoal: (settings as { weeklyGoal: number }).weeklyGoal };
    }

    case "get_progress":
      return getProgress();

    case "list_jobs": {
      const jobs = await listJobs({
        includeDemo: !!a.include_demo,
        includeArchived: !!a.include_archived,
      });
      return jobs.map((job) => ({
        id: job.id,
        title: job.title,
        company: job.company,
        status: job.status,
        url: job.url,
        fitScore: job.fitScore,
        keywords: job.keywords,
        missing: job.missing,
        needsReview: job.needsReview,
        isDemo: job.isDemo,
        archivedAt: job.archivedAt?.toISOString() ?? null,
        archivedReason: job.archivedReason,
        appliedAt: job.appliedAt?.toISOString() ?? null,
        createdAt: job.createdAt.toISOString(),
        workMode: job.workMode,
        salary: job.salary,
        payUsdMonth: job.payUsdMonth,
        tzGapHours: job.tzGapHours,
        hiresEthiopia: job.hiresEthiopia,
        contractType: job.contractType,
        contact: job.contact,
        location: job.location,
        locationCountry: job.locationCountry,
        locationScope: job.locationScope,
        offersRelocation: job.offersRelocation,
        deadline: job.deadline?.toISOString() ?? null,
        notes: job.notes,
        latestKitVersion: job.kits[0]?.version ?? null,
        appliedKitId: job.appliedKitId,
        applicationUrl: job.applicationUrl,
        applicationReference: job.applicationReference,
        applicationMethod: job.applicationMethod,
        kits: job.kits.map((kit) => ({
          id: kit.id,
          version: kit.version,
          status: kit.status,
          generationMode: kit.generationMode,
          approvedAt: kit.approvedAt?.toISOString() ?? null,
          warnings: kit.warnings,
        })),
      }));
    }

    case "fetch_job_page": {
      const page = await fetchJobPage(String(a.url));
      if (!page) {
        throw new Error(
          "Could not read that page (blocked, login wall, or unsafe URL). Paste the job description instead.",
        );
      }
      return {
        url: page.extraction.url || String(a.url),
        title: page.extraction.title,
        company: page.extraction.company,
        workMode: page.extraction.workMode,
        salary: page.extraction.salary,
        jdText: page.extraction.jdText,
        needsReview: page.extraction.needsReview,
      };
    }

    case "ingest_captured_tab": {
      const innerText = typeof a.innerText === "string" ? a.innerText : "";
      const html = typeof a.html === "string" ? a.html : "";
      const jsonLd = a.jsonLd;
      const hasText = !!innerText.trim() || !!html.trim() || jsonLd !== undefined;
      const url = typeof a.url === "string" ? a.url.trim() : "";

      if (!hasText && !url) {
        throw new Error("Provide innerText, html, jsonLd, or url.");
      }

      let extraction;
      try {
        if (hasText) {
          extraction = await extractJob({
            url,
            title: typeof a.title === "string" ? a.title : "",
            innerText,
            html,
            jsonLd,
            role: typeof a.role === "string" ? a.role : "",
            company: typeof a.company === "string" ? a.company : "",
            workMode: typeof a.workMode === "string" ? a.workMode : "",
            salary: typeof a.salary === "string" ? a.salary : "",
            contact: typeof a.contact === "string" ? a.contact : "",
          });
        } else {
          const page = await fetchJobPage(url);
          if (!page) throw new Error("Could not read that page. Paste the job description instead.");
          extraction = page.extraction;
          if (typeof a.role === "string" && a.role.trim()) extraction.title = a.role.trim();
          if (typeof a.company === "string" && a.company.trim()) extraction.company = a.company.trim();
          if (typeof a.workMode === "string" && a.workMode.trim()) extraction.workMode = a.workMode;
          if (typeof a.salary === "string") extraction.salary = a.salary;
          if (typeof a.contact === "string") extraction.contact = a.contact;
        }
      } catch {
        throw new Error("Could not parse the captured page.");
      }

      if (!extraction.jdText || extraction.jdText.length < 20) {
        throw new Error("The captured job description is too short.");
      }

      const {
        job,
        duplicate,
        archived,
        archivedAt,
        archivedReason,
        previouslyArchived,
      } = await createJobDetailed({
        url: extraction.url,
        title: extraction.title,
        company: extraction.company,
        jdText: extraction.jdText,
        workMode: extraction.workMode,
        salary: extraction.salary,
        contact: extraction.contact,
        deadline: extraction.deadline,
        payUsdMonth: extraction.payUsdMonth,
        tzGapHours: extraction.tzGapHours,
        hiresEthiopia: extraction.hiresEthiopia,
        contractType: extraction.contractType,
        location: extraction.location,
        locationCountry: extraction.locationCountry,
        locationScope: extraction.locationScope,
        offersRelocation: extraction.offersRelocation,
        seniority: extraction.seniority,
        needsReview: extraction.needsReview,
        source: extraction.source,
        extraction: extraction.extraction,
        notes: typeof a.notes === "string" ? a.notes : "",
        archive: extraction.archive,
        archiveReason: extraction.archiveReason,
      });

      return {
        job_id: job.id,
        title: job.title,
        company: job.company,
        fitScore: job.fitScore,
        keywords: job.keywords,
        missing: job.missing,
        needsReview: job.needsReview,
        duplicate,
        archived,
        archivedAt,
        archivedReason,
        previouslyArchived,
      };
    }

    case "update_job_details": {
      const existing = await db.job.findFirst({ where: { id: a.job_id, isDemo: false } });
      if (!existing) throw new Error("Job not found");

      const data: Record<string, unknown> = {};

      for (const field of ["contact", "notes", "salary", "workMode", "title", "company", "url", "locationCountry"] as const) {
        if (a[field] !== undefined) {
          if (typeof a[field] !== "string") throw new Error(`${field} must be a string`);
          data[field] = (a[field] as string).trim();
        }
      }

      if (a.locationScope !== undefined) {
        if (a.locationScope === null) data.locationScope = null;
        else if (["ethiopia", "global", "restricted_other", "unknown"].includes(a.locationScope)) {
          data.locationScope = a.locationScope;
        } else {
          throw new Error("locationScope must be ethiopia | global | restricted_other | unknown | null");
        }
      }

      if (a.offersRelocation !== undefined) {
        if (a.offersRelocation !== null && typeof a.offersRelocation !== "boolean") {
          throw new Error("offersRelocation must be a boolean or null");
        }
        data.offersRelocation = a.offersRelocation;
      }

      if (a.needsReview !== undefined) {
        if (typeof a.needsReview !== "boolean") throw new Error("needsReview must be a boolean");
        data.needsReview = a.needsReview;
      }

      if (a.archived !== undefined) {
        if (typeof a.archived !== "boolean") throw new Error("archived must be a boolean");
        if (a.archived) {
          const reason =
            typeof a.archivedReason === "string" && a.archivedReason.trim()
              ? a.archivedReason.trim()
              : "Archived manually";
          data.archivedAt = existing.archivedAt ?? new Date();
          data.archivedReason = reason;
        } else {
          data.archivedAt = null;
          data.archivedReason = "";
        }
      }

      for (const field of ["payUsdMonth", "tzGapHours"] as const) {
        if (a[field] !== undefined) {
          if (a[field] === null) data[field] = null;
          else if (typeof a[field] === "number" && Number.isInteger(a[field]) && a[field] >= 0) {
            data[field] = a[field];
          } else {
            throw new Error(`${field} must be a non-negative integer or null`);
          }
        }
      }

      if (a.hiresEthiopia !== undefined) {
        if (a.hiresEthiopia !== null && typeof a.hiresEthiopia !== "boolean") {
          throw new Error("hiresEthiopia must be a boolean or null");
        }
        data.hiresEthiopia = a.hiresEthiopia;
      }

      if (a.contractType !== undefined) {
        if (a.contractType !== null && typeof a.contractType !== "string") {
          throw new Error("contractType must be a string or null");
        }
        data.contractType = a.contractType;
      }

      if (a.deadline !== undefined) {
        if (a.deadline === null) data.deadline = null;
        else if (typeof a.deadline === "string" && Number.isFinite(new Date(a.deadline).getTime())) {
          data.deadline = new Date(a.deadline);
        } else {
          throw new Error("deadline must be an ISO date or null");
        }
      }

      const applicationPatch: Parameters<typeof updateApplicationTracking>[1] = {};
      let hasApplication = false;
      for (const field of ["applicationUrl", "applicationReference", "applicationMethod"] as const) {
        if (a[field] !== undefined) {
          if (typeof a[field] !== "string") throw new Error(`${field} must be a string`);
          applicationPatch[field] = a[field] as string;
          hasApplication = true;
        }
      }
      if (a.appliedAt !== undefined) {
        if (a.appliedAt === null) applicationPatch.appliedAt = null;
        else if (typeof a.appliedAt === "string" && Number.isFinite(new Date(a.appliedAt).getTime())) {
          applicationPatch.appliedAt = new Date(a.appliedAt);
        } else {
          throw new Error("appliedAt must be an ISO date or null");
        }
        hasApplication = true;
      }
      if (a.appliedKitId !== undefined) {
        if (a.appliedKitId !== null && (typeof a.appliedKitId !== "number" || !Number.isInteger(a.appliedKitId))) {
          throw new Error("appliedKitId must be an integer or null");
        }
        applicationPatch.appliedKitId = a.appliedKitId;
        hasApplication = true;
      }
      if (a.allowWithoutKit !== undefined) {
        if (typeof a.allowWithoutKit !== "boolean") throw new Error("allowWithoutKit must be a boolean");
        applicationPatch.allowWithoutKit = a.allowWithoutKit;
      }

      if (Object.keys(data).length === 0 && !hasApplication) throw new Error("No fields to update");

      if (Object.keys(data).length) {
        await db.job.update({
          where: { id: a.job_id },
          data: data as Prisma.JobUpdateInput,
        });
      }
      if (hasApplication) {
        try {
          await updateApplicationTracking(a.job_id, applicationPatch);
        } catch (error) {
          if (error instanceof KitError) throw new Error(error.message);
          throw error;
        }
      }

      return db.job.findFirst({
        where: { id: a.job_id, isDemo: false },
        include: { kits: { orderBy: { version: "desc" } } },
      });
    }

    case "delete_job": {
      const existing = await db.job.findFirst({ where: { id: a.job_id, isDemo: false } });
      if (!existing) throw new Error("Job not found");
      await db.job.delete({ where: { id: a.job_id } });
      return { deleted: true, job_id: a.job_id };
    }

    case "save_profile": {
      const current = await getProfile();
      const skillInput: unknown[] = Array.isArray(a.skills) ? a.skills : current.skills;
      const skills: string[] = [
        ...new Set(
          skillInput
            .filter((skill): skill is string => typeof skill === "string")
            .map((skill) => skill.trim())
            .filter(Boolean),
        ),
      ];

      const updated = await db.profile.update({
        where: { handle: current.handle },
        data: {
          ...(typeof a.name === "string" ? { name: a.name.trim() || "Your Name" } : {}),
          ...(typeof a.headline === "string" ? { headline: a.headline.trim() } : {}),
          ...(typeof a.contact === "string" ? { contact: a.contact.trim() } : {}),
          ...(typeof a.site === "string" ? { site: a.site.trim() } : {}),
          ...(typeof a.summary === "string" ? { summary: a.summary.trim() } : {}),
          ...(typeof a.education === "string" ? { education: a.education.trim() } : {}),
          ...(typeof a.workModePreference === "string"
            ? { workModePreference: a.workModePreference.trim() || "Remote (Preferred)" }
            : {}),
          ...(typeof a.targetCompensation === "string"
            ? { targetCompensation: a.targetCompensation.trim() }
            : {}),
          ...(typeof a.baseCv === "string" ? { baseCv: a.baseCv.trim() } : {}),
          ...(typeof a.cvFormat === "string" ? { cvFormat: a.cvFormat.trim() } : {}),
          skills,
        },
      });

      return toProfileUI(updated);
    }

    case "save_hunt_settings": {
      const current = await getProfile();
      const patch: Record<string, unknown> = {};
      if (typeof a.weekly_goal === "number") patch.weeklyGoal = a.weekly_goal;
      if (a.dealbreakers !== undefined) patch.dealbreakers = a.dealbreakers;
      const settings = withHuntSettings(current.settings, mergeHuntSettings(current.settings, patch));
      await db.profile.update({
        where: { handle: current.handle },
        data: { settings: settings as Prisma.InputJsonValue },
      });
      return { settings };
    }

    case "save_portfolio_links": {
      const current = await getProfile();
      const updated = await db.profile.update({
        where: { handle: current.handle },
        data: { portfolioLinks: normalizePortfolio(a.links) },
      });
      return toProfileUI(updated);
    }

    case "add_profile_block": {
      const title = String(a.title ?? "").trim();
      const bullets: string[] = Array.isArray(a.bullets)
        ? (a.bullets as unknown[])
            .filter((b: unknown): b is string => typeof b === "string")
            .map((b) => b.replace(/^[-•*]\s*/, "").trim())
            .filter(Boolean)
        : String(a.bullets ?? "")
            .split("\n")
            .map((b) => b.replace(/^[-•*]\s*/, "").trim())
            .filter(Boolean);
      if (!title || !bullets.length) {
        throw new Error("Enter a job title and at least one achievement bullet.");
      }

      const current = await getProfile();
      const blocks = normalizeBlocks(current.blocks);
      const slug =
        `${String(a.employer ?? "")}-${title}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 24) || "role";
      const id = String(a.block_id ?? "").trim() || `exp-${slug}-${Date.now().toString(36).slice(-4)}`;

      const skillInput: unknown[] = Array.isArray(a.skills)
        ? a.skills
        : String(a.skills ?? "").split(",");
      const skills = skillInput
        .filter((skill): skill is string => typeof skill === "string")
        .map((skill) => skill.trim())
        .filter(Boolean);

      const normalized = normalizeBlocks([
        {
          id,
          employer: String(a.employer ?? "").trim(),
          title,
          employmentType: String(a.employmentType ?? "").trim(),
          startDate: String(a.startDate ?? "").trim(),
          endDate: a.endDate ? String(a.endDate).trim() : null,
          location: String(a.location ?? "").trim(),
          summary: String(a.summary ?? "").trim(),
          bullets,
          skills,
          source: String(a.source ?? "manual").trim(),
          verification: a.verification ?? "needs-review",
        },
      ]);
      const block = normalized[0];
      if (!block) throw new Error("Could not normalise the experience block.");

      const index = blocks.findIndex((item) => item.id === block.id);
      const next =
        index >= 0 ? blocks.map((item) => (item.id === block.id ? block : item)) : [block, ...blocks];

      const updated = await db.profile.update({
        where: { handle: current.handle },
        data: { blocks: next },
      });
      return toProfileUI(updated);
    }

    case "delete_profile_block": {
      const current = await getProfile();
      const blocks = normalizeBlocks(current.blocks).filter((block) => block.id !== a.block_id);
      const updated = await db.profile.update({
        where: { handle: current.handle },
        data: { blocks },
      });
      return toProfileUI(updated);
    }

    case "save_profile_json": {
      let parsed: any;
      try {
        parsed = JSON.parse(String(a.json ?? ""));
      } catch {
        throw new Error("That is not valid JSON.");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("JSON root must be an object.");
      }

      const blockSource = parsed.experienceBlocks ?? parsed.blocks;
      if (blockSource !== undefined && !Array.isArray(blockSource)) {
        throw new Error("experienceBlocks must be an array.");
      }
      if (parsed.portfolioLinks !== undefined && !Array.isArray(parsed.portfolioLinks)) {
        throw new Error("portfolioLinks must be an array.");
      }

      const current = await getProfile();
      const skillProfile =
        parsed.skillProfile !== undefined ? parseSkillProfile(parsed.skillProfile) : null;
      const updated = await db.profile.update({
        where: { handle: current.handle },
        data: {
          name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : current.name,
          headline: typeof parsed.headline === "string" ? parsed.headline.trim() : current.headline,
          contact: typeof parsed.contact === "string" ? parsed.contact.trim() : current.contact,
          site: typeof parsed.site === "string" ? parsed.site.trim() : current.site,
          summary: typeof parsed.summary === "string" ? parsed.summary.trim() : current.summary,
          education: typeof parsed.education === "string" ? parsed.education.trim() : current.education,
          workModePreference:
            typeof parsed.workModePreference === "string"
              ? parsed.workModePreference.trim()
              : current.workModePreference,
          targetCompensation:
            typeof parsed.targetCompensation === "string"
              ? parsed.targetCompensation.trim()
              : current.targetCompensation,
          baseCv: typeof parsed.baseCv === "string" ? parsed.baseCv.trim() : current.baseCv,
          cvFormat: typeof parsed.cvFormat === "string" ? parsed.cvFormat.trim() : current.cvFormat,
          skills: Array.isArray(parsed.skills)
            ? parsed.skills.filter((skill: unknown): skill is string => typeof skill === "string")
            : current.skills,
          ...(blockSource !== undefined ? { blocks: normalizeBlocks(blockSource) } : {}),
          ...(parsed.portfolioLinks !== undefined
            ? { portfolioLinks: normalizePortfolio(parsed.portfolioLinks) }
            : {}),
          ...(skillProfile
            ? { settings: withSkillProfile(current.settings, skillProfile) as Prisma.InputJsonValue }
            : {}),
        },
      });

      return toProfileUI(updated);
    }

    case "build_draft_cv": {
      const job = await db.job.findFirst({ where: { id: a.job_id, isDemo: false } });
      if (!job) throw new Error("Job not found");
      const profile = toProfileUI(await getProfile());
      return buildDraftCv(job, profile);
    }

    case "get_intake_snippet": {
      const origin =
        typeof a.origin === "string" && a.origin.trim()
          ? a.origin.trim().replace(/\/+$/, "")
          : "https://YOUR_APP";
      const tokenPlaceholder = "__PASTE_TOKEN_FROM_TOKEN_MANAGER__";

      if (a.kind === "anchor") {
        return `// Anchor Tab action -> POST ${origin}/api/jobs/intake
async function captureActiveTab(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({
      url: location.href,
      title: document.title,
      innerText: document.body.innerText.slice(0, 30000),
      jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')]
        .map((node) => node.textContent)
        .filter(Boolean)
        .slice(0, 10),
    }),
  });
  const res = await fetch("${origin}/api/jobs/intake", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer ${tokenPlaceholder}",
    },
    body: JSON.stringify(result),
  });
  return res.json();
}`;
      }

      return `javascript:(async()=>{try{const j=[...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>s.textContent).filter(Boolean).slice(0,10);const t=document.body.innerText.slice(0,30000);const r=await fetch('${origin}/api/jobs/intake',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer ${tokenPlaceholder}'},body:JSON.stringify({url:location.href,title:document.title,innerText:t,jsonLd:j})});const d=await r.json();alert(r.ok?'Saved to CareerOS! Fit: '+(d.fitScore??'-'):'CareerOS error: '+(d.error||r.status))}catch(e){alert('CareerOS save failed: '+e.message)}})();`;
    }

    case "load_sample_data": {
      const { jobs, created } = await loadDemoJobs();
      return { created, count: jobs.length, ids: jobs.map((job) => job.id) };
    }

    case "clear_sample_data": {
      const removed = await clearDemoJobs();
      return { removed };
    }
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
