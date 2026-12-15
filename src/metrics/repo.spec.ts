import { github } from "forges/github";
import { describe, expect, it } from "vitest";
import type { Project } from "../catalog.ts";
import { repoOf } from "./repo.ts";

describe("repoOf", () => {
	const project: Omit<Project, "repo"> = {
		slug: "x",
		name: "x",
		description: null,
		listed: true,
		forge: "github",
		packages: [],
	};

	it("should read the repo from its URL", () => {
		expect(
			repoOf(github(), { ...project, repo: "https://github.com/cutenode/nodevu" }),
		).toMatchObject({
			owner: "cutenode",
			name: "nodevu",
		});
	});

	it("should refuse a URL on another forge", () => {
		expect(() =>
			repoOf(github(), { ...project, repo: "https://tangled.org/upvote.at/lexicons" }),
		).toThrow("https://tangled.org/upvote.at/lexicons isn't a github repo URL");
	});
});
