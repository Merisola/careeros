import { describe, expect, it } from "vitest";
import { normalizeBlocks, formatBlockPeriod } from "./ui";
import type { ExperienceBlock } from "./types";

const legacy = [
  {
    id: "exp-aspio",
    role: "Technical Project Manager",
    org: "Aspio",
    period: "2023 – Present",
    tags: ["agile", "jira", "postgres"],
    bullets: ["Shipped releases 40% faster."],
  },
];

describe("normalizeBlocks", () => {
  it("maps legacy role/org/period/tags into the structured role model", () => {
    const [block] = normalizeBlocks(legacy);
    expect(block.title).toBe("Technical Project Manager");
    expect(block.employer).toBe("Aspio");
    expect(block.period).toBe("2023 – Present");
    expect(block.skills).toEqual(["agile", "jira", "postgres"]);
    expect(block.verification).toBe("needs-review");
    expect(block.bullets).toEqual(["Shipped releases 40% faster."]);
  });

  it("passes through structured blocks and treats endDate null as Present", () => {
    const structured: ExperienceBlock[] = [
      {
        id: "exp-birrwise",
        employer: "Birrwise",
        title: "Founder",
        employmentType: "Full-time",
        startDate: "2021-01",
        endDate: null,
        location: "Remote",
        summary: "Personal finance app.",
        bullets: ["Built with Next.js and Neon Postgres."],
        skills: ["next.js", "prisma"],
        source: "linkedin",
        verification: "verified",
      },
    ];
    const [block] = normalizeBlocks(structured);
    expect(block.employer).toBe("Birrwise");
    expect(block.verification).toBe("verified");
    expect(formatBlockPeriod(block)).toBe("2021-01 – Present");
  });

  it("drops blocks with no bullets", () => {
    expect(normalizeBlocks([{ id: "x", title: "No bullets", bullets: [] }])).toEqual([]);
  });

  it("returns [] for non-arrays", () => {
    expect(normalizeBlocks("nope")).toEqual([]);
    expect(normalizeBlocks(null)).toEqual([]);
  });
});

describe("formatBlockPeriod", () => {
  it("uses explicit end date when present", () => {
    const block: ExperienceBlock = {
      id: "b",
      employer: "",
      title: "",
      employmentType: "",
      startDate: "2020-02",
      endDate: "2022-03",
      location: "",
      summary: "",
      bullets: ["x"],
      skills: [],
      source: "",
      verification: "verified",
    };
    expect(formatBlockPeriod(block)).toBe("2020-02 – 2022-03");
  });

  it("falls back to legacy period text", () => {
    const block: ExperienceBlock = {
      id: "b",
      employer: "",
      title: "",
      employmentType: "",
      startDate: "",
      endDate: null,
      location: "",
      summary: "",
      bullets: ["x"],
      skills: [],
      source: "",
      verification: "verified",
      period: "2019 — 2021",
    };
    expect(formatBlockPeriod(block)).toBe("2019 — 2021");
  });
});
