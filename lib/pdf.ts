import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { KitStatus, MaterializedCv } from "./types";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM = 54;

const INK = rgb(0.06, 0.06, 0.08);
const MUTED = rgb(0.32, 0.32, 0.36);
const LINE = rgb(0.78, 0.78, 0.8);

const REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": ",",
  "\u201b": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2212": "-",
  "\u2022": "-",
  "\u2026": "...",
  "\u00a0": " ",
  "\u200b": "",
};

function clean(value: string): string {
  let text = value.normalize("NFC");
  for (const [from, to] of Object.entries(REPLACEMENTS)) text = text.split(from).join(to);
  return text
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const rawLine of clean(text).split("\n")) {
    if (!rawLine.trim()) {
      lines.push("");
      continue;
    }
    const words = rawLine.split(/\s+/).filter(Boolean);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let chunk = "";
      for (const char of word) {
        if (font.widthOfTextAtSize(chunk + char, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      current = chunk;
    }
    if (current) lines.push(current);
  }
  return lines;
}

function formatDateRange(value: string): string {
  return clean(value).trim();
}

export async function renderCvPdf(input: {
  cv: MaterializedCv;
  status: KitStatus;
  version: number;
  job: { company: string; title: string };
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const name = input.cv.name || "Your Name";
  const contact = input.cv.contact || "";
  const site = input.cv.site || "";
  const education = input.cv.education || "";
  const headline = input.cv.headline || "";
  const summary = input.cv.summary || "";
  const skills = input.cv.skills ?? [];

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };

  const ensure = (height: number) => {
    if (y - height < BOTTOM) newPage();
  };

  const draw = (
    text: string,
    options: { font?: PDFFont; size?: number; color?: typeof INK; x?: number; maxWidth?: number; lineHeight?: number } = {},
  ) => {
    const font = options.font ?? regular;
    const size = options.size ?? 9.5;
    const color = options.color ?? INK;
    const x = options.x ?? MARGIN;
    const maxWidth = options.maxWidth ?? CONTENT_WIDTH;
    const lineHeight = options.lineHeight ?? size * 1.38;
    for (const line of wrap(text, font, size, maxWidth)) {
      ensure(lineHeight);
      if (line) page.drawText(line, { x, y: y - size, size, font, color });
      y -= lineHeight;
    }
  };

  const heading = (text: string) => {
    ensure(26);
    y -= 7;
    page.drawText(clean(text).toUpperCase(), {
      x: MARGIN,
      y: y - 9,
      size: 9,
      font: bold,
      color: INK,
    });
    y -= 12;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_WIDTH - MARGIN, y },
      thickness: 0.7,
      color: LINE,
    });
    y -= 8;
  };

  // Header
  page.drawText(clean(name), { x: MARGIN, y: y - 20, size: 21, font: bold, color: INK });
  y -= 26;
  if (headline) {
    draw(headline, { size: 10, color: MUTED, lineHeight: 13 });
  }
  const meta = [contact, site].filter(Boolean).join("  |  ");
  if (meta) draw(meta, { size: 8.5, color: MUTED, lineHeight: 12 });
  y -= 3;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_WIDTH - MARGIN, y },
    thickness: 1.1,
    color: INK,
  });
  y -= 9;

  const renderSummary = () => {
    if (!summary.trim()) return;
    heading("Summary");
    draw(summary, { size: 9.5, lineHeight: 13.5 });
  };

  const renderExperience = () => {
    const used = input.cv.blocks;
    if (!used.length) return;

    heading("Experience");
    for (const block of used) {
      ensure(44);
      const title = block.title || "Role";
      const employer = block.employer || "";
      const period = block.period || "";
      const location = block.location || "";
      page.drawText(clean(title), { x: MARGIN, y: y - 10, size: 10.5, font: bold, color: INK });
      y -= 13;
      const second = [employer, location].filter(Boolean).join(" · ");
      if (second) draw(second, { size: 8.8, color: MUTED, lineHeight: 11.5 });
      if (period) draw(formatDateRange(period), { size: 8.8, color: MUTED, lineHeight: 11.5 });
      if (block.summary) draw(block.summary, { size: 9.2, color: INK, lineHeight: 12.5 });

      for (const bullet of block.bullets) {
        const lines = wrap(bullet, regular, 9.3, CONTENT_WIDTH - 12);
        ensure(Math.max(1, lines.length) * 12.5 + 2);
        page.drawText("-", { x: MARGIN, y: y - 9.3, size: 9.3, font: regular, color: INK });
        for (let i = 0; i < lines.length; i += 1) {
          ensure(12.5);
          page.drawText(lines[i], {
            x: MARGIN + 11,
            y: y - 9.3,
            size: 9.3,
            font: regular,
            color: INK,
          });
          y -= 12.5;
        }
        y -= 1.5;
      }
      y -= 4;
    }
  };

  const renderEducation = () => {
    if (!education.trim()) return;
    heading("Education");
    draw(education, { size: 9.5, lineHeight: 13.5 });
  };

  const renderSkills = () => {
    if (!skills.length) return;
    heading("Skills");
    draw(skills.join("  ·  "), { size: 9.3, lineHeight: 13 });
  };

  const sectionMap: Record<string, () => void> = {
    summary: renderSummary,
    experience: renderExperience,
    education: renderEducation,
    skills: renderSkills,
  };

  const requested: (string | null)[] = (input.cv.sectionOrder ?? []).map((line) => {
    const lower = line.toLowerCase();
    if (/summary|profile|about|objective/.test(lower)) return "summary";
    if (/experience|work|employment|project|portfolio/.test(lower)) return "experience";
    if (/education/.test(lower)) return "education";
    if (/skill|tech/.test(lower)) return "skills";
    return null;
  });
  const order = Array.from(
    new Set(["summary", ...requested.filter((item): item is string => !!item), "experience", "education", "skills"]),
  );
  for (const key of order) sectionMap[key]?.();

  // Footer: page numbers and draft status. Do this after all pages exist.
  const pages = doc.getPages();
  pages.forEach((current, index) => {
    const footerY = 30;
    current.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: PAGE_WIDTH - MARGIN - 70,
      y: footerY,
      size: 7.5,
      font: regular,
      color: MUTED,
    });
    if (input.status === "Draft") {
      current.drawText("DRAFT - REVIEW AND APPROVE IN CAREEROS", {
        x: MARGIN,
        y: footerY,
        size: 7,
        font: bold,
        color: rgb(0.72, 0.32, 0.2),
      });
    } else {
      current.drawText(name, {
        x: MARGIN,
        y: footerY,
        size: 7,
        font: italic,
        color: MUTED,
      });
    }
  });

  doc.setTitle(`${name} - ${input.job.title} - Kit v${input.version}`);
  doc.setSubject(`${input.job.company} application CV (${input.status})`);
  doc.setCreator("CareerOS");
  doc.setProducer("CareerOS");
  return doc.save();
}

