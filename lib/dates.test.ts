import { describe, expect, it } from "vitest";
import {
  addAddisDays,
  addisDateAt,
  addisDayKey,
  addisDaysBetween,
  formatEthiopianDate,
  fromEthiopian,
  isDeadlineExpired,
  startOfAddisDay,
  startOfAddisWeek,
  toEthiopian,
} from "./dates";

describe("Addis Ababa day boundaries", () => {
  it("uses the Addis date after UTC midnight has already passed", () => {
    expect(addisDayKey(new Date("2026-01-01T20:59:00Z"))).toBe("2026-01-01");
    expect(addisDayKey(new Date("2026-01-01T21:00:00Z"))).toBe("2026-01-02");
    expect(addisDayKey(new Date("2026-01-01T23:59:00Z"))).toBe("2026-01-02");
  });

  it("starts the Addis day at 21:00 UTC the previous day", () => {
    expect(startOfAddisDay(new Date("2026-01-02T00:30:00Z")).toISOString()).toBe(
      "2026-01-01T21:00:00.000Z",
    );
  });

  it("counts calendar days across midnight Addis, not midnight UTC", () => {
    // 00:30 Addis Jan 2 -> 23:30 Addis Jan 2 = zero Addis days (UTC sees one).
    const applied = new Date("2026-01-01T21:30:00Z");
    const now = new Date("2026-01-02T20:30:00Z");
    expect(addisDaysBetween(applied, now)).toBe(0);
  });

  it("marks Day 5 at 23:30 Addis on the fifth calendar day", () => {
    const applied = new Date("2026-01-01T21:30:00Z"); // Jan 2, 00:30 Addis
    const day4 = new Date("2026-01-06T20:30:00Z"); // Jan 6, 23:30 Addis
    const day5 = new Date("2026-01-07T20:30:00Z"); // Jan 7, 23:30 Addis
    expect(addisDaysBetween(applied, day4)).toBe(4);
    expect(addisDaysBetween(applied, day5)).toBe(5);
  });

  it("builds an Addis instant from a day key", () => {
    expect(addisDateAt("2026-11-28", 9, 30).toISOString()).toBe(
      "2026-11-28T06:30:00.000Z",
    );
  });

  it("starts weeks on Monday in Addis", () => {
    // Saturday 2026-11-28 -> Monday 2026-11-23 00:00 Addis.
    expect(startOfAddisWeek(new Date("2026-11-28T12:00:00Z")).toISOString()).toBe(
      "2026-11-22T21:00:00.000Z",
    );
  });

  it("adds whole Addis days", () => {
    expect(addAddisDays(new Date("2026-01-02T00:30:00Z"), 5).toISOString()).toBe(
      "2026-01-06T21:00:00.000Z",
    );
  });
});

describe("isDeadlineExpired", () => {
  it("keeps a Dec 18 deadline open through the whole of Dec 18 Addis time", () => {
    // 2026-12-18 20:59 UTC = 23:59 Addis on Dec 18 → still open.
    expect(isDeadlineExpired("2026-12-18", new Date("2026-12-18T20:59:00Z"))).toBe(false);
    // 2026-12-18 21:00 UTC = 00:00 Addis on Dec 19 → now expired.
    expect(isDeadlineExpired("2026-12-18", new Date("2026-12-18T21:00:00Z"))).toBe(true);
    // Midday Addis on the closing day is still open.
    expect(isDeadlineExpired("2026-12-18", new Date("2026-12-18T09:00:00Z"))).toBe(false);
  });

  it("is false for a future Addis day, missing or invalid deadlines", () => {
    expect(isDeadlineExpired("2026-12-19", new Date("2026-12-18T12:00:00Z"))).toBe(false);
    expect(isDeadlineExpired(null, new Date("2026-12-18T12:00:00Z"))).toBe(false);
    expect(isDeadlineExpired("not-a-date", new Date("2026-12-18T12:00:00Z"))).toBe(false);
  });
});

describe("Ethiopian calendar", () => {
  it.each([
    ["2022-09-11T12:00:00Z", 2015, 1, 1, "Meskerem"],
    ["2023-09-12T12:00:00Z", 2016, 1, 1, "Meskerem"],
    ["2024-09-11T12:00:00Z", 2017, 1, 1, "Meskerem"],
    ["2026-09-11T12:00:00Z", 2019, 1, 1, "Meskerem"],
    ["2026-11-28T12:00:00Z", 2019, 3, 19, "Hidar"],
    ["2026-01-01T21:30:00Z", 2018, 4, 24, "Tahsas"],
  ])("converts %s to %i-%i-%i", (iso, year, month, day, monthName) => {
    const e = toEthiopian(new Date(iso));
    expect(e).toMatchObject({ year, month, day, monthName });
  });

  it("uses the Addis calendar day, not the UTC day", () => {
    const lateUtc = toEthiopian(new Date("2026-01-01T20:59:00Z"));
    const earlyAddis = toEthiopian(new Date("2026-01-01T21:01:00Z"));
    expect(lateUtc.day).not.toBe(earlyAddis.day);
  });

  it("round-trips through the Ethiopian calendar", () => {
    for (const iso of [
      "2022-09-11T00:00:00Z",
      "2023-09-12T00:00:00Z",
      "2026-11-28T00:00:00Z",
      "2027-09-12T00:00:00Z",
    ]) {
      const g = new Date(iso);
      const e = toEthiopian(g);
      expect(fromEthiopian(e).toISOString()).toBe(g.toISOString());
      const roundTrip = toEthiopian(fromEthiopian(e));
      expect(roundTrip).toMatchObject({ year: e.year, month: e.month, day: e.day });
    }
  });

  it("formats a long Ethiopian date", () => {
    expect(formatEthiopianDate(new Date("2026-11-28T12:00:00Z"))).toBe(
      "Hidar 19, 2019 EC",
    );
  });
});
