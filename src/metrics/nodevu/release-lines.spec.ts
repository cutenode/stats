import { beforeEach, describe, expect, it } from "vitest";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import { routedFetch } from "../../../test/fixtures/http.ts";
import nodejs from "../../../test/fixtures/nodejs.json";
import releaseLines from "./release-lines.metric.ts";

const indexUrl = "https://nodejs.org/dist/index.json";
const scheduleUrl = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";

let cache: Cache;
// The day nodevu's fixtures were recorded: v24 became LTS two days before.
const now = new Date("2025-10-30T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("release-lines metric", () => {
	it("should list each supported line with its phase, newest release and end of life", async () => {
		// Arrange
		const { provider } = fakeForge("github");
		const { fetch, requests } = routedFetch({
			[indexUrl]: nodejs.index,
			[scheduleUrl]: nodejs.schedule,
		});
		const { ctx } = metricContext(cache, provider, now, githubProject, fetch);

		// Act
		const data = await releaseLines.fetch(ctx);

		// Assert: v18 has ended, so it's left out
		expect(data).toEqual({
			columns: ["Line", "Status", "Codename", "Newest", "Released", "End of life"],
			rows: [
				["v25", "Current", null, "v25.1.0", "2025-10-28", "2026-06-01"],
				["v24", "Active LTS", "Krypton", "v24.11.0", "2025-10-28", "2028-04-30"],
				["v22", "Maintenance LTS", "Jod", "v22.21.1", "2025-10-28", "2027-04-30"],
				["v20", "Maintenance LTS", "Iron", "v20.19.5", "2025-09-03", "2026-04-30"],
			],
		});
		expect(releaseLines.data.parse(data)).toEqual(data);
		expect(requests.map((request) => request.url).toSorted()).toEqual([indexUrl, scheduleUrl]);
	});

	it("should leave a cell empty when the release data has no value for it", async () => {
		// Arrange: a release with no date, and a line with no end of life yet
		const { provider } = fakeForge("github");
		const undated = nodejs.index.map(({ date, ...release }) =>
			release.version === "v25.1.0" ? release : { ...release, date },
		);
		const { end: _end, ...open } = nodejs.schedule.v24;
		const { fetch } = routedFetch({
			[indexUrl]: undated,
			[scheduleUrl]: { ...nodejs.schedule, v24: open },
		});
		const { ctx } = metricContext(cache, provider, now, githubProject, fetch);

		// Act
		const { rows } = await releaseLines.fetch(ctx);

		// Assert
		expect(rows[0]).toEqual(["v25", "Current", null, "v25.1.0", null, "2026-06-01"]);
		expect(rows[1]).toEqual(["v24", "Active LTS", "Krypton", "v24.11.0", "2025-10-28", null]);
	});

	it("should reject when nodejs.org doesn't answer", async () => {
		const { provider } = fakeForge("github");
		const { fetch } = routedFetch({ [scheduleUrl]: nodejs.schedule });
		const { ctx } = metricContext(cache, provider, now, githubProject, fetch);
		await expect(releaseLines.fetch(ctx)).rejects.toThrow(`Fetching ${indexUrl} failed: 404`);
	});

	it("should apply to nodevu only and cite both sources", () => {
		expect(releaseLines.applies(githubProject)).toBe(true);
		expect(releaseLines.applies({ ...githubProject, slug: "docov" })).toBe(false);
		expect(releaseLines.sources(githubProject).map((source) => source.url)).toEqual([
			indexUrl,
			scheduleUrl,
		]);
	});
});
