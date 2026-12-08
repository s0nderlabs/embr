import "./brand.css";

// Logo files come from an open icon set (MIT); the SpaceX mark from another (CC0); the Phantom and
// Solflare app marks from web3icons (MIT, github.com/0xa3k5/web3icons, v4.0.62, the "background"
// drawings). The marks belong to their owners and are used only to say whose chips and models these
// are, who a story is about, or which wallet a button opens.
const RAW = import.meta.glob("./logos/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export type LogoName = "claude" | "openai" | "grok" | "gemini" | "meta" | "mistral" | "deepseek" | "zhipu" | "qwen" | "moonshot" | "minimax" | "nova" | "huawei" | "alibaba" | "alibabacloud" | "nvidia" | "aws" | "google" | "nebius" | "microsoft" | "spacex" | "phantom" | "solflare";

const FILE: Record<LogoName, string> = {
  claude: "claude-color",
  openai: "openai",
  grok: "grok",
  gemini: "gemini-color",
  meta: "meta-color",
  mistral: "mistral-color",
  deepseek: "deepseek-color",
  // GLM's maker trades as Z.ai now and its mark is the Z (his note, Dec 8); the old Zhipu mark is gone
  zhipu: "zai",
  qwen: "qwen-color",
  moonshot: "moonshot",
  minimax: "minimax-color",
  nova: "nova-color",
  huawei: "huawei-color",
  alibaba: "alibaba-color",
  alibabacloud: "alibabacloud-color",
  nvidia: "nvidia-color",
  aws: "aws-color",
  google: "google-color",
  nebius: "nebius",
  microsoft: "microsoft-color",
  spacex: "spacex",
  phantom: "phantom",
  solflare: "solflare",
};

/** Who a headline is about, when it names a company whose mark is here: the first one it names. */
const NAMED: [RegExp, LogoName][] = [
  [/\bnvidia\b/i, "nvidia"],
  [/\baws\b|\bamazon\b/i, "aws"],
  [/\bmeta\b/i, "meta"],
  [/\banthropic\b/i, "claude"],
  [/\bopenai\b/i, "openai"],
  [/\bxai\b|\bcolossus\b/i, "grok"],
  [/\bspacex\b/i, "spacex"],
  [/\bnebius\b/i, "nebius"],
  [/\bmicrosoft\b|\bazure\b/i, "microsoft"],
  [/\bgoogle\b/i, "google"],
];
export function namedLogo(headline: string): LogoName | null {
  let best: { at: number; name: LogoName } | null = null;
  for (const [re, name] of NAMED) {
    const at = headline.search(re);
    if (at >= 0 && (!best || at < best.at)) best = { at, name };
  }
  return best?.name ?? null;
}

const LAB_LOGO: Record<string, LogoName> = {
  Anthropic: "claude",
  OpenAI: "openai",
  xAI: "grok",
  "Google DeepMind": "gemini",
  Google: "gemini",
  Meta: "meta",
  "Mistral AI": "mistral",
  Mistral: "mistral",
  DeepSeek: "deepseek",
  // the labs being added Dec 7 (names as the main session sends them; a few likely spellings each)
  "Zhipu AI": "zhipu",
  Zhipu: "zhipu",
  "Z.ai": "zhipu",
  "Alibaba Qwen": "qwen",
  Alibaba: "qwen",
  Qwen: "qwen",
  "Moonshot AI": "moonshot",
  Moonshot: "moonshot",
  MiniMax: "minimax",
  Amazon: "nova",
};

/** The logo for a lab, by the company name the data uses. */
export function labLogo(lab: string): LogoName | null {
  return LAB_LOGO[lab] ?? null;
}

/** The logo for whoever makes a chip, read from the start of its name. */
export function makerLogo(chip: string): LogoName | null {
  if (/^nvidia/i.test(chip)) return "nvidia";
  if (/^huawei/i.test(chip)) return "huawei";
  if (/^alibaba/i.test(chip)) return "alibaba";
  if (/^aws/i.test(chip)) return "aws";
  if (/^google/i.test(chip)) return "google";
  return null;
}

/**
 * A logo on a small light disc, like a coin. It sizes with the text around it (1em), so it can sit
 * inside a sentence, a row or a card without its own size rules.
 */
export function Coin({ name, label, className }: { name: LogoName; label?: string; className?: string }) {
  // The files carry their own <title>; the coin is labelled (or hidden) by the span instead.
  const svg = (RAW[`./logos/${FILE[name]}.svg`] ?? "").replace(/<title>.*?<\/title>/, "");
  return (
    <span
      className={`coin${className ? ` ${className}` : ""}`}
      data-logo={name}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
