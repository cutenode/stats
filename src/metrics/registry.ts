import { isUnsupported } from "forges";
import type { Project } from "../catalog.ts";
import type { Unsupported } from "../envelope.ts";
import type { Forges } from "../forges.ts";
import type { Metric, MetricView } from "../metric.ts";

export interface MetricSummary {
	id: string;
	layer: Metric["layer"];
	version: number;
	view: MetricView;
	title: string;
	href: string;
	schema: string;
}

export function schemaPath(metric: Metric): string {
	return `/v1/schemas/${metric.id}@${metric.version}.json`;
}

export function summary(project: Project, metric: Metric): MetricSummary {
	return {
		id: metric.id,
		layer: metric.layer,
		version: metric.version,
		view: metric.view,
		title: metric.title,
		href: `/v1/projects/${encodeURIComponent(project.slug)}/${metric.id}`,
		schema: schemaPath(metric),
	};
}

/** The first operation the metric needs that the project's forge can't do, if any. */
export function unsupportedNeed(
	metric: Metric,
	project: Project,
	forges: Forges,
): Unsupported | null {
	const provider = forges.providers[project.forge];
	for (const capability of metric.needs) {
		const level = provider.support(capability);
		if (isUnsupported(level))
			return { capability, level: level === "not_applicable" ? level : false };
	}
	return null;
}

/** Ids every metric file must keep unique, since the routes and cache keys are keyed by id. */
export function duplicateIds(metrics: Metric[]): string[] {
	const seen = new Set<string>();
	return metrics.flatMap((metric) =>
		seen.has(metric.id) ? [metric.id] : (seen.add(metric.id), []),
	);
}
