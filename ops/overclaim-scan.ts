// Overclaim scan: finds wording that promises more than embr is, before a judge reads it.
//
//   bun ops/overclaim-scan.ts [--all-fail] [--quiet]
//
// Scans README.md, docs/**, data/learn/**, apps/web/src/** and (read-only) the UI worktree at
// .claude/worktrees/ui/apps/web/src. Prints file:line, the phrase and why it is risky.
// Exit 1 when README.md or docs/** has a hit (our judge-facing docs); hits elsewhere are listed
// for the integrator and only fail the run with --all-fail.
//
// A line can be cleared on purpose with the marker `overclaim-ok` (in a comment) on the same line.
// Honest negations ("not trustless", "never USDC", "not a live DON") are not hits.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const ALL_FAIL = process.argv.includes("--all-fail");
const QUIET = process.argv.includes("--quiet");

// unless: clears a match when the pattern is found anywhere on the line.
// unlessAfter: clears a match only when the pattern matches the text right after it (anchored with ^),
// so the exemption covers the thing the match immediately qualifies and nothing else on the line.
type Rule = { id: string; re: RegExp; why: string; unless?: RegExp[]; unlessAfter?: RegExp[]; negatable?: boolean };

const LABS = "(?:Anthropic|OpenAI|Google|DeepMind|Meta|xAI|Mistral|DeepSeek|Microsoft|Amazon|Nvidia|NVIDIA)";
const MOVE = "(?:moves?|drives?|pushes?|lifts?|raises?|spikes?|sends?|pumps?|boosts?|tanks?|crash(?:es)?)";

