import { describe, expect, it } from "vitest";
import { jsonFetch } from "../../../test/fixtures/http.ts";
import { npmDownloads, npmReleases, npmUrl } from "./npm.ts";

const now = new Date("2026-12-15T12:00:00Z");

describe("npmDownloads", () => {
	it("should read the daily range and total it, asking for UTC days", async () => {
		// Arrange
		const { fetch, requests } = jsonFetch({
			downloads: [
				{ day: "2026-12-14", downloads: 25 },
				{ day: "2026-12-15", downloads: 30 },
			],
		});

		// Act
		const result = await npmDownloads("@nodevu/core", 2, now, { fetch });

		// Assert
		expect(result).toEqual({
			daily: [
				{ day: "2026-12-14", total: 25 },
				{ day: "2026-12-15", total: 30 },
			],
			total: 55,
		});
		expect(requests[0]?.url).toBe(
			"https://api.npmjs.org/downloads/range/2026-12-14:2026-12-15/%40nodevu%2Fcore",
		);
	});

	it("should throw on a non-200", async () => {
		const { fetch } = jsonFetch({ error: "not found" }, 404);
		await expect(npmDownloads("missing", 2, now, { fetch })).rejects.toThrow("404");
	});
});

describe("npmReleases", () => {
	it("should read versions and their times, dropping created and modified", async () => {
		// Arrange
		const { fetch, requests } = jsonFetch({
			time: {
				created: "2020-01-01T00:00:00.000Z",
				modified: "2026-12-01T00:00:00.000Z",
				"1.0.0": "2026-01-01T00:00:00.000Z",
				"2.0.0-beta.1": "2026-06-01T00:00:00.000Z",
			},
		});

		// Act
		const result = await npmReleases("@nodevu/core", { fetch });

		// Assert
		expect(result).toEqual([
			{ version: "1.0.0", published_at: "2026-01-01T00:00:00.000Z", prerelease: false },
			{ version: "2.0.0-beta.1", published_at: "2026-06-01T00:00:00.000Z", prerelease: true },
		]);
		expect(requests[0]?.url).toBe("https://registry.npmjs.org/@nodevu%2Fcore");
	});
});

describe("npmUrl", () => {
	it("should link a package version", () => {
		expect(npmUrl("@nodevu/core", "1.0.0")).toBe(
			"https://www.npmjs.com/package/@nodevu/core/v/1.0.0",
		);
	});
});
