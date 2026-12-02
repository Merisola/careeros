import { describe, expect, it } from "vitest";
import {
  DEFAULT_JOB_SITES,
  normalizeJobSites,
  parseSitesCommand,
  resolveJobSites,
} from "./sites";

describe("normalizeJobSites", () => {
  it("drops non-objects and entries without a title", () => {
    const out = normalizeJobSites([
      { id: "a", title: "LinkedIn", url: "https://linkedin.com/jobs" },
      { url: "https://no-title.com" },
      "nope",
      null,
      { title: "  Indeed  ", url: " https://indeed.com " },
    ]);
    expect(out).toEqual([
      { id: "a", title: "LinkedIn", url: "https://linkedin.com/jobs" },
      { id: "site-5", title: "Indeed", url: "https://indeed.com" },
    ]);
  });

  it("returns [] for non-arrays", () => {
    expect(normalizeJobSites(null)).toEqual([]);
    expect(normalizeJobSites({})).toEqual([]);
  });
});

describe("resolveJobSites", () => {
  it("returns seeded defaults when never customised and empty", () => {
    const out = resolveJobSites([], false);
    expect(out.length).toBe(DEFAULT_JOB_SITES.length);
    expect(out[0].title).toBe(DEFAULT_JOB_SITES[0].title);
  });

  it("returns the stored list when customised, even when empty", () => {
    expect(resolveJobSites([], true)).toEqual([]);
  });

  it("returns stored list when non-empty regardless of flag", () => {
    const sites = [{ id: "x", title: "Custom", url: "https://x.com" }];
    expect(resolveJobSites(sites, false)).toEqual(sites);
  });

  it("returns a defensive copy of the defaults", () => {
    const a = resolveJobSites([], false);
    const b = resolveJobSites([], false);
    expect(a).not.toBe(b);
    a[0].title = "mutated";
    expect(resolveJobSites([], false)[0].title).toBe(DEFAULT_JOB_SITES[0].title);
  });
});

describe("parseSitesCommand", () => {
  const sites = [
    { id: "1", title: "LinkedIn Jobs", url: "https://www.linkedin.com/jobs/" },
    { id: "2", title: "Indeed", url: "https://www.indeed.com/" },
  ];

  it("parses an explicit add with a URL", () => {
    expect(parseSitesCommand("add https://www.linkedin.com/jobs/", sites)).toEqual({
      action: "add",
      title: "Linkedin",
      url: "https://www.linkedin.com/jobs/",
    });
  });

  it("parses a bare add with just a URL", () => {
    const out = parseSitesCommand("https://wellfound.com/jobs", sites);
    expect(out?.action).toBe("add");
    expect(out?.url).toBe("https://wellfound.com/jobs");
  });

  it("parses a remove by title", () => {
    expect(parseSitesCommand("remove indeed", sites)).toEqual({
      action: "remove",
      title: "Indeed",
      url: "https://www.indeed.com/",
    });
  });

  it("parses a remove by URL", () => {
    const out = parseSitesCommand("remove https://www.indeed.com/", sites);
    expect(out?.action).toBe("remove");
    expect(out?.title).toBe("Indeed");
  });

  it("returns null for empty input", () => {
    expect(parseSitesCommand("   ", sites)).toBeNull();
  });
});
