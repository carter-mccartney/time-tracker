import { useMemo, useState } from 'react';
import { download, entriesToCsv } from '../lib/files';
import {
  addDays, clockTime, compareEntries, entryMinutes, fmtClock, fmtDay, fmtDuration, fmtHours,
  groupBy, isoDate, parseDate, weekStart, workedMinutesByDay,
} from '../lib/time';
import { DRIVE_KINDS, siteStats } from '../lib/sites';
import type { Entry, Settings } from '../lib/types';

export type View = 'work' | 'personal';
export const VIEWS: [View, string][] = [['work', 'Work'], ['personal', 'Personal']];

/** Work view: work and breaks (breaks are part of your work day). Personal view: personal time. */
export const inView = (e: Entry, v: View) => (v === 'personal' ? e.category === 'personal' : e.category !== 'personal');

/** Minutes per day: counted work time for the work view, plain clock time for personal. */
function minutesByDay(list: Entry[], v: View, s: Settings, now: Date) {
  if (v === 'work') return workedMinutesByDay(list, s, now);
  const out = new Map<string, number>();
  for (const e of list) out.set(e.date, (out.get(e.date) ?? 0) + entryMinutes(e, now));
  return out;
}

type Preset = 'today' | 'week' | 'lastweek' | 'month' | 'lastmonth' | 'custom';

function presetRange(p: Preset, today: string): [string, string] {
  const d = parseDate(today);
  switch (p) {
    case 'today': return [today, today];
    case 'week': return [weekStart(today), today];
    case 'lastweek': { const s = addDays(weekStart(today), -7); return [s, addDays(s, 6)]; }
    case 'month': return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), today];
    case 'lastmonth': return [isoDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)), isoDate(new Date(d.getFullYear(), d.getMonth(), 0))];
    default: return [today, today];
  }
}

interface Props { entries: Entry[]; settings: Settings; now: Date }

