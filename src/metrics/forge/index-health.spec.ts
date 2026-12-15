import type { Repo } from "forges";
import { describe, expect, it } from "vitest";
import { fakeForge, githubProject, tangledProject } from "../../../test/fixtures/fake-forge.ts";
import { fixtureForges } from "../../../test/fixtures/forges.ts";
import type { Forges } from "../../forges.ts";
import { loadIndexHealth } from "./index-health.ts";

/** A forge registry whose Tangled reader reports the given repo fields. */
function tangledForges(repoGet: Partial<Repo>): Forges {
	const github = fakeForge("github").provider;
	const tangled = fakeForge("tangled", { repoGet }).provider;
	return {
		providers: { github, tangled },
		reader: async (forge) => (forge === "github" ? github : tangled),
	};
}

const graphql = "POST https://api.github.com/graphql";
const repoFields = {
	stargazerCount: 15,
	forkCount: 2,
	pushedAt: "2026-12-15T06:59:17Z",
	issues: { totalCount: 1 },
	pullRequests: { totalCount: 3 },
};

describe("loadIndexHealth", () => {
	it("should read GitHub repos in one query and Tangled repos one by one", async () => {
		// Arrange
		const { forges } = fixtureForges({
			[graphql]: { status: 200, body: { data: { r0: repoFields } } },
		});

		// Act
		const health = await loadIndexHealth(forges, [githubProject, tangledProject]);

		// Assert
		expect(health.nodevu).toEqual({
			stars: 15,
			forks: 2,
			open_issues: 1,
			open_prs: 3,
			pushed_at: "2026-12-15T06:59:17Z",
		});
		expect(health["upvote.at-lexicons"]).toMatchObject({ stars: 2, forks: 0 });
	});

	it("should send no GraphQL query when no project is on GitHub", async () => {
		// Arrange
		const { forges, calls } = fixtureForges();

		// Act
		const health = await loadIndexHealth(forges, [tangledProject]);

		// Assert
		expect(Object.keys(health)).toEqual(["upvote.at-lexicons"]);
		expect(calls.some((call) => call.url.endsWith("/graphql"))).toBe(false);
	});

	it("should read no Tangled repo when every project is on GitHub", async () => {
		// Arrange
		const { forges } = fixtureForges({
			[graphql]: { status: 200, body: { data: { r0: repoFields } } },
		});

		// Act
		const health = await loadIndexHealth(forges, [githubProject]);

		// Assert
		expect(Object.keys(health)).toEqual(["nodevu"]);
	});

	it("should carry a Tangled repo's counts through when the forge reports them", async () => {
		// Act
		const health = await loadIndexHealth(
			tangledForges({
				stars: 5,
				forks: 1,
				openIssueCount: 2,
				openPullCount: 3,
				pushedAt: new Date("2026-12-01T00:00:00Z"),
			}),
			[tangledProject],
		);

		// Assert
		expect(health["upvote.at-lexicons"]).toEqual({
			stars: 5,
			forks: 1,
			open_issues: 2,
			open_prs: 3,
			pushed_at: "2026-12-01T00:00:00.000Z",
		});
	});

	it("should report null for the counts a Tangled repo doesn't carry", async () => {
		// Act
		const health = await loadIndexHealth(tangledForges({}), [tangledProject]);

		// Assert
		expect(health["upvote.at-lexicons"]).toEqual({
			stars: null,
			forks: null,
			open_issues: null,
			open_prs: null,
			pushed_at: null,
		});
	});
});
