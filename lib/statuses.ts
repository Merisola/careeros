export const JOB_STATUSES = [
  "Saved",
  "Tailored",
  "Applied",
  "Follow-up",
  "Interview",
  "Rejected",
  "Offer",
  "Ghosted",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const STATUS_ORDER: JobStatus[] = [
  "Saved",
  "Tailored",
  "Applied",
  "Follow-up",
  "Interview",
  "Offer",
  "Rejected",
  "Ghosted",
];

export const ACTIVE_STATUSES: JobStatus[] = [
  "Saved",
  "Tailored",
  "Applied",
  "Follow-up",
  "Interview",
];

export function isJobStatus(value: unknown): value is JobStatus {
  return typeof value === "string" && (JOB_STATUSES as readonly string[]).includes(value);
}
