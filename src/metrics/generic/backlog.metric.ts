import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { scanThreads } from "../forge/scan.ts";
import { ageSnapshot, dayOf, timezone } from "../forge/series.ts";
import { repoOf } from "../repo.ts";

const buckets = z.object({
	open: z.number(),
	lt_7d: z.number(),
	d7_30: z.number(),
	d30_90: z.number(),
	gt_90d: z.number(),
});

export default defineMetric({
	id: "backlog",
	version: 1,
	title: "backlog",
	layer: "generic",
	view: "timeseries",
	ttl: { fresh: "1h", stale: "7d" },
	needs: ["threads.list"],
	applies: () => true,
	sources: (project) => [{ label: "Issues and pull requests", url: project.repo }],
	// One snapshot of what's open now, split by age. cutenode.io keeps snapshots for the trend.
	data: z.object({
		timezone: z.string(),
		method: z.literal("rebuilt"),
		samples: z.array(z.object({ day: z.string(), issues: buckets, prs: buckets })),
	}),
	async fetch(ctx) {
		const { records } = await scanThreads(ctx, repoOf(ctx.forge, ctx.project));
		const snapshot = ageSnapshot(records, ctx.now);
		return {
			timezone,
			method: "rebuilt" as const,
			samples: [{ day: dayOf(ctx.now.toISOString()), issues: snapshot.issues, prs: snapshot.prs }],
		};
	},
});
