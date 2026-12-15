import { z } from "zod";
import type { Project } from "../../catalog.ts";
import type { Forges } from "../../forges.ts";
import { asGitHub, orgCounts } from "./counts.ts";
import { repoOf } from "../repo.ts";

/** The per-project stats the projects index carries, so a client needn't read each health metric. */
export const healthSummary = z.object({
	stars: z.number().nullable(),
	forks: z.number().nullable(),
	open_issues: z.number().nullable(),
	open_prs: z.number().nullable(),
	pushed_at: z.iso.datetime().nullable(),
});

export type HealthSummary = z.infer<typeof healthSummary>;

/**
 * Every project's health in as few reads as possible: one aliased GraphQL query for all the
 * GitHub repos, then a repo read each for the Tangled ones. A repo that can't be read is left
 * out, so the index still lists it without a summary.
 */
export async function loadIndexHealth(
	forges: Forges,
	projects: Project[],
	signal?: AbortSignal,
): Promise<Record<string, HealthSummary>> {
	const summaries: Record<string, HealthSummary> = {};

	const githubProjects = projects.filter((project) => project.forge === "github");
	if (githubProjects.length > 0) {
		const github = asGitHub(await forges.reader("github"));
		const refs = githubProjects.map((project) => ({
			slug: project.slug,
			ref: repoOf(github, project),
		}));
		Object.assign(summaries, await orgCounts(github, refs, signal));
	}

	const tangledProjects = projects.filter((project) => project.forge === "tangled");
	if (tangledProjects.length > 0) {
		const tangled = await forges.reader("tangled");
		await Promise.all(
			tangledProjects.map(async (project) => {
				const repo = await tangled.repos.get(repoOf(tangled, project), { signal });
				summaries[project.slug] = {
					stars: repo.stars ?? null,
					forks: repo.forks ?? null,
					open_issues: repo.openIssueCount ?? null,
					open_prs: repo.openPullCount ?? null,
					pushed_at: repo.pushedAt?.toISOString() ?? null,
				};
			}),
		);
	}

	return summaries;
}
