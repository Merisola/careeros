import type { ExperienceBlock } from "./types";

type KitCv = {
  blocks: { blockId: string; bullets: { text: string; src?: number }[] }[];
};

const nums = (s: string) => (s.match(/\d[\d,.]*%?/g) ?? []).map((x) => x.replace(/[,.]$/, ""));
const MONTHS =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi;
const DATE_TOKENS =
  /\b(?:19|20)\d{2}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b(?:19|20)\d{2}-\d{2}\b/gi;

/**
 * Common technologies. A tailored bullet may only name one when the source
 * bullet, the role's skills, or the role summary already supports it.
 */
const TECH_TERMS = [
  "react",
  "next.js",
  "node.js",
  "node",
  "postgres",
  "postgresql",
  "prisma",
  "typescript",
  "javascript",
  "python",
  "django",
  "flask",
  "java",
  "spring",
  "kotlin",
  "swift",
  "php",
  "laravel",
  "ruby",
  "rails",
  "rust",
  "golang",
  "c#",
  ".net",
  "aws",
  "gcp",
  "azure",
  "kubernetes",
  "docker",
  "terraform",
  "ansible",
  "graphql",
  "sql",
  "mysql",
  "mongodb",
  "redis",
  "kafka",
  "rabbitmq",
  "elasticsearch",
  "firebase",
  "supabase",
  "vue",
  "angular",
  "svelte",
  "tailwind",
  "figma",
  "jira",
  "confluence",
  "github actions",
  "gitlab",
  "jenkins",
  "salesforce",
  "hubspot",
  "sap",
  "oracle",
  "openai",
  "llm",
  "mcp",
  "fhir",
  "hl7",
  "soc2",
  "gdpr",
  "hipaa",
];

/**
 * Strong scope claims. Rephrasing "responsible for delivery" as "owned
 * delivery" is blocked unless the source already makes the same claim; this is
 * deliberately conservative because inflated scope is a real hiring risk.
 */
const CLAIM_TERMS = [
  "led",
  "managed",
  "founded",
  "architected",
  "hired",
  "promoted",
  "budget",
  "revenue",
  "p&l",
  "directed",
  "supervised",
  "mentored",
];

function containsTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
}

function datesIn(text: string): string[] {
  return [...(text.match(DATE_TOKENS) ?? []), ...(text.match(MONTHS) ?? [])].map((value) =>
    value.toLowerCase(),
  );
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean);
}

/**
 * Deterministic fact-lock. It can never prove a rewrite is faithful, but it
 * blocks the most common failure modes: invented metrics, dates, technologies,
 * scope inflation, and bullets that are not traceable to a master block.
 */
export function verifyCv(
  cv: KitCv,
  blocks: ExperienceBlock[],
  options: { forbiddenSkills?: string[] } = {},
): string[] {
  const errors: string[] = [];
  const forbidden = (options.forbiddenSkills ?? []).filter((skill) => skill.trim().length > 1);

  if (!cv.blocks?.length) {
    errors.push("The CV has no experience blocks.");
  }

  const seenBlocks = new Set<string>();

  for (const cb of cv.blocks ?? []) {
    const src = blocks.find((b) => b.id === cb.blockId);
    if (!src) {
      errors.push(`Unknown blockId "${cb.blockId}". Use ids from the master profile.`);
      continue;
    }
    if (seenBlocks.has(cb.blockId)) {
      errors.push(`${cb.blockId}: each role may appear only once; add bullets to the same role.`);
    }
    seenBlocks.add(cb.blockId);
    if (!cb.bullets?.length) {
      errors.push(`${cb.blockId}: a selected block needs at least one bullet.`);
      continue;
    }

    for (const b of cb.bullets ?? []) {
      if (typeof b.src !== "number" || !Number.isInteger(b.src) || b.src < 0) {
        errors.push(`${cb.blockId}: every bullet needs a valid src index from the master block.`);
        continue;
      }
      const orig = src.bullets[b.src];
      if (orig === undefined) {
        errors.push(`${cb.blockId}: src ${b.src} is not a bullet index.`);
        continue;
      }

      const allowedNumbers = new Set(nums(orig));
      const extraNumbers = nums(b.text).filter((n) => !allowedNumbers.has(n));
      if (extraNumbers.length) {
        errors.push(`${cb.blockId}[${b.src}]: new numbers not in the source bullet: ${extraNumbers.join(", ")}`);
      }

      const allowedDates = new Set([
        ...datesIn(orig),
        ...datesIn(src.startDate),
        ...datesIn(src.endDate ?? ""),
        ...datesIn(src.period ?? ""),
      ]);
      const extraDates = datesIn(b.text).filter((d) => !allowedDates.has(d));
      if (extraDates.length) {
        errors.push(`${cb.blockId}[${b.src}]: new dates not in the source role: ${extraDates.join(", ")}`);
      }

      const invented = forbidden.filter(
        (skill) =>
          containsTerm(b.text, skill) &&
          !containsTerm(orig, skill) &&
          !src.skills.some((s) => s.toLowerCase() === skill.toLowerCase()),
      );
      if (invented.length) {
        errors.push(`${cb.blockId}[${b.src}]: claims missing qualifications: ${invented.join(", ")}`);
      }

      const allowedTech = `${orig} ${src.summary} ${src.skills.join(" ")}`.toLowerCase();
      const newTech = TECH_TERMS.filter(
        (tech) => containsTerm(b.text, tech) && !containsTerm(allowedTech, tech),
      );
      if (newTech.length) {
        errors.push(`${cb.blockId}[${b.src}]: names technologies absent from the role: ${newTech.join(", ")}`);
      }

      const allowedClaims = `${orig} ${src.summary}`.toLowerCase();
      const newClaims = CLAIM_TERMS.filter(
        (claim) => containsTerm(b.text, claim) && !containsTerm(allowedClaims, claim),
      );
      if (newClaims.length) {
        errors.push(`${cb.blockId}[${b.src}]: adds unverified responsibility claims: ${newClaims.join(", ")}`);
      }

      // A rewrite may be tighter or slightly longer, never a fabricated story.
      const sourceWords = words(orig).length;
      const outputWords = words(b.text).length;
      if (outputWords > sourceWords * 3 + 12) {
        errors.push(`${cb.blockId}[${b.src}]: expands far beyond the source bullet (${sourceWords} → ${outputWords} words).`);
      }
    }
  }

  return errors;
}

/** Turn fact-lock errors into one user-facing message. */
export function factLockMessage(errors: string[]): string {
  return errors.length ? `Fact-lock rejected the CV: ${errors.join("; ")}` : "";
}
