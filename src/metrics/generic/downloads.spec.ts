import { beforeEach, describe, expect, it } from "vitest";
import type { Project } from "../../catalog.ts";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import { jsonFetch } from "../../../test/fixtures/http.ts";
import downloads, { until0100Utc } from "./downloads.metric.ts";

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

describe("until0100Utc", () => {
	it.each([
		["2026-12-15T00:30:00Z", "2026-12-15T01:00:00Z"], // before 01:00, same day
		["2026-12-15T12:00:00Z", "2026-12-16T01:00:00Z"], // after 01:00, next day
		["2026-12-15T01:00:00Z", "2026-12-16T01:00:00Z"], // exactly 01:00, next day
	])("should take %s to %s", (fetchedAt, expected) => {
		expect(until0100Utc(new Date(fetchedAt))).toEqual(new Date(expected));
	});
});

describe("downloads metric", () => {
	it("should read npm daily downloads", async () => {
		// Arrange
		const { fetch } = jsonFetch({ downloads: [{ day: "2026-12-15", downloads: 42 }] });
		const { ctx } = metricContext(cache, fakeForge("github").provider, now, npmProject, fetch);

		// Act
		const data = await downloads.fetch(ctx);

		// Assert
		expect(data).toEqual({
			registry: "npm",
			package: "@nodevu/core",
			daily: [{ day: "2026-12-15", total: 42 }],
			total: 42,
		});
	});

	it("should read crates.io daily downloads", async () => {
		// Arrange
		const { fetch } = jsonFetch({
			version_downloads: [{ date: "2026-12-15", downloads: 9, version: "1.0.0" }],
			meta: { extra_downloads: [] },
		});
		const { ctx } = metricContext(cache, fakeForge("github").provider, now, cratesProject, fetch);

		// Act
		const data = await downloads.fetch(ctx);

		// Assert
		expect(data).toEqual({
			registry: "crates",
			package: "tsdocrs",
			daily: [{ day: "2026-12-15", total: 9 }],
			total: 9,
		});
	});

	it("should throw when the project has no package", async () => {
		const { ctx } = metricContext(cache, fakeForge("github").provider, now, githubProject);
		await expect(downloads.fetch(ctx)).rejects.toThrow("has no package");
	});

	it("should apply only to projects with a package, and name each registry", () => {
		expect(downloads.applies(githubProject)).toBe(false);
		expect(downloads.applies(npmProject)).toBe(true);
		expect(downloads.sources(cratesProject)).toEqual([
			{ label: "crates.io", url: "https://crates.io/crates/tsdocrs" },
		]);
		expect(downloads.sources(npmProject)).toEqual([
			{ label: "npm", url: "https://www.npmjs.com/package/@nodevu/core" },
		]);
	});
});
