import type { ForgeProvider, RepoRef } from "forges";
import type { Project } from "../catalog.ts";

/** The project's repo as a forges ref, read from its URL by the forge that hosts it. */
export function repoOf(forge: ForgeProvider, project: Project): RepoRef {
	const parsed = forge.parseUrl(project.repo);
	if (!parsed) throw new Error(`${project.repo} isn't a ${forge.forge} repo URL`);
	return parsed.repo;
}
