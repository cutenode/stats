/** A fetch that answers every call with the same JSON body, recording the requests it received. */
export function jsonFetch(
	body: unknown,
	status = 200,
): { fetch: typeof fetch; requests: Request[] } {
	const requests: Request[] = [];
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		requests.push(new Request(input, init));
		return new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json" },
		});
	}) as typeof globalThis.fetch;
	return { fetch, requests };
}

/** A fetch that answers each URL with its JSON body from `routes`, and anything else with a 404. */
export function routedFetch(routes: Record<string, unknown>): {
	fetch: typeof fetch;
	requests: Request[];
} {
	const requests: Request[] = [];
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		requests.push(request);
		if (!(request.url in routes)) return new Response("not found", { status: 404 });
		return new Response(JSON.stringify(routes[request.url]), {
			headers: { "content-type": "application/json" },
		});
	}) as typeof globalThis.fetch;
	return { fetch, requests };
}
