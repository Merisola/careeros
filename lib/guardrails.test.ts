import { describe, expect, it } from "vitest";
import { verifyCv } from "./guardrails";
import type { ExperienceBlock } from "./types";

function block(overrides: Partial<ExperienceBlock> = {}): ExperienceBlock {
  return {
    id: "exp-aspio",
    employer: "Aspio",
    title: "Technical Project Manager",
    employmentType: "Full-time",
    startDate: "2023-01",
    endDate: null,
    location: "Remote",
    summary: "Delivery between Ethiopia and EU leadership.",
    bullets: [
      "Ran sprints and releases with Scrum and Jira, improving release velocity by 40%.",
      "Aligned stakeholders across three time zones.",
    ],
    skills: ["scrum", "jira", "agile"],
    source: "linkedin",
    verification: "verified",
    ...overrides,
  };
}

const cv = (bullets: { text: string; src?: number }[]) => ({
  blocks: [{ blockId: "exp-aspio", bullets }],
});

describe("verifyCv", () => {
  it("accepts a faithful rephrase", () => {
    const errors = verifyCv(cv([{ text: "Shipped releases 40% faster with Scrum and Jira.", src: 0 }]), [block()]);
    expect(errors).toEqual([]);
  });

  it("blocks invented numbers", () => {
    const errors = verifyCv(cv([{ text: "Shipped releases 95% faster.", src: 0 }]), [block()]);
    expect(errors.some((e) => e.includes("new numbers"))).toBe(true);
  });

  it("blocks invented dates", () => {
    const errors = verifyCv(cv([{ text: "Shipped releases in June 2019.", src: 0 }]), [block()]);
    expect(errors.some((e) => e.includes("new dates"))).toBe(true);
  });

  it("blocks invented technologies", () => {
    const errors = verifyCv(
      cv([{ text: "Shipped releases with Kubernetes and Terraform.", src: 0 }]),
      [block()],
    );
    expect(errors.some((e) => e.includes("technologies"))).toBe(true);
  });

  it("blocks inflated responsibility claims", () => {
    const errors = verifyCv(cv([{ text: "Founded and led a 50-person team.", src: 0 }]), [block()]);
    expect(errors.some((e) => e.includes("responsibility"))).toBe(true);
  });

  it("blocks unknown block ids and invalid src indexes", () => {
    const unknown = verifyCv({ blocks: [{ blockId: "nope", bullets: [{ text: "x", src: 0 }] }] }, [block()]);
    expect(unknown.some((e) => e.includes("Unknown blockId"))).toBe(true);

    const badSrc = verifyCv(cv([{ text: "x", src: 99 }]), [block()]);
    expect(badSrc.some((e) => e.includes("not a bullet index"))).toBe(true);

    const missingSrc = verifyCv(cv([{ text: "x" }]), [block()]);
    expect(missingSrc.some((e) => e.includes("valid src index"))).toBe(true);
  });

  it("blocks claiming a missing qualification", () => {
    const errors = verifyCv(
      cv([{ text: "Shipped releases 40% faster with FHIR integrations.", src: 0 }]),
      [block()],
      { forbiddenSkills: ["FHIR"] },
    );
    expect(errors.some((e) => e.includes("missing qualifications"))).toBe(true);
  });

  it("blocks a role appearing more than once", () => {
    const errors = verifyCv(
      {
        blocks: [
          { blockId: "exp-aspio", bullets: [{ text: "Shipped releases 40% faster.", src: 0 }] },
          { blockId: "exp-aspio", bullets: [{ text: "Aligned stakeholders.", src: 1 }] },
        ],
      },
      [block()],
    );
    expect(errors.some((e) => e.includes("only once"))).toBe(true);
  });
});
