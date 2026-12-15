import { beforeEach, describe, expect, it } from "vitest";
import {
	fakeForge,
	githubProject,
	metricContext,
	thread,
} from "../../../test/fixtures/fake-forge.ts";
import backlog from "./backlog.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("backlog metric", () => {
	it("should snapshot open issues and pull requests by age", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			pages: [
				{
					items: [
						thread({ number: "1", createdAt: new Date("2026-12-12T12:00:00Z") }),
						thread({
							number: "2",
							kind: "pull_request",
							createdAt: new Date("2026-09-01T12:00:00Z"),
						}),
					],
				},
			],
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const data = await backlog.fetch(ctx);

		// Assert
		expect(data).toEqual({
			timezone: "America/New_York",
			method: "rebuilt",
			samples: [
				{
					day: "2026-12-15",
					issues: { open: 1, lt_7d: 1, d7_30: 0, d30_90: 0, gt_90d: 0 },
					prs: { open: 1, lt_7d: 0, d7_30: 0, d30_90: 0, gt_90d: 1 },
				},
			],
		});
	});

	it("should apply to every project and name its source", () => {
		expect(backlog.applies(githubProject)).toBe(true);
		expect(backlog.sources(githubProject)).toEqual([
			{ label: "Issues and pull requests", url: "https://github.com/cutenode/nodevu" },
		]);
	});
});
