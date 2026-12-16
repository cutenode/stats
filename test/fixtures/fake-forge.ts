import type {
	Actor,
	Comment,
	ForgeListing,
	ForgeProvider,
	Page,
	RateLimit,
	Release,
	Repo,
	RepoRef,
	Review,
	Tag,
	Thread,
	ThreadQuery,
} from "forges";
import { createRequestLogger } from "evlog";
import { NotFoundError } from "forges";
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import type { ForgeName, Project } from "../../src/catalog.ts";
import type { MetricContext } from "../../src/metric.ts";

export const repoRef = {
	forge: "github",
	instance: "github.com",
	owner: "cutenode",
	name: "nodevu",
} as const;

const pullThreadRef = {
	forge: "github",
	instance: "github.com",
	repo: repoRef,
	kind: "pull_request",
	number: "5",
} as const;

function listingOf<T>(page: Page<T>): ForgeListing<T> {
	return {
		warnings: [],
		page: async () => page,
		async *[Symbol.asyncIterator]() {
			yield* page.items;
		},
	};
}

export function actor(login: string): Actor {
	return { forge: "github", instance: "github.com", login, id: login, isBotHint: false };
}

/** A thread with the fields the scan reads, defaulting to an open issue. Its ref follows its kind. */
export function thread(overrides: Partial<Thread> & { number?: string } = {}): Thread {
	const { number, kind, ref, ...rest } = overrides;
	const resolvedKind = kind ?? "issue";
	const resolvedNumber = number ?? "1";
	return {
		ref: ref ?? {
			forge: "github",
			instance: "github.com",
			repo: repoRef,
			kind: resolvedKind,
			number: resolvedNumber,
		},
		kind: resolvedKind,
		title: "a thread",
		state: "open",
		isDraft: false,
		assignees: [],
		reviewers: [],
		labels: [],
		createdAt: new Date("2026-12-01T00:00:00Z"),
		raw: {},
		...rest,
	};
}

export function review(overrides: Partial<Review> = {}): Review {
	return {
		ref: { forge: "github", instance: "github.com", thread: pullThreadRef, id: "r1" },
		state: "commented",
		comments: false,
		raw: {},
		...overrides,
	};
}

export function comment(overrides: Partial<Comment> = {}): Comment {
	return {
		ref: { forge: "github", instance: "github.com", thread: pullThreadRef, id: "c1" },
		body: "a comment",
		raw: {},
		...overrides,
	};
}

export function release(overrides: Partial<Release> = {}): Release {
	return {
		ref: { forge: "github", instance: "github.com", repo: repoRef, id: "1" },
		tag: "v1.0.0",
		isDraft: false,
		isPrerelease: false,
		raw: {},
		...overrides,
	};
}

export function tag(overrides: Partial<Tag> = {}): Tag {
	return { name: "v1.0.0", sha: "abc1234", raw: {}, ...overrides };
}

export interface FakeForgeOptions {
	/** Pages returned by `threads.list`, in order; later pages are reached by their predecessor's cursor. */
	pages?: Page<Thread>[];
	/** Return a `304` for a conditional first-page read. */
	notModified?: boolean;
	/** Make `threads.list` reject, to exercise a failed scan. */
	listError?: Error;
	reviews?: Review[];
	comments?: Comment[];
	releases?: Release[];
	tags?: Tag[];
	can?: (verb: string) => boolean;
	rateLimits?: RateLimit[];
	/** Fields `repos.get` reports, over a minimal public repo. */
	repoGet?: Partial<Repo>;
	/** Files `contents.getFile` serves as UTF-8 JSON, keyed by path; anything else is Not Found. */
	files?: Record<string, unknown>;
	/** When set, `contents.getFile` throws this instead, to exercise non-404 errors. */
	getFileThrows?: Error;
}

export interface FakeForge {
	provider: ForgeProvider;
	/** Every query `threads.list` was called with, to check pagination and revalidation. */
	listQueries: ThreadQuery[];
}

/**
 * A provider that answers `threads.list`, `threads.reviews` and `threads.comments` from the
 * given data, built on a real provider so it's a complete `ForgeProvider`.
 */
export function fakeForge(forge: ForgeName = "github", options: FakeForgeOptions = {}): FakeForge {
	const base = forge === "github" ? github({ readOnly: true }) : tangled({ readOnly: true });
	const pages = options.pages ?? [];
	const listQueries: ThreadQuery[] = [];

	const list = (_repo: RepoRef, query: ThreadQuery = {}): ForgeListing<Thread> => {
		listQueries.push(query);
		if (options.listError) throw options.listError;
		if (options.notModified && query.cursor?.etag) {
			return listingOf({ items: [], notModified: true });
		}
		const index = query.cursor?.token ? Number(query.cursor.token) : 0;
		return listingOf(pages[index] ?? { items: [] });
	};

	const repo: Repo = {
		ref: repoRef,
		visibility: "public",
		isFork: false,
		isArchived: false,
		topics: [],
		raw: {},
		...options.repoGet,
	};
	const provider: ForgeProvider = {
		...base,
		threads: {
			...base.threads,
			list,
			reviews: () => listingOf({ items: options.reviews ?? [] }),
			comments: () => listingOf({ items: options.comments ?? [] }),
		},
		repos: { ...base.repos, get: async () => repo },
		releases: { ...base.releases, list: () => listingOf({ items: options.releases ?? [] }) },
		contents: {
			...base.contents,
			tags: () => listingOf({ items: options.tags ?? [] }),
			getFile: async (_repo, path) => {
				if (options.getFileThrows) throw options.getFileThrows;
				const body = options.files?.[path];
				if (body === undefined) throw new NotFoundError(`${path} not found`, 404, "");
				return { path, encoding: "utf-8", content: JSON.stringify(body) };
			},
		},
		can: options.can ?? (() => true),
		rateLimits: () => options.rateLimits ?? [],
	};
	return { provider, listQueries };
}

export const githubProject: Project = {
	slug: "nodevu",
	name: "nodevu",
	description: null,
	listed: true,
	forge: "github",
	repo: "https://github.com/cutenode/nodevu",
	packages: [],
};

export const tangledProject: Project = {
	slug: "upvote.at-lexicons",
	name: "lexicons",
	description: null,
	listed: true,
	forge: "tangled",
	repo: "https://tangled.org/upvote.at/lexicons",
	packages: [],
};

/** A metric context wired to a fake forge and a real cache, with the background work it schedules. */
export function metricContext(
	cache: Cache,
	provider: ForgeProvider,
	now: Date,
	project: Project = githubProject,
	fetchImpl: typeof fetch = fetch,
): { ctx: MetricContext; pending: Promise<unknown>[] } {
	const pending: Promise<unknown>[] = [];
	return {
		pending,
		ctx: {
			project,
			forge: provider,
			cache,
			waitUntil: (promise) => pending.push(promise),
			log: createRequestLogger({}),
			signal: new AbortController().signal,
			now,
			fetch: fetchImpl,
		},
	};
}
