import type { ForgeProvider, RepoRef, Thread } from "forges";
import { z } from "zod";
import { cached, cacheKey, type Ttl } from "../../cache.ts";
import type { MetricContext } from "../../metric.ts";

/** The thread fields every forge metric is rebuilt from. Times are ISO strings so they cache as JSON. */
export const threadRecord = z.object({
	kind: z.enum(["issue", "pull_request"]),
	number: z.string(),
	title: z.string(),
	url: z.string().nullable(),
	author: z.string().nullable(),
	authorAssociation: z.string().nullable(),
	isDraft: z.boolean(),
	createdAt: z.iso.datetime(),
	closedAt: z.iso.datetime().nullable(),
	mergedAt: z.iso.datetime().nullable(),
	stateReason: z.string().nullable(),
	commentCount: z.number().nullable(),
});

export type ThreadRecord = z.infer<typeof threadRecord>;

export const threadScan = z.object({
	/** First-page validator, for a free `304` revalidation on refresh. Null where the forge has none. */
	etag: z.string().nullable(),
	records: z.array(threadRecord),
});

export type ThreadScan = z.infer<typeof threadScan>;

/** The scan is listed once per repo and shared by every forge metric, so its window covers them all. */
const scanTtl: Ttl = { fresh: "1h", stale: "7d" };
const scanVersion = 1;

function toRecord(thread: Thread): ThreadRecord | null {
	if (thread.createdAt === undefined) return null;
	if (thread.kind !== "issue" && thread.kind !== "pull_request") return null;
	return {
		kind: thread.kind,
		number: thread.ref.number,
		title: thread.title,
		url: thread.url ?? null,
		author: thread.author?.login ?? null,
		authorAssociation: thread.authorAssociation ?? null,
		isDraft: thread.isDraft,
		createdAt: thread.createdAt.toISOString(),
		closedAt: thread.closedAt?.toISOString() ?? null,
		mergedAt: thread.mergedAt?.toISOString() ?? null,
		stateReason: thread.stateReason ?? null,
		commentCount: thread.commentCount ?? null,
	};
}

/**
 * Lists every issue and pull request once, newest activity first, so one `304` on the first page
 * means nothing changed and the previous records stand. On a change it re-reads from page one.
 */
async function loadScan(
	forge: ForgeProvider,
	repo: RepoRef,
	previous: ThreadScan | null,
	signal: AbortSignal,
): Promise<ThreadScan> {
	const query = { state: "all", sort: "updated", direction: "desc", perPage: 100, signal } as const;
	const first = await forge.threads
		.list(repo, previous?.etag ? { ...query, cursor: { etag: previous.etag } } : query)
		.page();
	if (first.notModified && previous) return previous;

	const records: ThreadRecord[] = [];
	for (const item of first.items) {
		const record = toRecord(item);
		if (record) records.push(record);
	}
	let cursor = first.cursor;
	while (cursor) {
		const page = await forge.threads.list(repo, { ...query, cursor }).page();
		for (const item of page.items) {
			const record = toRecord(item);
			if (record) records.push(record);
		}
		cursor = page.cursor;
	}
	return { etag: first.etag ?? null, records };
}

/** The budget left on each forge resource, without a request, for the wide event. */
function budget(forge: ForgeProvider): Record<string, number> {
	const left: Record<string, number> = {};
	for (const limit of forge.rateLimits()) {
		if (limit.remaining !== undefined) left[limit.resource ?? "default"] = limit.remaining;
	}
	return left;
}

/**
 * The cached thread scan for a project's repo. Shared by backlog, activity and waiting, so they
 * cost one listing between them. Throws when there's no data to render, which the metric turns
 * into an error envelope.
 */
export async function scanThreads(ctx: MetricContext, repo: RepoRef): Promise<ThreadScan> {
	const result = await cached<ThreadScan>({
		cache: ctx.cache,
		key: cacheKey("threads", scanVersion, ctx.project.slug),
		ttl: scanTtl,
		now: ctx.now,
		log: ctx.log,
		waitUntil: ctx.waitUntil,
		load: async (previous) => {
			const scan = await loadScan(ctx.forge, repo, previous, ctx.signal);
			ctx.log.set({ forgeBudget: { [ctx.project.forge]: budget(ctx.forge) } });
			return scan;
		},
	});
	if (result.data === null) throw new Error(`the thread scan is unavailable: ${result.error}`);
	return result.data;
}
