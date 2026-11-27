import { commuteKind, compareEntries, entryMinutes, groupBy, toSeconds } from './time';
import type { Entry, Settings } from './types';

const key = (s: string) => s.trim().toLowerCase();

/** Entries from before drives were tracked: project "Travel" without the Drive box. */
export const isLegacyTravel = (e: Entry) => !e.drive && key(e.project) === 'travel';

/**
 * Where you are at `time` on `date`: where your last drive before then ended, else the site of
 * your last entry before then, else your usual site.
 */
export function inferSite(entries: Entry[], date: string, time: string, s: Settings): string {
  const t = toSeconds(time);
  // A drive puts you at its destination when it ends (a drive still running ends now);
  // other entries say where you are from when they start. The latest of these wins.
  let best: { at: number; site: string } | null = null;
  for (const e of entries) {
    if (e.date !== date || toSeconds(e.start) > t) continue;
    let at: number, site: string;
    if (e.drive) {
      if (!e.toSite.trim()) continue;
      const end = e.end ? toSeconds(e.end) : t;
      at = end < toSeconds(e.start) || end > t ? t : end; // arrived after midnight or later than `time`: treat as just now
      site = e.toSite.trim();
    } else {
      if (e.category === 'personal' || !e.site.trim()) continue;
      at = toSeconds(e.start);
      site = e.site.trim();
    }
    if (!best || at > best.at || (at === best.at && e.drive)) best = { at, site };
  }
  return best ? best.site : s.usualSite.trim();
}

/** Where a new drive starts: home if it's your first entry of the day, otherwise where you are. */
export function inferDriveFrom(entries: Entry[], date: string, time: string, s: Settings): string {
  const t = toSeconds(time);
  const anyEarlier = entries.some((e) => e.date === date && toSeconds(e.start) < t);
  return anyEarlier ? inferSite(entries, date, time, s) : s.homeSite.trim();
}

/** Your usual mileage for a route: the median of your last 5 drives of it (either direction if needed). */
export function usualMiles(entries: Entry[], from: string, to: string): number | null {
  if (!from.trim() || !to.trim()) return null;
  const pick = (a: string, b: string) =>
    entries
      .filter((e) => e.drive && e.miles !== null && !e.outlier && key(e.fromSite) === key(a) && key(e.toSite) === key(b))
      .sort(compareEntries)
      .slice(-5)
      .map((e) => e.miles!);
  let list = pick(from, to);
  if (list.length === 0) list = pick(to, from);
  if (list.length === 0) return null;
  list.sort((a, b) => a - b);
  const mid = Math.floor(list.length / 2);
  const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  return Math.round(median * 10) / 10;
}

/** The site a work entry happened at: what you set, or what the drives that day imply. */
export function siteOf(e: Entry, dayEntries: Entry[], s: Settings) {
  return e.site.trim() || inferSite(dayEntries, e.date, e.start, s);
}

export type DriveKind = 'to-work' | 'between' | 'home' | 'personal';
export const DRIVE_KINDS: [DriveKind, string][] = [
  ['to-work', 'To work (from home)'],
  ['between', 'Between sites'],
  ['home', 'Home (from work)'],
  ['personal', 'Personal'],
];

export function driveKind(e: Entry, s: Settings): DriveKind | null {
  if (!e.drive && !isLegacyTravel(e)) return null;
  if (e.category === 'personal') return 'personal';
  if (e.category !== 'work') return null;
  return commuteKind(e, s.homeSite) ?? 'between';
}

interface Totals { count: number; min: number; miles: number; avgMin: number | null; avgMiles: number | null }

function totals(list: Entry[], now: Date): Totals {
  const done = list.filter((e) => e.end);
  const usable = done.filter((e) => !e.outlier);
  const withMiles = usable.filter((e) => e.miles !== null);
  return {
    count: list.length,
    min: done.reduce((a, e) => a + entryMinutes(e, now), 0),
    miles: list.reduce((a, e) => a + (e.miles ?? 0), 0),
    avgMin: usable.length ? usable.reduce((a, e) => a + entryMinutes(e, now), 0) / usable.length : null,
    avgMiles: withMiles.length ? withMiles.reduce((a, e) => a + e.miles!, 0) / withMiles.length : null,
  };
}

export interface SiteRow { name: string; days: number; min: number; startDays: number; endDays: number }
export interface RouteRow extends Totals { from: string; to: string; kind: DriveKind; outliers: number }

/** Statistics on where you work and how you get there, for a set of entries. */
export function siteStats(entries: Entry[], s: Settings, now: Date) {
  const sites = new Map<string, SiteRow & { daySet: Set<string> }>();
  const site = (name: string) => {
    const k = key(name);
    let row = sites.get(k);
    if (!row) sites.set(k, (row = { name: name.trim(), days: 0, min: 0, startDays: 0, endDays: 0, daySet: new Set() }));
    return row;
  };

  for (const [day, list] of groupBy(entries, (e) => e.date)) {
    const sorted = [...list].sort(compareEntries);
    const atWork = sorted.filter((e) => !e.drive && !isLegacyTravel(e) && e.category !== 'personal');
    for (const e of atWork) {
      const name = siteOf(e, sorted, s);
      if (!name) continue;
      const row = site(name);
      row.min += entryMinutes(e, now);
      row.daySet.add(day);
    }
    for (const e of sorted) if (e.drive && e.category === 'work' && e.toSite.trim() && key(e.toSite) !== key(s.homeSite)) site(e.toSite).daySet.add(day);
    const work = atWork.filter((e) => e.category === 'work');
    const first = work[0] && siteOf(work[0], sorted, s);
    const last = work.at(-1) && siteOf(work.at(-1)!, sorted, s);
    if (first) site(first).startDays++;
    if (last) site(last).endDays++;
  }
  const siteRows: SiteRow[] = [...sites.values()]
    .map(({ daySet, ...r }) => ({ ...r, days: daySet.size }))
    .sort((a, b) => b.min - a.min);

  const drives = entries.filter((e) => driveKind(e, s));
  const byKind = new Map(DRIVE_KINDS.map(([k]) => [k, totals(drives.filter((e) => driveKind(e, s) === k), now)]));

  const routes: RouteRow[] = [...groupBy(drives, (e) => `${key(e.fromSite)}→${key(e.toSite)}`)]
    .map(([, list]) => ({
      from: list[0].fromSite.trim(),
      to: list[0].toSite.trim(),
      kind: driveKind(list[0], s)!,
      outliers: list.filter((e) => e.outlier).length,
      ...totals(list, now),
    }))
    .sort((a, b) => b.count - a.count);

  return { sites: siteRows, byKind, routes, driveCount: drives.length };
}
