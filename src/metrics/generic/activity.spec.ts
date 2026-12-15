import { beforeEach, describe, expect, it } from "vitest";
import {
	fakeForge,
	githubProject,
	metricContext,
	thread,
} from "../../../test/fixtures/fake-forge.ts";
import activity from "./activity.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("activity metric", () => {
	it("should give 90 days of opened and closed counts, newest last", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			pages: [{ items: [thread({ number: "1", createdAt: new Date("2026-12-15T12:00:00Z") })] }],
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const data = await activity.fetch(ctx);

		// Assert
		expect(data.timezone).toBe("America/New_York");
		expect(data.method).toBe("rebuilt");
		expect(data.daily).toHaveLength(90);
		expect(data.daily.at(-1)).toMatchObject({ day: "2026-12-15", issues_opened: 1 });
	});

	it("should apply to every project and name its source", () => {
		expect(activity.applies(githubProject)).toBe(true);
		expect(activity.sources(githubProject)).toEqual([
			{ label: "Issues and pull requests", url: "https://github.com/cutenode/nodevu" },
		]);
	});
});
