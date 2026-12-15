import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { fixtureForges } from "../test/fixtures/forges.ts";
import { createApp } from "./app.ts";
import { defineMetric, type Metric } from "./metric.ts";
import health from "./metrics/generic/health.metric.ts";

const releases = defineMetric({
	id: "releases-test",
	version: 2,
	title: "releases",
	layer: "generic",
	view: "list",
	ttl: { fresh: "1h", stale: "7d" },
	needs: ["releases.list"],
	applies: () => true,
	sources: () => [],
	data: z.object({ count: z.number() }),
	fetch: async () => ({ count: 1 }),
});

const broken = defineMetric({
	...releases,
	id: "broken",
	needs: [],
	fetch: async () => ({ count: "three" }) as unknown as { count: number },
});

let cache: Cache;

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

async function get(
	path: string,
	overrides?: Parameters<typeof fixtureForges>[0],
	metrics: Metric[] = [health],
) {
	const { forges } = fixtureForges(overrides);
	const app = createApp({ forges: () => forges, cache: async () => cache, metrics });
	const ctx = createExecutionContext();
	const response = await app.request(`https://stats.cutenode.io${path}`, {}, env, ctx);
	await waitOnExecutionContext(ctx);
	return response;
}

describe("GET /v1/projects", () => {
	it("should list every project", async () => {
		// Act
		const response = await get("/v1/projects");

		// Assert
		expect(response.status).toBe(200);
		const body = await response.json<{
			schema: string;
			status: string;
			projects: { slug: string; health: unknown }[];
		}>();
		expect(body.schema).toBe("cutenode-stats/projects@1");
		expect(body.status).toBe("ok");
		expect(body.projects.map((p) => p.slug)).toEqual([
			"beep",
			"honk",
			"nodevu",
			"tsdocrs",
			"upvote.at-lexicons",
		]);
		// Health is supplementary: with no GraphQL fixture the summary read fails and each is null.
		expect(body.projects.every((p) => p.health === null)).toBe(true);
	});

	it("should attach each project's health summary when it can be read", async () => {
		// Act
		// The catalog's GitHub projects are beep, honk, nodevu and tsdocrs, aliased r0..r3 in one query.
		const repo = {
			stargazerCount: 15,
			forkCount: 2,
			pushedAt: null,
			issues: { totalCount: 1 },
			pullRequests: { totalCount: 0 },
		};
		const response = await get("/v1/projects", {
			"POST https://api.github.com/graphql": {
				status: 200,
				body: { data: { r0: repo, r1: repo, r2: repo, r3: repo } },
			},
		});

		// Assert
		const body = await response.json<{
			projects: { slug: string; health: { stars: number } | null }[];
		}>();
		const bySlug = new Map(body.projects.map((p) => [p.slug, p.health]));
		expect(bySlug.get("nodevu")).toMatchObject({ stars: 15, open_issues: 1 });
		expect(bySlug.get("upvote.at-lexicons")).toMatchObject({ stars: 2, forks: 0 });
	});

	it("should answer 503 when the catalog can't be read", async () => {
		// Act
		const response = await get("/v1/projects", {
			"GET https://api.github.com/repos/cutenode/cutenode.io/git/trees/HEAD%3Asrc%2Fcontent%2Fprojects":
				{
					status: 500,
					body: { message: "boom" },
				},
		});

		// Assert
		expect(response.status).toBe(503);
		expect(await response.json()).toMatchObject({
			status: "error",
			projects: [],
			error: { message: expect.any(String) },
		});
	});
});

describe("GET /v1/projects/:slug", () => {
	it("should describe the project and the metrics that apply", async () => {
		// Act
		const response = await get("/v1/projects/nodevu");

		// Assert
		expect(await response.json()).toEqual({
			schema: "cutenode-stats/project@1",
			slug: "nodevu",
			name: "nodevu",
			description: "a utility for Node.js version information",
			listed: true,
			forge: "github",
			repo: "https://github.com/cutenode/nodevu",
			packages: [
				{
					registry: "npm",
					name: "@nodevu/core",
					url: "https://www.npmjs.com/package/@nodevu/core",
				},
			],
			metrics: [
				{
					id: "health",
					layer: "generic",
					version: 1,
					view: "stat",
					title: "health",
					href: "/v1/projects/nodevu/health",
					schema: "/v1/schemas/health@1.json",
				},
			],
		});
	});

	it("should answer 404 for an unknown project", async () => {
		// Act
		const response = await get("/v1/projects/nope");

		// Assert
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: { message: "no project nope" } });
	});

	it("should answer 503 when the catalog can't be read", async () => {
		// Act
		const response = await get("/v1/projects/nodevu/health", {
			"GET https://api.github.com/orgs/cutenode/repos": { status: 500, body: { message: "boom" } },
		});

		// Assert
		expect(response.status).toBe(503);
	});
});

