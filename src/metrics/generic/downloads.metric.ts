import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { cratesClientFor } from "../registries/crates.ts";
import { npmDownloads } from "../registries/npm.ts";

/** How many days of daily downloads to show. npm keeps 18 months; this is a year. */
const windowDays = 365;

/**
 * npm processes a day's downloads once, shortly after UTC midnight, so an entry is fresh until the
 * next 01:00 UTC, when the new day's data can exist.
 */
export function until0100Utc(fetchedAt: Date): Date {
	const next = new Date(fetchedAt);
	next.setUTCHours(1, 0, 0, 0);
	if (next <= fetchedAt) next.setUTCDate(next.getUTCDate() + 1);
	return next;
}

export default defineMetric({
	id: "downloads",
	version: 1,
	title: "downloads",
	layer: "generic",
	view: "timeseries",
	ttl: { fresh: until0100Utc, stale: "7d" },
	needs: [],
	applies: (project) => project.packages.length > 0,
	sources: (project) =>
		project.packages.map((pkg) => ({
			label: pkg.registry === "npm" ? "npm" : "crates.io",
			url: pkg.url,
		})),
	data: z.object({
		registry: z.enum(["npm", "crates"]),
		package: z.string(),
		daily: z.array(z.object({ day: z.string(), total: z.number() })),
		total: z.number(),
	}),
	async fetch({ project, now, signal, fetch }) {
		const pkg = project.packages[0];
		if (!pkg) throw new Error(`${project.slug} has no package`);
		if (pkg.registry === "npm") {
			const downloads = await npmDownloads(pkg.name, windowDays, now, { fetch, signal });
			return { registry: "npm" as const, package: pkg.name, ...downloads };
		}
		const downloads = await cratesClientFor(fetch).downloads(pkg.name, signal);
		return { registry: "crates" as const, package: pkg.name, ...downloads };
	},
});
