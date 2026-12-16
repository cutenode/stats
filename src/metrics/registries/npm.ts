import { z } from "zod";

type Fetch = typeof fetch;

export interface DownloadDay {
	day: string;
	total: number;
}

export interface Downloads {
	daily: DownloadDay[];
	/** The total over the returned days, not the package's lifetime. */
	total: number;
}

export interface ReleaseVersion {
	version: string;
	published_at: string;
	prerelease: boolean;
}

const downloadsApi = "https://api.npmjs.org/downloads/range";
const registryApi = "https://registry.npmjs.org";

const downloadsResponse = z.object({
	downloads: z.array(z.object({ day: z.string(), downloads: z.number() })),
});

const packument = z.object({ time: z.record(z.string(), z.iso.datetime({ offset: true })) });

/** npm counts a day in UTC, so the window is bounded by UTC calendar days. */
function utcDay(date: Date): string {
	return date.toISOString().slice(0, 10);
}

async function getJson(url: string, fetchImpl: Fetch, signal?: AbortSignal): Promise<unknown> {
	const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal });
	if (!response.ok) throw new Error(`npm ${url}: ${response.status}`);
	return response.json();
}

/** Daily downloads over the `days` ending at `now`, oldest first, with their total. */
export async function npmDownloads(
	name: string,
	days: number,
	now: Date,
	options: { fetch: Fetch; signal?: AbortSignal },
): Promise<Downloads> {
	const end = utcDay(now);
	const start = utcDay(new Date(now.getTime() - (days - 1) * 86_400_000));
	const url = `${downloadsApi}/${start}:${end}/${encodeURIComponent(name)}`;
	const body = downloadsResponse.parse(await getJson(url, options.fetch, options.signal));
	const daily = body.downloads.map((entry) => ({ day: entry.day, total: entry.downloads }));
	return { daily, total: daily.reduce((sum, entry) => sum + entry.total, 0) };
}

/** Published versions with their release times, from the registry's `time` map. */
export async function npmReleases(
	name: string,
	options: { fetch: Fetch; signal?: AbortSignal },
): Promise<ReleaseVersion[]> {
	const url = `${registryApi}/${name.replace("/", "%2F")}`;
	const body = packument.parse(await getJson(url, options.fetch, options.signal));
	return Object.entries(body.time)
		.filter(([version]) => version !== "created" && version !== "modified")
		.map(([version, published_at]) => ({
			version,
			published_at,
			prerelease: version.includes("-"),
		}));
}

/** The npm page for a package version. */
export function npmUrl(name: string, version: string): string {
	return `https://www.npmjs.com/package/${name}/v/${version}`;
}
