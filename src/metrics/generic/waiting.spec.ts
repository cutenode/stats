import type { Thread } from "forges";
import { beforeEach, describe, expect, it } from "vitest";
import {
	actor,
	comment,
	fakeForge,
	githubProject,
	metricContext,
	review,
	tangledProject,
	thread,
} from "../../../test/fixtures/fake-forge.ts";
import waiting from "./waiting.metric.ts";

let cache: Cache;
const now = new Date("2026-12-15T12:00:00Z");

beforeEach(async () => {
	cache = await caches.open(crypto.randomUUID());
});

function pull(number: string, overrides: Partial<Thread> = {}): Thread {
	return thread({
		number,
		kind: "pull_request",
		author: actor("ada"),
		authorAssociation: "contributor",
		createdAt: new Date("2026-12-05T12:00:00Z"),
		...overrides,
	});
}

describe("waiting metric", () => {
	it("should count reviews and comments and find the first maintainer response, skipping the author", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			pages: [{ items: [pull("5", { commentCount: 2 })] }],
			reviews: [
				review({ author: actor("m1"), submittedAt: new Date("2026-12-07T12:00:00Z") }),
				review({ author: actor("ada"), submittedAt: new Date("2026-12-06T12:00:00Z") }), // author, excluded
				review({ author: actor("m2") }), // no submittedAt
			],
			comments: [
				comment({
					author: actor("m3"),
					authorAssociation: "member",
					createdAt: new Date("2026-12-06T12:00:00Z"),
				}),
				comment({
					author: actor("x"),
					authorAssociation: "contributor",
					createdAt: new Date("2026-12-04T12:00:00Z"),
				}),
				comment({
					author: actor("ada"),
					authorAssociation: "member",
					createdAt: new Date("2026-12-03T12:00:00Z"),
				}), // author
				comment({ author: actor("m4"), authorAssociation: "member" }), // no createdAt
				comment({
					author: actor("m5"),
					authorAssociation: "member",
					createdAt: new Date("2026-12-10T12:00:00Z"),
				}),
				// A maintainer comment with no author still counts; it's later, so the first stays 12-06.
				comment({ authorAssociation: "member", createdAt: new Date("2026-12-12T12:00:00Z") }),
			],
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const { items } = await waiting.fetch(ctx);

		// Assert
		expect(items).toEqual([
			{
				number: 5,
				title: "a thread",
				url: null,
				author: "ada",
				age_days: 10,
				comments: 6,
				reviews: 3,
				first_maintainer_response_at: "2026-12-06T12:00:00.000Z",
			},
		]);
	});

	it("should report null reviews where the forge has none, and respond time from a comment", async () => {
		// Arrange
		const { provider } = fakeForge("tangled", {
			pages: [
				{
					items: [
						pull("1", {
							author: actor("bob"),
							createdAt: new Date("2026-12-01T12:00:00Z"),
							commentCount: 1,
						}),
					],
				},
			],
			comments: [
				comment({
					author: actor("c1"),
					authorAssociation: "collaborator",
					createdAt: new Date("2026-12-03T12:00:00Z"),
				}),
			],
			can: (verb) => verb !== "threads.reviews",
		});
		const { ctx } = metricContext(cache, provider, now, tangledProject);

		// Act
		const { items } = await waiting.fetch(ctx);

		// Assert
		expect(items[0]).toMatchObject({
			number: 1,
			reviews: null,
			comments: 1,
			first_maintainer_response_at: "2026-12-03T12:00:00.000Z",
		});
	});

	it("should report no maintainer response when only outsiders replied", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			pages: [{ items: [pull("3", { createdAt: new Date("2026-12-02T12:00:00Z") })] }],
			reviews: [],
			comments: [
				// No association reported: treated as an outsider, so still no maintainer response.
				comment({ author: actor("x"), createdAt: new Date("2026-12-03T12:00:00Z") }),
			],
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const { items } = await waiting.fetch(ctx);

		// Assert
		expect(items[0]).toMatchObject({
			number: 3,
			reviews: 0,
			comments: 1,
			first_maintainer_response_at: null,
		});
	});

	it("should keep the thread's comment count where the forge exposes neither reviews nor comments", async () => {
		// Arrange
		const { provider } = fakeForge("github", {
			pages: [{ items: [pull("4", { commentCount: 2 })] }],
			can: () => false,
		});
		const { ctx } = metricContext(cache, provider, now);

		// Act
		const { items } = await waiting.fetch(ctx);

		// Assert
		expect(items[0]).toMatchObject({
			number: 4,
			reviews: null,
			comments: 2,
			first_maintainer_response_at: null,
		});
	});

	it("should apply to every project and name its source", () => {
		expect(waiting.applies(githubProject)).toBe(true);
		expect(waiting.sources(githubProject)).toEqual([
			{ label: "Open pull requests", url: "https://github.com/cutenode/nodevu" },
		]);
	});
});