export const RULES: Rule[] = [
  {
    id: "first",
    re: /\b(?:world'?s|industry'?s|solana'?s)\s+first\b|\bfirst[- ]ever\b|\bthe\s+first\s+(?:\w+[- ]){0,3}(?:on\s+solana|of\s+its\s+kind|perps?|perpetuals?|prediction\s+markets?|compute\s+(?:markets?|forwards?|futures?|perps?)|gpu\s+(?:index|indexes|perps?|markets?|futures?|forwards?)|forwards?|futures?|exchange|protocol|platform|market\s+for)\b|\bfirst\s+to\s+(?:launch|offer|bring|build|list|trade)\b/i,
    why: "claims a first; taken: Inferra (GPU index and perp on Solana), Polymarket and Kalshi (compute prediction markets), Akash (compute forwards)",
  },
  {
    id: "only",
    re: /\b(?:the|our|embr'?s?|is\s+the)\s+only\s+(?:\w+[- ]){0,2}(?:platform|protocol|market|exchange|place|way|app|product|venue|oracle|index|one)\b|\bonly\s+(?:\w+\s+){0,3}(?:on\s+solana|in\s+crypto|in\s+the\s+world|of\s+its\s+kind)\b/i,
    why: "an 'only' claim is hard to defend; say what embr does instead",
  },
  { id: "trustless", re: /\btrust[- ]?less(?:ly)?\b/i, why: "the index is trust-minimized (public evidence + on-chain hash), posted by our CRE workflow or our standby keeper; it is not trustless", negatable: true, unless: [/trust[- ]minimi[sz]ed/i] },
  { id: "decentralized-oracle", re: /\bdecentrali[sz]ed\s+oracles?\b/i, why: "the fix is written by our CRE workflow run (simulate --broadcast) or our standby keeper, not a decentralized oracle network", negatable: true },
  { id: "chainlink-don", re: /\b(?:Chainlink\s+DON|DON[- ](?:signed|consensus|verified|secured)|decentrali[sz]ed\s+oracle\s+network)\b/i, why: "CRE runs via the CRE CLI simulate --broadcast with Chainlink's mock forwarder on devnet, not a live DON", negatable: true },
  { id: "live-chainlink", re: /\blive\s+Chainlink\b|\bChainlink\s+(?:mainnet|production\s+DON)\b/i, why: "no live Chainlink DON is used; the CRE workflow runs through the CRE CLI with the mock forwarder", negatable: true },
  { id: "guarantee", re: /\bguarantee(?:d|s)?\b/i, why: "avoid guarantees; say 'fully backed' or 'certain to get' with the exact rule", negatable: true },
  { id: "risk-free", re: /\b(?:risk[- ]free|no\s+risk|zero\s+risk|riskless)\b/i, why: "nothing is risk-free; positions can lose versus the price", negatable: false },
  { id: "usdc", re: /\bUSDC\b/, why: "devnet uses tUSD, the embr test dollar; never call it USDC", negatable: true },
  {
    id: "mainnet",
    re: /\bmain[- ]?net\b/i,
    why: "embr is devnet only",
    negatable: true,
    // Allowed: someone else's mainnet id given right after the word, as in "mainnet `124615...`",
    // "mainnet, state `jhCj...`" or "mainnet | `GFrS...`". Not allowed: "live on mainnet at <address>"
    // (a word in between) or any embr address.
    unlessAfter: [
      /^\W{0,3}`?\d{10,}/,
      /^[\s,:|(]{0,6}(?:(?:program|state|id|address|forwarder|authority)\s+)?`(?!embr)[1-9A-HJ-NP-Za-km-z]{32,44}`/i,
    ],
  },
  { id: "real-money", re: /\breal\s+(?:money|dollars|funds|USD)\b/i, why: "devnet only, test dollars (tUSD)", negatable: true },
  { id: "profit", re: /\bprofit(?:s|able|ability)?\b/i, why: "no profit promises; describe what each side pays", negatable: true },
  { id: "yield", re: /\byield[- ](?:farming|farm|product|bearing|vault|strategy)\b|\b(?:earn|earns|earning|generate|generates|real|passive|high|guaranteed|fixed|stable|steady)\s+(?:a\s+)?yields?\b|\byields?\s+(?:of|up\s+to)?\s*\d|\bAPY\b|\bAPR\b(?!\s+\d)/i, why: "no yield promises; Short pays cap minus the average, it is not a yield product", negatable: true },
  { id: "audited", re: /\baudited\b/i, why: "embr has not been audited", negatable: true },
  {
    id: "lab-moves-price",
    re: new RegExp(
      [
        `\\bbecause\\s+${LABS}`,
        `\\bwhen\\s+${LABS}\\b`,
        `\\blaunch(?:es)?\\s+${MOVE}`,
        `\\b${LABS}\\s+(?:\\w+\\s+){0,3}(?:launch|release|win|deal)\\w*\\s+(?:\\w+\\s+){0,3}${MOVE}\\s+(?:\\w+\\s+){0,2}(?:price|prices|chip|chips|index)`,
        `\\b(?:price|prices)\\s+(?:\\w+\\s+){0,2}(?:rise|rises|jump|jumps|spike|spikes|fall|falls)\\s+(?:\\w+\\s+){0,2}(?:after|when|because)\\s+${LABS}`,
      ].join("|"),
      "i",
    ),
    why: "never imply a lab's launch or win moves a chip's price (the Dec 5 event study found no link)",
    negatable: true,
  },
  { id: "emdash", re: /\u2014/, why: "no emdash (U+2014); use a comma, colon or parentheses" },
];

const NEG = /\b(?:not|never|no|nor|nothing|none|isn'?t|aren'?t|without|neither|non)\b[\s\S]{0,40}$/i;
// A negation only counts inside the same clause as the match: the text before the match is cut at
// the last , ; : ! ? sentence period, emdash or "but". So "No liquidations, guaranteed profit" is a hit.
const CLAUSE_END = /[,;:!?\u2014]|\.(?!\d)|\bbut\b/gi;

/** The part of `before` after its last clause boundary. */
export function clauseTail(before: string): string {
  let cut = 0;
  for (const m of before.matchAll(CLAUSE_END)) cut = (m.index ?? 0) + m[0].length;
  return before.slice(cut);
}

export type Hit = { file: string; line: number; rule: string; text: string; why: string; ours: boolean };

export function scanText(file: string, text: string, ours: boolean): Hit[] {
  const hits: Hit[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/overclaim-ok/.test(ln)) return;
    for (const r of RULES) {
      const g = new RegExp(r.re.source, r.re.flags.includes("g") ? r.re.flags : r.re.flags + "g");
      for (const m of ln.matchAll(g)) {
        const at = m.index ?? 0;
        if (r.unless?.some((u) => u.test(ln))) continue;
        if (r.unlessAfter?.some((u) => u.test(ln.slice(at + m[0].length)))) continue;
        if (r.negatable && NEG.test(clauseTail(ln.slice(0, at)))) continue;
        hits.push({ file, line: i + 1, rule: r.id, text: m[0], why: r.why, ours });
        break;
      }
    }
  });
  return hits;
}

const EXT = /\.(md|mdx|ts|tsx|js|jsx|json|html|txt|css|svg|yaml|yml)$/i;
const SKIP_DIR = new Set(["node_modules", "dist", "build", ".git", ".turbo", ".vite", "target"]);

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  const st = statSync(dir);
  if (st.isFile()) {
    if (EXT.test(dir)) out.push(dir);
    return out;
  }
  for (const e of readdirSync(dir)) {
    if (SKIP_DIR.has(e)) continue;
    walk(join(dir, e), out);
  }
  return out;
}

if (import.meta.main) {
  const targets: { path: string; ours: boolean }[] = [
    { path: join(ROOT, "README.md"), ours: true },
    { path: join(ROOT, "docs"), ours: true },
    { path: join(ROOT, "data/learn"), ours: false },
    { path: join(ROOT, "apps/web/src"), ours: false },
    { path: join(ROOT, ".claude/worktrees/ui/apps/web/src"), ours: false },
  ];
  const hits: Hit[] = [];
  let files = 0;
  for (const t of targets) {
    for (const f of walk(t.path)) {
      files++;
      hits.push(...scanText(relative(ROOT, f), readFileSync(f, "utf8"), t.ours));
    }
  }
  const ours = hits.filter((h) => h.ours);
  const other = hits.filter((h) => !h.ours);
  const show = (h: Hit) => console.log(`${h.file}:${h.line}  [${h.rule}] "${h.text.slice(0, 60)}"  ${h.why}`);
  if (!QUIET || ours.length) {
    console.log(`== judge-facing docs (README.md, docs/**): ${ours.length} hit(s)`);
    ours.forEach(show);
  }
  if (!QUIET || (ALL_FAIL && other.length)) {
    console.log(`== other files (learn data, web app): ${other.length} hit(s), for the integrator`);
    other.forEach(show);
  }
  console.log(`overclaim-scan: ${files} files, ${ours.length} hit(s) in our docs, ${other.length} elsewhere`);
  process.exit(ours.length || (ALL_FAIL && other.length) ? 1 : 0);
}
