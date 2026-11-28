import { describe, expect, it } from "vitest";
import { computeProgress, rankNextJobs, type RankableJob } from "./progress";

const base = {
  deadline: null,
  needsReview: false,
  isDemo: false,
};

describe("computeProgress", () => {
  it("counts applications in the Addis week, not the UTC week", () => {
    // Monday 00:30 Addis = Sunday 21:30 UTC.
    const now = new Date("2026-01-04T21:30:00Z");
    const jobs = [
      // Sunday 23:30 Addis — previous week.
      { status: "Applied", appliedAt: "2026-01-04T20:30:00Z", isDemo: false },
      // Monday 00:10 Addis — current week.
      { status: "Applied", appliedAt: "2026-01-04T21:10:00Z", isDemo: false },
    ];

    const progress = computeProgress(jobs, 10, now);
    expect(progress.appliedThisWeek).toBe(1);
    expect(progress.remaining).toBe(9);
  });

  it("uses Addis calendar days for follow-up due counts", () => {
    // Applied Jan 2 at 00:30 Addis.
    const jobs = [
      { status: "Applied", appliedAt: "2026-01-01T21:30:00Z", isDemo: false },
    ];

    // Jan 6 at 23:30 Addis = 4 calendar days.
    expect(
      computeProgress(jobs, 10, new Date("2026-01-06T20:30:00Z")).followUpsDue,
    ).toBe(0);

    // Jan 7 at 23:30 Addis = 5 calendar days.
    expect(
      computeProgress(jobs, 10, new Date("2026-01-07T20:30:00Z")).followUpsDue,
    ).toBe(1);
  });

  it("excludes demo rows from every count", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    const jobs = [
      {
        status: "Applied",
        appliedAt: "2026-11-25T12:00:00Z",
        isDemo: true,
      },
      {
        status: "Interview",
        appliedAt: "2026-11-20T12:00:00Z",
        isDemo: true,
      },
      {
        status: "Saved",
        appliedAt: null,
        isDemo: false,
      },
    ];

    const progress = computeProgress(jobs, 10, now);
    expect(progress.activePipeline).toBe(1);
    expect(progress.interviews).toBe(0);
    expect(progress.followUpsDue).toBe(0);
    expect(progress.appliedThisWeek).toBe(0);
    expect(progress.byStatus).toEqual({ Saved: 1 });
  });

  it("treats rejected and ghosted jobs as closed", () => {
    const progress = computeProgress(
      [
        { status: "Rejected", appliedAt: null, isDemo: false },
        { status: "Ghosted", appliedAt: null, isDemo: false },
        { status: "Offer", appliedAt: null, isDemo: false },
      ],
      10,
      new Date("2026-11-28T12:00:00Z"),
    );
    expect(progress.activePipeline).toBe(1);
    expect(progress.byStatus).toEqual({ Rejected: 1, Ghosted: 1, Offer: 1 });
  });
});

describe("rankNextJobs", () => {
  const now = new Date("2026-11-28T12:00:00Z");

  function job(overrides: Partial<RankableJob>): RankableJob {
    return {
      ...base,
      id: 1,
      status: "Saved",
      appliedAt: null,
      ...overrides,
    };
  }

  it("never ranks demo jobs", () => {
    const ranked = rankNextJobs(
      [
        job({ id: 1, isDemo: true, status: "Interview" }),
        job({ id: 2, isDemo: false, status: "Saved" }),
      ],
      now,
    );
    expect(ranked.map((entry) => entry.job.id)).toEqual([2]);
  });

  it("ranks a due follow-up above a saved job", () => {
    const ranked = rankNextJobs(
      [
        job({ id: 1, status: "Saved" }),
        job({ id: 2, status: "Applied", appliedAt: "2026-11-21T12:00:00Z" }),
      ],
      now,
    );
    expect(ranked[0].job.id).toBe(2);
    expect(ranked[0].reason).toContain("Day 7");
  });

  it("surfaces an imminent deadline", () => {
    const ranked = rankNextJobs(
      [
        job({ id: 1, status: "Tailored" }),
        job({ id: 2, status: "Saved", deadline: "2026-11-30T12:00:00Z" }),
      ],
      now,
    );
    expect(ranked[0].job.id).toBe(2);
    expect(ranked[0].reason).toBe("Deadline in 2 days");
  });

  it("drops closed jobs and respects the limit", () => {
    const ranked = rankNextJobs(
      [
        job({ id: 1, status: "Rejected" }),
        job({ id: 2, status: "Ghosted" }),
        job({ id: 3, status: "Saved" }),
        job({ id: 4, status: "Tailored" }),
      ],
      now,
      1,
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].job.id).toBe(4);
  });
});