export function Reports({ entries, settings, now }: Props) {
  const today = isoDate(now);
  const [preset, setPreset] = useState<Preset>('week');
  const [custom, setCustom] = useState<[string, string]>(presetRange('week', today));
  const [showDetail, setShowDetail] = useState(false);
  const [view, setView] = useState<View>('work');
  const [from, to] = preset === 'custom' ? custom : presetRange(preset, today);

  const viewEntries = useMemo(() => entries.filter((e) => inView(e, view)), [entries, view]);
  const inRange = useMemo(
    () => viewEntries.filter((e) => e.date >= from && e.date <= to).sort(compareEntries),
    [viewEntries, from, to],
  );
  const byDay = minutesByDay(inRange, view, settings, now);
  const daysWorked = byDay.size;
  const rangeKpis = kpis(byDay, inRange.length, today);
  const allTime = useMemo(
    () => kpis(minutesByDay(viewEntries, view, settings, now), viewEntries.length, today),
    [viewEntries, view, settings, now, today],
  );
  const firstDay = viewEntries.reduce((a, e) => (!a || e.date < a ? e.date : a), '');
  // Project and type totals: work only in the work view (breaks are summed separately).
  const counted = view === 'work' ? inRange.filter((e) => e.category === 'work') : inRange;
  const breakMin = view === 'work' ? inRange.filter((e) => e.category === 'break').reduce((a, e) => a + entryMinutes(e, now), 0) : 0;

  const breakdown = (key: (e: Entry) => string) =>
    [...groupBy(counted, key)]
      .map(([name, list]) => ({ name: name || 'No project yet', count: list.length, min: list.reduce((a, e) => a + entryMinutes(e, now), 0) }))
      .sort((a, b) => b.min - a.min);
  const byProject = breakdown((e) => e.project);
  const byType = breakdown((e) => e.type);
  const rawTotal = byProject.reduce((a, r) => a + r.min, 0);

  const presets: [Preset, string][] = [
    ['today', 'Today'], ['week', 'This week'], ['lastweek', 'Last week'],
    ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Custom'],
  ];

  return (
    <div className="stack">
      <section className="card filters no-print">
        <div className="seg" role="group" aria-label="Work or personal">
          {VIEWS.map(([v, label]) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Date range">
          {presets.map(([p, label]) => (
            <button key={p} className={preset === p ? 'on' : ''} onClick={() => setPreset(p)}>{label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <label className="inline">From <input type="date" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} /></label>
            <label className="inline">To <input type="date" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} /></label>
          </>
        )}
        <span className="push-right" />
        <button className="ghost sm" onClick={() => download(`${view === 'personal' ? 'personal' : 'time'}-log_${from}_to_${to}.csv`, entriesToCsv(inRange), 'text/csv')}>Export CSV</button>
        <button className="ghost sm" onClick={() => window.print()}>Print</button>
      </section>

      <h2 className="report-title">
        {view === 'personal' && 'Personal · '}{from === to ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(to)}`}
        <span className="print-only muted small"> · generated {fmtDay(today)} {fmtClock(clockTime(now))}</span>
      </h2>

      <KpiTiles k={rangeKpis} label="Selected range KPIs" view={view} />

      {viewEntries.length > 0 && (
        <section className="all-time">
          <h2 className="report-title">All time <span className="muted small">· since {fmtDay(firstDay)}</span></h2>
          <KpiTiles k={allTime} label="All-time KPIs" view={view} />
        </section>
      )}

      {inRange.length === 0 ? <p className="empty">No entries in this range.</p> : (
        <>
          <div className="two-col">
            <Breakdown title="By project" rows={byProject} total={rawTotal} />
            <Breakdown title="By type" rows={byType} total={rawTotal} />
          </div>
          {daysWorked > 1 && (
            <section className="card">
              <h2>By day</h2>
              <table className="table">
                <thead><tr><th>Day</th><th className="num">{view === 'work' ? 'Worked' : 'Time'}</th><th className="num">Hours</th></tr></thead>
                <tbody>
                  {[...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([day, min]) => (
                    <tr key={day}><td>{fmtDay(day)}</td><td className="num">{fmtDuration(min)}</td><td className="num">{fmtHours(min)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <section className="card">
            <h2 className="day-head">
              <span>Detail</span>
              <label className="inline no-print"><input type="checkbox" checked={showDetail} onChange={(e) => setShowDetail(e.target.checked)} /> Show every entry</label>
            </h2>
            {showDetail ? (
              <table className="table detail">
                <thead><tr><th>Date</th><th>Time</th><th className="num">Dur.</th><th>Project</th><th>Type</th><th>Where</th><th>Notes</th></tr></thead>
                <tbody>
                  {inRange.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{fmtDay(e.date, false)}</td>
                      <td className="nowrap">{fmtClock(e.start)}–{e.end ? fmtClock(e.end) : '…'}</td>
                      <td className="num">{fmtDuration(entryMinutes(e, now))}</td>
                      <td>{e.project}{e.category === 'break' && <span className="pill">break</span>}</td><td>{e.type}</td>
                      <td className="nowrap">{e.drive ? `${e.fromSite || '?'} → ${e.toSite || '?'}${e.miles !== null ? ` · ${e.miles} mi` : ''}` : e.site}</td>
                      <td className="notes-cell">{e.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="muted small">Turn on to list each entry with its notes (included when printing).</p>}
          </section>
          <SitesReport entries={inRange} settings={settings} now={now} />
          <p className="muted small">
            {view === 'work' ? <>
              Project and type totals are clock time for work entries{breakMin > 0 && <> (breaks logged: {fmtDuration(breakMin)}, not counted)</>}.
              "Total worked" applies the lunch rule (lunch over {settings.lunchAllowanceMin} min a day isn't counted) and the commute rule
              (a commute counts only past {settings.commuteGraceMin} min over normal, then the time over normal). Breaks never count.
            </> : 'Personal time is clock time and never counts toward your work hours.'}
          </p>
        </>
      )}
    </div>
  );
}

interface Kpis {
  total: number;
  days: number;
  avg: number;
  entries: number;
  longest: [string, number] | null;
  shortest: [string, number] | null;
}

/** Totals for a set of days. Today is left out of "shortest day" because it's still in progress. */
function kpis(byDay: Map<string, number>, entryCount: number, today: string): Kpis {
  const days = [...byDay];
  const total = days.reduce((a, [, m]) => a + m, 0);
  const longest = days.reduce<[string, number] | null>((best, d) => (!best || d[1] > best[1] ? d : best), null);
  const shortest = days
    .filter(([day]) => day !== today)
    .reduce<[string, number] | null>((best, d) => (!best || d[1] < best[1] ? d : best), null);
  return { total, days: days.length, avg: days.length ? total / days.length : 0, entries: entryCount, longest, shortest };
}

function KpiTiles({ k, label, view }: { k: Kpis; label: string; view: View }) {
  const day = (d: [string, number] | null) => (d ? fmtDay(d[0]) : '—');
  return (
    <section className="stats six" aria-label={label}>
      <div className="stat"><span className="stat-label">{view === 'work' ? 'Total worked' : 'Total time'}</span><span className="stat-value">{fmtDuration(k.total)}</span><span className="stat-sub">{fmtHours(k.total)} hours</span></div>
      <div className="stat"><span className="stat-label">{view === 'work' ? 'Days worked' : 'Days'}</span><span className="stat-value">{k.days}</span></div>
      <div className="stat"><span className="stat-label">Avg per day</span><span className="stat-value">{fmtDuration(k.avg)}</span></div>
      <div className="stat"><span className="stat-label">Entries</span><span className="stat-value">{k.entries}</span></div>
      <div className="stat"><span className="stat-label">Longest day</span><span className="stat-value">{k.longest ? fmtDuration(k.longest[1]) : '—'}</span><span className="stat-sub">{day(k.longest)}</span></div>
      <div className="stat"><span className="stat-label">Shortest day</span><span className="stat-value">{k.shortest ? fmtDuration(k.shortest[1]) : '—'}</span><span className="stat-sub">{k.shortest ? day(k.shortest) : 'No completed days yet'}</span></div>
    </section>
  );
}

function Breakdown({ title, rows, total }: { title: string; rows: { name: string; count: number; min: number }[]; total: number }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <table className="table">
        <thead><tr><th>Name</th><th className="num">Time</th><th className="num">%</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const pct = total ? (r.min / total) * 100 : 0;
            return (
              <tr key={r.name}>
                <td>
                  <div className="bar-cell">
                    <span>{r.name} <span className="muted small">×{r.count}</span></span>
                    <span className="bar" style={{ width: `${pct}%` }} />
                  </div>
                </td>
                <td className="num nowrap">{fmtDuration(r.min)}</td>
                <td className="num">{pct.toFixed(0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const fmtMiles = (m: number | null) => (m === null ? '—' : `${m.toFixed(1)} mi`);
const fmtAvg = (min: number | null) => (min === null ? '—' : fmtDuration(min));

/** Where you worked and how you got there, for the selected range. */
function SitesReport({ entries, settings, now }: { entries: Entry[]; settings: Settings; now: Date }) {
  const stats = useMemo(() => siteStats(entries, settings, now), [entries, settings, now]);
  if (stats.sites.length === 0 && stats.driveCount === 0) return null;
  const kinds = DRIVE_KINDS.filter(([k]) => stats.byKind.get(k)!.count > 0);
  return (
    <>
      {stats.sites.length > 0 && (
        <section className="card">
          <h2>Sites</h2>
          <table className="table">
            <thead><tr><th>Site</th><th className="num">Days there</th><th className="num">Time there</th><th className="num">Started day</th><th className="num">Ended day</th></tr></thead>
            <tbody>
              {stats.sites.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}{r.name.toLowerCase() === settings.homeSite.trim().toLowerCase() && <span className="pill">home</span>}</td>
                  <td className="num">{r.days}</td>
                  <td className="num nowrap">{fmtDuration(r.min)}</td>
                  <td className="num">{r.startDays}</td>
                  <td className="num">{r.endDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Entries without a Site use where your last drive that day ended, or your usual site.</p>
        </section>
      )}
      {stats.driveCount > 0 && (
        <section className="card">
          <h2>Drives</h2>
          <table className="table">
            <thead><tr><th>Kind</th><th className="num">Drives</th><th className="num">Total time</th><th className="num">Total miles</th><th className="num">Avg time</th><th className="num">Avg miles</th></tr></thead>
            <tbody>
              {kinds.map(([k, label]) => {
                const t = stats.byKind.get(k)!;
                return (
                  <tr key={k}>
                    <td>{label}</td><td className="num">{t.count}</td><td className="num nowrap">{fmtDuration(t.min)}</td>
                    <td className="num nowrap">{t.miles.toFixed(1)}</td><td className="num nowrap">{fmtAvg(t.avgMin)}</td><td className="num nowrap">{fmtMiles(t.avgMiles)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3>By route</h3>
          <table className="table">
            <thead><tr><th>Route</th><th className="num">Drives</th><th className="num">Avg time</th><th className="num">Avg miles</th><th className="num">Total</th></tr></thead>
            <tbody>
              {stats.routes.map((r) => (
                <tr key={`${r.from}→${r.to}`}>
                  <td>
                    {r.from || r.to ? `${r.from || '?'} → ${r.to || '?'}` : <span className="muted">No route (older Travel entries)</span>}
                    {r.outliers > 0 && <span className="muted small"> · {r.outliers} outlier{r.outliers > 1 ? 's' : ''} left out of averages</span>}
                  </td>
                  <td className="num">{r.count}</td>
                  <td className="num nowrap">{fmtAvg(r.avgMin)}</td>
                  <td className="num nowrap">{fmtMiles(r.avgMiles)}</td>
                  <td className="num nowrap">{fmtDuration(r.min)} · {r.miles.toFixed(1)} mi</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Averages leave out drives marked as outliers and drives still in progress. Totals include everything.</p>
        </section>
      )}
    </>
  );
}
