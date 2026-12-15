const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * cutenode.io and local dev servers on any port. The data is public; this only keeps other
 * sites' visitors from spending the GitHub budget.
 */
export function allowedOrigin(origin: string): boolean {
	if (origin === "https://cutenode.io") return true;
	if (!URL.canParse(origin)) return false;
	const url = new URL(origin);
	return url.protocol === "http:" && localHosts.has(url.hostname);
}
