import type { Fixture } from "forges/testing";
import { fixtureFetch } from "forges/testing";
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import type { GitHubProvider, RepoRef } from "forges";
import { describe, expect, it } from "vitest";
import { asGitHub, orgCounts, repoCounts } from "./counts.ts";

const graphql = "POST https://api.github.com/graphql";
const ref = (name: string): RepoRef => ({
	forge: "github",
	instance: "github.com",
	owner: "cutenode",
	name,
});

function githubWith(response: Fixture["response"]) {
	const { fetch, calls } = fixtureFetch([], { [graphql]: response });
	return { provider: github({ fetch, readOnly: true }) as GitHubProvider, calls };
}

const repoFields = {
	stargazerCount: 15,
	forkCount: 2,
	pushedAt: "2026-12-15T06:59:17Z",
	issues: { totalCount: 1 },
	pullRequests: { totalCount: 3 },
};

describe("repoCounts", () => {
	it("should read one repo's counts from GraphQL", async () => {
		// Arrange
		const { provider } = githubWith({ status: 200, body: { data: { repository: repoFields } } });

		// Act
		const counts = await repoCounts(provider, ref("nodevu"));

		// Assert
		expect(counts).toEqual({
			stars: 15,
			forks: 2,
			open_issues: 1,
			open_prs: 3,
			pushed_at: "2026-12-15T06:59:17Z",
		});
	});

	it("should throw when GitHub can't see the repo", async () => {
		// Arrange
		const { provider } = githubWith({ status: 200, body: { data: { repository: null } } });

		// Act, Assert
		await expect(repoCounts(provider, ref("nope"))).rejects.toThrow(
			"no GitHub repository cutenode/nope",
		);
	});
});

describe("orgCounts", () => {
	it("should read every repo in one query, keyed by slug, dropping ones GitHub omits", async () => {
		// Arrange
		const { provider, calls } = githubWith({
			status: 200,
			body: { data: { r0: repoFields, r1: { ...repoFields, pushedAt: null }, r2: null } },
		});

		// Act
		const counts = await orgCounts(provider, [
			{ slug: "nodevu", ref: ref("nodevu") },
			{ slug: "honk", ref: ref("honk") },
			{ slug: "gone", ref: ref("gone") },
		]);

		// Assert
		expect(Object.keys(counts).toSorted()).toEqual(["honk", "nodevu"]);
		expect(counts.nodevu?.pushed_at).toBe("2026-12-15T06:59:17Z");
		expect(counts.honk?.pushed_at).toBeNull();
		expect(calls).toHaveLength(1);
	});

	it("should send no query for no repos", async () => {
		// Arrange
		const { provider, calls } = githubWith({ status: 200, body: { data: {} } });

		// Act
		const counts = await orgCounts(provider, []);

		// Assert
		expect(counts).toEqual({});
		expect(calls).toHaveLength(0);
	});
});

describe("asGitHub", () => {
	it("should return a GitHub provider unchanged", () => {
		const provider = github({ readOnly: true }) as GitHubProvider;
		expect(asGitHub(provider)).toBe(provider);
	});

	it("should refuse a provider on another forge", () => {
		expect(() => asGitHub(tangled({ readOnly: true }))).toThrow(
			"expected a GitHub provider, got tangled",
		);
	});
});
