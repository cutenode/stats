import type { Fixture } from "forges/testing";
import { fixtureFetch } from "forges/testing";
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import type { Forges } from "../../src/forges.ts";
import githubFixtures from "./github.json";
import tangledFixtures from "../smoke/fixtures.json";

/** Recorded GitHub and Tangled answers, from 2026-12-15, shared by the Worker's tests. */
export const fixtures: Fixture[] = [...githubFixtures, ...tangledFixtures];

/**
 * Anonymous providers that answer from fixtures. `overrides` replace or add responses, keyed
 * `METHOD url`, and `calls` lists every request made.
 */
export function fixtureForges(overrides: Record<string, Fixture["response"]> = {}) {
	const { fetch, calls } = fixtureFetch(fixtures, overrides);
	const providers = {
		github: github({ fetch, readOnly: true }),
		tangled: tangled({ fetch, readOnly: true }),
	};
	const forges: Forges = { providers, reader: async (forge) => providers[forge] };
	return { forges, calls };
}
