import { beforeEach, describe, expect, it } from "vitest";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import docsCoverage from "./docs-coverage.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("docs-coverage metric", () => {
	it("should read docov.json from the stats-data branch", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			files: { "docov.json": { documented: 5, total: 9, percent: 55.5, kinds: {} } },
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const data = await docsCoverage.fetch(ctx);

		// Assert
		expect(data).toEqual({ available: true, percent: 55.5, documented: 5, total: 9 });
	});

	it("should report unavailable when the repo hasn't published docov.json", async () => {
		const { provider } = fakeForge("github");
		const { ctx } = metricContext(cache, provider, now);
		expect(await docsCoverage.fetch(ctx)).toEqual({
			available: false,
			percent: null,
			documented: null,
			total: null,
		});
	});

	it("should apply everywhere and point at the data branch", () => {
		expect(docsCoverage.applies(githubProject)).toBe(true);
		expect(docsCoverage.sources(githubProject)).toEqual([
			{
				label: "docov.json on stats-data",
				url: "https://github.com/cutenode/nodevu/tree/stats-data",
			},
		]);
	});
});
