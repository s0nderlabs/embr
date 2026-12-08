# embr icons

Origin: drawn by hand for embr's top bar (Dec 6 2026), following the draw-icons method (ronykax/skills, read, not installed). The rules were taken from the small glyphs the app already had (the calendar and clock in the sentence, the sun and moon in the theme button) and from the Allo labels they sit beside.

## Rules

- Canvas: `viewBox="0 0 18 18"`. One unit is one display pixel: the icons are shown at 18 px beside 14 px / weight 600 labels.
- Live area: 2.5 to 15.5 on both axes (13 units, 72 percent). Nothing crosses it.
- Construction: stroked paths only, one `<path>` per icon. `fill: none`, `stroke: currentColor`.
- Weight: 1.6, the same everywhere (about the stem of the label beside it).
- Ends and corners: round caps, round joins. Container corners have radius 1.9; small inner shapes are square with the round join doing the softening.
- Tones: one, `currentColor`. No second tone, no fill, no gradient.
- Gaps: at least 1.5 units between two lines.
- Detail: at most three inner marks per icon.
- View: straight on.

## Sizes

- Top bar and phone dock: 18 px. There is no second drawing size yet.
- The older in-sentence glyphs use a 20 canvas at 1.7 and scale with the type (0.62 em); the theme button uses a 24 canvas at 1.9 shown at 20 px. They were not redrawn.

## Decisions

- Chart is a stepped line, not a smooth one: embr's price is posted once a day, so its chart moves in steps. Do not smooth it.
- Labs is a flask (the common sign for "labs"), not a chip: a chip would say "pick a chip", which is the sentence's job.
- News is a newspaper with the next sheet tucked behind its left edge and two lines. A first draft had a small picture square inside a plain page: at 18 px its hole was 1.3 px and filled in.
- Yours is a wallet, not a person: the place shows what you hold, not a profile.
- Lab and chip maker marks (Claude, NVIDIA and so on) are the official logos in `src/brand/logos/` and are never redrawn.

- Mail (Dec 7 2026, the fifth) is an envelope: its body with the flap as one stroke, the flap's point softened like every other corner. It is for logging in by email in the connect sheet, where it sits at 18 px in a 40 px tile beside the wallets' own marks.
- Fast (Dec 7 2026, the sixth) is fast forward, two open arrowheads: it marks the demo, whose only difference is a faster clock. Shown at 14 px in the pill row, where the line is 1.8 to keep its weight beside 14 px text.
- Agent (Dec 7 2026, the seventh) is a head with two eyes and an antenna: a connected AI agent whose maker the engine cannot know (the connector link works in any client), so a company mark would be a guess. Three inner marks, the limit. Shown at 22 px on the disc a lab mark sits on, in Yours.
- Docs (Dec 8 2026, the eighth) is an open book: two pages meeting at the spine, with no lines on them, because the newspaper in the same dock already has the lines and a second lined page read as the same thing. It spans 3.6 to 14.5, so its middle sits on the canvas's middle like the newspaper's. In the dock it carries the small arrow of a link that leaves (the docs are their own page).
- Wallet apps (Phantom, Solflare) show their own official app marks from `src/brand/logos/`, never a drawn wallet.

## Neighbors

Render a new icon beside `chart` and `yours` in `src/shell/NavIcon.tsx`.
