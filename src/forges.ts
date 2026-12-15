import type { FetchLike, ForgeProvider } from "forges";
import { github } from "forges/github";
import { tangled } from "forges/tangled";
import { org, type ForgeName } from "./catalog.ts";

const userAgent = "cutenode-stats (+https://github.com/cutenode/stats)";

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
	const base = { readOnly: true, userAgent, ...(fetch && { fetch }) };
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
