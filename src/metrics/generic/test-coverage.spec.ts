import { beforeEach, describe, expect, it } from "vitest";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import testCoverage from "./test-coverage.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("test-coverage metric", () => {
	it("should read the total block of coverage-summary.json", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			files: {
				"coverage-summary.json": {
					total: {
						statements: { pct: 98 },
						branches: { pct: 95 },
						functions: { pct: 100 },
						lines: { pct: 97 },
					},
				},
			},
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const data = await testCoverage.fetch(ctx);

		// Assert
		expect(data).toEqual({
			available: true,
			statements: 98,
			branches: 95,
			functions: 100,
			lines: 97,
		});
	});

	it("should report null statements and branches when the summary has only lines and functions", async () => {
		// Arrange: what docov's and tsdocrs's CI write from cargo-llvm-cov
		const { provider } = fakeForge("github", {
			files: {
				"coverage-summary.json": {
					total: {
						lines: { total: 3716, covered: 3713, pct: 99.91 },
						functions: { total: 487, covered: 486, pct: 99.79 },
					},
				},
			},
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const data = await testCoverage.fetch(ctx);

		// Assert
		expect(data).toEqual({
			available: true,
			statements: null,
			branches: null,
			functions: 99.79,
			lines: 99.91,
		});
	});

	it("should report unavailable when the repo hasn't published coverage-summary.json", async () => {
		const { provider } = fakeForge("github");
		const { ctx } = metricContext(cache, provider, now);
		expect(await testCoverage.fetch(ctx)).toEqual({
			available: false,
			statements: null,
			branches: null,
			functions: null,
			lines: null,
		});
	});

	it("should apply everywhere and point at the data branch", () => {
		expect(testCoverage.applies(githubProject)).toBe(true);
		expect(testCoverage.sources(githubProject)).toEqual([
			{
				label: "coverage-summary.json on stats-data",
				url: "https://github.com/cutenode/nodevu/tree/stats-data",
			},
		]);
	});
});
