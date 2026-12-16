import { namespaceRef, type ForgeProvider, type RepoRef } from "forges";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

export type ForgeName = "github" | "tangled";

export interface Package {
	registry: "npm" | "crates";
	name: string;
	url: string;
}

export interface Project {
	/** cutenode.io's file name for listed projects, the repo name otherwise. */
	slug: string;
	name: string;
	description: string | null;
	/** Whether cutenode.io lists it. */
	listed: boolean;
	forge: ForgeName;
	repo: string;
	packages: Package[];
}

export const org = "cutenode";
export const site: RepoRef = {
	forge: "github",
	instance: "github.com",
	owner: org,
	name: "cutenode.io",
};
const projectsDir = "src/content/projects";

/** A project URL. These become envelope `sources`, which cutenode.io renders as links. */
const webUrl = z.url({ protocol: /^https?$/ });

/** The frontmatter fields the catalog reads. cutenode.io's content schema validates the rest. */
const frontmatter = z.object({
	name: z.string(),
	description: z.string().optional(),
	forge: z.enum(["github", "tangled"]),
	repo: webUrl,
	package: webUrl.optional(),
});

/**
 * Every project: the ones cutenode.io lists, from its project files on main, then every other
 * public repo in the GitHub org. A listed project keeps its slug when an org repo shares it.
 */
export async function loadCatalog(github: ForgeProvider): Promise<Project[]> {
	const files: string[] = [];
	for await (const entry of github.contents.tree(site, { path: projectsDir })) {
		if (entry.type === "file" && entry.path.endsWith(".md")) files.push(entry.path);
	}
	const listed = await Promise.all(
		files.map(async (file) => {
			const { content } = await github.contents.getFile(site, `${projectsDir}/${file}`, {
				as: "text",
			});
			return parseProjectFile(file.slice(0, -".md".length), String(content));
		}),
	);

	const bySlug = new Map(listed.map((project) => [project.slug, project]));
	const listedRepos = new Set(listed.map((project) => project.repo.toLowerCase()));
	for await (const repo of github.repos.byOwner(namespaceRef(github, org))) {
		const url = `https://github.com/${org}/${repo.ref.name}`;
		const isListed = listedRepos.has(url.toLowerCase()) || bySlug.has(repo.ref.name);
		if (repo.visibility !== "public" || isListed) continue;
		bySlug.set(repo.ref.name, {
			slug: repo.ref.name,
			name: repo.ref.name,
			description: repo.description ?? null,
			listed: false,
			forge: "github",
			repo: url,
			packages: [],
		});
	}
	return [...bySlug.values()].toSorted((a, b) => a.slug.localeCompare(b.slug));
}

export function parseProjectFile(slug: string, text: string): Project {
	const yaml = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
	if (yaml === undefined) throw new Error(`${slug}.md has no frontmatter`);
	const fields = frontmatter.parse(parseYaml(yaml));
	return {
		slug,
		name: fields.name,
		description: fields.description ?? null,
		listed: true,
		forge: fields.forge,
		repo: fields.repo,
		packages: fields.package ? [parsePackage(fields.package)] : [],
	};
}

const packageUrls = [
	{
		registry: "npm",
		pattern: /^https:\/\/(?:www\.)?npmjs\.com\/package\/((?:@[^/]+\/)?[^/]+)\/?$/,
	},
	{ registry: "crates", pattern: /^https:\/\/crates\.io\/crates\/([^/]+)\/?$/ },
] as const;

export function parsePackage(url: string): Package {
	for (const { registry, pattern } of packageUrls) {
		const name = pattern.exec(url)?.[1];
		if (name) return { registry, name: decodeURIComponent(name), url };
	}
	throw new Error(`${url} isn't an npm or crates.io package page`);
}
