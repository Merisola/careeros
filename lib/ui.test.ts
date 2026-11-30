import { describe, expect, it } from "vitest";
import { normalizeBlocks, formatBlockPeriod, mergeDuplicateBlocks, materializeCv, normalizeAnalysis } from "./ui";
import type { ExperienceBlock, KitCv } from "./types";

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

describe("mergeDuplicateBlocks", () => {
  it("collapses duplicate positions into one record without losing achievements or ids", () => {
    const first: ExperienceBlock = {
      id: "exp-aspio-1",
      employer: "Aspio",
      title: "Technical Project Manager",
      employmentType: "Full-time",
      startDate: "2023-01",
      endDate: null,
      location: "Remote",
      summary: "Delivery lead.",
      bullets: ["Ran sprints with Scrum."],
      skills: ["scrum"],
      source: "linkedin",
      verification: "needs-review",
    };
    const dup: ExperienceBlock = {
      id: "exp-aspio-2",
      employer: "Aspio",
      title: "Technical Project Manager",
      employmentType: "",
      startDate: "2022-06",
      endDate: "2024-02",
      location: "",
      summary: "",
      bullets: ["Aligned stakeholders across three time zones."],
      skills: ["jira"],
      source: "resume",
      verification: "verified",
    };
    const other: ExperienceBlock = {
      id: "exp-birrwise",
      employer: "Birrwise",
      title: "Founder",
      employmentType: "Full-time",
      startDate: "2021-01",
      endDate: null,
      location: "",
      summary: "",
      bullets: ["Built a finance app."],
      skills: ["next.js"],
      source: "",
      verification: "unverified",
    };

    const merged = mergeDuplicateBlocks([first, dup, other]);

    expect(merged).toHaveLength(2);
    const aspio = merged.find((b) => b.id === "exp-aspio-1")!;
    expect(aspio.bullets).toEqual([
      "Ran sprints with Scrum.",
      "Aligned stakeholders across three time zones.",
    ]);
    expect(aspio.skills).toEqual(["scrum", "jira"]);
    expect(aspio.mergedFrom).toEqual(["exp-aspio-2"]);
    expect(aspio.startDate).toBe("2022-06");
    expect(aspio.endDate).toBeNull(); // any open-ended stint => Present
    expect(aspio.verification).toBe("verified");
    expect(merged.some((b) => b.id === "exp-birrwise")).toBe(true);
  });

  it("leaves unique positions untouched", () => {
    const one: ExperienceBlock = {
      id: "a",
      employer: "X",
      title: "Engineer",
      employmentType: "",
      startDate: "",
      endDate: null,
      location: "",
      summary: "",
      bullets: ["b"],
      skills: [],
      source: "",
      verification: "verified",
    };
    expect(mergeDuplicateBlocks([one])).toEqual([one]);
  });
});

describe("materializeCv", () => {
  const blocks: ExperienceBlock[] = [
    {
      id: "exp-aspio",
      employer: "Aspio",
      title: "Technical Project Manager",
      employmentType: "Full-time",
      startDate: "2023-01",
      endDate: null,
      location: "Remote",
      summary: "Delivery lead.",
      bullets: ["A", "B"],
      skills: ["scrum"],
      source: "",
      verification: "verified",
    },
  ];

  it("resolves block references into inline headings and bullet text", () => {
    const cv: KitCv = {
      name: "Meron",
      blocks: [{ blockId: "exp-aspio", bullets: [{ text: "B", src: 1 }] }],
    };
    const materialized = materializeCv(cv, blocks);
    expect(materialized.blocks).toHaveLength(1);
    expect(materialized.blocks[0].title).toBe("Technical Project Manager");
    expect(materialized.blocks[0].employer).toBe("Aspio");
    expect(materialized.blocks[0].period).toBe("2023-01 – Present");
    expect(materialized.blocks[0].bullets).toEqual(["B"]);
  });

  it("drops blocks with unknown ids", () => {
    const cv: KitCv = { blocks: [{ blockId: "nope", bullets: [{ text: "x", src: 0 }] }] };
    expect(materializeCv(cv, blocks).blocks).toEqual([]);
  });
});

describe("normalizeAnalysis changes & skillMatches", () => {
  it("parses the master-profile diff and skill classification", () => {
    const analysis = normalizeAnalysis({
      changes: [
        {
          id: "headline",
          kind: "headline",
          label: "Headline",
          before: "Technical Project Manager",
          after: "Technical Project Manager • delivery",
          reasons: ["Positioned for the role."],
        },
        { kind: "bullet", label: "B", before: "old", after: "new" },
      ],
      skillMatches: [
        { skill: "React", kind: "matched", effort: "none", learnable: false },
        { skill: "GraphQL", kind: "adjacent", related: ["rest"], effort: "quick", learnable: true },
        { skill: "SAP", kind: "gap", effort: "stretch" },
      ],
    });

    expect(analysis.changes).toHaveLength(2);
    expect(analysis.changes![0].kind).toBe("headline");
    expect(analysis.changes![0].reasons).toEqual(["Positioned for the role."]);

    expect(analysis.skillMatches).toHaveLength(3);
    expect(analysis.skillMatches![1].kind).toBe("adjacent");
    expect(analysis.skillMatches![1].learnable).toBe(true);
    expect(analysis.skillMatches![2].kind).toBe("gap");
  });

  it("tolerates missing or malformed entries", () => {
    const analysis = normalizeAnalysis({ changes: "nope", skillMatches: [{ skill: "" }] });
    expect(analysis.changes).toEqual([]);
    expect(analysis.skillMatches).toEqual([]);
  });
});
