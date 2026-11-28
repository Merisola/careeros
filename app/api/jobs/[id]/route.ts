import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { readJsonBody } from "@/lib/http";
import { isJobStatus } from "@/lib/statuses";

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

  if (body.status !== undefined) {
    if (!isJobStatus(body.status)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    data.status = body.status;
    if (body.status === "Applied" && !existing.appliedAt) data.appliedAt = new Date();
  }

  for (const field of ["contact", "notes", "salary", "workMode", "title", "company", "url"] as const) {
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

  if (body.deadline !== undefined) {
    if (body.deadline === null) data.deadline = null;
    else if (typeof body.deadline === "string" && Number.isFinite(new Date(body.deadline).getTime())) {
      data.deadline = new Date(body.deadline);
    } else {
      return NextResponse.json({ error: "deadline must be an ISO date or null" }, { status: 400 });
    }
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  const job = await db.job.update({
    where: { id },
    data: data as Prisma.JobUpdateInput,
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
