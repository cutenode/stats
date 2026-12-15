// Runs forges in workerd with Node.js compatibility off, the way the stats Worker will use it:
// GitHub as a GitHub App installation, and Tangled anonymously. Upstream answers come from
// fixtures.json, recorded from the real APIs on 2026-12-15.
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import fixtures from "./fixtures.json";
import type { SmokeResult } from "./result.ts";

const appId = 6239425;
const installationId = 1;
const installationToken = "ghs_smoke";

export default {
	async fetch(): Promise<Response> {
		const keys = await generateAppKey();
		const calls: Request[] = [];
		const responses = new Map<string, { status: number; body: unknown }>(
			fixtures.map((f) => [`${f.request.method} ${f.request.url}`, f.response]),
		);
		responses.set(`POST https://api.github.com/app/installations/${installationId}/access_tokens`, {
			status: 201,
			body: {
				token: installationToken,
				expires_at: new Date(Date.now() + 3_600_000).toISOString(),
			},
		});
		const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const request = new Request(input, init);
			calls.push(request);
			const response = responses.get(`${request.method} ${request.url}`);
			if (!response)
				return new Response(`no fixture for ${request.method} ${request.url}`, { status: 599 });
			return Response.json(response.body, { status: response.status });
		};

		const gh = github({
			auth: { type: "app", appId, privateKey: keys.pkcs1Pem, installationId },
			fetch,
			readOnly: true,
		});
		const ghRepo = await gh.repos.get({
			forge: "github",
			instance: "github.com",
			owner: "cutenode",
			name: "stats",
		});
		const jwt = calls[0]?.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
		const tg = tangled({ fetch, readOnly: true });
		const tgRepo = await tg.repos.get({
			forge: "tangled",
			instance: "tangled.org",
			owner: "upvote.at",
			name: "lexicons",
		});

		const result: SmokeResult = {
			process: typeof (globalThis as { process?: unknown }).process,
			github: {
				name: ghRepo.ref.name,
				stars: ghRepo.stars ?? -1,
				jwtIssuer: jwtIssuer(jwt),
				jwtValid: await verifyJwt(jwt, keys.publicKey),
				repoAuth:
					calls
						.find((c) => c.url.endsWith("/repos/cutenode/stats"))
						?.headers.get("authorization") ?? null,
			},
			tangled: { name: tgRepo.ref.name, stars: tgRepo.stars ?? -1, forks: tgRepo.forks ?? -1 },
		};
		return Response.json(result);
	},
};

/** GitHub hands out PKCS#1 keys, so the test signs with one too. */
async function generateAppKey(): Promise<{ pkcs1Pem: string; publicKey: CryptoKey }> {
	const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
	const pair = (await crypto.subtle.generateKey(
		{ ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const pkcs8 = new Uint8Array(
		(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer,
	);
	// A 2048-bit RSA PKCS#8 key is a 26-byte header (version and algorithm) around the PKCS#1 key.
	const pkcs1 = pkcs8.slice(26);
	const base64 = btoa(String.fromCharCode(...pkcs1)).replace(/.{64}/g, "$&\n");
	return {
		pkcs1Pem: `-----BEGIN RSA PRIVATE KEY-----\n${base64}\n-----END RSA PRIVATE KEY-----`,
		publicKey: pair.publicKey,
	};
}

function base64UrlDecode(part: string): Uint8Array<ArrayBuffer> {
	const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
	return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function jwtIssuer(jwt: string): string | null {
	const payload = jwt.split(".")[1];
	if (!payload) return null;
	const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as {
		iss?: unknown;
	};
	return claims.iss === undefined ? null : String(claims.iss);
}

async function verifyJwt(jwt: string, publicKey: CryptoKey): Promise<boolean> {
	const [header, payload, signature] = jwt.split(".");
	if (!header || !payload || !signature) return false;
	const signed = new TextEncoder().encode(`${header}.${payload}`);
	return crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, base64UrlDecode(signature), signed);
}
