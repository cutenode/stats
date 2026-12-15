import { createLogger } from "evlog";
import type { FetchLike, ForgeProvider, RateLimit } from "forges";
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import { org, type ForgeName } from "./catalog.ts";

const userAgent = "cutenode-stats (+https://github.com/cutenode/stats)";

/** Warn once the budget on a forge resource drops below this share of its limit. */
const lowBudgetFraction = 0.1;

/** Whether a reported budget is low enough to warn about. */
export function lowBudget(rateLimit: RateLimit): boolean {
	const { remaining, limit } = rateLimit;
	return remaining !== undefined && !!limit && remaining / limit < lowBudgetFraction;
}

export function onRateLimit(event: { url: string; method: string; rateLimit: RateLimit }): void {
	if (!lowBudget(event.rateLimit)) return;
	const { remaining, limit, resource, resetAt } = event.rateLimit;
	createLogger({
		forgeBudgetLow: {
			method: event.method,
			url: event.url,
			resource: resource ?? null,
			remaining,
			limit,
			resetAt: resetAt?.toISOString() ?? null,
		},
	}).emit();
}

export interface ForgeCredentials {
	GITHUB_APP_ID: string;
	GITHUB_APP_PRIVATE_KEY: string;
}

export interface Forges {
	/** For capability checks, which need no request. */
	providers: Record<ForgeName, ForgeProvider>;
	/** The provider to read with. On GitHub that's the App's installation on the org. */
	reader: (forge: ForgeName) => Promise<ForgeProvider>;
}

/**
 * Read-only providers. The GitHub reader finds the App's installation on the org once, then
 * reuses its provider so forges can reuse the installation token until it expires.
 */
export function createForges(env: ForgeCredentials, fetch?: FetchLike): Forges {
	const base = { readOnly: true, userAgent, onRateLimit, ...(fetch && { fetch }) };
	const auth = {
		type: "app",
		appId: env.GITHUB_APP_ID,
		privateKey: env.GITHUB_APP_PRIVATE_KEY,
	} as const;
	const providers = { github: github({ ...base, auth }), tangled: tangled(base) };
	let installed: Promise<ForgeProvider> | undefined;

	async function install(): Promise<ForgeProvider> {
		for await (const installation of providers.github.installations.list()) {
			if (installation.account?.login.toLowerCase() !== org) continue;
			return github({ ...base, auth: { ...auth, installationId: installation.id } });
		}
		throw new Error(`the GitHub App ${env.GITHUB_APP_ID} isn't installed on ${org}`);
	}

	return {
		providers,
		reader: async (forge) => {
			if (forge === "tangled") return providers.tangled;
			// A failed lookup isn't kept, so the next request tries again.
			installed ??= install().catch((error: unknown) => {
				installed = undefined;
				throw error;
			});
			return installed;
		},
	};
}
