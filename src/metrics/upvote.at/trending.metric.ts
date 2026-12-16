import { z } from "zod";
import { defineMetric } from "../../metric.ts";
import { userAgent } from "../user-agent.ts";

/** upvote.at's HappyView instance, which indexes every public at.upvote.signal record. */
const happyView = "https://happyview.upvote.at";
const windowDays = 30;
const topItems = 10;
/** getSignals' largest page. */
const pageSize = 100;
/** A bound on one refresh's reads: 5,000 signals. upvote.at has under 100 today. */
const maxPages = 50;
const dayMs = 24 * 60 * 60 * 1000;

const signalsPage = z.object({
	records: z.array(
		z
			.object({
				uri: z.string().regex(/^at:\/\/[^/]+\//),
				subject: z.string(),
				createdAt: z.iso.datetime({ offset: true }),
			})
			// createdAt can carry any offset and nanoseconds, so compare instants rather than strings.
			.transform((record) => ({ ...record, at: Date.parse(record.createdAt) })),
	),
	cursor: z.string().nullish(),
});

type Signal = z.output<typeof signalsPage>["records"][number];

/** The account that wrote a signal: the DID in its at:// URI. */
function accountOf(signal: Signal): string {
	return signal.uri.slice("at://".length, signal.uri.indexOf("/", "at://".length));
}

const earlier = (a: Signal, b: Signal): Signal => (b.at < a.at ? b : a);
const later = (a: Signal, b: Signal): Signal => (b.at > a.at ? b : a);

export default defineMetric({
	id: "trending",
	version: 1,
	title: "trending links",
	layer: "enriched",
	view: "list",
	ttl: { fresh: "30m", stale: "7d" },
	needs: [],
	applies: (project) => project.slug === "upvote.at",
	sources: () => [
		{
			label: "at.upvote.getSignals on upvote.at's HappyView",
			url: `${happyView}/xrpc/at.upvote.getSignals`,
		},
	],
	data: z.object({
		window_days: z.number(),
		signals: z.number(),
		accounts: z.number(),
		items: z.array(
			z.object({
				subject: z.string(),
				url: z.string(),
				accounts: z.number(),
				signals: z.number(),
				latest_at: z.string(),
			}),
		),
	}),
	// getSignals has no time filter and its pages aren't strictly newest first, so this reads every
	// page, up to maxPages, and keeps the window's signals. A link's upvote.at page is keyed by its
	// submission, the subject's earliest signal, which can be older than the window.
	async fetch({ fetch, now, signal, log }) {
		const signals: Signal[] = [];
		let cursor: string | null | undefined;
		for (let page = 0; page < maxPages; page++) {
			const url = new URL("/xrpc/at.upvote.getSignals", happyView);
			url.searchParams.set("limit", String(pageSize));
			if (cursor) url.searchParams.set("cursor", cursor);
			const response = await fetch(url, { signal, headers: { "user-agent": userAgent } });
			if (!response.ok) throw new Error(`${url} answered ${response.status}`);
			const body = signalsPage.parse(await response.json());
			signals.push(...body.records);
			cursor = body.cursor;
			if (!cursor) break;
		}
		if (cursor) log.set({ trending: { truncated: true, signals: signals.length } });

		const since = now.getTime() - windowDays * dayMs;
		const items = [...Map.groupBy(signals, (item) => item.subject)].flatMap(([subject, all]) => {
			const recent = all.filter((item) => item.at >= since);
			if (recent.length === 0) return [];
			const submission = all.reduce(earlier);
			return [
				{
					subject,
					url: `https://upvote.at/link/${encodeURIComponent(submission.uri)}`,
					accounts: new Set(recent.map(accountOf)).size,
					signals: recent.length,
					latest_at: new Date(recent.reduce(later).at).toISOString(),
					recent,
				},
			];
		});
		const recent = items.flatMap((item) => item.recent);
		return {
			window_days: windowDays,
			signals: recent.length,
			accounts: new Set(recent.map(accountOf)).size,
			items: items
				.toSorted((a, b) => b.accounts - a.accounts || b.latest_at.localeCompare(a.latest_at))
				.slice(0, topItems)
				.map(({ recent: _recent, ...item }) => item),
		};
	},
});
