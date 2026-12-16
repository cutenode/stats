import type { ForgeProvider, RepoRef } from "forges";
import { z } from "zod";
import type { Project } from "../../catalog.ts";
import { defineMetric } from "../../metric.ts";
import { cratesClientFor, cratesUrl } from "../registries/crates.ts";
import { npmReleases, npmUrl } from "../registries/npm.ts";
import { repoOf } from "../repo.ts";

const item = z.object({
	version: z.string(),
	published_at: z.iso.datetime({ offset: true }).nullable(),
	prerelease: z.boolean(),
	url: z.string().nullable(),
	source: z.enum(["github", "tangled-tag", "npm", "crates"]),
});

type Item = z.infer<typeof item>;

/** Releases on GitHub, or tags on a forge that has no releases (Tangled). */
async function forgeReleases(
	forge: ForgeProvider,
	repo: RepoRef,
	signal: AbortSignal,
): Promise<Item[]> {
	const items: Item[] = [];
	if (forge.can("releases.list")) {
		for await (const release of forge.releases.list(repo, { signal })) {
			items.push({
				version: release.tag,
				published_at: release.publishedAt?.toISOString() ?? null,
				prerelease: release.isPrerelease,
				url: release.url ?? null,
				source: "github",
			});
		}
	} else if (forge.can("contents.tags")) {
		for await (const tag of forge.contents.tags(repo, { signal })) {
			items.push({
				version: tag.name,
				published_at: null,
				prerelease: tag.name.includes("-"),
				url: tag.url ?? null,
				source: "tangled-tag",
			});
		}
	}
	return items;
}

/** Published versions from the project's registry, where it has a package. */
async function registryReleases(
	project: Project,
	fetch: typeof globalThis.fetch,
	signal: AbortSignal,
): Promise<Item[]> {
	const pkg = project.packages[0];
	if (!pkg) return [];
	if (pkg.registry === "npm") {
		return (await npmReleases(pkg.name, { fetch, signal })).map((version) => ({
			...version,
			url: npmUrl(pkg.name, version.version),
			source: "npm" as const,
		}));
	}
	return (await cratesClientFor(fetch).versions(pkg.name, signal)).map((version) => ({
		...version,
		url: cratesUrl(pkg.name, version.version),
		source: "crates" as const,
	}));
}

function newestFirst(a: Item, b: Item): number {
	return (
		(b.published_at ? Date.parse(b.published_at) : 0) -
		(a.published_at ? Date.parse(a.published_at) : 0)
	);
}

export default defineMetric({
	id: "releases",
	version: 1,
	title: "releases",
	layer: "generic",
	view: "list",
	ttl: { fresh: "1h", stale: "7d" },
	needs: [],
	applies: () => true,
	sources: (project) => [{ label: "Releases", url: project.repo }],
	data: z.object({ items: z.array(item) }),
	async fetch({ project, forge, signal, fetch }) {
		const repo = repoOf(forge, project);
		const [fromForge, fromRegistry] = await Promise.all([
			forgeReleases(forge, repo, signal),
			registryReleases(project, fetch, signal),
		]);
		return { items: [...fromForge, ...fromRegistry].toSorted(newestFirst) };
	},
});
