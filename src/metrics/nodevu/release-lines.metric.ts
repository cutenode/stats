import core from "@nodevu/core";
import { z } from "zod";
import { defineMetric } from "../../metric.ts";

const indexUrl = "https://nodejs.org/dist/index.json";
const scheduleUrl = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";

/** The phases of a supported line, as the table names them. Alpha and ended lines are left out. */
const supportedPhases = { start: "Current", lts: "Active LTS", maintenance: "Maintenance LTS" };

type SupportedPhase = keyof typeof supportedPhases;

function isSupported(phase: unknown): phase is SupportedPhase {
	return typeof phase === "string" && Object.hasOwn(supportedPhases, phase);
}

const cell = z.union([z.string(), z.number(), z.null()]);

export default defineMetric({
	id: "release-lines",
	version: 1,
	title: "Node.js release lines",
	layer: "enriched",
	view: "table",
	ttl: { fresh: "6h", stale: "7d" },
	needs: [],
	applies: (project) => project.slug === "nodevu",
	sources: () => [
		{ label: "Node.js release index", url: indexUrl },
		{ label: "Node.js release schedule", url: scheduleUrl },
	],
	data: z.object({ columns: z.array(z.string()), rows: z.array(z.array(cell)) }),
	// nodevu's own @nodevu/core reads both files and works out each line's phase on `now`.
	async fetch({ fetch, now, signal }) {
		const lines = await core({
			fetch: (url) => fetch(url, { signal }),
			now: now.toISOString(),
			urls: { index: indexUrl, schedule: scheduleUrl },
		});
		const rows = Object.entries(lines).flatMap(([line, { releases, support }]) => {
			const phase = support?.phases.current;
			// core lists a line's releases newest first.
			const [newest] = Object.entries(releases);
			if (!isSupported(phase) || !support || !newest) return [];
			const [version, release] = newest;
			return [
				[
					line,
					supportedPhases[phase],
					support.codename || null,
					version,
					release.releaseDate ?? null,
					support.phases.dates.end ?? null,
				],
			];
		});
		return { columns: ["Line", "Status", "Codename", "Newest", "Released", "End of life"], rows };
	},
});
