import type { ThreadRecord } from "./scan.ts";

/** Everything is bucketed in Tierney's timezone, so a day is the day it was where the org works. */
export const timezone = "America/New_York";

const dayFormat = new Intl.DateTimeFormat("en-CA", {
	timeZone: timezone,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
});

/** The calendar day an instant falls on, as `YYYY-MM-DD`, in {@link timezone}. */
export function dayOf(iso: string, format: Intl.DateTimeFormat = dayFormat): string {
	return format.format(new Date(iso));
}

function daysBetween(fromIso: string, now: Date): number {
	return (now.getTime() - Date.parse(fromIso)) / 86_400_000;
}

const maintainerAssociations = new Set(["owner", "member", "collaborator"]);

/** Whether a thread or comment author counts as a maintainer rather than an outside contributor. */
export function isMaintainer(association: string | null): boolean {
	return association !== null && maintainerAssociations.has(association);
}

export interface AgeBuckets {
	open: number;
	lt_7d: number;
	d7_30: number;
	d30_90: number;
	gt_90d: number;
}

function emptyBuckets(): AgeBuckets {
	return { open: 0, lt_7d: 0, d7_30: 0, d30_90: 0, gt_90d: 0 };
}

function addToBucket(buckets: AgeBuckets, age: number): void {
	buckets.open += 1;
	if (age < 7) buckets.lt_7d += 1;
	else if (age < 30) buckets.d7_30 += 1;
	else if (age < 90) buckets.d30_90 += 1;
	else buckets.gt_90d += 1;
}

function isOpen(record: ThreadRecord): boolean {
	return record.closedAt === null && record.mergedAt === null;
}

/** Open issues and pull requests now, each split by how long they've been open. */
export function ageSnapshot(
	records: ThreadRecord[],
	now: Date,
): { issues: AgeBuckets; prs: AgeBuckets } {
	const issues = emptyBuckets();
	const prs = emptyBuckets();
	for (const record of records) {
		if (!isOpen(record)) continue;
		addToBucket(record.kind === "issue" ? issues : prs, daysBetween(record.createdAt, now));
	}
	return { issues, prs };
}

export interface DailyCounts {
	day: string;
	issues_opened: number;
	prs_opened: number;
	completed: number;
	not_planned: number;
	other_closed: number;
	merged: number;
	closed_unmerged: number;
}

function emptyDay(day: string): DailyCounts {
	return {
		day,
		issues_opened: 0,
		prs_opened: 0,
		completed: 0,
		not_planned: 0,
		other_closed: 0,
		merged: 0,
		closed_unmerged: 0,
	};
}

/** Opened and closed counts per day over the last `windowDays`, oldest day first. */
export function dailySeries(records: ThreadRecord[], windowDays: number, now: Date): DailyCounts[] {
	const days = new Map<string, DailyCounts>();
	for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
		const day = dayOf(new Date(now.getTime() - offset * 86_400_000).toISOString());
		days.set(day, emptyDay(day));
	}
	const bump = (iso: string, apply: (counts: DailyCounts) => void): void => {
		const counts = days.get(dayOf(iso));
		if (counts) apply(counts);
	};
	for (const record of records) {
		bump(record.createdAt, (counts) => {
			if (record.kind === "issue") counts.issues_opened += 1;
			else counts.prs_opened += 1;
		});
		const closedAt = record.mergedAt ?? record.closedAt;
		if (closedAt === null) continue;
		bump(closedAt, (counts) => {
			if (record.kind === "pull_request") {
				if (record.mergedAt !== null) counts.merged += 1;
				else counts.closed_unmerged += 1;
			} else if (record.stateReason === "completed") counts.completed += 1;
			else if (record.stateReason === "not_planned") counts.not_planned += 1;
			else counts.other_closed += 1;
		});
	}
	return [...days.values()];
}

/** Open, non-draft pull requests from outside contributors, oldest first, at most `limit`. */
export function waitingCandidates(records: ThreadRecord[], limit: number): ThreadRecord[] {
	return records
		.filter(
			(record) =>
				record.kind === "pull_request" &&
				isOpen(record) &&
				!record.isDraft &&
				!isMaintainer(record.authorAssociation),
		)
		.toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
		.slice(0, limit);
}

/** Whole days a thread has been open, as of `now`. */
export function ageDays(createdAt: string, now: Date): number {
	return Math.floor(daysBetween(createdAt, now));
}
