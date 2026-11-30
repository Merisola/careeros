import { describe, expect, it } from "vitest";
import { buildChanges } from "./tailor";
import type { ExperienceBlock, KitCv, ProfileUI, SkillProfile } from "./types";

const skillProfile: SkillProfile = { skills: [], adjacent: [], growth: [] };

function profile(overrides: Partial<ProfileUI> = {}): ProfileUI {
  return {
    handle: "meron",
    name: "Meron",
    headline: "Technical Project Manager",
    contact: "",
    site: "",
    summary: "I deliver software across time zones.",
    education: "",
    workModePreference: "Remote (Preferred)",
    targetCompensation: "",
    portfolioLinks: [],
    experienceBlocks: [],
    skillProfile,
    baseCv: "",
    cvFormat: "Summary\nExperience\nSkills",
    skills: ["scrum", "jira"],
    settings: {
      weeklyGoal: 10,
      dealbreakers: {
        requireHiresEthiopia: false,
        minPayUsdMonth: null,
        maxTzGapHours: null,
        contractTypes: [],
      },
    },
    mcpSecret: "",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const block: ExperienceBlock = {
  id: "exp-aspio",
  employer: "Aspio",
  title: "Technical Project Manager",
  employmentType: "Full-time",
  startDate: "2023-01",
  endDate: null,
  location: "Remote",
  summary: "Delivery lead.",
  bullets: ["Ran sprints with Scrum.", "Shipped releases on time."],
  skills: ["scrum"],
  source: "",
  verification: "verified",
};

describe("buildChanges", () => {
  it("reports the headline when it is positioned for the role", () => {
    const cv: KitCv = {
      headline: "Technical Project Manager • Aspio delivery",
      blocks: [],
    };
    const changes = buildChanges(cv, profile(), {
      title: "Technical Project Manager",
      keywords: ["scrum"],
    });
    const headline = changes.find((c) => c.kind === "headline");
    expect(headline).toBeDefined();
    expect(headline!.before).toBe("Technical Project Manager");
    expect(headline!.reasons[0]).toContain("Technical Project Manager");
  });

  it("reports the summary with JD keyword reasons", () => {
    const cv: KitCv = {
      summary: "Delivery lead who runs Scrum across time zones.",
      blocks: [],
    };
    const changes = buildChanges(cv, profile(), {
      title: "Scrum Master",
      keywords: ["scrum"],
    });
    const summary = changes.find((c) => c.kind === "summary");
    expect(summary).toBeDefined();
    expect(summary!.reasons.join(" ")).toMatch(/scrum/i);
  });

  it("reports reworded bullets with the source block label", () => {
    const p = profile({ experienceBlocks: [block] });
    const cv: KitCv = {
      blocks: [
        {
          blockId: "exp-aspio",
          bullets: [
            { src: 0, text: "Ran sprints with Scrum." },
            { src: 1, text: "Shipped releases 40% faster on schedule." },
          ],
        },
      ],
    };
    const changes = buildChanges(cv, p, { title: "Scrum Master", keywords: ["scrum"] });
    const bullets = changes.filter((c) => c.kind === "bullet");
    expect(bullets).toHaveLength(1); // only the changed bullet
    expect(bullets[0].before).toBe("Shipped releases on time.");
    expect(bullets[0].after).toBe("Shipped releases 40% faster on schedule.");
    expect(bullets[0].label).toContain("Aspio");
  });

  it("does not report a bullet that is unchanged", () => {
    const p = profile({ experienceBlocks: [block] });
    const cv: KitCv = {
      blocks: [{ blockId: "exp-aspio", bullets: [{ src: 0, text: "Ran sprints with Scrum." }] }],
    };
    const changes = buildChanges(cv, p, { title: "Scrum Master", keywords: ["scrum"] });
    expect(changes.filter((c) => c.kind === "bullet")).toHaveLength(0);
  });

  it("reports skill list changes when ordering differs", () => {
    const p = profile({ skills: ["scrum", "jira", "roadmap"] });
    const cv: KitCv = { skills: ["jira", "scrum", "roadmap"], blocks: [] };
    const changes = buildChanges(cv, p, { title: "Scrum Master", keywords: ["scrum"] });
    const skills = changes.find((c) => c.kind === "skills");
    expect(skills).toBeDefined();
    expect(skills!.reasons.join(" ")).toMatch(/reorder/i);
  });

  it("returns nothing when the CV matches the profile exactly", () => {
    const p = profile({ experienceBlocks: [block] });
    const cv: KitCv = {
      headline: "Technical Project Manager",
      summary: "I deliver software across time zones.",
      skills: ["scrum", "jira"],
      blocks: [
        { blockId: "exp-aspio", bullets: [{ src: 0, text: "Ran sprints with Scrum." }] },
      ],
    };
    const changes = buildChanges(cv, p, {
      title: "Technical Project Manager",
      keywords: ["scrum"],
    });
    expect(changes).toHaveLength(0);
  });
});
