import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { scanThreads } from "../forge/scan.ts";
import { dailySeries, timezone } from "../forge/series.ts";
import { repoOf } from "../repo.ts";

/** How many days of opened and closed counts the series carries. */
const windowDays = 90;

export default defineMetric({
	id: "activity",
	version: 1,
	title: "activity",
	layer: "generic",
	view: "timeseries",
	ttl: { fresh: "1h", stale: "7d" },
	needs: ["threads.list"],
	applies: () => true,
	sources: (project) => [{ label: "Issues and pull requests", url: project.repo }],
	data: z.object({
		timezone: z.string(),
		method: z.literal("rebuilt"),
		daily: z.array(
			z.object({
				day: z.string(),
				issues_opened: z.number(),
				prs_opened: z.number(),
				completed: z.number(),
				not_planned: z.number(),
				other_closed: z.number(),
				merged: z.number(),
				closed_unmerged: z.number(),
			}),
		),
	}),
	async fetch(ctx) {
		const { records } = await scanThreads(ctx, repoOf(ctx.forge, ctx.project));
		return {
			timezone,
			method: "rebuilt" as const,
			daily: dailySeries(records, windowDays, ctx.now),
		};
	},
});
