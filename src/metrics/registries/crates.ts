import { z } from "zod";
import type { Downloads, ReleaseVersion } from "./npm.ts";

type Fetch = typeof fetch;

const api = "https://crates.io/api/v1";
// crates.io asks clients to identify themselves and to stay under one request per second.
const userAgent = "cutenode-stats (+https://github.com/cutenode/stats)";
const minIntervalMs = 1000;

const downloadsResponse = z.object({
	version_downloads: z.array(z.object({ date: z.string(), downloads: z.number() })),
	meta: z.object({
		extra_downloads: z.array(z.object({ date: z.string(), downloads: z.number() })).default([]),
	}),
});

const versionsResponse = z.object({
	versions: z.array(z.object({ num: z.string(), created_at: z.iso.datetime({ offset: true }) })),
});

function toDownloads(body: z.infer<typeof downloadsResponse>): Downloads {
	const byDay = new Map<string, number>();
	for (const entry of [...body.version_downloads, ...body.meta.extra_downloads]) {
		byDay.set(entry.date, (byDay.get(entry.date) ?? 0) + entry.downloads);
	}
	const daily = [...byDay.entries()]
		.map(([day, total]) => ({ day, total }))
		.toSorted((a, b) => a.day.localeCompare(b.day));
	return { daily, total: daily.reduce((sum, entry) => sum + entry.total, 0) };
}

/** Resolves after `ms`; the real gap between crates.io reads, injected in tests so they don't wait. */
export function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface CratesClientOptions {
	fetch: Fetch;
	/** Spaces requests out; injected in tests so they don't wait. */
	delay: (ms: number) => Promise<void>;
}

export interface CratesClient {
	downloads: (crate: string, signal?: AbortSignal) => Promise<Downloads>;
	versions: (crate: string, signal?: AbortSignal) => Promise<ReleaseVersion[]>;
}

/**
 * A crates.io reader that sends the required User-Agent and serializes its requests, leaving at
 * least {@link minIntervalMs} between them, as crates.io's data-access policy asks.
 */
export function createCratesClient(options: CratesClientOptions): CratesClient {
	const { fetch: fetchImpl, delay } = options;
	let queue: Promise<unknown> = Promise.resolve();

	async function get<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
		const result = queue.then(async () => {
			const response = await fetchImpl(`${api}${path}`, {
				headers: { "user-agent": userAgent, accept: "application/json" },
				signal,
			});
			if (!response.ok) throw new Error(`crates.io ${path}: ${response.status}`);
			return schema.parse(await response.json());
		});
		queue = result.then(
			() => delay(minIntervalMs),
			() => delay(minIntervalMs),
		);
		return result;
	}

	return {
		async downloads(crate, signal) {
			return toDownloads(
				await get(`/crates/${encodeURIComponent(crate)}/downloads`, downloadsResponse, signal),
			);
		},
		async versions(crate, signal) {
			const body = await get(
				`/crates/${encodeURIComponent(crate)}/versions`,
				versionsResponse,
				signal,
			);
			return body.versions.map((version) => ({
				version: version.num,
				published_at: version.created_at,
				prerelease: version.num.includes("-"),
			}));
		},
	};
}

const clients = new WeakMap<Fetch, CratesClient>();

/**
 * The client for a given fetch, reused so every crates.io read through the same fetch shares one
 * rate limit. In the Worker that's the global fetch, so all reads serialize together.
 */
export function cratesClientFor(fetchImpl: Fetch): CratesClient {
	let client = clients.get(fetchImpl);
	if (!client) {
		client = createCratesClient({ fetch: fetchImpl, delay: wait });
		clients.set(fetchImpl, client);
	}
	return client;
}

/** The crates.io page for a version. */
export function cratesUrl(crate: string, version: string): string {
	return `https://crates.io/crates/${crate}/${version}`;
}
