"use client";

import { cn } from "./utils";

type Piece = { text: string; changed: boolean };

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function markPieces(tokens: string[], changed: boolean[]): Piece[] {
  const pieces: Piece[] = [];
  tokens.forEach((token, index) => {
    const flag = changed[index] ?? false;
    const last = pieces[pieces.length - 1];
    if (last && last.changed === flag) last.text += token;
    else pieces.push({ text: token, changed: flag });
  });
  return pieces;
}

/**
 * Word-level diff. A removed word is struck through on the Master Profile side;
 * the same word is highlighted on the tailored side. Tokens that survived the
 * rewrite stay unmarked, so the real edit is visible at a glance.
 */
export function diffWords(
  before: string,
  after: string,
): { before: Piece[]; after: Piece[] } {
  const left = tokenize(before);
  const right = tokenize(after);
  const key = (token: string) => token.trim().toLowerCase();

  if (!left.length || !right.length || left.length * right.length > 250_000) {
    return {
      before: markPieces(left, left.map(() => true)),
      after: markPieces(right, right.map(() => true)),
    };
  }

  const table: number[][] = Array.from({ length: left.length + 1 }, () =>
    new Array<number>(right.length + 1).fill(0),
  );
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i][j] =
        key(left[i]) === key(right[j])
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const beforePieces: Piece[] = [];
  const afterPieces: Piece[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (key(left[i]) === key(right[j])) {
      beforePieces.push({ text: left[i], changed: false });
      afterPieces.push({ text: right[j], changed: false });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      beforePieces.push({ text: left[i], changed: true });
      i += 1;
    } else {
      afterPieces.push({ text: right[j], changed: true });
      j += 1;
    }
  }
  while (i < left.length) {
    beforePieces.push({ text: left[i], changed: true });
    i += 1;
  }
  while (j < right.length) {
    afterPieces.push({ text: right[j], changed: true });
    j += 1;
  }

  const merge = (pieces: Piece[]) => {
    const out: Piece[] = [];
    for (const piece of pieces) {
      const last = out[out.length - 1];
      if (last && last.changed === piece.changed) last.text += piece.text;
      else out.push({ ...piece });
    }
    return out;
  };

  return { before: merge(beforePieces), after: merge(afterPieces) };
}

type DiffTextProps = {
  before: string;
  after: string;
  className?: string;
};

export default function DiffText({ before, after, className }: DiffTextProps) {
  const diff = diffWords(before, after);

  return (
    <div className={cn("grid gap-2 lg:grid-cols-2", className)}>
      <div className="rounded-lg border border-rose-500/20 bg-rose-500/[0.04] p-2.5">
        <div className="mb-1 text-[10px] font-mono uppercase tracking-wider text-rose-300/80">
          Master profile
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-400 sm:text-xs">
          {diff.before.map((piece, index) =>
            piece.changed ? (
              <span
                key={index}
                className="rounded bg-rose-500/15 text-rose-200 line-through decoration-rose-400/60"
              >
                {piece.text}
              </span>
            ) : (
              <span key={index}>{piece.text}</span>
            ),
          )}
        </p>
      </div>
      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5">
        <div className="mb-1 text-[10px] font-mono uppercase tracking-wider text-emerald-300/80">
          Tailored kit
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-300 sm:text-xs">
          {diff.after.map((piece, index) =>
            piece.changed ? (
              <span key={index} className="rounded bg-emerald-500/15 text-emerald-200">
                {piece.text}
              </span>
            ) : (
              <span key={index}>{piece.text}</span>
            ),
          )}
        </p>
      </div>
    </div>
  );
}
