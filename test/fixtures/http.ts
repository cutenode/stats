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
