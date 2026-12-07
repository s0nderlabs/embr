---
slug: labs-and-news
title: Labs and news
description: Labs shows which AI labs run on which chips, and News links to stories on what AI compute costs; both are context, not a price signal.
group: How it works
order: 9
type: explanation
source: apps/web/src/home/Places.tsx, apps/web/src/lib/learn.ts, packages/learn/src/loaders.ts, packages/learn/src/validate.ts, data/learn/, ops/learn/README.md
checked: 2026-12-08
---

# Labs and news

Labs shows which AI labs run on which chips, News links to stories on what compute costs, and neither is a price signal.

## What Labs shows

In the dock, tap **Labs** on a phone. On a computer, the same mark shows the tip **Who runs on what**, which is also the page's title.

- Tiles at the top: labs that run on a chip embr lists (H100, H200, B200), with **Chips from** and **Runs in**.
- **On chips you cannot lock here yet**: labs whose known chips embr does not list, such as Gemini on Google TPUs.
- In the Dec 7 2026 data, **Confirmed** facts come from the lab, a partner or a technical report. **Reported** facts come from a news outlet.

Tap a lab to open its sheet: **Founded**, **Based in**, **Led by**, **People**, **Its newest models** and **What it runs on**. Each chip line opens the page where it was reported.

Read Dec 7 2026, Labs lists 12 labs and 31 chip facts (26 confirmed, 5 reported). Six of the labs have a fact on a chip you can lock (one of them, Kimi's H200, only reported).

## What News shows

In the dock, tap **News**. The page is titled **In the news**.

- A story counts if it is about renting AI compute: rental prices, big GPU leases, new supply, or rules on who can buy the chips. A model launch alone does not count.
- Each story shows its source, its date, a title and a one-line summary in embr's own words.
- **Read at** and the publisher's name opens the full story there. embr never copies the article.
- A picture, when shown, is the publisher's own share image, loaded from their site.
- Above the stories, a line shows each chip's price over the past month. A **Stories** row under it puts a dot on each day a story ran. A dot marks a date, not a cause.

The live list held 20 stories on Dec 7 2026.

## How often they change

During the hackathon, s0nderlabs refreshes the news with a Claude Code session. Each refresh follows the checklist in [ops/learn/README.md](../../ops/learn/README.md):

1. Open every new story at its publisher and read it. Never add one from a headline alone.
2. Keep 12 to 20 stories, newest first.
3. Once a day, re-check each lab's facts and newest models against Wikipedia and OpenRouter.

Every file is checked before it goes live, with the same rules the API uses. A file that fails is never served; the repo's copy is served instead. An open page asks for new data every ten minutes. The top of each page says when it was last **Checked**.

## Context, not a price signal

A lab launching a model has not been shown to move a chip's rental price. On Dec 5 2026, s0nderlabs looked at GPU rental prices around 46 AI model launches (research notes, not in this repo). It found no move beyond chance 7, 30 or 60 days later.

So nothing on Labs or News feeds a price. If you lock "Lock my January H100 cost at $4.64 for 100 hours." (illustrative), a model launch does not change what lands in your account. Each day's pay follows only the [daily GPU price](07-the-daily-price.md), made from posted cloud list prices.

The check before a refresh also refuses a story worded as a launch moving a price.

## Read the same data

The app reads both places from the public API. This route says when each part was last checked:

```bash
curl -s https://api.embr.s0nderlabs.com/v1/learn/updated
```

```text
{"news":"2026-12-07T14:40:43Z","whoRunsOnWhat":"2026-12-07","labs":"2026-12-07"}
```

Devnet, read Dec 7 2026. The stories and lab facts are at `/v1/news`, `/v1/learn/who-runs-on-what` and `/v1/learn/labs` ([API](16-api.md)).

## Learn more

- [The daily GPU price](07-the-daily-price.md)
- [Risks and limits](10-risks-and-limits.md)
- [API](16-api.md)
