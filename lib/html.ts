const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  deg: "°",
  plusmn: "±",
  times: "×",
  divide: "÷",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  sup2: "²",
  sup3: "³",
  micro: "µ",
  para: "¶",
  sect: "§",
  laquo: "«",
  raquo: "»",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  uuml: "ü",
  ouml: "ö",
  auml: "ä",
  szlig: "ß",
  ntilde: "ñ",
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, code: string) => {
    if (code.startsWith("#")) {
      const hex = code[1]?.toLowerCase() === "x";
      const value = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isFinite(value) && value > 0 && value <= 0x10ffff) {
        try {
          return String.fromCodePoint(value);
        } catch {
          return match;
        }
      }
      return match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function htmlTitle(html: string): string {
  const raw = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  return decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
}

/** Convert untrusted HTML into plain text. Never rendered as HTML. */
export function htmlToText(html: string): string {
  if (!html) return "";
  const withoutHidden = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  const withBreaks = withoutHidden
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|ul|ol|blockquote)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(withBreaks)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n");
}

const NOISE_LINE =
  /^(skip to (main )?content|sign in|log in|join now|join linkedin|create (a )?job alert|set (a )?job alert|save job|saved|apply now|easy apply|report this job|share|show more|show less|see more|see less|accept (all )?cookies|reject (all )?cookies|cookie (settings|policy)|privacy policy|terms of (service|use)|linkedin|indeed|glassdoor|wellfound|greenhouse|lever|ashby|workable|back to top)$/i;

const DESCRIPTION_MARKER =
  /^(about the (job|role|position|team)|job description|description|the role|role overview|what you'?ll do|what you will do|responsibilities|your responsibilities|duties|what we'?re looking for|what you'?ll bring)$/i;

/**
 * Section headings that usually come *after* the actual description (site
 * chrome, boilerplate, related listings). Cutting here keeps `jdText` focused
 * on the role rather than the whole page.
 */
const END_MARKERS = [
  "about the company",
  "about us",
  "about our company",
  "about our team",
  "company culture",
  "our culture",
  "our values",
  "our benefits",
  "our perks",
  "benefits",
  "perks",
  "compensation",
  "what we offer",
  "why join",
  "why work",
  "equal opportunity",
  "equal employment",
  "diversity",
  "inclusion",
  "eeo",
  "how to apply",
  "to apply",
  "apply now",
  "apply online",
  "similar jobs",
  "more jobs",
  "related jobs",
  "related roles",
  "related positions",
  "jobs like this",
  "life at",
  "our interview",
  "the interview process",
];

function isEndSection(line: string): boolean {
  const l = line.trim().toLowerCase();
  for (const marker of END_MARKERS) {
    if (l.startsWith(marker)) {
      const rest = l.slice(marker.length);
      if (rest === "" || /^[\s:–—-]/.test(rest)) return true;
    }
  }
  return false;
}

/**
 * Normalise captured page text for storage, display and LLM input.
 * Output is plain text: the UI must render it as text, never as HTML.
 */
export function cleanPageText(raw: string, maxChars = 30_000): string {
  if (!raw) return "";
  const normalised = raw
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[\u200b-\u200d\ufeff]/gi, "");

  const out: string[] = [];
  for (const rawLine of normalised.split("\n")) {
    const line = rawLine.replace(/[ \t\f\v]+/g, " ").trim();
    if (!line) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    if (NOISE_LINE.test(line)) continue;
    if (out[out.length - 1] === line) continue;
    out.push(line);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maxChars);
}

/** Prefer the actual description section when the captured text has site chrome first. */
export function descriptionSection(text: string, maxChars = 12_000): string {
  if (!text) return "";
  const lines = text.split("\n");

  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (DESCRIPTION_MARKER.test(lines[i].trim())) {
      start = i;
      break;
    }
  }

  // If no description heading was found, keep the text but still trim trailing
  // chrome. Otherwise start at the heading.
  const from = start >= 0 ? start : 0;
  const out: string[] = [];
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (i > from && isEndSection(line)) break;
    out.push(lines[i]);
  }

  const result = out.join("\n").trim();
  return result.length ? result.slice(0, maxChars) : text.slice(0, maxChars);
}
