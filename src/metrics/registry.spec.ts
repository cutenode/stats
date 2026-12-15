import { describe, expect, it } from "vitest";
import health from "./generic/health.metric.ts";
import { metrics } from "./index.ts";
import { duplicateIds } from "./registry.ts";

describe("metric files", () => {
	it("should each have their own id", () => {
		expect(duplicateIds(metrics)).toEqual([]);
	});

	it("should catch an id used twice", () => {
		expect(duplicateIds([health, { ...health }, health])).toEqual(["health", "health"]);
	});
});
