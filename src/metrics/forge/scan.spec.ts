import { createRequestLogger } from "evlog";
import type { Page, Thread } from "forges";
import { beforeEach, describe, expect, it } from "vitest";
import {
	actor,
	fakeForge,
	repoRef,
	thread,
	type FakeForgeOptions,
} from "../../../test/fixtures/fake-forge.ts";
import type { Project } from "../../catalog.ts";
import type { MetricContext } from "../../metric.ts";
import { scanThreads } from "./scan.ts";

const project: Project = {
	slug: "nodevu",
	name: "nodevu",
	description: null,
	listed: true,
	forge: "github",
	repo: "https://github.com/cutenode/nodevu",
	packages: [],
};

let cache: Cache;
let pending: Promise<unknown>[];

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
	pending = [];
});

function context(
	options: FakeForgeOptions,
	now: Date,
): { ctx: MetricContext; queries: () => number } {
	const { provider, listQueries } = fakeForge("github", options);
	const ctx: MetricContext = {
		project,
		forge: provider,
		cache,
		waitUntil: (promise) => pending.push(promise),
		log: createRequestLogger({}),
		signal: new AbortController().signal,
		now,
		fetch,
	};
	return { ctx, queries: () => listQueries.length };
}

const page = (items: Thread[], extra: Partial<Page<Thread>> = {}): Page<Thread> => ({
	items,
	...extra,
});
const start = new Date("2026-12-15T12:00:00Z");
const later = (hours: number) => new Date(start.getTime() + hours * 3_600_000);

describe("scanThreads", () => {
	it("should list every page into records and capture the first page's etag", async () => {
		// Arrange
		const { ctx, queries } = context(
			{
				pages: [
					page([thread({ number: "1" }), thread({ number: "2" })], {
						etag: "v1",
						cursor: { token: "1" },
					}),
					page([
						thread({ number: "3", kind: "pull_request" }),
						thread({ number: "4", kind: "discussion" }), // filtered out on a later page too
					]),
				],
			},
			start,
		);

		// Act
		const scan = await scanThreads(ctx, repoRef);

		// Assert
		expect(scan.etag).toBe("v1");
		expect(scan.records.map((r) => r.number)).toEqual(["1", "2", "3"]);
		expect(queries()).toBe(2);
	});

	it("should skip threads with no created time and non-issue, non-PR kinds", async () => {
		// Arrange
		const { ctx } = context(
			{
				pages: [
					page([
						thread({ number: "1" }),
						thread({ number: "2", createdAt: undefined }),
						thread({ number: "3", kind: "discussion" }),
					]),
				],
			},
			start,
		);

		// Act
		const scan = await scanThreads(ctx, repoRef);

		// Assert
		expect(scan.records.map((r) => r.number)).toEqual(["1"]);
	});

	it("should keep every field a metric reads", async () => {
		// Arrange
		const { ctx } = context(
			{
				pages: [
					page([
						thread({
							number: "7",
							kind: "pull_request",
							title: "a pull",
							url: "https://github.com/cutenode/nodevu/pull/7",
							author: actor("ada"),
							authorAssociation: "contributor",
							isDraft: true,
							createdAt: new Date("2026-12-01T00:00:00Z"),
							closedAt: new Date("2026-12-02T00:00:00Z"),
							mergedAt: new Date("2026-12-02T00:00:00Z"),
							stateReason: "completed",
							commentCount: 4,
						}),
					]),
				],
			},
			start,
		);

		// Act
		const [record] = (await scanThreads(ctx, repoRef)).records;

		// Assert
		expect(record).toEqual({
			kind: "pull_request",
			number: "7",
			title: "a pull",
			url: "https://github.com/cutenode/nodevu/pull/7",
			author: "ada",
			authorAssociation: "contributor",
			isDraft: true,
			createdAt: "2026-12-01T00:00:00.000Z",
			closedAt: "2026-12-02T00:00:00.000Z",
			mergedAt: "2026-12-02T00:00:00.000Z",
			stateReason: "completed",
			commentCount: 4,
		});
	});

	it("should serve the cached scan without listing again while fresh", async () => {
		// Arrange
		const { ctx } = context({ pages: [page([thread()], { etag: "v1" })] }, start);

		// Act
		await scanThreads(ctx, repoRef);
		const again = context({ pages: [page([thread(), thread({ number: "2" })])] }, later(0.5));
		again.ctx.cache = cache;
		const second = await scanThreads(again.ctx, repoRef);

		// Assert
		expect(second.records).toHaveLength(1);
		expect(again.queries()).toBe(0);
	});

	it("should revalidate with the etag and keep the records on a 304", async () => {
		// Arrange: a first scan stores one record and the etag.
		const first = context({ pages: [page([thread({ number: "9" })], { etag: "v1" })] }, start);
		await scanThreads(first.ctx, repoRef);

		// Act: a stale read refreshes in the background and the forge answers 304.
		const refresh = context(
			{ notModified: true, pages: [page([thread({ number: "9" })], { etag: "v1" })] },
			later(2),
		);
		refresh.ctx.cache = cache;
		await scanThreads(refresh.ctx, repoRef);
		await Promise.all(pending);
		const after = context({ pages: [page([])] }, later(2.1));
		after.ctx.cache = cache;
		const scan = await scanThreads(after.ctx, repoRef);

		// Assert
		expect(scan.records.map((r) => r.number)).toEqual(["9"]);
		expect(refresh.ctx).toBeDefined();
	});

	it("should log the budget left on each resource into the request event", async () => {
		// Arrange
		const { ctx } = context(
			{
				pages: [page([thread()])],
				rateLimits: [{ resource: "graphql", remaining: 4999 }, { remaining: 10 }, { limit: 5 }],
			},
			start,
		);
		const logged: Record<string, unknown>[] = [];
		const original = ctx.log.set.bind(ctx.log);
		ctx.log.set = (fields) => {
			logged.push(fields as Record<string, unknown>);
			return original(fields);
		};

		// Act
		await scanThreads(ctx, repoRef);

		// Assert
		expect(logged).toContainEqual({ forgeBudget: { github: { graphql: 4999, default: 10 } } });
	});

	it("should throw when the listing fails and there's nothing cached", async () => {
		// Arrange
		const { ctx } = context({ listError: new Error("GitHub said 502") }, start);

		// Act, Assert
		await expect(scanThreads(ctx, repoRef)).rejects.toThrow("GitHub said 502");
	});
});
