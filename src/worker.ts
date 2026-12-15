import { initWorkersLogger } from "evlog/workers";
import { evlog, type EvlogVariables } from "evlog/hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { allowedOrigin } from "./cors.ts";

initWorkersLogger({ env: { service: "cutenode-stats" } });

export type AppEnv = { Bindings: Env } & EvlogVariables;

const app = new Hono<AppEnv>();

app.use(evlog());
app.use(
	cors({
		origin: (origin) => (allowedOrigin(origin) ? origin : null),
		allowMethods: ["GET", "OPTIONS"],
		maxAge: 86400,
	}),
);

app.get("/", (c) =>
	c.json({
		service: "cutenode-stats",
		docs: "https://github.com/cutenode/stats#readme",
	}),
);

app.notFound((c) => c.json({ error: { message: "not found" } }, 404));

export default app;
