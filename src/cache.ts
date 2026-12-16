import { createLogger, type RequestLogger } from "evlog";

export type Duration = `${number}${"s" | "m" | "h" | "d"}`;

/**
 * How long an entry stays fresh: a fixed span from when it was fetched, or a function of that
 * time returning the instant it goes stale (for data that refreshes on a clock, like npm's daily
 * download totals that land shortly after UTC midnight).
 */
export type FreshWindow = Duration | ((fetchedAt: Date) => Date);

/** How long an entry is served as is, and how long it may be served while a refresh runs. */
export interface Ttl {
	fresh: FreshWindow;
	stale: Duration;
}

/** The instant an entry fetched at `fetchedAt` stops being fresh. */
export function freshUntilOf(fresh: FreshWindow, fetchedAt: Date): Date {
	if (typeof fresh === "function") return fresh(fetchedAt);
	return new Date(fetchedAt.getTime() + seconds(fresh) * 1000);
}

export interface Cached<T> {
	status: "ok" | "stale" | "error";
	data: T | null;
	error: string | null;
	fetchedAt: Date;
	freshUntil: Date | null;
	staleUntil: Date | null;
}

export interface CacheOptions<T> {
	cache: Cache;
	key: string;
	ttl: Ttl;
	/** Gets the value again. `previous` is the last good value, for conditional reads. */
	load: (previous: T | null) => Promise<T>;
	waitUntil: (promise: Promise<unknown>) => void;
	log: RequestLogger;
	now?: Date;
}

/** What goes in the Cache API. `data` is null for a failed fetch with nothing to fall back on. */
interface Stored<T> {
	data: T | null;
	fetchedAt: string;
	/** The last time a fetch started, so concurrent and failing refreshes back off. */
	triedAt: string;
	error: string | null;
}

/** How long a failed fetch, or a refresh in flight, holds off the next attempt. */
export const retryAfterSeconds = 60;

const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 } as const;

export function seconds(duration: Duration): number {
	const unit = duration.at(-1) as keyof typeof unitSeconds;
	return Number(duration.slice(0, -1)) * unitSeconds[unit];
}

/** The Cache API wants a URL. A metric's version is part of it, so a bump never serves old data. */
export function cacheKey(metric: string, version: number, slug: string): string {
	return `https://stats.cutenode.io/__cache/${encodeURIComponent(metric)}@${version}/${encodeURIComponent(slug)}`;
}

/**
 * Stale-while-revalidate by hand, since `cache.put` ignores the `stale-while-revalidate`
 * directive. Fresh entries are served as is, stale ones are served while `waitUntil` refreshes
 * them, and a miss fetches inline. Ages come from the stored times, not the Cache API's own
 * expiry, which is per data center and best effort.
 */
export async function cached<T>(options: CacheOptions<T>): Promise<Cached<T>> {
	const { cache, key, ttl, log } = options;
	const now = options.now ?? new Date();
	const stored = await read<T>(cache, key);
	const age = stored ? secondsSince(stored.fetchedAt, now) : Infinity;
	const sinceTried = stored ? secondsSince(stored.triedAt, now) : Infinity;

	if (stored?.data === null && sinceTried < retryAfterSeconds) {
		log.set({ cache: { [key]: "error" } });
		return result(stored, ttl, now);
	}
	if (stored && stored.data !== null && age < seconds(ttl.stale)) {
		const isFresh = now < freshUntilOf(ttl.fresh, new Date(stored.fetchedAt));
		const shouldRefresh = !isFresh && sinceTried >= retryAfterSeconds;
		log.set({ cache: { [key]: isFresh ? "hit" : shouldRefresh ? "stale-refresh" : "stale" } });
		if (shouldRefresh) {
			// Claim the refresh first so other requests in this data center don't start their own.
			const claimed = { ...stored, triedAt: now.toISOString() };
			await write(cache, key, claimed, staleLeft(claimed, ttl, now));
			options.waitUntil(refresh(options, claimed, now));
		}
		return result(stored, ttl, now);
	}

	log.set({ cache: { [key]: "miss" } });
	return result(await fetchAndStore(options, null, now), ttl, now);
}

async function refresh<T>(options: CacheOptions<T>, stored: Stored<T>, now: Date): Promise<void> {
	const next = await fetchAndStore(options, stored, now);
	createLogger({ refresh: { key: options.key, ok: next.error === null } }).emit();
}

async function fetchAndStore<T>(
	options: CacheOptions<T>,
	previous: Stored<T> | null,
	now: Date,
): Promise<Stored<T>> {
	const { cache, key, ttl } = options;
	const triedAt = now.toISOString();
	try {
		const data = await options.load(previous?.data ?? null);
		const next: Stored<T> = { data, fetchedAt: triedAt, triedAt, error: null };
		await write(cache, key, next, seconds(ttl.stale));
		return next;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		options.log.set({ cacheErrors: { [key]: message } });
		// Keep the last good data until its stale window ends, marked with the error.
		if (previous && previous.data !== null) {
			const next: Stored<T> = { ...previous, triedAt, error: message };
			await write(cache, key, next, staleLeft(next, ttl, now));
			return next;
		}
		const next: Stored<T> = { data: null, fetchedAt: triedAt, triedAt, error: message };
		await write(cache, key, next, retryAfterSeconds);
		return next;
	}
}

function result<T>(stored: Stored<T>, ttl: Ttl, now: Date): Cached<T> {
	const fetchedAt = new Date(stored.fetchedAt);
	if (stored.data === null) {
		const base = { data: null, error: stored.error, fetchedAt };
		return { status: "error", ...base, freshUntil: null, staleUntil: null };
	}
	const freshUntil = freshUntilOf(ttl.fresh, fetchedAt);
	return {
		status: now < freshUntil && stored.error === null ? "ok" : "stale",
		data: stored.data,
		error: stored.error,
		fetchedAt,
		freshUntil,
		staleUntil: new Date(fetchedAt.getTime() + seconds(ttl.stale) * 1000),
	};
}

function secondsSince(iso: string, now: Date): number {
	return (now.getTime() - Date.parse(iso)) / 1000;
}

function staleLeft<T>(stored: Stored<T>, ttl: Ttl, now: Date): number {
	return Math.max(1, Math.floor(seconds(ttl.stale) - secondsSince(stored.fetchedAt, now)));
}

async function read<T>(cache: Cache, key: string): Promise<Stored<T> | null> {
	const response = await cache.match(key);
	return response ? await response.json<Stored<T>>() : null;
}

async function write<T>(
	cache: Cache,
	key: string,
	stored: Stored<T>,
	maxAge: number,
): Promise<void> {
	const response = Response.json(stored, {
		headers: { "Cache-Control": `max-age=${maxAge}`, "X-Fetched-At": stored.fetchedAt },
	});
	await cache.put(key, response);
}
