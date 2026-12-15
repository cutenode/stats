import type { ForgeProvider, RepoRef, ThreadRef } from "forges";
import { z } from "zod";
import { defineMetric, type MetricContext } from "../../metric.ts";
import { scanThreads, type ThreadRecord } from "../forge/scan.ts";
import { ageDays, isMaintainer, waitingCandidates } from "../forge/series.ts";
import { repoOf } from "../repo.ts";

/** How many of the oldest waiting pull requests to inspect, as the fastmcp status page does. */
const limit = 5;

const item = z.object({
	number: z.number(),
	title: z.string(),
	url: z.string().nullable(),
	author: z.string().nullable(),
	age_days: z.number(),
	comments: z.number().nullable(),
	/** Null where the forge has no reviews (Tangled). */
	reviews: z.number().nullable(),
	first_maintainer_response_at: z.iso.datetime().nullable(),
});

function earlier(a: string | null, b: string): string {
	return a === null || Date.parse(b) < Date.parse(a) ? b : a;
}

/**
 * The review and comment detail for one waiting pull request. Reviews and comments are read only
 * where the forge supports them, so Tangled (no reviews) reports `reviews: null`.
 */
async function inspect(
	ctx: MetricContext,
	repo: RepoRef,
	record: ThreadRecord,
): Promise<z.infer<typeof item>> {
	const forge: ForgeProvider = ctx.forge;
	const ref: ThreadRef = {
		forge: repo.forge,
		instance: repo.instance,
		repo,
		kind: "pull_request",
		number: record.number,
	};

	let reviews: number | null = null;
	let firstResponse: string | null = null;
	if (forge.can("threads.reviews")) {
		reviews = 0;
		for await (const review of forge.threads.reviews(ref, { signal: ctx.signal })) {
			reviews += 1;
			if (review.submittedAt && review.author?.login !== record.author) {
				firstResponse = earlier(firstResponse, review.submittedAt.toISOString());
			}
		}
	}

	let comments: number | null = record.commentCount;
	if (forge.can("threads.comments", "pull_request")) {
		comments = 0;
		for await (const comment of forge.threads.comments(ref, { signal: ctx.signal })) {
			comments += 1;
			const byMaintainer = isMaintainer(comment.authorAssociation ?? null);
			if (byMaintainer && comment.createdAt && comment.author?.login !== record.author) {
				firstResponse = earlier(firstResponse, comment.createdAt.toISOString());
			}
		}
	}

	return {
		number: Number(record.number),
		title: record.title,
		url: record.url,
		author: record.author,
		age_days: ageDays(record.createdAt, ctx.now),
		comments,
		reviews,
		first_maintainer_response_at: firstResponse,
	};
}

export default defineMetric({
	id: "waiting",
	version: 1,
	title: "waiting on us",
	layer: "generic",
	view: "list",
	ttl: { fresh: "30m", stale: "1d" },
	needs: ["threads.list"],
	applies: () => true,
	sources: (project) => [{ label: "Open pull requests", url: project.repo }],
	data: z.object({ items: z.array(item) }),
	async fetch(ctx) {
		const repo = repoOf(ctx.forge, ctx.project);
		const { records } = await scanThreads(ctx, repo);
		const items = await Promise.all(
			waitingCandidates(records, limit).map((record) => inspect(ctx, repo, record)),
		);
		return { items };
	},
});
