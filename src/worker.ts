import { initWorkersLogger } from "evlog/workers";
import { createApp } from "./app.ts";
import { createForges, type Forges } from "./forges.ts";
import { metrics } from "./metrics/index.ts";

initWorkersLogger({ env: { service: "cutenode-stats" } });

// Providers hold no request state, only the installation token, so one per isolate is enough.
let forges: Forges | undefined;

export default createApp({
	forges: (env) => (forges ??= createForges(env)),
	cache: async () => caches.default,
	metrics,
});
