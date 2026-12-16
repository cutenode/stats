import { evlog, type EvlogVariables } from "evlog/hono";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { cached, cacheKey, type Cached } from "./cache.ts";
import { loadCatalog, type Project } from "./catalog.ts";
import { allowedOrigin } from "./cors.ts";
import { envelope, unsupportedEnvelope } from "./envelope.ts";
import type { Forges } from "./forges.ts";
import type { Metric } from "./metric.ts";
import { schemaPath, summary, unsupportedNeed } from "./metrics/registry.ts";
import { loadIndexHealth, type HealthSummary } from "./metrics/forge/index-health.ts";

export interface AppOptions {
	forges: (env: Env) => Forges;
	cache: () => Promise<Cache>;
	metrics: Metric[];
}

type AppEnv = { Bindings: Env } & EvlogVariables;

/** A forge read gets this long before its metric reports an error. */
const fetchTimeoutMs = 20_000;

export function createApp({ forges, cache, metrics }: AppOptions): Hono<AppEnv> {
	const app = new Hono<AppEnv>();

	async function readThrough<T>(
		c: Context<AppEnv>,
		key: string,
		ttl: Metric["ttl"],
		load: () => Promise<T>,
	) {
		return cached({
			cache: await cache(),
			key,
			ttl,
			load,
			log: c.get("log"),
			waitUntil: c.executionCtx.waitUntil.bind(c.executionCtx),
		});
	}

	function catalog(c: Context<AppEnv>): Promise<Cached<Project[]>> {
		const load = async () => loadCatalog(await forges(c.env).reader("github"));
		return readThrough(c, cacheKey("catalog", 1, "all"), { fresh: "15m", stale: "1d" }, load);
	}

	async function project(c: Context<AppEnv>, slug: string): Promise<Project | Response> {
		const { data, error } = await catalog(c);
		if (data === null) return c.json({ error: { message: `catalog unavailable: ${error}` } }, 503);
		return (
			data.find((p) => p.slug === slug) ?? c.json({ error: { message: `no project ${slug}` } }, 404)
		);
	}

	app.use(evlog());
	app.use(
		cors({
			origin: (origin) => (allowedOrigin(origin) ? origin : null),
			allowMethods: ["GET", "OPTIONS"],
			maxAge: 86400,
		}),
	);

	app.get("/", (c) =>
		c.json({ service: "cutenode-stats", docs: "https://github.com/cutenode/stats#readme" }),
	);

	function indexHealth(
		c: Context<AppEnv>,
		projects: Project[],
	): Promise<Cached<Record<string, HealthSummary>>> {
		const load = () => loadIndexHealth(forges(c.env), projects);
		return readThrough(c, cacheKey("index-health", 1, "all"), { fresh: "15m", stale: "1d" }, load);
	}

	app.get("/v1/projects", async (c) => {
		const result = await catalog(c);
		const meta = {
			schema: "cutenode-stats/projects@1",
			status: result.status,
			fetched_at: result.fetchedAt.toISOString(),
			error: result.error === null ? null : { message: result.error },
		};
		if (result.data === null) return c.json({ ...meta, projects: [] }, 503);
		// Health is supplementary, so a failed read leaves the projects listed with `health: null`.
		const health = (await indexHealth(c, result.data)).data ?? {};
		const projects = result.data.map((entry) => ({
			...entry,
			health: health[entry.slug] ?? null,
		}));
		return c.json({ ...meta, projects });
	});

	app.get("/v1/projects/:slug", async (c) => {
		const found = await project(c, c.req.param("slug"));
		if (found instanceof Response) return found;
		const applicable = metrics.filter((metric) => metric.applies(found));
		return c.json({
			schema: "cutenode-stats/project@1",
			...found,
			metrics: applicable.map((metric) => summary(found, metric)),
		});
	});

	app.get("/v1/projects/:slug/:metric", async (c) => {
		const found = await project(c, c.req.param("slug"));
		if (found instanceof Response) return found;
		const metric = metrics.find((m) => m.id === c.req.param("metric") && m.applies(found));
		if (!metric)
			return c.json(
				{ error: { message: `no metric ${c.req.param("metric")} for ${found.slug}` } },
				404,
			);

		const meta = {
			project: found.slug,
			metric: metric.id,
			version: metric.version,
			sources: metric.sources(found),
		};
		const unsupported = unsupportedNeed(metric, found, forges(c.env));
		if (unsupported) return c.json(unsupportedEnvelope(meta, unsupported));

		const load = async () => {
			const forge = await forges(c.env).reader(found.forge);
			return metric.data.parse(
				await metric.fetch({
					project: found,
					forge,
					cache: await cache(),
					waitUntil: c.executionCtx.waitUntil.bind(c.executionCtx),
					log: c.get("log"),
					signal: AbortSignal.timeout(fetchTimeoutMs),
					now: new Date(),
					fetch,
				}),
			);
		};
		const result = await readThrough(
			c,
			cacheKey(metric.id, metric.version, found.slug),
			metric.ttl,
			load,
		);
		return c.json(envelope(meta, result));
	});

	app.get("/v1/schemas", (c) =>
		c.json(Object.fromEntries(metrics.map((m) => [`${m.id}@${m.version}`, schemaPath(m)]))),
	);

	app.get("/v1/schemas/:file", (c) => {
		const metric = metrics.find((m) => c.req.param("file") === `${m.id}@${m.version}.json`);
		if (!metric) return c.json({ error: { message: "no such schema" } }, 404);
		return c.json(z.toJSONSchema(metric.data));
	});

	app.notFound((c) => c.json({ error: { message: "not found" } }, 404));

	return app;
}
