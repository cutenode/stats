# stats

Live stats for every cutenode project, served at [stats.cutenode.io](https://stats.cutenode.io) and shown on [cutenode.io](https://cutenode.io).

It's a Cloudflare Worker with no storage of its own. Every number is read on demand from GitHub, Tangled, npm and crates.io, then held in the Cache API for a while per metric. Forges are read through [forges](https://forges.link).

## API

Every metric answers in the same envelope:

```json
{
  "schema": "cutenode-stats/metric@1",
  "project": "nodevu",
  "metric": "backlog",
  "version": 1,
  "status": "ok",
  "fetched_at": "2026-12-15T21:10:00.000Z",
  "fresh_until": "2026-12-15T22:10:00.000Z",
  "stale_until": "2026-12-22T21:10:00.000Z",
  "sources": [{ "label": "GitHub issues and PRs", "url": "https://github.com/cutenode/nodevu/issues" }],
  "notes": [],
  "unsupported": null,
  "error": null,
  "data": {}
}
```

`status` is `ok`, `stale` (past `fresh_until`, or the last refresh failed and `error` says why), `unsupported` (the forge can't answer this metric) or `error` (no data at all).

Routes so far:

- `GET /` names the service.

Browsers can call it from cutenode.io and from `http://localhost` on any port.

## Caching

Each metric has a fresh window and a stale window. Inside the fresh window the cached answer is served as is. Inside the stale window it's still served, and one refresh starts in the background. Past that, the request waits for a new fetch. A failed fetch with nothing to fall back on is remembered for a minute so it isn't retried on every request.

The Cache API is per data center and only works on a custom domain, so `workers.dev` and preview URLs are off.

## Node.js compatibility

forges runs in workerd with Node.js compatibility turned off (`no_nodejs_compat` and `no_nodejs_compat_v2`): `test/smoke.spec.ts` signs a GitHub App token with Web Crypto and reads a GitHub and a Tangled repo that way. The Worker itself keeps the default for its compatibility date, which has Node.js compatibility on since 2026-08-04, because evlog's Hono middleware uses `AsyncLocalStorage`.

## Develop

You need [fnm](https://github.com/Schniz/fnm) and pnpm.

```sh
fnm use
pnpm install
cp .dev.vars.example .dev.vars   # then paste the GitHub App's private key
```

| Script | What it does |
| --- | --- |
| `pnpm dev` | Runs the Worker locally with `wrangler dev` |
| `pnpm check` | Format check, lint, types, tests with coverage, and a dry-run bundle |
| `pnpm deploy` | Deploys to Cloudflare |

`pnpm types` regenerates `src/worker-configuration.d.ts` after a change to `wrangler.jsonc`. `pnpm install` runs it too.

## Deploy

The Worker runs on account `cb087509be8524d0ca494e7d10baad9b`, which holds the cutenode.io zone, so the deploy also sets up the `stats.cutenode.io` custom domain.

It reads GitHub as the cutenode-stats GitHub App (ID 6239425, read-only). The first deploy has to carry the App's private key:

```sh
pnpm exec wrangler deploy --secrets-file <(jq -Rs '{GITHUB_APP_PRIVATE_KEY: .}' path/to/private-key.pem)
```

After that, `pnpm deploy` is enough, and `pnpm exec wrangler secret put GITHUB_APP_PRIVATE_KEY < path/to/private-key.pem` rotates the key.

## License

MIT
