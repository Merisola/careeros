import { describe, expect, it } from "vitest";
import { dedupeKeyForUrl, normalizeJobUrl } from "./dedupe";

describe("normalizeJobUrl", () => {
  it("strips tracking params and fragments", () => {
    expect(
      normalizeJobUrl(
        "https://jobs.example.com/role/123/?utm_source=linkedin&utm_medium=social&ref=feed#apply",
      ),
    ).toBe("https://jobs.example.com/role/123");
  });

  it("sorts remaining query params", () => {
    expect(normalizeJobUrl("https://example.com/jobs?a=1&b=2")).toBe(
      normalizeJobUrl("https://example.com/jobs?b=2&a=1"),
    );
  });

  it("canonicalises LinkedIn job URLs to the numeric id", () => {
    expect(
      normalizeJobUrl(
        "https://www.linkedin.com/jobs/view/senior-pm-at-acme-3912345678/?trk=public_jobs&refId=abc",
      ),
    ).toBe("https://www.linkedin.com/jobs/view/3912345678");
    expect(
      normalizeJobUrl(
        "https://linkedin.com/jobs/collections/recommended/?currentJobId=3912345678",
      ),
    ).toBe("https://www.linkedin.com/jobs/view/3912345678");
  });

  it("canonicalises Indeed URLs to the jk key", () => {
    expect(
      normalizeJobUrl(
        "https://www.indeed.com/viewjob?jk=abc123def456&from=serp&vjs=3",
      ),
    ).toBe("https://www.indeed.com/viewjob?jk=abc123def456");
    expect(
      normalizeJobUrl("https://et.indeed.com/viewjob/abc123def456?utm_source=x"),
    ).toBe("https://et.indeed.com/viewjob?jk=abc123def456");
  });

  it("removes trailing slashes and duplicate slashes", () => {
    expect(normalizeJobUrl("https://example.com//jobs//123//")).toBe(
      "https://example.com/jobs/123",
    );
  });

  it("rejects non-http protocols and localhost", () => {
    expect(normalizeJobUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeJobUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeJobUrl("http://localhost:3000/job")).toBeNull();
    expect(normalizeJobUrl("http://foo.localhost/job")).toBeNull();
    expect(normalizeJobUrl("")).toBeNull();
  });

  it("produces stable hashes", () => {
    const a = dedupeKeyForUrl("https://example.com/job?utm_source=a");
    const b = dedupeKeyForUrl("https://example.com/job");
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(dedupeKeyForUrl("not a url")).toBeNull();
  });
});
