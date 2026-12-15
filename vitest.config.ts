import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			{
				plugins: [
					cloudflareTest({
						wrangler: { configPath: "./wrangler.jsonc" },
						miniflare: { bindings: { GITHUB_APP_PRIVATE_KEY: "test-key" } },
					}),
				],
				test: { name: "worker", include: ["src/**/*.spec.ts"] },
			},
			{ test: { name: "smoke", include: ["test/**/*.spec.ts"], testTimeout: 60_000 } },
		],
		coverage: {
			// v8 coverage can't see inside workerd.
			provider: "istanbul",
			include: ["src/**/*.ts"],
			exclude: ["src/**/*.spec.ts", "src/**/*.d.ts", "src/metrics/index.ts"],
			reporter: ["text-summary", "text", "json-summary"],
			thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
		},
	},
});
