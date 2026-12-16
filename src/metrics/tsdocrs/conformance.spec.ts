import { beforeEach, describe, expect, it } from "vitest";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import conformance from "./conformance.metric.ts";

const tsdocrs = {
	...githubProject,
	slug: "tsdocrs",
	name: "tsdocrs",
	repo: "https://github.com/cutenode/tsdocrs",
};

/** The `accuracy` block of tsdocrs's nightly bench report on 2026-12-15, with one failure kept. */
const accuracy = {
	commit: "b314616a1ac607fab11b5197992550d47b49c76e",
	date: "2026-11-19T14:09:43-08:00",
	pinned: { commit: "87457daa029f68ad955422a6ae3f7ce2be59fc11", date: "2026-09-29T11:29:12-07:00" },
	tests: { passed: 265, total: 279 },
	snapshots: { matched: 208, total: 212 },
	allowlist: 0,
	failures: [{ name: "tsdoc/src/__tests__/Example.test.ts::01", reason: "differs" }],
};

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("conformance metric", () => {
	it("should read the passing tests and snapshots from conformance.json", async () => {
		// Arrange
		const { provider } = fakeForge("github", { files: { "conformance.json": accuracy } });
		const { ctx } = metricContext(cache, provider, now, tsdocrs);

		// Act
		const data = await conformance.fetch(ctx);

		// Assert
		expect(data).toEqual({
			available: true,
			passed: 265,
			total: 279,
			percent: 94.98,
			snapshots_matched: 208,
			snapshots_total: 212,
			upstream_commit: "b314616a1ac607fab11b5197992550d47b49c76e",
			upstream_date: "2026-11-19T14:09:43-08:00",
		});
	});

	it("should count an empty suite as fully passing", async () => {
		const empty = { ...accuracy, tests: { passed: 0, total: 0 } };
		const { provider } = fakeForge("github", { files: { "conformance.json": empty } });
		const { ctx } = metricContext(cache, provider, now, tsdocrs);
		expect((await conformance.fetch(ctx)).percent).toBe(100);
	});

	it("should report unavailable when the bench hasn't published conformance.json", async () => {
		const { provider } = fakeForge("github");
		const { ctx } = metricContext(cache, provider, now, tsdocrs);
		expect(await conformance.fetch(ctx)).toEqual({
			available: false,
			passed: null,
			total: null,
			percent: null,
			snapshots_matched: null,
			snapshots_total: null,
			upstream_commit: null,
			upstream_date: null,
		});
	});

	it("should reject a file that isn't a bench accuracy report", async () => {
		const { provider } = fakeForge("github", { files: { "conformance.json": { error: "x" } } });
		const { ctx } = metricContext(cache, provider, now, tsdocrs);
		await expect(conformance.fetch(ctx)).rejects.toThrow(/commit/);
	});

	it("should apply to tsdocrs only and point at its data branch", () => {
		expect(conformance.applies(tsdocrs)).toBe(true);
		expect(conformance.applies(githubProject)).toBe(false);
		expect(conformance.sources(tsdocrs)[0]).toEqual({
			label: "conformance.json on stats-data",
			url: "https://github.com/cutenode/tsdocrs/tree/stats-data",
		});
	});
});
