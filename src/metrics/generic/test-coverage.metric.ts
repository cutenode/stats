import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { readStatsData } from "../coverage/stats-data.ts";
import { repoOf } from "../repo.ts";

const pct = z.object({ pct: z.number() });

/**
 * The `total` block of istanbul's (and vitest's) json-summary report. Statements and branches are
 * optional: Rust repos write the shape from cargo-llvm-cov, which has lines and functions but no
 * statements, and no branch counts on stable Rust.
 */
const coverageSummary = z.object({
	total: z.object({
		statements: pct.optional(),
		branches: pct.optional(),
		functions: pct,
		lines: pct,
	}),
});

export default defineMetric({
	id: "test-coverage",
	version: 1,
	title: "test coverage",
	layer: "generic",
	view: "stat",
	ttl: { fresh: "1h", stale: "30d" },
	needs: ["contents.getFile"],
	applies: () => true,
	sources: (project) => [
		{ label: "coverage-summary.json on stats-data", url: `${project.repo}/tree/stats-data` },
	],
	// `available` is false until the repo's CI publishes coverage-summary.json to its stats-data branch.
	data: z.object({
		available: z.boolean(),
		statements: z.number().nullable(),
		branches: z.number().nullable(),
		functions: z.number().nullable(),
		lines: z.number().nullable(),
	}),
	async fetch({ project, forge, signal }) {
		const raw = await readStatsData(forge, repoOf(forge, project), "coverage-summary.json", signal);
		if (raw === null) {
			return { available: false, statements: null, branches: null, functions: null, lines: null };
		}
		const { total } = coverageSummary.parse(raw);
		return {
			available: true,
			statements: total.statements?.pct ?? null,
			branches: total.branches?.pct ?? null,
			functions: total.functions.pct,
			lines: total.lines.pct,
		};
	},
});
