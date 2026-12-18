import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { readJsonBody } from "@/lib/http";
import { isJobStatus } from "@/lib/statuses";
import { KitError, updateApplicationTracking } from "@/lib/tailor";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const includeDemo = req.nextUrl.searchParams.get("includeDemo") === "1";
  const job = await db.job.findFirst({
    where: { id, ...(includeDemo ? {} : { isDemo: false }) },
    include: { kits: { orderBy: { version: "desc" } } },
  });
  if (!job) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json(job, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const parsed = await readJsonBody(req, 64_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  if (!parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) {
    return NextResponse.json({ error: "JSON body must be an object" }, { status: 400 });
  }

  const body = parsed.data as Record<string, unknown>;
  const existing = await db.job.findFirst({ where: { id, isDemo: false } });
  if (!existing) return NextResponse.json({ error: "not found" }, { status: 404 });

  const data: Record<string, unknown> = {};

  for (const field of ["contact", "notes", "salary", "workMode", "title", "company", "url", "location", "locationCountry", "seniority"] as const) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string") {
        return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
      }
      data[field] = (body[field] as string).trim();
    }
  }

  if (body.needsReview !== undefined) {
    if (typeof body.needsReview !== "boolean") {
      return NextResponse.json({ error: "needsReview must be boolean" }, { status: 400 });
    }
    data.needsReview = body.needsReview;
  }

  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") {
      return NextResponse.json({ error: "archived must be boolean" }, { status: 400 });
    }
    if (body.archived) {
      const reason =
        typeof body.archivedReason === "string" && body.archivedReason.trim()
          ? body.archivedReason.trim()
          : "Archived manually";
      data.archivedAt = existing.archivedAt ?? new Date();
      data.archivedReason = reason;
    } else {
      data.archivedAt = null;
      data.archivedReason = "";
    }
  } else if (body.archivedReason !== undefined && existing.archivedAt) {
    if (typeof body.archivedReason !== "string") {
      return NextResponse.json({ error: "archivedReason must be a string" }, { status: 400 });
    }
    data.archivedReason = body.archivedReason.trim();
  }

  for (const field of ["payUsdMonth", "tzGapHours"] as const) {
    if (body[field] !== undefined) {
      if (body[field] === null) data[field] = null;
      else if (typeof body[field] === "number" && Number.isInteger(body[field]) && body[field] >= 0) {
        data[field] = body[field];
      } else {
        return NextResponse.json({ error: `${field} must be a non-negative integer or null` }, { status: 400 });
      }
    }
  }

  if (body.hiresEthiopia !== undefined) {
    if (body.hiresEthiopia !== null && typeof body.hiresEthiopia !== "boolean") {
      return NextResponse.json({ error: "hiresEthiopia must be boolean or null" }, { status: 400 });
    }
    data.hiresEthiopia = body.hiresEthiopia;
  }

  if (body.contractType !== undefined) {
    if (body.contractType !== null && typeof body.contractType !== "string") {
      return NextResponse.json({ error: "contractType must be string or null" }, { status: 400 });
    }
    data.contractType = body.contractType;
  }

  if (body.locationScope !== undefined) {
    if (body.locationScope === null) {
      data.locationScope = null;
    } else if (
      typeof body.locationScope === "string" &&
      ["ethiopia", "global", "restricted_other", "unknown"].includes(body.locationScope)
    ) {
      data.locationScope = body.locationScope;
    } else {
      return NextResponse.json(
        { error: "locationScope must be ethiopia | global | restricted_other | unknown | null" },
        { status: 400 },
      );
    }
  }

  if (body.offersRelocation !== undefined) {
    if (body.offersRelocation !== null && typeof body.offersRelocation !== "boolean") {
      return NextResponse.json({ error: "offersRelocation must be boolean or null" }, { status: 400 });
    }
    data.offersRelocation = body.offersRelocation;
  }

  if (body.deadline !== undefined) {
    if (body.deadline === null) data.deadline = null;
    else if (typeof body.deadline === "string" && Number.isFinite(new Date(body.deadline).getTime())) {
      data.deadline = new Date(body.deadline);
    } else {
      return NextResponse.json({ error: "deadline must be an ISO date or null" }, { status: 400 });
    }
  }

  // Application submission tracking has lifecycle rules; delegate it.
  const applicationPatch: Parameters<typeof updateApplicationTracking>[1] = {};
  let hasApplicationPatch = false;

  if (body.status !== undefined) {
    if (!isJobStatus(body.status)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    applicationPatch.status = body.status;
    hasApplicationPatch = true;
  }
  if (body.appliedAt !== undefined) {
    if (body.appliedAt === null) applicationPatch.appliedAt = null;
    else if (typeof body.appliedAt === "string" && Number.isFinite(new Date(body.appliedAt).getTime())) {
      applicationPatch.appliedAt = new Date(body.appliedAt);
    } else {
      return NextResponse.json({ error: "appliedAt must be an ISO date or null" }, { status: 400 });
    }
    hasApplicationPatch = true;
  }
  for (const field of ["applicationUrl", "applicationReference", "applicationMethod"] as const) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string") {
        return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
      }
      applicationPatch[field] = body[field] as string;
      hasApplicationPatch = true;
    }
  }
  if (body.appliedKitId !== undefined) {
    if (body.appliedKitId !== null && (typeof body.appliedKitId !== "number" || !Number.isInteger(body.appliedKitId))) {
      return NextResponse.json({ error: "appliedKitId must be an integer or null" }, { status: 400 });
    }
    applicationPatch.appliedKitId = body.appliedKitId as number | null;
    hasApplicationPatch = true;
  }
  if (body.allowWithoutKit !== undefined) {
    if (typeof body.allowWithoutKit !== "boolean") {
      return NextResponse.json({ error: "allowWithoutKit must be boolean" }, { status: 400 });
    }
    applicationPatch.allowWithoutKit = body.allowWithoutKit;
  }

  if (Object.keys(data).length === 0 && !hasApplicationPatch) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  try {
    if (Object.keys(data).length) {
      await db.job.update({
        where: { id },
        data: data as Prisma.JobUpdateInput,
      });
    }
    if (hasApplicationPatch) {
      await updateApplicationTracking(id, applicationPatch);
    }
  } catch (error) {
    if (error instanceof KitError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    throw error;
  }

  const job = await db.job.findUnique({
    where: { id },
    include: { kits: { orderBy: { version: "desc" } } },
  });
  return NextResponse.json(job, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const existing = await db.job.findFirst({ where: { id, isDemo: false } });
  if (!existing) return NextResponse.json({ error: "not found" }, { status: 404 });

  await db.job.delete({ where: { id } });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
