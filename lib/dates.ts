// All career-day logic runs in Africa/Addis_Ababa (UTC+3, no DST).
// The server may be in UTC; using UTC day boundaries shifts "Day 5" by a day
// for part of every Ethiopian evening, so never use toISOString().slice(0, 10).

export const ADDIS_TZ = "Africa/Addis_Ababa";
export const ADDIS_OFFSET_MINUTES = 180;

const DAY_MS = 86_400_000;

const addisFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ADDIS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export type AddisParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

export function addisParts(date: Date): AddisParts {
  const parts = addisFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const hour = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    // en-CA can render midnight as 24:00 in some runtimes; normalise it.
    hour: hour === 24 ? 0 : hour,
    minute: get("minute"),
  };
}

/** YYYY-MM-DD in Addis Ababa. */
export function addisDayKey(date: Date): string {
  const p = addisParts(date);
  return `${p.year.toString().padStart(4, "0")}-${p.month
    .toString()
    .padStart(2, "0")}-${p.day.toString().padStart(2, "0")}`;
}

/** Whole days since 1970-01-01 for the Addis calendar date. */
export function addisDayNumber(date: Date): number {
  const p = addisParts(date);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
}

/** Calendar-day difference in Addis: to - from. */
export function addisDaysBetween(from: Date, to: Date): number {
  return addisDayNumber(to) - addisDayNumber(from);
}

/** UTC instant of 00:00 Addis on the given date's Addis calendar day. */
export function startOfAddisDay(date: Date): Date {
  const p = addisParts(date);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - ADDIS_OFFSET_MINUTES * 60_000);
}

/** UTC instant of 00:00 Addis on the Monday of the date's Addis week. */
export function startOfAddisWeek(date: Date): Date {
  const start = startOfAddisDay(date);
  const weekday = new Date(start.getTime() + ADDIS_OFFSET_MINUTES * 60_000).getUTCDay();
  const mondayOffset = (weekday + 6) % 7;
  return new Date(start.getTime() - mondayOffset * DAY_MS);
}

export function isSameAddisDay(a: Date, b: Date): boolean {
  return addisDayKey(a) === addisDayKey(b);
}

export function addisDateAt(dayKey: string, hour = 0, minute = 0): Date {
  const [year, month, day] = dayKey.split("-").map(Number);
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute) - ADDIS_OFFSET_MINUTES * 60_000,
  );
}

/** e.g. "Sat, Nov 28" in Addis time. */
export function formatAddisDate(
  date: Date,
  options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" },
): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: ADDIS_TZ, ...options }).format(date);
}

/** e.g. "3:42 PM" in Addis time. */
export function formatAddisTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: ADDIS_TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

// ---------------------------------------------------------------------------
// Ethiopian calendar
// ---------------------------------------------------------------------------

export const ETHIOPIAN_MONTHS = [
  "Meskerem",
  "Tikimt",
  "Hidar",
  "Tahsas",
  "Tir",
  "Yekatit",
  "Megabit",
  "Miazia",
  "Ginbot",
  "Sene",
  "Hamle",
  "Nehase",
  "Pagume",
] as const;

export type EthiopianDate = {
  year: number;
  month: number;
  day: number;
  monthName: string;
};

// JDN of 1 Meskerem 1 EC (August 29, 8 CE Julian).
const ETHIOPIAN_EPOCH_JDN = 1_724_221;

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32_045
  );
}

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32_044;
  const b = Math.floor((4 * a + 3) / 146_097);
  const c = a - Math.floor(146_097 * b / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor(1461 * d / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: 100 * b + d - 4800 + Math.floor(m / 10),
  };
}

function ethiopianNewYearJdn(year: number): number {
  return ETHIOPIAN_EPOCH_JDN + 365 * (year - 1) + Math.floor(year / 4);
}

/**
 * Convert an instant to the Ethiopian date on the Addis calendar day.
 * Accepts an optional injected clock for tests.
 */
export function toEthiopian(date: Date): EthiopianDate {
  const p = addisParts(date);
  const jdn = gregorianToJdn(p.year, p.month, p.day);
  let year = Math.floor((jdn - ETHIOPIAN_EPOCH_JDN) / 365.25) + 1;
  while (ethiopianNewYearJdn(year + 1) <= jdn) year += 1;
  while (ethiopianNewYearJdn(year) > jdn) year -= 1;

  const dayOfYear = jdn - ethiopianNewYearJdn(year);
  const month = Math.floor(dayOfYear / 30) + 1;
  const day = (dayOfYear % 30) + 1;
  return { year, month, day, monthName: ETHIOPIAN_MONTHS[month - 1] };
}

/** Gregorian UTC date at 00:00 for an Ethiopian calendar date. */
export function fromEthiopian(date: Pick<EthiopianDate, "year" | "month" | "day">): Date {
  const jdn =
    ethiopianNewYearJdn(date.year) + (date.month - 1) * 30 + (date.day - 1);
  const g = jdnToGregorian(jdn);
  return new Date(Date.UTC(g.year, g.month - 1, g.day));
}

export function formatEthiopianDate(
  date: Date,
  style: "long" | "short" = "long",
): string {
  const e = toEthiopian(date);
  return style === "short"
    ? `${e.day} ${e.monthName}`
    : `${e.monthName} ${e.day}, ${e.year} EC`;
}

/** Follow-up threshold date in Addis calendar days. */
export function addAddisDays(date: Date, days: number): Date {
  const start = startOfAddisDay(date);
  return new Date(start.getTime() + days * DAY_MS);
}

/**
 * Deadline expiry is compared by Addis calendar day, not by UTC instant.
 *
 * A bare date like "2026-12-18" parses to 2026-12-18T00:00:00Z — which is
 * 03:00 on Dec 18 in Addis. Comparing instants would mark the job expired at
 * 00:00 UTC (03:00 Addis) on its own closing day. Comparing Addis day numbers
 * keeps it open through the whole of Dec 18 in Addis and expires it on Dec 19.
 */
export function isDeadlineExpired(
  deadline: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!deadline) return false;
  const date = deadline instanceof Date ? deadline : new Date(deadline);
  if (!Number.isFinite(date.getTime())) return false;
  return addisDaysBetween(date, now) > 0;
}
