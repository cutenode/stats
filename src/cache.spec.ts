import { createRequestLogger } from "evlog";
import { beforeEach, describe, expect, it } from "vitest";
import { cached, cacheKey, freshUntilOf, seconds, type CacheOptions, type Ttl } from "./cache.ts";

const ttl: Ttl = { fresh: "1h", stale: "1d" };
const start = new Date("2026-12-15T12:00:00Z");

function at(offsetSeconds: number): Date {
	return new Date(start.getTime() + offsetSeconds * 1000);
}

let cache: Cache;
let pending: Promise<unknown>[];
let loads: number;

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
	pending = [];
	loads = 0;
});

function read(
	now: Date | undefined,
	load: (previous: string | null) => Promise<string>,
): ReturnType<typeof cached<string>> {
	const options: CacheOptions<string> = {
		cache,
		key: cacheKey("backlog", 1, "nodevu"),
		ttl,
		...(now && { now }),
		log: createRequestLogger({}),
		waitUntil: (promise) => pending.push(promise),
		load: (previous) => {
			loads += 1;
			return load(previous);
		},
	};
	return cached(options);
}

const ok = (value: string) => async () => value;
const fail = (message: string) => async () => {
	throw new Error(message);
};

async function settle(): Promise<void> {
	await Promise.all(pending.splice(0));
}

describe("seconds", () => {
	it.each([
		["90s", 90],
		["15m", 900],
		["6h", 21_600],
		["7d", 604_800],
	] as const)("should read %s as %i seconds", (duration, expected) => {
		expect(seconds(duration)).toBe(expected);
	});
});

describe("cacheKey", () => {
	it("should put the metric version in the key and escape the slug", () => {
		expect(cacheKey("release-lines", 2, "upvote.at/lexicons")).toBe(
			"https://stats.cutenode.io/__cache/release-lines@2/upvote.at%2Flexicons",
		);
	});
});

describe("cached", () => {
	it("should load on a miss and report the windows", async () => {
		// Act
		const result = await read(start, ok("v1"));

		// Assert
		expect(result).toEqual({
			status: "ok",
			data: "v1",
			error: null,
			fetchedAt: start,
			freshUntil: at(3600),
			staleUntil: at(86_400),
		});
		expect(loads).toBe(1);
	});

	it("should serve a fresh entry without loading", async () => {
		// Arrange
		await read(start, ok("v1"));

		// Act
		const result = await read(at(3599), ok("v2"));

		// Assert
		expect(result.status).toBe("ok");
		expect(result.data).toBe("v1");
		expect(loads).toBe(1);
		expect(pending).toHaveLength(0);
	});

	it("should serve a stale entry and refresh it in the background", async () => {
		// Arrange
		await read(start, ok("v1"));
		let previous: string | null = null;

		// Act
		const stale = await read(at(3600), async (value) => {
			previous = value;
			return "v2";
		});
		await settle();
		const refreshed = await read(at(3601), ok("v3"));

		// Assert
		expect(stale).toMatchObject({ status: "stale", data: "v1", error: null });
		expect(previous).toBe("v1");
		expect(refreshed).toMatchObject({ status: "ok", data: "v2", fetchedAt: at(3600) });
		expect(loads).toBe(2);
	});

	it("should start one refresh at a time", async () => {
		// Arrange
		await read(start, ok("v1"));

		// Act
		await read(at(3600), () => new Promise<string>(() => {}));
		const second = await read(at(3610), ok("v2"));

		// Assert
		expect(second).toMatchObject({ status: "stale", data: "v1" });
		expect(loads).toBe(2);
	});

	it("should keep the last good data when a refresh fails, and retry a minute later", async () => {
		// Arrange
		await read(start, ok("v1"));
		await read(at(3600), fail("GitHub said 502"));
		await settle();

		// Act
		const failed = await read(at(3630), ok("v2"));
		const retried = await read(at(3660), ok("v2"));
		await settle();
		const recovered = await read(at(3661), ok("v3"));

		// Assert
		expect(failed).toMatchObject({
			status: "stale",
			data: "v1",
			error: "GitHub said 502",
			fetchedAt: start,
		});
		expect(retried).toMatchObject({ status: "stale", data: "v1", error: "GitHub said 502" });
		expect(recovered).toMatchObject({ status: "ok", data: "v2", error: null });
		expect(loads).toBe(3);
	});

	it("should load inline once the stale window has passed", async () => {
		// Arrange
		await read(start, ok("v1"));

		// Act
		const result = await read(at(86_400), ok("v2"));

		// Assert
		expect(result).toMatchObject({ status: "ok", data: "v2", fetchedAt: at(86_400) });
		expect(pending).toHaveLength(0);
	});

	it("should remember a failure with no data for a minute", async () => {
		// Arrange
		const first = await read(start, fail("rate limited"));

		// Act
		const remembered = await read(at(59), ok("v1"));
		const retried = await read(at(60), ok("v1"));

		// Assert
		expect(first).toEqual({
			status: "error",
			data: null,
			error: "rate limited",
			fetchedAt: start,
			freshUntil: null,
			staleUntil: null,
		});
		expect(remembered.status).toBe("error");
		expect(retried).toMatchObject({ status: "ok", data: "v1" });
		expect(loads).toBe(2);
	});

	it("should report a thrown value that isn't an Error", async () => {
		// Act
		const result = await read(start, () => Promise.reject("socket hang up"));

		// Assert
		expect(result.error).toBe("socket hang up");
	});

	it("should stamp entries with the current time by default", async () => {
		// Arrange
		const before = Date.now();

		// Act
		const result = await read(undefined, ok("v1"));

		// Assert
		expect(result.fetchedAt?.getTime()).toBeGreaterThanOrEqual(before);
		expect(result.fetchedAt?.getTime()).toBeLessThanOrEqual(Date.now());
	});
});

describe("freshUntilOf", () => {
	it("should add a fixed duration to the fetch time", () => {
		expect(freshUntilOf("1h", new Date("2026-12-15T12:00:00Z"))).toEqual(
			new Date("2026-12-15T13:00:00Z"),
		);
	});

	it("should let a function compute the instant", () => {
		expect(
			freshUntilOf(
				(fetchedAt) => new Date(fetchedAt.getTime() + 5000),
				new Date("2026-12-15T12:00:00Z"),
			),
		).toEqual(new Date("2026-12-15T12:00:05Z"));
	});
});

describe("cached with a computed fresh window", () => {
	it("should stay fresh until the computed instant, then go stale", async () => {
		// Arrange
		const entryCache = await caches.open(crypto.randomUUID());
		const options = (when: Date): CacheOptions<string> => ({
			cache: entryCache,
			key: cacheKey("downloads", 1, "x"),
			ttl: { fresh: (fetchedAt) => new Date(fetchedAt.getTime() + 3_600_000), stale: "1d" },
			now: when,
			log: createRequestLogger({}),
			waitUntil: () => {},
			load: async () => "v1",
		});

		// Act
		const first = await cached(options(new Date("2026-12-15T12:00:00Z")));
		const within = await cached(options(new Date("2026-12-15T12:30:00Z")));
		const after = await cached(options(new Date("2026-12-15T13:30:00Z")));

		// Assert
		expect(first).toMatchObject({ status: "ok", freshUntil: new Date("2026-12-15T13:00:00Z") });
		expect(within.status).toBe("ok");
		expect(after.status).toBe("stale");
	});
});
