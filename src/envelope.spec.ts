import { describe, expect, it } from "vitest";
import { envelope, unsupportedEnvelope, type EnvelopeMeta } from "./envelope.ts";

const meta: EnvelopeMeta = {
	project: "nodevu",
	metric: "backlog",
	version: 1,
	sources: [{ label: "GitHub issues and PRs", url: "https://github.com/cutenode/nodevu/issues" }],
};

describe("envelope", () => {
	it("should wrap cached data with its windows as ISO strings", () => {
		// Act
		const result = envelope(meta, {
			status: "stale",
			data: { open: 2 },
			error: "GitHub said 502",
			fetchedAt: new Date("2026-12-15T21:10:00Z"),
			freshUntil: new Date("2026-12-15T22:10:00Z"),
			staleUntil: new Date("2026-12-22T21:10:00Z"),
		});

		// Assert
		expect(result).toEqual({
			schema: "cutenode-stats/metric@1",
			project: "nodevu",
			metric: "backlog",
			version: 1,
			status: "stale",
			fetched_at: "2026-12-15T21:10:00.000Z",
			fresh_until: "2026-12-15T22:10:00.000Z",
			stale_until: "2026-12-22T21:10:00.000Z",
			sources: meta.sources,
			notes: [],
			unsupported: null,
			error: { message: "GitHub said 502" },
			data: { open: 2 },
		});
	});

	it("should leave the fresh and stale windows null for an error with no data", () => {
		// Act
		const result = envelope(
			{ ...meta, notes: ["threads.list is emulated"] },
			{
				status: "error",
				data: null,
				error: "rate limited",
				fetchedAt: new Date("2026-12-15T21:10:00Z"),
				freshUntil: null,
				staleUntil: null,
			},
		);

		// Assert
		expect(result).toMatchObject({
			status: "error",
			fetched_at: "2026-12-15T21:10:00.000Z",
			fresh_until: null,
			stale_until: null,
			notes: ["threads.list is emulated"],
			error: { message: "rate limited" },
			data: null,
		});
	});

	it("should leave the error null when the last fetch worked", () => {
		// Act
		const result = envelope(meta, {
			status: "ok",
			data: { open: 2 },
			error: null,
			fetchedAt: new Date("2026-12-15T21:10:00Z"),
			freshUntil: new Date("2026-12-15T22:10:00Z"),
			staleUntil: new Date("2026-12-22T21:10:00Z"),
		});

		// Assert
		expect(result).toMatchObject({ status: "ok", error: null, data: { open: 2 } });
	});
});

describe("unsupportedEnvelope", () => {
	it("should carry the missing capability and no data", () => {
		// Act
		const result = unsupportedEnvelope(meta, {
			capability: "releases.list",
			level: "not_applicable",
		});

		// Assert
		expect(result).toEqual({
			schema: "cutenode-stats/metric@1",
			project: "nodevu",
			metric: "backlog",
			version: 1,
			sources: meta.sources,
			notes: [],
			status: "unsupported",
			fetched_at: null,
			fresh_until: null,
			stale_until: null,
			unsupported: { capability: "releases.list", level: "not_applicable" },
			error: null,
			data: null,
		});
	});
});
