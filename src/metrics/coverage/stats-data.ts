import { NotFoundError, type ForgeProvider, type RepoRef } from "forges";

/** The branch each repo's CI commits its coverage reports to, by convention. */
export const dataBranch = "stats-data";

/**
 * Reads and parses a JSON file from a repo's `stats-data` branch, or returns null when the branch
 * or file isn't there, so a repo that hasn't opted in reports no data rather than an error.
 */
export async function readStatsData(
	forge: ForgeProvider,
	repo: RepoRef,
	path: string,
	signal: AbortSignal,
): Promise<unknown | null> {
	try {
		const file = await forge.contents.getFile(repo, path, {
			ref: dataBranch,
			as: "text",
			metadata: false,
			signal,
		});
		return JSON.parse(String(file.content)) as unknown;
	} catch (error) {
		if (error instanceof NotFoundError) return null;
		throw error;
	}
}
