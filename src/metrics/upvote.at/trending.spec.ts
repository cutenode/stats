import { beforeEach, describe, expect, it } from "vitest";
import { fakeForge, githubProject, metricContext } from "../../../test/fixtures/fake-forge.ts";
import { jsonFetch } from "../../../test/fixtures/http.ts";
import trending from "./trending.metric.ts";

const upvote = {
	...githubProject,
	slug: "upvote.at",
	name: "upvote.at",
	forge: "tangled" as const,
	repo: "https://tangled.org/upvote.at/upvote.at",
};

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

function signal(did: string, rkey: string, subject: string, createdAt: string) {
	return { uri: `at://${did}/at.upvote.signal/${rkey}`, subject, createdAt };
}

const linkA = "https://example.com/a";
const linkB = "https://example.com/b";
const linkOld = "https://example.com/old";

/** getSignals' pages, by the cursor that asks for each. Not strictly newest first, as upvote.at's aren't. */
const pages: Record<string, unknown> = {
	"": {
		records: [
			signal("did:plc:bob", "3", linkA, "2026-12-01T00:00:00Z"),
			// linkA's submission, before the window: its upvote.at page is keyed by this one
			signal("did:plc:carol", "0", linkA, "2026-10-01T00:00:00Z"),
			signal("did:plc:bob", "2", linkB, "2026-12-10T09:00:00-05:00"),
		],
		cursor: "next",
	},
	next: {
		records: [
			signal("did:plc:alice", "1", linkA, "2026-12-14T10:00:00.123456789+00:00"),
			signal("did:plc:alice", "4", linkA, "2026-12-02T00:00:00Z"),
			signal("did:plc:alice", "5", linkOld, "2026-11-01T00:00:00Z"),
		],
	},
};

function pagedFetch(): { fetch: typeof fetch; requests: URL[] } {
	const requests: URL[] = [];
	const fetch = (async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		requests.push(url);
		return Response.json(pages[url.searchParams.get("cursor") ?? ""]);
	}) as typeof globalThis.fetch;
	return { fetch, requests };
}

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

describe("trending metric", () => {
	it("should rank the last 30 days' links by distinct accounts, reading every page", async () => {
		// Arrange
		const { provider } = fakeForge("tangled");
		const { fetch, requests } = pagedFetch();
		const { ctx } = metricContext(cache, provider, now, upvote, fetch);

		// Act
		const data = await trending.fetch(ctx);

		// Assert: linkA has 3 signals from 2 accounts in the window; carol's and linkOld's are older
		expect(data).toEqual({
			window_days: 30,
			signals: 4,
			accounts: 2,
			items: [
				{
					subject: linkA,
					url: `https://upvote.at/link/${encodeURIComponent("at://did:plc:carol/at.upvote.signal/0")}`,
					accounts: 2,
					signals: 3,
					latest_at: "2026-12-14T10:00:00.123Z",
				},
				{
					subject: linkB,
					url: `https://upvote.at/link/${encodeURIComponent("at://did:plc:bob/at.upvote.signal/2")}`,
					accounts: 1,
					signals: 1,
					latest_at: "2026-12-10T14:00:00.000Z",
				},
			],
		});
		expect(trending.data.parse(data)).toEqual(data);
		expect(requests.map((url) => url.search)).toEqual(["?limit=100", "?limit=100&cursor=next"]);
	});

	it("should break ties by the newest signal and keep the top ten", async () => {
		const records = Array.from({ length: 12 }, (_, day) =>
			signal(
				"did:plc:alice",
				String(day),
				`https://example.com/${day}`,
				`2026-12-${String(day + 1).padStart(2, "0")}T00:00:00Z`,
			),
		);
		const { provider } = fakeForge("tangled");
		const { fetch } = jsonFetch({ records });
		const { ctx } = metricContext(cache, provider, now, upvote, fetch);

		const { items } = await trending.fetch(ctx);

		expect(items.map((item) => item.subject)).toEqual(
			[11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((day) => `https://example.com/${day}`),
		);
	});

	it("should stop after 50 pages when the cursor never runs out", async () => {
		const { provider } = fakeForge("tangled");
		const { fetch, requests } = jsonFetch({
			records: [signal("did:plc:alice", "1", linkA, "2026-12-14T00:00:00Z")],
			cursor: "again",
		});
		const { ctx } = metricContext(cache, provider, now, upvote, fetch);

		const data = await trending.fetch(ctx);

		expect(requests).toHaveLength(50);
		expect(data.signals).toBe(50);
	});

	it("should reject when the HappyView answers with an error", async () => {
		const { provider } = fakeForge("tangled");
		const { fetch } = jsonFetch({ error: "InternalServerError" }, 500);
		const { ctx } = metricContext(cache, provider, now, upvote, fetch);
		await expect(trending.fetch(ctx)).rejects.toThrow("answered 500");
	});

	it("should apply to upvote.at only and cite getSignals", () => {
		expect(trending.applies(upvote)).toBe(true);
		expect(trending.applies(githubProject)).toBe(false);
		expect(trending.sources(upvote)).toEqual([
			{
				label: "at.upvote.getSignals on upvote.at's HappyView",
				url: "https://happyview.upvote.at/xrpc/at.upvote.getSignals",
			},
		]);
	});
});
