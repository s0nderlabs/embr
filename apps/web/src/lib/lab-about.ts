/*
  Who each lab is and what its model is: the few facts someone needs who knows the name and
  nothing else (his ask, Dec 6: "explaining what's this company is, what's the model").

  Every fact here was READ, not remembered, on Dec 7 2026: the company facts and the model
  release dates from each company's Wikipedia page (infobox), the newest model names checked
  against OpenRouter's page for that lab. The two sentences of description are our own words
  built from those facts. Nothing here says a lab doing well moves a chip's price.

  This belongs in the labs data file (data/learn/who-runs-on-what.json) with the rest; it lives
  here only so the lab can show it. Keyed by the `lab` field of that file.
*/
export interface LabAbout {
  /** two plain sentences: the model first, then the company */
  about: string;
  founded: string;
  based: string;
  ledBy: string;
  people: string;
  site: string;
  /** newest first: the name, and when it came out */
  models: { name: string; out: string }[];
  sources: { name: string; url: string }[];
}

export const READ_ON = "Dec 7, 2026";

export const LAB_ABOUT: Record<string, LabAbout> = {
  Anthropic: {
    about: "Claude is a family of AI models and the assistant built on them, used for writing, analysis and coding. Anthropic, the company that makes it, also makes Claude Code.",
    founded: "2021",
    based: "San Francisco",
    ledBy: "Dario Amodei",
    people: "About 5,300",
    site: "claude.ai",
    models: [
      { name: "Claude Fable 5.2", out: "Nov 2026" },
      { name: "Claude Haiku 5.5", out: "Oct 2026" },
      { name: "Claude Sonnet 5.5", out: "Sep 2026" },
      { name: "Claude Opus 5.5", out: "Sep 2026" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Anthropic" },
      { name: "OpenRouter", url: "https://openrouter.ai/anthropic" },
    ],
  },
  OpenAI: {
    about: "ChatGPT is the AI assistant built on OpenAI's GPT models. OpenAI also makes Codex, its tool for writing code.",
    founded: "2015",
    based: "San Francisco",
    ledBy: "Sam Altman",
    people: "About 4,500",
    site: "openai.com",
    models: [
      { name: "GPT-6.2 Astra Pro", out: "Nov 2026" },
      { name: "GPT-6.2 Astra", out: "Nov 2026" },
      { name: "GPT-6.2 Sol", out: "Nov 2026" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/OpenAI" },
      { name: "OpenRouter", url: "https://openrouter.ai/openai" },
    ],
  },
  xAI: {
    about: "Grok is the AI assistant built into X. It is made by xAI, which Elon Musk started in 2023 and which is now part of SpaceX.",
    founded: "2023",
    based: "Austin, Texas",
    ledBy: "Michael Nicolls",
    people: "More than 1,200",
    site: "x.ai",
    models: [
      { name: "Grok 4.7", out: "Sep 2026" },
      { name: "Grok 4.6", out: "Aug 2026" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/XAI_(company)" },
      { name: "OpenRouter", url: "https://openrouter.ai/x-ai" },
    ],
  },
  "Google DeepMind": {
    about: "Gemini is Google's family of AI models, and the assistant of the same name inside Google's products. It is made by Google DeepMind, the AI lab owned by Alphabet.",
    founded: "2010",
    based: "London",
    ledBy: "Demis Hassabis",
    people: "About 6,000",
    site: "deepmind.google",
    models: [
      { name: "Gemini 4 Neon", out: "Nov 2026" },
      { name: "Gemini 4 Hydrogen", out: "Nov 2026" },
      { name: "Gemini 4 Carbon", out: "Nov 2026" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Google_DeepMind" },
      { name: "OpenRouter", url: "https://openrouter.ai/google" },
    ],
  },
  Meta: {
    about: "Llama is Meta's family of open AI models: they can be downloaded and run by anyone. Meta is the company behind Facebook, Instagram and WhatsApp.",
    founded: "2004",
    based: "Menlo Park, California",
    ledBy: "Mark Zuckerberg",
    people: "About 66,800",
    site: "llama.com",
    models: [
      { name: "Llama 4 Maverick", out: "Apr 2025" },
      { name: "Llama 4 Scout", out: "Apr 2025" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Llama_(language_model)" },
      { name: "OpenRouter", url: "https://openrouter.ai/meta-llama" },
    ],
  },
  "Mistral AI": {
    about: "Mistral is a family of AI models from France, some of them open to download. Mistral AI, the company that makes it, was started in Paris in 2023.",
    founded: "2023",
    based: "Paris",
    ledBy: "Arthur Mensch",
    people: "More than 1,000",
    site: "mistral.ai",
    models: [
      { name: "Mistral Large 4", out: "Oct 2026" },
      { name: "Mistral Medium 3.5", out: "" },
      { name: "Mistral Small 4", out: "" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Mistral_AI" },
      { name: "OpenRouter", url: "https://openrouter.ai/mistralai" },
    ],
  },
  DeepSeek: {
    about: "DeepSeek is a family of AI models from China, many of them released openly. The company of the same name is owned by the investment firm High-Flyer.",
    founded: "2023",
    based: "Hangzhou, China",
    ledBy: "Liang Wenfeng",
    people: "About 400",
    site: "deepseek.com",
    models: [
      { name: "DeepSeek V4.1 Flash", out: "Sep 2026" },
      { name: "DeepSeek V4 Pro", out: "Apr 2026" },
    ],
    sources: [
      { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/DeepSeek" },
      { name: "OpenRouter", url: "https://openrouter.ai/deepseek" },
    ],
  },
};