/**
 * Render a cover letter to PDF. Like the CV, the renderer only presents an
 * already-prepared letter; the letter text comes from the kit snapshot.
 */
export async function renderLetterPdf(input: {
  cv: MaterializedCv;
  letter: string;
  status: KitStatus;
  job: { company: string; title: string };
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const name = input.cv.name || "Your Name";
  const contact = input.cv.contact || "";
  const site = input.cv.site || "";

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };
  const ensure = (height: number) => {
    if (y - height < BOTTOM) newPage();
  };
  const draw = (
    text: string,
    options: { font?: PDFFont; size?: number; color?: typeof INK; lineHeight?: number } = {},
  ) => {
    const font = options.font ?? regular;
    const size = options.size ?? 9.5;
    const color = options.color ?? INK;
    const lineHeight = options.lineHeight ?? size * 1.4;
    for (const line of wrap(text, font, size, CONTENT_WIDTH)) {
      ensure(lineHeight);
      if (line) page.drawText(line, { x: MARGIN, y: y - size, size, font, color });
      y -= lineHeight;
    }
  };

  // Letterhead
  page.drawText(clean(name), { x: MARGIN, y: y - 18, size: 16, font: bold, color: INK });
  y -= 22;
  const meta = [contact, site].filter(Boolean).join("  |  ");
  if (meta) draw(meta, { size: 8.5, color: MUTED, lineHeight: 12 });
  y -= 6;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_WIDTH - MARGIN, y },
    thickness: 1.1,
    color: INK,
  });
  y -= 14;

  draw(new Date().toISOString().slice(0, 10), { size: 9.5, lineHeight: 14 });
  y -= 4;
  draw(`Re: ${input.job.title} — ${input.job.company}`, { size: 10, font: bold, lineHeight: 14 });
  y -= 8;
  draw("Dear Hiring Team,", { size: 9.5, lineHeight: 14 });
  y -= 8;
  draw(input.letter || "", { size: 9.5, lineHeight: 14 });
  y -= 10;
  draw("Sincerely,", { size: 9.5, lineHeight: 14 });
  draw(name, { size: 9.5, font: bold, lineHeight: 14 });

  const pages = doc.getPages();
  pages.forEach((current, index) => {
    const footerY = 30;
    current.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: PAGE_WIDTH - MARGIN - 70,
      y: footerY,
      size: 7.5,
      font: regular,
      color: MUTED,
    });
    if (input.status === "Draft") {
      current.drawText("DRAFT - REVIEW AND APPROVE IN CAREEROS", {
        x: MARGIN,
        y: footerY,
        size: 7,
        font: bold,
        color: rgb(0.72, 0.32, 0.2),
      });
    } else {
      current.drawText(name, {
        x: MARGIN,
        y: footerY,
        size: 7,
        font: italic,
        color: MUTED,
      });
    }
  });

  doc.setTitle(`${name} - Cover Letter - ${input.job.title}`);
  doc.setSubject(`${input.job.company} application cover letter (${input.status})`);
  doc.setCreator("CareerOS");
  doc.setProducer("CareerOS");
  return doc.save();
}
