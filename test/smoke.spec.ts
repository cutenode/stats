import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestHarness, unstable_readConfig } from "wrangler";
import type { SmokeResult } from "./smoke/result.ts";

// The Workers vitest pool always turns Node.js compatibility on, so this runs the smoke Worker
// through wrangler's own bundler and workerd instead, with both compatibility layers off.
const { compatibility_date } = unstable_readConfig({ config: "wrangler.jsonc" });
const server = createTestHarness({
	workers: [
		{
			config: {
				name: "forges-smoke",
				main: "./test/smoke/forges.worker.ts",
				compatibility_date,
				compatibility_flags: ["no_nodejs_compat", "no_nodejs_compat_v2"],
			},
		},
	],
});

beforeAll(async () => {
	await server.listen();
});

afterAll(async () => {
	await server.close();
});

it("should run forges in workerd without Node.js compatibility", async () => {
	// Act
	const response = await server.fetch("/");

	// Assert
	expect(response.status).toBe(200);
	const result = (await response.json()) as SmokeResult;
	expect(result.process).toBe("undefined");
	expect(result.github).toEqual({
		name: "stats",
		stars: 0,
		jwtIssuer: "6239425",
		jwtValid: true,
		repoAuth: "Bearer ghs_smoke",
	});
	expect(result.tangled).toEqual({ name: "lexicons", stars: 2, forks: 0 });
});
