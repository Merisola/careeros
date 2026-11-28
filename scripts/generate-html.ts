import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Regenerates lib/career-brain-html.ts from career-brain.html so the single-file
 * UI is bundled into the route handler (and thus works on Vercel, where
 * fs.readFileSync at request time would not find the file).
 */
const root = process.cwd();
const html = readFileSync(join(root, "career-brain.html"), "utf8");

const out =
  "// AUTO-GENERATED from career-brain.html — do not edit by hand.\n" +
  "// Regenerate with: npm run gen:html\n" +
  "export const CAREER_BRAIN_HTML = " +
  JSON.stringify(html) +
  ";\n";

writeFileSync(join(root, "lib", "career-brain-html.ts"), out);
console.log(`Wrote lib/career-brain-html.ts (${out.length} bytes)`);
