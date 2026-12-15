import type { GitHubProvider } from "forges/github";
import type { ForgeProvider, RepoRef } from "forges";

/** Narrows a reader to the GitHub provider, which alone has `graphql`. */
export function asGitHub(forge: ForgeProvider): GitHubProvider {
	if (forge.forge !== "github") throw new Error(`expected a GitHub provider, got ${forge.forge}`);
	return forge as GitHubProvider;
}

/** Repository counts GitHub only reports over GraphQL: REST gives a combined open count, not these. */
export interface RepoCounts {
	stars: number;
	forks: number;
	open_issues: number;
	open_prs: number;
	pushed_at: string | null;
}

interface RepoFields {
	stargazerCount: number;
	forkCount: number;
	pushedAt: string | null;
	issues: { totalCount: number };
	pullRequests: { totalCount: number };
}

function counts(fields: RepoFields): RepoCounts {
	return {
		stars: fields.stargazerCount,
		forks: fields.forkCount,
		open_issues: fields.issues.totalCount,
		open_prs: fields.pullRequests.totalCount,
		pushed_at: fields.pushedAt,
	};
}

const repoBody =
	"stargazerCount forkCount pushedAt issues(states: OPEN) { totalCount } pullRequests(states: OPEN) { totalCount }";

/** One repository's counts in a single GraphQL read (cost 1). */
export async function repoCounts(
	github: GitHubProvider,
	ref: RepoRef,
	signal?: AbortSignal,
): Promise<RepoCounts> {
	const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${repoBody} } }`;
	const data = await github.graphql<{ repository: RepoFields | null }>(
		query,
		{ owner: ref.owner, name: ref.name },
		{ signal },
	);
	if (!data.repository) throw new Error(`no GitHub repository ${ref.owner}/${ref.name}`);
	return counts(data.repository);
}

/**
 * Every repo's counts in one aliased GraphQL query (cost 1), keyed by the slug each ref is listed
 * under. A repo GitHub can't see is left out rather than failing the whole read.
 */
export async function orgCounts(
	github: GitHubProvider,
	repos: { slug: string; ref: RepoRef }[],
	signal?: AbortSignal,
): Promise<Record<string, RepoCounts>> {
	if (repos.length === 0) return {};
	const fields = repos
		.map(
			({ ref }, index) =>
				`r${index}: repository(owner: ${JSON.stringify(ref.owner)}, name: ${JSON.stringify(ref.name)}) { ${repoBody} }`,
		)
		.join("\n");
	const data = await github.graphql<Record<string, RepoFields | null>>(
		`query { ${fields} }`,
		undefined,
		{ signal },
	);
	const result: Record<string, RepoCounts> = {};
	repos.forEach(({ slug }, index) => {
		const repo = data[`r${index}`];
		if (repo) result[slug] = counts(repo);
	});
	return result;
}
