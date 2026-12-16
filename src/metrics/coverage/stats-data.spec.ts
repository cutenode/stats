import { describe, expect, it } from "vitest";
import { fakeForge, repoRef } from "../../../test/fixtures/fake-forge.ts";
import { readStatsData } from "./stats-data.ts";

const signal = new AbortController().signal;

describe("readStatsData", () => {
	it("should read and parse a JSON file from the stats-data branch", async () => {
		// Arrange
		const { provider } = fakeForge("github", { files: { "docov.json": { percent: 80 } } });

		// Act
		const data = await readStatsData(provider, repoRef, "docov.json", signal);

		// Assert
		expect(data).toEqual({ percent: 80 });
	});

	it("should return null when the file or branch isn't there", async () => {
		const { provider } = fakeForge("github");
		expect(await readStatsData(provider, repoRef, "docov.json", signal)).toBeNull();
	});

	it("should rethrow errors that aren't a missing file", async () => {
		const { provider } = fakeForge("github", { getFileThrows: new Error("GitHub said 500") });
		await expect(readStatsData(provider, repoRef, "docov.json", signal)).rejects.toThrow(
			"GitHub said 500",
		);
	});
});
