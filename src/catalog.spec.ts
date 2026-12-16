import { describe, expect, it } from "vitest";
import { fixtureForges } from "../test/fixtures/forges.ts";
import { loadCatalog, parsePackage, parseProjectFile } from "./catalog.ts";

describe("loadCatalog", () => {
	it("should list cutenode.io's projects, then the org's other public repos", async () => {
		// Arrange
		const { forges } = fixtureForges();

		// Act
		const projects = await loadCatalog(forges.providers.github);

		// Assert
		expect(projects.map((p) => [p.slug, p.listed, p.forge])).toEqual([
			["beep", false, "github"],
			["honk", false, "github"],
			["nodevu", true, "github"],
			["tsdocrs", true, "github"],
			["upvote.at-lexicons", true, "tangled"],
		]);
		expect(projects.find((p) => p.slug === "honk")).toEqual({
			slug: "honk",
			name: "honk",
			description: "a horn",
			listed: false,
			forge: "github",
			repo: "https://github.com/cutenode/honk",
			packages: [],
		});
		expect(projects.find((p) => p.slug === "beep")?.description).toBeNull();
		expect(projects.find((p) => p.slug === "upvote.at-lexicons")?.forge).toBe("tangled");
		expect(projects.find((p) => p.slug === "tsdocrs")?.packages).toEqual([
			{ registry: "crates", name: "tsdocrs", url: "https://crates.io/crates/tsdocrs" },
		]);
	});
});

describe("parseProjectFile", () => {
	it("should read the catalog fields from the frontmatter", () => {
		// Act
		const project = parseProjectFile(
			"docov",
			"---\nname: docov\nforge: github\nrepo: https://github.com/cutenode/docov\npackage: https://www.npmjs.com/package/@docov/cli\nfeatures:\n  - one\n---\n\nBody.",
		);

		// Assert
		expect(project).toEqual({
			slug: "docov",
			name: "docov",
			description: null,
			listed: true,
			forge: "github",
			repo: "https://github.com/cutenode/docov",
			packages: [
				{ registry: "npm", name: "@docov/cli", url: "https://www.npmjs.com/package/@docov/cli" },
			],
		});
	});

	it("should refuse a file without frontmatter", () => {
		expect(() => parseProjectFile("empty", "# just a heading")).toThrow(
			"empty.md has no frontmatter",
		);
	});

	it("should refuse a forge the catalog can't read", () => {
		expect(() =>
			parseProjectFile("x", "---\nname: x\nforge: gitlab\nrepo: https://gitlab.com/x/x\n---"),
		).toThrow(/"forge"/);
	});

	it("should refuse a repo or package URL that isn't http(s)", () => {
		expect(() =>
			parseProjectFile("x", "---\nname: x\nforge: github\nrepo: javascript:alert(1)\n---"),
		).toThrow(/"repo"/);
		expect(() =>
			parseProjectFile(
				"x",
				"---\nname: x\nforge: github\nrepo: https://github.com/cutenode/x\npackage: javascript:alert(1)\n---",
			),
		).toThrow(/"package"/);
	});
});

describe("parsePackage", () => {
	it.each([
		["https://www.npmjs.com/package/encites", "npm", "encites"],
		["https://npmjs.com/package/@nodevu/core/", "npm", "@nodevu/core"],
		["https://crates.io/crates/tsdocrs", "crates", "tsdocrs"],
	])("should read %s", (url, registry, name) => {
		expect(parsePackage(url)).toEqual({ registry, name, url });
	});

	it("should refuse other registries", () => {
		expect(() => parsePackage("https://pypi.org/project/requests")).toThrow(
			"isn't an npm or crates.io package page",
		);
	});
});
