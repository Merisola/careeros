import { describe, expect, it } from "vitest";
import {
  classifyJobSkills,
  classifySkillMatch,
  containsSkill,
  parseSkillProfile,
  relatedSkillsFor,
} from "./skills";
import type { SkillProfile } from "./types";

const EMPTY: SkillProfile = { skills: [], adjacent: [], growth: [] };

describe("parseSkillProfile", () => {
  it("accepts a bare profile object", () => {
    const parsed = parseSkillProfile({
      skills: [{ skill: "Postgres", level: "advanced", evidence: ["exp-1"] }],
      adjacent: [{ skill: "GraphQL", related: ["REST", "Postgres"] }],
      growth: [{ skill: "Kubernetes", status: "learning", since: "2026-01-01" }],
    });
    expect(parsed.skills[0].skill).toBe("Postgres");
    expect(parsed.skills[0].level).toBe("advanced");
    expect(parsed.adjacent[0].related).toEqual(["REST", "Postgres"]);
    expect(parsed.growth[0].status).toBe("learning");
  });

  it("accepts a Profile.settings wrapper and tolerates bad rows", () => {
    const parsed = parseSkillProfile({
      skillProfile: {
        skills: [
          { skill: "React", level: "expert", evidence: ["a"] },
          { skill: "", level: "advanced" },
          { level: "nonsense" },
        ],
        adjacent: "not-an-array",
        growth: [{ skill: "K8s", status: "nonsense" }],
      },
    });
    expect(parsed.skills).toHaveLength(1);
    expect(parsed.adjacent).toEqual([]);
    expect(parsed.growth[0].status).toBe("learning");
  });

  it("returns empty for garbage", () => {
    expect(parseSkillProfile(null)).toEqual({ skills: [], adjacent: [], growth: [] });
  });
});

describe("containsSkill", () => {
  it("matches word boundaries and punctuation-heavy terms", () => {
    expect(containsSkill("We use Next.js and C#.", "next.js")).toBe(true);
    expect(containsSkill("Ship the CI/CD pipeline", "ci/cd")).toBe(true);
    expect(containsSkill("PostgreSQL experience", "postgres")).toBe(true);
  });

  it("does not substring-match", () => {
    expect(containsSkill("C#", "c")).toBe(false);
    expect(containsSkill("javascript", "java")).toBe(false);
  });
});

describe("relatedSkillsFor", () => {
  it("follows the curated graph in both directions", () => {
    const { related } = relatedSkillsFor("graphql");
    expect(related).toContain("rest");
  });
});

describe("classifySkillMatch", () => {
  it("marks a skill you have as matched", () => {
    const match = classifySkillMatch("React", ["react", "typescript"], EMPTY);
    expect(match.kind).toBe("matched");
    expect(match.learnable).toBe(false);
  });

  it("marks a nearby skill as adjacent via the graph", () => {
    const match = classifySkillMatch("GraphQL", ["rest", "typescript"], EMPTY);
    expect(match.kind).toBe("adjacent");
    expect(match.related).toContain("rest");
  });

  it("prefers explicit user adjacency and treats it as a quick win", () => {
    const profile: SkillProfile = {
      skills: [],
      adjacent: [{ skill: "GraphQL", related: ["REST"] }],
      growth: [],
    };
    const match = classifySkillMatch("GraphQL", ["rest"], profile);
    expect(match.kind).toBe("adjacent");
    expect(match.learnable).toBe(true);
  });

  it("respects the growth log and treats learned skills as owned", () => {
    const profile: SkillProfile = {
      skills: [],
      adjacent: [],
      growth: [{ skill: "Kubernetes", status: "learned", since: "2026-01-01" }],
    };
    expect(classifySkillMatch("Kubernetes", [], profile).kind).toBe("matched");
  });

  it("flags unknown skills as a gap", () => {
    const match = classifySkillMatch("SAP", ["react"], EMPTY);
    expect(match.kind).toBe("gap");
    expect(match.learnable).toBe(false);
  });
});

describe("classifyJobSkills", () => {
  it("surfaces matched and adjacent terms, and only explicit gaps", () => {
    const jd = "We need Next.js, GraphQL and Kubernetes experience.";
    const matches = classifyJobSkills(jd, ["next.js", "rest"], EMPTY, ["kubernetes"]);
    const kinds = Object.fromEntries(matches.map((m) => [m.skill.toLowerCase(), m.kind]));
    expect(kinds["next.js"]).toBe("matched");
    expect(kinds.graphql).toBe("adjacent");
    expect(kinds.kubernetes).toBe("gap");
  });

  it("sorts matched before adjacent before gap", () => {
    const jd = "React, GraphQL and SAP.";
    const matches = classifyJobSkills(jd, ["react", "rest"], EMPTY, ["sap"]);
    const order = matches.map((m) => m.kind);
    expect(order.indexOf("matched")).toBeLessThan(order.indexOf("adjacent"));
    expect(order.indexOf("adjacent")).toBeLessThan(order.indexOf("gap"));
  });
});
