# embr-files (Cloudflare Worker)

Serves `https://files.embr.s0nderlabs.com` from the KV namespace `embr-files`
(id `0eb082dac66f4eff8f7924fd61a3d27f`, binding `FILES`).

| Route | |
|---|---|
| `GET /evidence/<YYYY-MM-DD>/<GPU>.json` | daily evidence file, exact bytes, `application/json`, `cache-control: public, max-age=31536000, immutable`, `x-embr-sha256` + `etag` = sha256 of the bytes |
| `GET /evidence/demo/<series>/<day>.json` | demo-clock evidence (same rules) |
| `GET /method.json` | the method object; its sha256 is the method_hash `3d79b19f...` (5 min cache) |
| `GET /tokens/<file>` | token metadata JSON / images (`json png svg webp jpg`, 5 min cache) |
| `PUT` any of the above | `Authorization: Bearer <PUT_TOKEN>`. Evidence is write-once: same bytes again = 200 `unchanged`, different bytes = 409. Evidence must be `embr-evidence/1` JSON naming the same day and GPU as its path. Max 4 MB. |

CORS `*` on reads. The handler (`src/handler.ts`) is a pure function of (request, env) and is
tested in bun against an in-memory KV (`bun test`), and by `apps/reader` over real HTTP.

## Deploy

```bash
bunx wrangler deploy
security find-generic-password -s embr.files-put-token -a put-token -w | bunx wrangler secret put PUT_TOKEN
```

The PUT token lives only in the Worker secret and the Mac Keychain (`embr.files-put-token`,
account `put-token`); never print it. Custom domain (done once, Dec 5 2026) through the Workers
domains API with the wrangler OAuth token:
`PUT /accounts/81063c5a2fe850ff469344c1c4bb294b/workers/domains {hostname: "files.embr.s0nderlabs.com", service: "embr-files", zone_id, environment: "production"}`.
