import { beforeEach, describe, expect, it } from "vitest";
import type { Project } from "../../catalog.ts";
import {
	fakeForge,
	githubProject,
	metricContext,
	release,
	tag,
	tangledProject,
} from "../../../test/fixtures/fake-forge.ts";
import { jsonFetch } from "../../../test/fixtures/http.ts";
import releases from "./releases.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

const npmProject: Project = {
	...githubProject,
	packages: [
		{ registry: "npm", name: "@nodevu/core", url: "https://www.npmjs.com/package/@nodevu/core" },
	],
};
const cratesProject: Project = {
	...githubProject,
	slug: "tsdocrs",
	packages: [{ registry: "crates", name: "tsdocrs", url: "https://crates.io/crates/tsdocrs" }],
};

describe("releases metric", () => {
	it("should read GitHub releases, newest first, with undated ones last", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			releases: [
				release({ tag: "v1.0.0", publishedAt: new Date("2026-01-01T00:00:00Z"), url: "u1" }),
				release({ tag: "v2.0.0", publishedAt: new Date("2026-02-01T00:00:00Z"), url: "u2" }),
				release({ tag: "v3.0.0-rc.1", isPrerelease: true }), // no publishedAt
			],
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const { items } = await releases.fetch(ctx);

		// Assert
		expect(items).toEqual([
			{
				version: "v2.0.0",
				published_at: "2026-02-01T00:00:00.000Z",
				prerelease: false,
				url: "u2",
				source: "github",
			},
			{
				version: "v1.0.0",
				published_at: "2026-01-01T00:00:00.000Z",
				prerelease: false,
				url: "u1",
				source: "github",
			},
			{ version: "v3.0.0-rc.1", published_at: null, prerelease: true, url: null, source: "github" },
		]);
	});

	it("should read Tangled tags where the forge has no releases", async () => {
		// Arrange
		const { provider } = fakeForge("tangled", {
			tags: [tag({ name: "v1.0.0" }), tag({ name: "v2.0.0-beta", url: "t2" })],
			can: (verb) => verb !== "releases.list",
		});
		const { ctx } = metricContext(cache, provider, now, tangledProject);

		// Act
		const { items } = await releases.fetch(ctx);

		// Assert
		expect(items).toEqual([
			{
				version: "v1.0.0",
				published_at: null,
				prerelease: false,
				url: null,
				source: "tangled-tag",
			},
			{
				version: "v2.0.0-beta",
				published_at: null,
				prerelease: true,
				url: "t2",
				source: "tangled-tag",
			},
		]);
	});

	it("should add npm versions when the forge reports no releases or tags", async () => {
		// Arrange
		const { fetch } = jsonFetch({ time: { "1.0.0": "2026-01-01T00:00:00.000Z" } });
		const { provider } = fakeForge("github", { can: () => false });
		const { ctx } = metricContext(cache, provider, now, npmProject, fetch);

		// Act
		const { items } = await releases.fetch(ctx);

		// Assert
		expect(items).toEqual([
			{
				version: "1.0.0",
				published_at: "2026-01-01T00:00:00.000Z",
				prerelease: false,
				url: "https://www.npmjs.com/package/@nodevu/core/v/1.0.0",
				source: "npm",
			},
		]);
	});

	it("should add crates versions for a crates package", async () => {
		// Arrange
		const { fetch } = jsonFetch({
			versions: [{ num: "1.0.0", created_at: "2026-01-01T00:00:00+00:00" }],
		});
		const { provider } = fakeForge("github", { can: () => false });
		const { ctx } = metricContext(cache, provider, now, cratesProject, fetch);

		// Act
		const { items } = await releases.fetch(ctx);

		// Assert
		expect(items).toEqual([
			{
				version: "1.0.0",
				published_at: "2026-01-01T00:00:00+00:00",
				prerelease: false,
				url: "https://crates.io/crates/tsdocrs/1.0.0",
				source: "crates",
			},
		]);
	});

	it("should apply to every project and name its source", () => {
		expect(releases.applies(githubProject)).toBe(true);
		expect(releases.sources(githubProject)).toEqual([
			{ label: "Releases", url: "https://github.com/cutenode/nodevu" },
		]);
	});
});
