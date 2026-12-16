import type { RequestLogger } from "evlog";
import type { ForgeProvider, ForgeVerb } from "forges";
import type { z } from "zod";
import type { Ttl } from "./cache.ts";
import type { Source } from "./envelope.ts";
import type { Project } from "./catalog.ts";

/** How cutenode.io draws a metric when it has no component of its own for it. */
export type MetricView = "stat" | "timeseries" | "table" | "list";

export interface MetricContext {
	project: Project;
	forge: ForgeProvider;
	/** The read-through cache, for metrics that share an upstream read across projects or metrics. */
	cache: Cache;
	waitUntil: (promise: Promise<unknown>) => void;
	log: RequestLogger;
	signal: AbortSignal;
	/** The current time, so a metric's time-relative fields are testable. */
	now: Date;
	/** For registry reads that don't go through a forge; the global fetch in the Worker. */
	fetch: typeof fetch;
}

/**
 * One metric, generic or enriched. Generic ones test the project's shape in `applies`;
 * enriched ones name a project there. Each lives in its own `*.metric.ts` file under
 * `src/metrics/`, and `scripts/gen-metrics.ts` collects them.
 */
export interface Metric<Schema extends z.ZodType = z.ZodType> {
	id: string;
	/** Bumped on a breaking change to `data`. It's part of the cache key. */
	version: number;
	title: string;
	layer: "generic" | "enriched";
	view: MetricView;
	ttl: Ttl;
	/** forges operations the metric reads. A project whose forge can't do one gets `unsupported`. */
	needs: ForgeVerb[];
	applies: (project: Project) => boolean;
	sources: (project: Project) => Source[];
	data: Schema;
	fetch: (context: MetricContext) => Promise<z.input<Schema>>;
}

export function defineMetric<Schema extends z.ZodType>(metric: Metric<Schema>): Metric<Schema> {
	return metric;
}
