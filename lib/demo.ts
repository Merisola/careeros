import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { addAddisDays } from "./dates";
import { dedupeKeyForUrl } from "./dedupe";
import type { JobWithKits } from "./jobs";

const SAMPLE_SOURCE = "sample";

type SampleJob = Omit<Prisma.JobCreateInput, "kits"> & { url: string };

const JD = {
  tpm: `We are looking for a Senior Technical Program Manager to lead cross-functional delivery for a remote-first platform team.

What you will do
- Own quarterly planning and keep three engineering squads aligned on one roadmap.
- Turn ambiguous product goals into clear milestones, risks, and decision logs.
- Run release readiness reviews for a TypeScript, PostgreSQL, and AWS platform.
- Partner with design and data to measure adoption after every launch.

What we are looking for
- 5+ years managing technical programs or complex software delivery.
- Clear written communication and a habit of documenting decisions.
- Comfort with APIs, CI/CD, and incident follow-ups.
- Experience coordinating remote teams across time zones.

This is a fully remote role open worldwide. We hire contractors in Ethiopia and pay in USD.`,
  productOps: `About the role
We need a Product Operations Lead to make our product organisation faster and more predictable.

Responsibilities
- Design the planning cadence, from discovery intake through launch retro.
- Maintain the voice-of-customer programme and turn feedback into prioritised insights.
- Build lightweight dashboards for adoption, activation, and support load.
- Coach product managers on written specs and decision memos.

Requirements
- 4+ years in product operations, programme management, or chief-of-staff work.
- Strong spreadsheet and SQL comfort; you can build your own reporting.
- Excellent async writing and stakeholder management.
- Hybrid in Addis Ababa, three days per week in our Kazanchis office.

Full-time role. We are unable to sponsor relocation, but local candidates are welcome.`,
  staffPm: `Staff Product Manager, Payments Platform

We are hiring a Staff Product Manager to own our payments platform roadmap.

You will
- Define the strategy for payouts, reconciliation, and merchant onboarding.
- Work with compliance to ship KYC improvements without slowing growth.
- Write crisp product requirements and partner with staff engineers on trade-offs.
- Track activation, failure rates, and support contacts after each release.

You bring
- 6+ years of product management experience, including payments or fintech.
- Fluency with APIs, webhooks, and operational tooling.
- A bias for measurable outcomes over output.

Remote within UTC+0 to UTC+4. Full-time. The salary band for this role is $90,000 to $110,000 per year, paid in USD.`,
  deliveryLead: `Delivery Lead — Client Services

We are a remote consultancy helping health companies launch digital products. You will lead two client engagements at a time.

Day to day
- Run sprint ceremonies and keep scope, budget, and quality visible.
- Translate client requests into tickets the engineering team can estimate.
- Own weekly status reporting and risk escalation.
- Keep a calm, written trail of decisions.

You need
- 3+ years of project or delivery management in a software agency.
- Experience with Jira, GitHub, and client-facing communication.
- Availability overlapping 9am to 1pm Eastern.

Contract, 6 months, with extension likely. This role is open to candidates in Ethiopia.`,
  engineeringManager: `Engineering Manager, Platform

Lead a team of six backend engineers building our data platform.

What you will do
- Grow engineers through clear feedback, coaching, and stretch assignments.
- Partner with product on quarterly planning and technical discovery.
- Own reliability targets and incident retrospectives.
- Improve our hiring loop and onboarding.

What we expect
- 2+ years managing engineers plus a strong backend engineering background.
- Experience with Python, PostgreSQL, and cloud infrastructure.
- Excellent judgement on build-versus-buy decisions.

This is a remote role restricted to candidates authorised to work in the United States. Full-time.`,
};

function daysAgo(days: number, now: Date): Date {
  return addAddisDays(now, -days);
}

/**
 * Only ever called by the explicit "Load sample data" action.
 * Fake .invalid URLs guarantee that a real job can never dedupe into a sample.
 */
