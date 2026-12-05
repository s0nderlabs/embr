// Small text helpers for reading HTML and markdown without a DOM library.

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "\u2013",
  mdash: "\u2014",
  reg: "\u00ae",
  trade: "\u2122",
  times: "\u00d7",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

/** collapse all whitespace runs to one space and trim */
export function squash(s: string): string {
  return s.replace(/[\s\u00a0]+/g, " ").trim();
}

/** remove scripts, styles and tags, decode entities, collapse whitespace */
export function textOf(html: string): string {
  return squash(decodeEntities(stripNoise(html).replace(/<[^>]*>/g, " ")));
}

export function stripNoise(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

/**
 * Split HTML into its visible text tokens, in document order: every run of text between tags,
 * entity-decoded and squashed, empty runs dropped.
 */
export function textTokens(html: string): string[] {
  const out: string[] = [];
  for (const part of stripNoise(html).split(/<[^>]*>/)) {
    const t = squash(decodeEntities(part));
    if (t) out.push(t);
  }
  return out;
}

/** a money token like "$4.50" or "$2,182.70" (with optional leading/trailing spaces) */
export const MONEY_TOKEN = /^\$\s?\d[\d,]*(\.\d+)?$/;

/** true when the body looks like an HTML document of real size (not a parking or error stub) */
export function looksLikeHtml(body: string, minBytes: number): boolean {
  if (body.length < minBytes) return false;
  return /<html[\s>]/i.test(body.slice(0, 4096)) || /<!doctype html/i.test(body.slice(0, 1024));
}

/** escape a string for use inside a RegExp */
export function reEscape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
