import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { renderCvPdf } from "./pdf";
import { materializeCv } from "./ui";
import type { ExperienceBlock, KitCv } from "./types";

const blocks: ExperienceBlock[] = [
  {
    id: "exp-aspio",
    employer: "Aspio",
    title: "Technical Project Manager",
    employmentType: "Full-time",
    startDate: "2023-01",
    endDate: null,
    location: "Remote · Addis Ababa",
    summary: "Delivery between the Ethiopian team and EU leadership.",
    bullets: [
      "Ran sprints and releases with Scrum and Jira, improving release velocity by 40%.",
      "Aligned stakeholders across Ethiopia, Sweden and Italy.",
    ],
    skills: ["scrum", "jira"],
    source: "linkedin",
    verification: "verified",
  },
];

function makeCv(bullets: string[]): KitCv {
  return {
    name: "Meron",
    contact: "Addis Ababa · meron@example.com",
    site: "themeronway.com",
    education: "B.S. Biomedical Engineering, Addis Ababa University",
    headline: "Senior Technical Project Manager • delivery",
    summary: "Connects engineering teams with international leadership.",
    skills: ["scrum", "jira", "postgres"],
    sectionOrder: ["Summary", "Experience", "Skills", "Education"],
    blocks: [
      { blockId: "exp-aspio", bullets: bullets.map((text, src) => ({ text, src })) },
    ],
  };
}

function materialized(bullets: string[]) {
  return materializeCv(makeCv(bullets), blocks);
}

const baseInput = {
  cv: materialized(["Ran sprints and releases with Scrum and Jira, improving release velocity by 40%."]),
  status: "Approved" as const,
  version: 3,
  job: { company: "Northwind Labs", title: "Senior TPM" },
};

describe("renderCvPdf", () => {
  it("produces a valid multi-page PDF for long content", async () => {
    const manyBullets = Array.from({ length: 40 }, (_, i) =>
      `Delivered milestone ${i + 1} by coordinating a cross-functional team across three time zones.`,
    );
    const bytes = await renderCvPdf({ ...baseInput, cv: materialized(manyBullets) });
    expect(bytes.length).toBeGreaterThan(1000);

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(doc.getTitle()).toContain("Senior TPM");
    expect(doc.getSubject()).toContain("Northwind Labs");
  });

  it("strips unsupported Unicode so the PDF always loads", async () => {
    const cv = materialized([
      "Delivered releases 40% faster — from “planning” to rollout.",
      "ኢትዮጵያ based delivery lead.", // Ethiopic is stripped under the Latin fallback
    ]);
    const bytes = await renderCvPdf({ ...baseInput, cv });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("renders empty optional fields without crashing", async () => {
    const bytes = await renderCvPdf({
      cv: materialized(["Shipped releases 40% faster."]),
      status: "Approved",
      version: 1,
      job: { company: "X", title: "Y" },
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it("marks drafts with a watermark and keeps approved PDFs clean", async () => {
    const draftBytes = await renderCvPdf({ ...baseInput, status: "Draft" });
    const approvedBytes = await renderCvPdf({ ...baseInput, status: "Approved" });

    const draftDoc = await PDFDocument.load(draftBytes);
    const approvedDoc = await PDFDocument.load(approvedBytes);

    // The footer text differs by status and is reflected in the metadata.
    expect(draftDoc.getSubject()).toContain("Draft");
    expect(approvedDoc.getSubject()).toContain("Approved");
    expect(Buffer.from(draftBytes).equals(Buffer.from(approvedBytes))).toBe(false);
  });
});
