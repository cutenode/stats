import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// exports.default imports the worker lazily on its first call, which put the whole instrumented
// module graph's load inside the first test's timeout. Importing it here loads it while the file
// is collected, and exports.default reuses the same module.
await import("./worker.ts");

function get(path: string, init?: RequestInit): Promise<Response> {
	return exports.default.fetch(new Request(`https://stats.cutenode.io${path}`, init));
}

describe("GET /", () => {
	it("should name the service and link its docs", async () => {
		// Act
		const response = await get("/");

		// Assert
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			service: "cutenode-stats",
			docs: "https://github.com/cutenode/stats#readme",
		});
	});
});

describe("unknown routes", () => {
	it("should answer 404 with a JSON error", async () => {
		// Act
		const response = await get("/v0/nothing");

		// Assert
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: { message: "not found" } });
	});
});

describe("CORS", () => {
	it.each([
		"https://cutenode.io",
		"http://localhost:5173",
		"http://127.0.0.1:4321",
		"http://[::1]:8080",
	])("should allow %s", async (origin) => {
		// Act
		const response = await get("/", { headers: { Origin: origin } });

		// Assert
		expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
	});

	it.each([
		"https://evil.example",
		"https://localhost:5173",
		"http://localhost.evil.example",
		"https://cutenode.io.evil.example",
		"null",
	])("should not allow %s", async (origin) => {
		// Act
		const response = await get("/", { headers: { Origin: origin } });

		// Assert
		expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
	});

	it("should answer a preflight for GET only", async () => {
		// Act
		const response = await get("/", {
			method: "OPTIONS",
			headers: { Origin: "https://cutenode.io", "Access-Control-Request-Method": "GET" },
		});

		// Assert
		expect(response.status).toBe(204);
		expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://cutenode.io");
		expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET,OPTIONS");
	});
});

describe("GET /v1/projects", () => {
	it("should answer 503 with the reason when GitHub can't be read", async () => {
		// Act
		const response = await get("/v1/projects");

		// Assert
		expect(response.status).toBe(503);
		expect(await response.json()).toMatchObject({
			status: "error",
			error: { message: expect.any(String) },
		});
	});
});