describe("GET /v1/projects/:slug/:metric", () => {
	it("should read a GitHub project's health from GraphQL, open counts included", async () => {
		// Act
		const response = await get("/v1/projects/nodevu/health", {
			"POST https://api.github.com/graphql": {
				status: 200,
				body: {
					data: {
						repository: {
							stargazerCount: 15,
							forkCount: 2,
							pushedAt: "2026-12-15T06:59:17Z",
							issues: { totalCount: 4 },
							pullRequests: { totalCount: 1 },
						},
					},
				},
			},
		});

		// Assert
		expect(await response.json()).toMatchObject({
			schema: "cutenode-stats/metric@1",
			project: "nodevu",
			metric: "health",
			version: 1,
			status: "ok",
			sources: [{ label: "Repository", url: "https://github.com/cutenode/nodevu" }],
			error: null,
			data: { stars: 15, forks: 2, open_issues: 4, open_prs: 1, pushed_at: "2026-12-15T06:59:17Z" },
		});
	});

	it("should read a Tangled project's health", async () => {
		// Act
		const response = await get("/v1/projects/upvote.at-lexicons/health");

		// Assert
		expect(await response.json()).toMatchObject({ status: "ok", data: { stars: 2, forks: 0 } });
	});

	it("should say a metric is unsupported when the forge can't do what it needs", async () => {
		// Act
		const response = await get("/v1/projects/upvote.at-lexicons/releases-test", {}, [releases]);

		// Assert
		expect(await response.json()).toMatchObject({
			status: "unsupported",
			unsupported: { capability: "releases.list", level: "not_applicable" },
			data: null,
		});
	});

	it("should say unsupported when the provider can't do it at all", async () => {
		// Act
		const contributors = {
			...releases,
			id: "contributors-test",
			needs: ["repos.contributors" as const],
		};
		const response = await get("/v1/projects/upvote.at-lexicons/contributors-test", {}, [
			contributors,
		]);

		// Assert
		expect(await response.json()).toMatchObject({
			status: "unsupported",
			unsupported: { capability: "repos.contributors", level: false },
		});
	});

	it("should report data that doesn't match the metric's schema as an error", async () => {
		// Act
		const response = await get("/v1/projects/nodevu/broken", {}, [broken]);

		// Assert
		expect(await response.json()).toMatchObject({
			status: "error",
			data: null,
			error: { message: expect.any(String) },
		});
	});

	it("should answer 404 for a metric that doesn't apply", async () => {
		// Act
		const response = await get("/v1/projects/nodevu/backlog");

		// Assert
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: { message: "no metric backlog for nodevu" } });
	});

	it("should answer 404 for an unknown project", async () => {
		// Act
		const response = await get("/v1/projects/nope/health");

		// Assert
		expect(response.status).toBe(404);
	});
});

describe("GET /v1/schemas", () => {
	it("should list each metric's schema", async () => {
		// Act
		const response = await get("/v1/schemas", {}, [health, releases]);

		// Assert
		expect(await response.json()).toEqual({
			"health@1": "/v1/schemas/health@1.json",
			"releases-test@2": "/v1/schemas/releases-test@2.json",
		});
	});

	it("should serve a metric's data as JSON Schema", async () => {
		// Act
		const response = await get("/v1/schemas/releases-test@2.json", {}, [releases]);

		// Assert
		expect(await response.json()).toMatchObject({
			type: "object",
			properties: { count: { type: "number" } },
			required: ["count"],
		});
	});

	it("should answer 404 for an unknown schema", async () => {
		// Act
		const response = await get("/v1/schemas/health@9.json");

		// Assert
		expect(response.status).toBe(404);
	});
});
