import type { Cached } from "./cache.ts";

export type MetricStatus = "ok" | "stale" | "unsupported" | "error";

export interface Source {
	label: string;
	url: string;
}

/** A forges capability the metric needs and the level the project's forge has it at. */
export interface Unsupported {
	capability: string;
	level: false | "not_applicable";
}

/** The one shape every metric response has, whatever its data. */
export interface Envelope<T> {
	schema: "cutenode-stats/metric@1";
	project: string;
	metric: string;
	version: number;
	status: MetricStatus;
	fetched_at: string | null;
	fresh_until: string | null;
	stale_until: string | null;
	sources: Source[];
	notes: string[];
	unsupported: Unsupported | null;
	error: { message: string } | null;
	data: T | null;
}

export interface EnvelopeMeta {
	project: string;
	metric: string;
	version: number;
	sources: Source[];
	notes?: string[];
}

export function envelope<T>(meta: EnvelopeMeta, cached: Cached<T>): Envelope<T> {
	return {
		schema: "cutenode-stats/metric@1",
		project: meta.project,
		metric: meta.metric,
		version: meta.version,
		status: cached.status,
		fetched_at: cached.fetchedAt?.toISOString() ?? null,
		fresh_until: cached.freshUntil?.toISOString() ?? null,
		stale_until: cached.staleUntil?.toISOString() ?? null,
		sources: meta.sources,
		notes: meta.notes ?? [],
		unsupported: null,
		error: cached.error === null ? null : { message: cached.error },
		data: cached.data,
	};
}
