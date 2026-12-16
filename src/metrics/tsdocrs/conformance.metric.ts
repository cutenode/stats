import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { readStatsData } from "../coverage/stats-data.ts";
import { repoOf } from "../repo.ts";

/**
 * The fields of tsdocrs's bench `accuracy` report that the metric surfaces: how tsdocrs does on
 * TSDoc's own Jest suite at microsoft/tsdoc's default branch, as of the last nightly run.
 */
const accuracyReport = z.object({
	commit: z.string(),
	date: z.string(),
	tests: z.object({ passed: z.number(), total: z.number() }),
	snapshots: z.object({ matched: z.number(), total: z.number() }),
});

export default defineMetric({
	id: "conformance",
	version: 1,
	title: "TSDoc conformance",
	layer: "enriched",
	view: "stat",
	ttl: { fresh: "1h", stale: "30d" },
	needs: ["contents.getFile"],
	applies: (project) => project.slug === "tsdocrs",
	sources: (project) => [
		{ label: "conformance.json on stats-data", url: `${project.repo}/tree/stats-data` },
		{ label: "TSDoc's tests", url: "https://github.com/microsoft/tsdoc" },
	],
	// `available` is false until tsdocrs's nightly bench publishes conformance.json.
	data: z.object({
		available: z.boolean(),
		passed: z.number().nullable(),
		total: z.number().nullable(),
		percent: z.number().nullable(),
		snapshots_matched: z.number().nullable(),
		snapshots_total: z.number().nullable(),
		upstream_commit: z.string().nullable(),
		upstream_date: z.string().nullable(),
	}),
	async fetch({ project, forge, signal }) {
		const raw = await readStatsData(forge, repoOf(forge, project), "conformance.json", signal);
		if (raw === null) {
			return {
				available: false,
				passed: null,
				total: null,
				percent: null,
				snapshots_matched: null,
				snapshots_total: null,
				upstream_commit: null,
				upstream_date: null,
			};
		}
		const { commit, date, tests, snapshots } = accuracyReport.parse(raw);
		return {
			available: true,
			passed: tests.passed,
			total: tests.total,
			percent: tests.total ? Math.floor((10_000 * tests.passed) / tests.total) / 100 : 100,
			snapshots_matched: snapshots.matched,
			snapshots_total: snapshots.total,
			upstream_commit: commit,
			upstream_date: date,
		};
	},
});
