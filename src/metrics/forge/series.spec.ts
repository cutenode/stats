import { describe, expect, it } from "vitest";
import type { ThreadRecord } from "./scan.ts";
import {
	ageDays,
	ageSnapshot,
	dailySeries,
	dayOf,
	isMaintainer,
	waitingCandidates,
} from "./series.ts";

const now = new Date("2026-12-15T12:00:00Z");

function rec(overrides: Partial<ThreadRecord> = {}): ThreadRecord {
	return {
		kind: "issue",
		number: "1",
		title: "t",
		url: null,
		author: "someone",
		authorAssociation: "contributor",
		isDraft: false,
		createdAt: "2026-12-10T12:00:00Z",
		closedAt: null,
		mergedAt: null,
		stateReason: null,
		commentCount: null,
		...overrides,
	};
}

describe("dayOf", () => {
	it("should give the calendar day in America/New_York, not UTC", () => {
		// 01:30 UTC is still the previous evening in New York.
		expect(dayOf("2026-12-15T01:30:00Z")).toBe("2026-12-14");
		expect(dayOf("2026-12-15T12:00:00Z")).toBe("2026-12-15");
	});
});

describe("isMaintainer", () => {
	it.each([
		["owner", true],
		["member", true],
		["collaborator", true],
		["contributor", false],
		["none", false],
		[null, false],
	] as const)("should read %s as %s", (association, expected) => {
		expect(isMaintainer(association)).toBe(expected);
	});
});

describe("ageDays", () => {
	it("should floor the whole days open", () => {
		expect(ageDays("2026-12-10T12:00:00Z", now)).toBe(5);
		expect(ageDays("2026-12-14T18:00:00Z", now)).toBe(0);
	});
});

describe("ageSnapshot", () => {
	it("should bucket open issues and pull requests by age and skip closed ones", () => {
		// Act
		const snapshot = ageSnapshot(
			[
				rec({ createdAt: "2026-12-12T12:00:00Z" }), // 3d issue
				rec({ createdAt: "2026-12-01T12:00:00Z" }), // 14d issue
				rec({ kind: "pull_request", createdAt: "2026-11-01T12:00:00Z" }), // 44d pr
				rec({ kind: "pull_request", createdAt: "2026-08-01T12:00:00Z" }), // 136d pr
				rec({ createdAt: "2026-01-01T12:00:00Z", closedAt: "2026-02-01T12:00:00Z" }), // closed
			],
			now,
		);

		// Assert
		expect(snapshot.issues).toEqual({ open: 2, lt_7d: 1, d7_30: 1, d30_90: 0, gt_90d: 0 });
		expect(snapshot.prs).toEqual({ open: 2, lt_7d: 0, d7_30: 0, d30_90: 1, gt_90d: 1 });
	});
});

describe("dailySeries", () => {
	it("should count opened and closed per day in the window and ignore events outside it", () => {
		// Act
		const daily = dailySeries(
			[
				rec({ createdAt: "2026-12-15T12:00:00Z" }), // issue opened 12-15
				rec({ kind: "pull_request", createdAt: "2026-12-14T12:00:00Z" }), // pr opened 12-14
				rec({
					createdAt: "2026-12-14T12:00:00Z",
					closedAt: "2026-12-14T15:00:00Z",
					stateReason: "completed",
				}),
				rec({
					createdAt: "2026-10-01T12:00:00Z",
					closedAt: "2026-12-13T12:00:00Z",
					stateReason: "not_planned",
				}),
				rec({ createdAt: "2026-10-01T12:00:00Z", closedAt: "2026-12-13T12:00:00Z" }), // other_closed
				rec({
					kind: "pull_request",
					createdAt: "2026-10-01T12:00:00Z",
					mergedAt: "2026-12-15T12:00:00Z",
				}),
				rec({
					kind: "pull_request",
					createdAt: "2026-10-01T12:00:00Z",
					closedAt: "2026-12-13T12:00:00Z",
				}),
				rec({ createdAt: "2026-01-01T12:00:00Z", closedAt: "2026-01-02T12:00:00Z" }), // outside window
			],
			3,
			now,
		);

		// Assert
		expect(daily.map((d) => d.day)).toEqual(["2026-12-13", "2026-12-14", "2026-12-15"]);
		expect(daily[0]).toEqual({
			day: "2026-12-13",
			issues_opened: 0,
			prs_opened: 0,
			completed: 0,
			not_planned: 1,
			other_closed: 1,
			merged: 0,
			closed_unmerged: 1,
		});
		expect(daily[1]).toMatchObject({ prs_opened: 1, issues_opened: 1, completed: 1 });
		expect(daily[2]).toMatchObject({ issues_opened: 1, merged: 1 });
	});
});

describe("waitingCandidates", () => {
	it("should keep open non-draft contributor pull requests, oldest first, up to the limit", () => {
		// Act
		const candidates = waitingCandidates(
			[
				rec({ kind: "pull_request", number: "10", createdAt: "2026-12-05T12:00:00Z" }),
				rec({ kind: "pull_request", number: "11", createdAt: "2026-12-01T12:00:00Z" }),
				rec({ kind: "pull_request", number: "12", createdAt: "2026-11-01T12:00:00Z" }),
				rec({ kind: "pull_request", number: "20", authorAssociation: "member" }), // maintainer
				rec({ kind: "pull_request", number: "21", isDraft: true }), // draft
				rec({ kind: "pull_request", number: "22", closedAt: "2026-12-10T12:00:00Z" }), // closed
				rec({ kind: "issue", number: "23" }), // issue, not a pr
			],
			2,
		);

		// Assert
		expect(candidates.map((c) => c.number)).toEqual(["12", "11"]);
	});
});
