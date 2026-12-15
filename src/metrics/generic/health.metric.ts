import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { asGitHub, repoCounts } from "../forge/counts.ts";
import { repoOf } from "../repo.ts";

export default defineMetric({
	id: "health",
	version: 1,
	title: "health",
	layer: "generic",
	view: "stat",
	ttl: { fresh: "15m", stale: "1d" },
	needs: ["repos.get"],
	applies: () => true,
	sources: (project) => [{ label: "Repository", url: project.repo }],
	// What a forge doesn't report is null, not zero.
	data: z.object({
		stars: z.number().nullable().default(null),
		forks: z.number().nullable().default(null),
		open_issues: z.number().nullable().default(null),
		open_prs: z.number().nullable().default(null),
		pushed_at: z.iso.datetime().nullable().default(null),
	}),
	async fetch({ project, forge, signal }) {
		// GitHub's REST repo read gives a combined open count, so counts come from one GraphQL read.
		if (project.forge === "github") {
			return repoCounts(asGitHub(forge), repoOf(forge, project), signal);
		}
		const repo = await forge.repos.get(repoOf(forge, project), { signal });
		return {
			stars: repo.stars,
			forks: repo.forks,
			open_issues: repo.openIssueCount,
			open_prs: repo.openPullCount,
			pushed_at: repo.pushedAt?.toISOString(),
		};
	},
});
