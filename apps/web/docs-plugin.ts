/*
  The docs, read at build time.

  The words live in one place: the markdown files in docs/site (the docs session writes them, GitHub
  shows them as they are). This plugin reads them, renders each to HTML once, and hands the app a
  list of pages as the module "virtual:embr-docs". No page content lives in apps/web.

  It also writes what an agent reads: /llms.txt, /llms-full.txt and /docs/<slug>.md, plus the
  pictures (docs/site/img -> /docs/img). In `vite dev` the same paths are answered from memory and
  a change to any file reloads the page.

  The contract of a file (frontmatter, lead paragraph, alerts, links) is the docs session's brief,
  DOCS-SITE-BRIEF-UI-2026-12-07.md. Until real pages exist, `vite dev` (never a build) shows two of
  the older docs as stand-ins so there is something to draw.
*/
import MarkdownIt, { type Token } from "markdown-it";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, posix, resolve } from "node:path";
import type { Plugin } from "vite";
import type { DocPage } from "./src/docs/types";

const REPO = "https://github.com/s0nderlabs/embr/blob/main/";
const ORIGIN = "https://embr.s0nderlabs.com";
/** The groups, in the order the brief gives them. */
export const GROUPS = ["Start", "Use embr", "How it works", "For judges", "For builders and agents"];

const ID = "virtual:embr-docs";
const RESOLVED = `\0${ID}`;

interface Raw {
  /** the file's name (01-overview.md) */
  file: string;
  /** the folder it sits in, from the repo root (docs/site) */
  dir: string;
  meta: Record<string, string>;
  body: string;
}

/* ---- reading a file ------------------------------------------------------ */

