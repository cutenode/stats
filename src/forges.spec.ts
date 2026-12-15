import { fixtureFetch } from "forges/testing";
import { describe, expect, it } from "vitest";
import { fixtures } from "../test/fixtures/forges.ts";
import { createForges, lowBudget, onRateLimit } from "./forges.ts";

const installations = "GET https://api.github.com/app/installations";
const token = "POST https://api.github.com/app/installations/42/access_tokens";

async function appKey(): Promise<string> {
	const pair = (await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			hash: "SHA-256",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
		},
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const der = new Uint8Array(
		(await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer,
	);
	return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`;
}

function installation(id: number, login: string) {
	return {
		id,
		account: { login, id, type: "Organization" },
		target_type: "Organization",
		repository_selection: "all",
	};
}

async function setup(installed: ReturnType<typeof installation>[]) {
	const env = { GITHUB_APP_ID: "6239425", GITHUB_APP_PRIVATE_KEY: await appKey() };
	const { fetch, calls } = fixtureFetch(fixtures, {
		[installations]: { status: 200, body: installed },
		[token]: { status: 201, body: { token: "ghs_test", expires_at: "2099-01-01T00:00:00Z" } },
	});
	return { forges: createForges(env, fetch), calls };
}

describe("createForges", () => {
	it("should read GitHub as the App's installation on cutenode", async () => {
		// Arrange
		const { forges, calls } = await setup([
			installation(7, "someone-else"),
			installation(42, "cutenode"),
		]);

		// Act
		const reader = await forges.reader("github");
		const repo = await reader.repos.get({
			forge: "github",
			instance: "github.com",
			owner: "cutenode",
			name: "nodevu",
		});

		// Assert
		expect(repo.ref.name).toBe("nodevu");
		expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
			installations,
			token,
			"GET https://api.github.com/repos/cutenode/nodevu",
		]);
		expect(calls[2]?.authorization).toBe("Bearer ghs_test");
	});

	it("should look the installation up once", async () => {
		// Arrange
		const { forges, calls } = await setup([installation(42, "cutenode")]);

		// Act
		const [first, second] = await Promise.all([forges.reader("github"), forges.reader("github")]);

		// Assert
		expect(first).toBe(second);
		expect(calls.filter((call) => call.url.endsWith("/app/installations"))).toHaveLength(1);
	});

	it("should say so when the App isn't installed, and look again next time", async () => {
		// Arrange
		const { forges, calls } = await setup([]);

		// Act
		const first = forges.reader("github");
		await expect(first).rejects.toThrow("the GitHub App 6239425 isn't installed on cutenode");
		await expect(forges.reader("github")).rejects.toThrow("isn't installed on cutenode");

		// Assert
		expect(calls.filter((call) => call.url.endsWith("/app/installations"))).toHaveLength(2);
	});

	it("should read Tangled anonymously", async () => {
		// Arrange
		const { forges } = await setup([]);

		// Act
		const reader = await forges.reader("tangled");

		// Assert
		expect(reader).toBe(forges.providers.tangled);
		expect(reader.forge).toBe("tangled");
	});
});

describe("lowBudget", () => {
	it.each([
		[{ remaining: 100, limit: 5000 }, true],
		[{ remaining: 5000, limit: 5000 }, false],
		[{ remaining: 499, limit: 5000 }, true],
		[{ remaining: 500, limit: 5000 }, false],
		[{ limit: 5000 }, false],
		[{ remaining: 10 }, false],
	] as const)("should read %o as %s", (rateLimit, expected) => {
		expect(lowBudget(rateLimit)).toBe(expected);
	});
});

describe("onRateLimit", () => {
	it("should log when the budget is low, with and without a resource and reset", () => {
		// Act, Assert: emits (through the global logger) without throwing, for both field shapes.
		expect(
			onRateLimit({
				url: "https://api.github.com/graphql",
				method: "POST",
				rateLimit: { resource: "graphql", remaining: 10, limit: 5000, resetAt: new Date() },
			}),
		).toBeUndefined();
		expect(
			onRateLimit({
				url: "https://api.github.com/x",
				method: "GET",
				rateLimit: { remaining: 10, limit: 5000 },
			}),
		).toBeUndefined();
	});

	it("should do nothing when the budget is fine", () => {
		expect(
			onRateLimit({
				url: "https://api.github.com/x",
				method: "GET",
				rateLimit: { remaining: 5000, limit: 5000 },
			}),
		).toBeUndefined();
	});
});
