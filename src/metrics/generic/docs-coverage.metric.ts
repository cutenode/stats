import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { readStatsData } from "../coverage/stats-data.ts";
import { repoOf } from "../repo.ts";

/** The fields of docov's JSON report that the metric surfaces. */
const docovReport = z.object({
	documented: z.number(),
	total: z.number(),
	percent: z.number(),
});

export default defineMetric({
	id: "docs-coverage",
	version: 1,
	title: "docs coverage",
	layer: "generic",
	view: "stat",
	ttl: { fresh: "1h", stale: "30d" },
	needs: ["contents.getFile"],
	applies: () => true,
	sources: (project) => [
		{ label: "docov.json on stats-data", url: `${project.repo}/tree/stats-data` },
	],
	// `available` is false until the repo's CI publishes docov.json to its stats-data branch.
	data: z.object({
		available: z.boolean(),
		percent: z.number().nullable(),
		documented: z.number().nullable(),
		total: z.number().nullable(),
	}),
	async fetch({ project, forge, signal }) {
		const raw = await readStatsData(forge, repoOf(forge, project), "docov.json", signal);
		if (raw === null) return { available: false, percent: null, documented: null, total: null };
		const report = docovReport.parse(raw);
		return {
			available: true,
			percent: report.percent,
			documented: report.documented,
			total: report.total,
		};
	},
});