function sampleJobs(now = new Date()): SampleJob[] {
  const rows: Array<Omit<SampleJob, "dedupeKey">> = [
    {
      url: "https://sample.careeros.invalid/jobs/senior-tpm-northwind",
      title: "Senior Technical Program Manager",
      company: "Northwind Labs",
      workMode: "Remote",
      salary: "$6,500 / month",
      jdText: JD.tpm,
      keywords: ["Program management", "Roadmaps", "APIs", "CI/CD", "Remote teams"],
      missing: ["AWS"],
      fitScore: 8.6,
      status: "Saved",
      payUsdMonth: 6500,
      tzGapHours: 2,
      hiresEthiopia: true,
      locationScope: "ethiopia",
      offersRelocation: null,
      locationCountry: "",
      contractType: "Full-time",
      notes: "Warm intro available through Sara. Tailor the platform-launch story.",
      source: SAMPLE_SOURCE,
      isDemo: true,
      needsReview: false,
      createdAt: daysAgo(2, now),
      deadline: addAddisDays(now, 6),
    },
    {
      url: "https://sample.careeros.invalid/jobs/product-ops-acme-health",
      title: "Product Operations Lead",
      company: "Acme Health",
      workMode: "Hybrid",
      salary: "ETB 95,000 / month",
      jdText: JD.productOps,
      keywords: ["Product operations", "SQL", "Stakeholder management", "Async writing"],
      missing: [],
      fitScore: 8.1,
      status: "Tailored",
      payUsdMonth: null,
      tzGapHours: 0,
      hiresEthiopia: true,
      locationScope: "ethiopia",
      offersRelocation: false,
      locationCountry: "",
      contractType: "Full-time",
      notes: "Kit version 1 is ready. Ask about the hybrid schedule before applying.",
      source: SAMPLE_SOURCE,
      isDemo: true,
      needsReview: false,
      createdAt: daysAgo(4, now),
    },
    {
      url: "https://sample.careeros.invalid/jobs/staff-pm-orbit",
      title: "Staff Product Manager, Payments",
      company: "Orbit Systems",
      workMode: "Remote",
      salary: "$90,000 – $110,000 / year",
      jdText: JD.staffPm,
      keywords: ["Product management", "Payments", "APIs", "Fintech"],
      missing: ["GraphQL"],
      fitScore: 7.8,
      status: "Applied",
      appliedAt: daysAgo(6, now),
      payUsdMonth: 8333,
      tzGapHours: 1,
      hiresEthiopia: true,
      locationScope: "unknown",
      offersRelocation: null,
      locationCountry: "",
      contractType: "Full-time",
      notes: "Applied through the careers page. Follow-up draft is in the kit.",
      source: SAMPLE_SOURCE,
      isDemo: true,
      needsReview: false,
      createdAt: daysAgo(9, now),
    },
    {
      url: "https://sample.careeros.invalid/jobs/delivery-lead-kestrel",
      title: "Delivery Lead, Client Services",
      company: "Kestrel Studio",
      workMode: "Remote",
      salary: "$4,200 / month",
      jdText: JD.deliveryLead,
      keywords: ["Delivery management", "Client communication", "Jira", "Agile"],
      missing: ["Salesforce"],
      fitScore: 7.4,
      status: "Interview",
      appliedAt: daysAgo(12, now),
      payUsdMonth: 4200,
      tzGapHours: 7,
      hiresEthiopia: true,
      locationScope: "ethiopia",
      offersRelocation: null,
      locationCountry: "",
      contractType: "Contract",
      notes: "Second interview Thursday. Prepare the scope-rescue story.",
      source: SAMPLE_SOURCE,
      isDemo: true,
      needsReview: false,
      createdAt: daysAgo(15, now),
    },
    {
      url: "https://sample.careeros.invalid/jobs/engineering-manager-tempo",
      title: "Engineering Manager, Platform",
      company: "Tempo",
      workMode: "Remote",
      salary: "",
      jdText: JD.engineeringManager,
      keywords: ["Engineering management", "Python", "PostgreSQL"],
      missing: ["Kubernetes"],
      fitScore: 6.9,
      status: "Rejected",
      appliedAt: daysAgo(21, now),
      payUsdMonth: null,
      tzGapHours: 8,
      hiresEthiopia: false,
      locationScope: "restricted_other",
      offersRelocation: null,
      locationCountry: "United States",
      contractType: "Full-time",
      notes: "Closed: US-only. Keep as a reminder to check location restrictions first.",
      source: SAMPLE_SOURCE,
      isDemo: true,
      needsReview: false,
      createdAt: daysAgo(24, now),
    },
  ];

  return rows.map((row) => ({
    ...row,
    dedupeKey: dedupeKeyForUrl(row.url),
  }));
}

/** Idempotent: loading twice never creates a second sample set. */
export async function loadDemoJobs(now = new Date()): Promise<{
  jobs: JobWithKits[];
  created: number;
}> {
  const existing = await db.job.findMany({
    where: { isDemo: true },
    orderBy: { createdAt: "desc" },
    include: { kits: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (existing.length > 0) {
    return { jobs: existing, created: 0 };
  }

  const rows = sampleJobs(now);
  for (const row of rows) {
    await db.job.create({ data: row });
  }

  const jobs = await db.job.findMany({
    where: { isDemo: true },
    orderBy: { createdAt: "desc" },
    include: { kits: { orderBy: { version: "desc" }, take: 1 } },
  });
  return { jobs, created: rows.length };
}

export async function clearDemoJobs(): Promise<number> {
  const result = await db.job.deleteMany({ where: { isDemo: true } });
  return result.count;
}
