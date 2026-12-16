import { describe, expect, it } from "vitest";
import { jsonFetch } from "../../../test/fixtures/http.ts";
import { createCratesClient, cratesClientFor, cratesUrl, wait } from "./crates.ts";

const noWait = async () => {};

describe("createCratesClient downloads", () => {
	it("should sum per day across versions and extra downloads, and send a User-Agent", async () => {
		// Arrange
		const { fetch, requests } = jsonFetch({
			version_downloads: [
				{ date: "2026-12-14", downloads: 10, version: "1.0.0" },
				{ date: "2026-12-14", downloads: 5, version: "0.9.0" },
				{ date: "2026-12-15", downloads: 7, version: "1.0.0" },
			],
			meta: { extra_downloads: [{ date: "2026-12-14", downloads: 3 }] },
		});
		const client = createCratesClient({ fetch, delay: noWait });

		// Act
		const result = await client.downloads("tsdocrs");

		// Assert
		expect(result).toEqual({
			daily: [
				{ day: "2026-12-14", total: 18 },
				{ day: "2026-12-15", total: 7 },
			],
			total: 25,
		});
		expect(requests[0]?.headers.get("user-agent")).toContain("cutenode-stats");
	});

	it("should throw on a non-200", async () => {
		const { fetch } = jsonFetch({}, 500);
		const client = createCratesClient({ fetch, delay: noWait });
		await expect(client.downloads("tsdocrs")).rejects.toThrow("500");
	});
});

describe("createCratesClient versions", () => {
	it("should map versions to releases", async () => {
		const { fetch } = jsonFetch({
			versions: [
				{ num: "1.0.0", created_at: "2026-01-01T00:00:00+00:00" },
				{ num: "1.1.0-rc.1", created_at: "2026-02-01T00:00:00+00:00" },
			],
		});
		const client = createCratesClient({ fetch, delay: noWait });

		const result = await client.versions("tsdocrs");

		expect(result).toEqual([
			{ version: "1.0.0", published_at: "2026-01-01T00:00:00+00:00", prerelease: false },
			{ version: "1.1.0-rc.1", published_at: "2026-02-01T00:00:00+00:00", prerelease: true },
		]);
	});

	it("should space requests out by the minimum interval", async () => {
		// Arrange
		const { fetch } = jsonFetch({ versions: [] });
		const delays: number[] = [];
		const client = createCratesClient({ fetch, delay: async (ms) => void delays.push(ms) });

		// Act: a second read waits on the gap the first scheduled.
		await client.versions("a");
		await client.versions("b");

		// Assert
		expect(delays[0]).toBe(1000);
	});
});

describe("cratesClientFor", () => {
	it("should reuse one client per fetch", () => {
		const { fetch } = jsonFetch({ versions: [] });
		expect(cratesClientFor(fetch)).toBe(cratesClientFor(fetch));
	});
});

describe("cratesUrl", () => {
	it("should link a crate version", () => {
		expect(cratesUrl("tsdocrs", "1.0.0")).toBe("https://crates.io/crates/tsdocrs/1.0.0");
	});
});

describe("wait", () => {
	it("should resolve after the given delay", async () => {
		await expect(wait(0)).resolves.toBeUndefined();
	});
});
