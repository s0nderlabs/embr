import "./brand.css";

// Logo files come from an open icon set (MIT); the SpaceX mark from another (CC0). The marks belong
// to their owners and are used only to say whose chips and models these are, or who a story is about.
const RAW = import.meta.glob("./logos/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export type LogoName = "claude" | "openai" | "grok" | "gemini" | "meta" | "mistral" | "deepseek" | "nvidia" | "aws" | "google" | "nebius" | "microsoft" | "spacex";

const FILE: Record<LogoName, string> = {
  claude: "claude-color",
  openai: "openai",
  grok: "grok",
  gemini: "gemini-color",
  meta: "meta-color",
  mistral: "mistral-color",
  deepseek: "deepseek-color",
  nvidia: "nvidia-color",
  aws: "aws-color",
  google: "google-color",
  nebius: "nebius",
  microsoft: "microsoft-color",
  spacex: "spacex",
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
};

/** The logo for a lab, by the company name the data uses. */
export function labLogo(lab: string): LogoName | null {
  return LAB_LOGO[lab] ?? null;
}

/** The logo for whoever makes a chip, read from the start of its name. */
export function makerLogo(chip: string): LogoName | null {
  if (/^nvidia/i.test(chip)) return "nvidia";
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