/** `key: value` lines between the two `---` rules. All the brief's fields are one line each. */
function split(text: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of (m[1] ?? "").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at < 1 || /^\s*#/.test(line)) continue;
    let v = line.slice(at + 1).trim();
    const quoted = /^(["']).*\1$/.test(v);
    // a YAML comment starts at a " #"; a quoted value keeps everything
    v = quoted ? v.slice(1, -1) : v.replace(/\s+#.*$/, "");
    meta[line.slice(0, at).trim()] = v;
  }
  return { meta, body: text.slice(m[0].length) };
}

function read(root: string): Raw[] {
  const dir = resolve(root, "docs/site");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md") : [];
  return files
    .map((file) => ({ file, dir: "docs/site", ...split(readFileSync(resolve(dir, file), "utf8")) }))
    .filter((r) => r.meta.slug && r.meta.title);
}

/** Two of the older docs, dressed as pages: only ever in `vite dev`, only while docs/site is empty. */
function standIns(root: string): Raw[] {
  const one = (file: string, slug: string, group: string, order: number, type: string): Raw | null => {
    const path = resolve(root, "docs", file);
    if (!existsSync(path)) return null;
    const body = readFileSync(path, "utf8");
    const title = /^#\s+(.+)$/m.exec(body)?.[1] ?? slug;
    const lead = /^#\s+.+\n+([^\n#>|`-][^\n]*)/m.exec(body)?.[1] ?? "";
    return { file, dir: "docs", meta: { slug, title, description: lead.replace(/[*_`]/g, "").slice(0, 180), group, order: String(order), type }, body };
  };
  return [one("JUDGES.md", "overview", "Start", 1, "overview"), one("ARCHITECTURE.md", "architecture", "For builders and agents", 18, "explanation")].filter((r): r is Raw => r !== null);
}

/* ---- small pieces -------------------------------------------------------- */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A heading's anchor, the way GitHub makes it (so a link written for GitHub lands here too). */
function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}

/*
  Colour in code, kept to what embr's page allows: one ink in three strengths, and the flame's blue
  on the values (strings, numbers). A few rules per language, first match from the left wins.
  c comment, s string, n number, k key or keyword, f flag, v variable.
*/
const STR = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`;
const PAINT: Record<string, [string, string][]> = {
  bash: [
    ["s", STR],
    ["c", String.raw`(?<=^|\s)#.*$`],
    ["v", String.raw`\$\{?\w+\}?`],
    ["f", String.raw`(?<=\s)--?[A-Za-z][\w-]*`],
  ],
  json: [
    ["k", String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)`],
    ["s", STR],
    ["n", String.raw`-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\b(?:true|false|null)\b`],
  ],
  ts: [
    ["c", String.raw`\/\/.*$|\/\*[\s\S]*?\*\/`],
    ["s", STR + "|`(?:\\\\.|[^`\\\\])*`"],
    ["k", String.raw`\b(?:import|from|export|default|const|let|var|function|return|if|else|for|of|in|while|await|async|new|type|interface|extends|class|as|try|catch|throw|true|false|null|undefined)\b`],
    ["n", String.raw`\b\d[\d_]*(?:\.\d+)?n?\b`],
  ],
};
const LANG: Record<string, string> = { sh: "bash", shell: "bash", console: "bash", zsh: "bash", js: "ts", jsx: "ts", tsx: "ts", typescript: "ts", javascript: "ts", jsonc: "json" };

function paint(code: string, lang: string): string {
  const rules = PAINT[LANG[lang] ?? lang];
  if (!rules) return esc(code);
  const re = new RegExp(rules.map(([, src]) => `(${src})`).join("|"), "gm");
  let out = "";
  let last = 0;
  for (const m of code.matchAll(re)) {
    const at = m.index ?? 0;
    const cls = rules[m.slice(1).findIndex((g) => g !== undefined)]?.[0] ?? "s";
    out += `${esc(code.slice(last, at))}<i class="t-${cls}">${esc(m[0])}</i>`;
    last = at + m[0].length;
  }
  return out + esc(code.slice(last));
}

/* ---- markdown to a page -------------------------------------------------- */

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;
const ALERT_WORD: Record<string, string> = { NOTE: "Note", TIP: "Tip", IMPORTANT: "Important", WARNING: "Warning", CAUTION: "Caution" };
const COMMAND = new Set(["bash", "sh", "shell", "console", "zsh"]);

function text(inline: Token | undefined): string {
  return (inline?.children ?? [])
    .filter((t) => t.type === "text" || t.type === "code_inline")
    .map((t) => t.content)
    .join("");
}

/*
  A figure. A page points at a picture the plain way, ![what it shows](img/name.svg "caption"),
  so GitHub shows the file. Here an SVG from docs/site/img is set INTO the page instead of loaded
  as a picture: its shapes carry class names (f-ink, s-blue ...) that docs.css paints with the
  page's own tokens, so a figure follows Light, Dark and Glass like everything else. The file's own
  <style> (its colours for GitHub, light and dark) is taken out on the way in.
*/
function figure(root: string, dir: string, src: string, alt: string, caption: string): string {
  const cap = caption ? `<figcaption>${esc(caption)}</figcaption>` : "";
  const local = !/^[a-z][a-z0-9+.-]*:/i.test(src);
  const path = local ? resolve(root, dir, src) : "";
  if (local && src.toLowerCase().endsWith(".svg") && existsSync(path)) {
    const art = readFileSync(path, "utf8")
      .replace(/<\?xml[^>]*\?>/g, "")
      .replace(/<style[\s\S]*?<\/style>/g, "")
      .replace(/<title>[\s\S]*?<\/title>/g, "")
      .replace(/<svg\b([^>]*)>/, (_m, attrs: string) => `<svg${attrs.replace(/\s(?:width|height|role|aria-label)="[^"]*"/g, "")} role="img" aria-label="${esc(alt)}">`);
    return `<figure class="dx-fig" data-art="">${art.trim()}${cap}</figure>\n`;
  }
  // a photograph of the app, or a picture from elsewhere
  const at = local ? `/docs/${posix.normalize(src).replace(/^(\.\.\/)+/, "")}` : src;
  return `<figure class="dx-fig"><img src="${esc(at)}" alt="${esc(alt)}" loading="lazy" decoding="async">${cap}</figure>\n`;
}

function render(root: string, raw: Raw, all: Raw[]): Pick<DocPage, "html" | "sections"> {
  // html off: a page is words, and anything that looks like a tag is shown as text, never run
  // (the app sets the result as HTML). linkify on: a bare address is a link, as on GitHub.
  const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
  const slug = slugger();
  const sections: DocPage["sections"] = [];
  // where a link written for GitHub goes on the site
  const href = (to: string): { href: string; kind: "doc" | "out" | "here" } => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(to)) return { href: to, kind: "out" };
    if (to.startsWith("#")) return { href: to, kind: "here" };
    const [path = "", hash] = to.split("#");
    const repoPath = posix.normalize(posix.join(raw.dir, path));
    const page = all.find((r) => posix.join(r.dir, r.file) === repoPath);
    const tail = hash ? `#${hash}` : "";
    if (page) return { href: (page.meta.slug === "overview" ? "/docs" : `/docs/${page.meta.slug}`) + tail, kind: "doc" };
    if (repoPath === "docs/site/README.md") return { href: `/docs${tail}`, kind: "doc" };
    return { href: REPO + repoPath + tail, kind: "out" };
  };

  // the shape of the page, read once over the whole token list
  md.core.ruler.push("embr_shape", (state) => {
    const t = state.tokens;
    let lead = false;
    for (let i = 0; i < t.length; i++) {
      const tok = t[i]!;
      if (tok.type === "heading_open") {
        const words = text(t[i + 1]);
        if (tok.tag === "h1") tok.attrSet("class", "dx-title");
        else {
          const id = slug(words);
          tok.attrSet("id", id);
          if (tok.tag === "h2") sections.push({ id, text: words });
        }
      }
      // the first paragraph after the title is the lead: one sentence that answers it
      if (tok.type === "heading_close" && tok.tag === "h1" && !lead && t[i + 1]?.type === "paragraph_open") {
        t[i + 1]!.attrSet("class", "dx-lead");
        lead = true;
      }
      // a picture standing alone is a figure, not a paragraph: its <p> is taken off
      if (tok.type === "paragraph_open" && t[i + 1]?.children?.length === 1 && t[i + 1]!.children![0]!.type === "image") {
        tok.hidden = true;
        if (t[i + 2]) t[i + 2]!.hidden = true;
      }
      // "**You should see**" opens a result line
      if (tok.type === "paragraph_open" && tok.level === 0) {
        // (the parser can leave an empty piece of text before the bold: step over it)
        const kids = (t[i + 1]?.children ?? []).filter((k) => k.type !== "text" || k.content !== "");
        if (kids[0]?.type === "strong_open" && /^you should see/i.test(kids[1]?.content ?? "")) tok.attrSet("class", "dx-see");
      }
      // > [!NOTE] and its kin, as GitHub reads them
      if (tok.type === "blockquote_open" && t[i + 1]?.type === "paragraph_open") {
        const first = t[i + 2]?.children?.[0];
        const m = first?.type === "text" ? ALERT.exec(first.content) : null;
        if (m && first) {
          tok.attrSet("class", "dx-alert");
          tok.attrSet("data-kind", m[1]!.toLowerCase());
          tok.meta = { word: ALERT_WORD[m[1]!] };
          first.content = first.content.slice(m[0].length);
          const kids = t[i + 2]!.children!;
          if (!first.content) kids.splice(0, kids[1]?.type === "softbreak" ? 2 : 1);
        }
      }
      // a command followed by what it printed: the two stand as one piece
      if (tok.type === "fence" && tok.info.trim() === "text" && t[i - 1]?.type === "fence" && COMMAND.has(t[i - 1]!.info.trim())) {
        tok.meta = { ...tok.meta, out: true };
        t[i - 1]!.meta = { ...t[i - 1]!.meta, hasOut: true };
      }
    }
  });

  const rules = md.renderer.rules;
  rules.heading_open = (tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options);
  rules.heading_close = (tokens, idx, options, _env, self) => {
    const open = tokens[idx - 2];
    const id = open?.attrGet("id")?.toString();
    // a quiet mark at the end of a section's heading: the link to that section
    const mark = id ? `<a class="dx-anchor" href="#${esc(id)}" aria-label="Link to this section">#</a>` : "";
    return mark + self.renderToken(tokens, idx, options);
  };
  rules.blockquote_open = (tokens, idx, options, _env, self) => {
    const word = (tokens[idx]!.meta as { word?: string } | null)?.word;
    return self.renderToken(tokens, idx, options) + (word ? `<p class="dx-alert-word">${word}</p>` : "");
  };
  rules.table_open = () => '<div class="dx-table"><table>';
  rules.table_close = () => "</table></div>";
  rules.link_open = (tokens, idx, options, _env, self) => {
    const tok = tokens[idx]!;
    const to = href(String(tok.attrGet("href") ?? ""));
    tok.attrSet("href", to.href);
    if (to.kind === "doc") tok.attrSet("data-doc", "");
    if (to.kind === "out") {
      tok.attrSet("target", "_blank");
      tok.attrSet("rel", "noreferrer");
    }
    return self.renderToken(tokens, idx, options);
  };
  // a path in the running text may break after a slash: a long one in a table cell would otherwise
  // take the whole width (nothing is added to the text: a copied path is still the path)
  rules.code_inline = (tokens, idx) => `<code>${esc(tokens[idx]!.content).replace(/\/(?=[^/\s])/g, "/<wbr>")}</code>`;
  // pictures sit in docs/site/img and are served from /docs/img
  rules.image = (tokens, idx) => {
    const tok = tokens[idx]!;
    return figure(root, raw.dir, String(tok.attrGet("src") ?? ""), tok.content, String(tok.attrGet("title") ?? ""));
  };
  rules.fence = (tokens, idx) => {
    const tok = tokens[idx]!;
    const lang = tok.info.trim().split(/\s+/)[0] ?? "";
    const meta = (tok.meta ?? {}) as { out?: boolean; hasOut?: boolean };
    const code = tok.content.replace(/\n$/, "");
    const cls = meta.out ? "dx-code dx-out" : meta.hasOut ? "dx-code dx-cmd" : "dx-code";
    // what a command printed is not something to copy
    const copy = meta.out ? "" : '<button type="button" class="dx-copy" data-copy>Copy</button>';
    return `<figure class="${cls}" data-lang="${esc(lang)}"><pre><code>${paint(code, lang)}</code></pre>${copy}</figure>\n`;
  };

  return { html: md.render(raw.body), sections };
}

function build(root: string, dev: boolean): DocPage[] {
  let raws = read(root);
  if (!raws.length && dev) raws = standIns(root);
  return raws
    .map((r): DocPage => ({
      slug: r.meta.slug!,
      title: r.meta.title!,
      nav: r.meta.nav || r.meta.title!,
      description: r.meta.description ?? "",
      group: r.meta.group ?? GROUPS[0]!,
      order: Number(r.meta.order) || 0,
      type: r.meta.type ?? "explanation",
      source: (r.meta.source ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      checked: /^\d{4}-\d{2}-\d{2}$/.test(r.meta.checked ?? "") ? r.meta.checked! : null,
      md: r.body.trim() + "\n",
      ...render(root, r, raws),
    }))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/* ---- what an agent reads -------------------------------------------------- */

function llms(pages: DocPage[]): string {
  const lines = ["# embr", ""];
  const one = pages.find((p) => p.slug === "overview")?.description;
  if (one) lines.push(`> ${one}`, "");
  for (const g of [...GROUPS, ...new Set(pages.map((p) => p.group).filter((x) => !GROUPS.includes(x)))]) {
    const of = pages.filter((p) => p.group === g);
    if (!of.length) continue;
    lines.push(`## ${g}`, "");
    for (const p of of) lines.push(`- [${p.slug === "overview" ? p.nav : p.title}](${ORIGIN}/docs/${p.slug}.md)${p.description ? `: ${p.description}` : ""}`);
    lines.push("");
  }
  return lines.join("\n");
}

function files(pages: DocPage[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!pages.length) return out;
  out.set("llms.txt", llms(pages));
  out.set("llms-full.txt", pages.map((p) => p.md.trim()).join("\n\n---\n\n") + "\n");
  for (const p of pages) out.set(`docs/${p.slug}.md`, p.md);
  return out;
}

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".gif": "image/gif" };

export function embrDocs(): Plugin {
  let root = "";
  let dev = false;
  let pages: DocPage[] | null = null;
  const all = () => (pages ??= build(root, dev));
  const imgDir = () => resolve(root, "docs/site/img");

  return {
    name: "embr-docs",
    configResolved(config) {
      // apps/web sits two folders under the repo root
      root = resolve(config.root, "../..");
      dev = config.command === "serve";
    },
    resolveId(id) {
      return id === ID ? RESOLVED : null;
    },
    load(id) {
      if (id !== RESOLVED) return null;
      return `export const pages = ${JSON.stringify(all())};\nexport const groups = ${JSON.stringify(GROUPS)};\n`;
    },
    configureServer(server) {
      const watched = [resolve(root, "docs/site"), resolve(root, "docs/JUDGES.md"), resolve(root, "docs/ARCHITECTURE.md")];
      server.watcher.add(watched);
      const changed = (file: string) => {
        if (!watched.some((w) => file.startsWith(w))) return;
        pages = null;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", changed).on("change", changed).on("unlink", changed);
      server.middlewares.use((req, res, next) => {
        // only the docs' own files are answered here; everything else goes on untouched
        const raw = (req.url ?? "").split("?")[0] ?? "";
        if (!/^\/(?:llms(?:-full)?\.txt$|docs\/)/.test(raw)) return next();
        let url: string;
        try {
          url = decodeURIComponent(raw).replace(/^\//, "");
        } catch {
          return next();
        }
        const body = files(all()).get(url);
        if (body !== undefined) {
          res.setHeader("content-type", `${url.endsWith(".md") ? "text/markdown" : "text/plain"}; charset=utf-8`);
          return res.end(body);
        }
        const img = /^docs\/img\/([\w.-]+)$/.exec(url)?.[1];
        const path = img ? resolve(imgDir(), img) : null;
        if (path && existsSync(path)) {
          res.setHeader("content-type", MIME[extname(path).toLowerCase()] ?? "application/octet-stream");
          return res.end(readFileSync(path));
        }
        next();
      });
    },
    generateBundle() {
      for (const [fileName, source] of files(all())) this.emitFile({ type: "asset", fileName, source });
      if (!existsSync(imgDir())) return;
      for (const name of readdirSync(imgDir())) {
        if (MIME[extname(name).toLowerCase()]) this.emitFile({ type: "asset", fileName: `docs/img/${name}`, source: readFileSync(resolve(imgDir(), name)) });
      }
    },
  };
}
