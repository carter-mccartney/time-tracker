import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { inferDriveFrom, inferSite, usualMiles } from '../lib/sites';
import { atTime, clockTime, commuteKind, fmtDuration, inputTime, isoDate, normalCommute, toSeconds } from '../lib/time';
import { CATEGORIES, makeEntry, type Category, type Entry, type Settings, type Site } from '../lib/types';

interface Props {
  initial: Entry;
  isNew: boolean;
  /** Your log and settings, used to prefill the site, where a drive starts and its usual mileage. */
  entries: Entry[];
  settings: Settings;
  sites: Site[];
  onSubmit(entry: Entry): void;
  onDelete?(): void;
  onCancel?(): void;
  /** Shown when editing entries that still need details: saves, then opens the next one. */
  onSaveAndNext?(entry: Entry): void;
  /** Shown under the Start field, e.g. "Picks up where your last entry ended". */
  startHint?: string;
}

const numText = (n: number | null) => (n === null ? '' : String(n));
const toNum = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));
const lower = (s: string) => s.trim().toLowerCase();

/** Project/Type/Site inputs use the shared <datalist>s rendered in App (suggestions, but new names allowed). */
export function EntryForm({ initial, isNew, entries, settings, sites, onSubmit, onDelete, onCancel, onSaveAndNext, startHint }: Props) {
  const others = entries.filter((e) => e.id !== initial.id);
  const siteAt = (d: string, t: string) => inferSite(others, d || isoDate(), t || clockTime(), settings);

  const [date, setDate] = useState(initial.date);
  const [start, setStart] = useState(inputTime(initial.start));
  const [end, setEnd] = useState(inputTime(initial.end));
  const [project, setProject] = useState(initial.project);
  const [type, setType] = useState(initial.type);
  const [notes, setNotes] = useState(initial.notes);
  const [category, setCategory] = useState<Category>(initial.category);
  // The site is prefilled from where your last drive ended; once you change it, it stays as you set it.
  const [site, setSite] = useState(initial.site || (initial.drive ? '' : siteAt(initial.date, inputTime(initial.start))));
  const [siteTouched, setSiteTouched] = useState(!!initial.site);
  const [drive, setDrive] = useState(initial.drive);
  const [fromSite, setFromSite] = useState(initial.fromSite);
  const [toSite, setToSite] = useState(initial.toSite);
  const [miles, setMiles] = useState(numText(initial.miles));
  const [milesAuto, setMilesAuto] = useState(initial.miles === null);
  const [odoStart, setOdoStart] = useState(numText(initial.odoStart));
  const [odoEnd, setOdoEnd] = useState(numText(initial.odoEnd));
  const [outlier, setOutlier] = useState(initial.outlier);
  const [error, setError] = useState('');

  function refreshSite(d: string, t: string) {
    if (!siteTouched) setSite(siteAt(d, t));
  }

  function prefillMiles(from: string, to: string) {
    if (!milesAuto) return;
    const m = usualMiles(others, from, to);
    setMiles(m === null ? '' : String(m));
  }

  function turnOnDrive() {
    setDrive(true);
    const from = fromSite || inferDriveFrom(others, date || isoDate(), start || clockTime(), settings);
    setFromSite(from);
    prefillMiles(from, toSite);
  }

  function changeProject(value: string) {
    setProject(value);
    const v = lower(value);
    // Same as the workbook: picking "Lunch" fills in the Lunch type.
    if (v === 'lunch' && !type.trim()) setType('Lunch');
    if (v === 'break') {
      setCategory('break');
      if (!type.trim()) setType('Break');
    }
    if (v === 'travel') {
      if (!type.trim()) setType('Travel');
      if (!drive) turnOnDrive();
    }
  }

  function toggleDrive(on: boolean) {
    if (!on) return setDrive(false);
    turnOnDrive();
    if (!project.trim()) setProject('Travel');
    if (!type.trim()) setType('Travel');
  }

  function changeOdo(startText: string, endText: string) {
    setOdoStart(startText);
    setOdoEnd(endText);
    const a = toNum(startText), b = toNum(endText);
    if (a !== null && b !== null && b >= a) {
      setMiles(String(Math.round((b - a) * 10) / 10));
      setMilesAuto(false);
    }
  }

  // Only the times matter right away; everything else can be filled in later.
  function submit(e?: FormEvent, next = false) {
    e?.preventDefault();
    const s = start || clockTime();
    if (end && toSeconds(end) === toSeconds(s)) return setError('End time is the same as the start time.');
    const m = toNum(miles), oa = toNum(odoStart), ob = toNum(odoEnd);
    if ((miles.trim() && m === null) || (m !== null && m < 0)) return setError('Miles must be a number of 0 or more.');
    if (oa !== null && ob !== null && ob < oa) return setError('The ending odometer reading is lower than the starting one.');
    setError('');
    (next && onSaveAndNext ? onSaveAndNext : onSubmit)(makeEntry({
      ...initial,
      date: date || isoDate(),
      start: s,
      end: end || null,
      project: project.trim(),
      type: type.trim(),
      notes: notes.trim(),
      category,
      site: drive || category === 'personal' ? '' : site.trim(),
      drive,
      fromSite: drive ? fromSite.trim() : '',
      toSite: drive ? toSite.trim() : '',
      miles: drive ? m : null,
      odoStart: drive ? oa : null,
      odoEnd: drive ? ob : null,
      outlier: drive && outlier,
    }));
  }

  const submitOnCtrlEnter = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
  };

  const overnight = end && start && toSeconds(end) < toSeconds(start);
  const label = !isNew ? 'Save' : end ? 'Log entry' : 'Start timer';
  const address = (name: string) => sites.find((x) => lower(x.name) === lower(name))?.address.trim() ?? '';
  const mapsUrl = drive && address(fromSite) && address(toSite)
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(address(fromSite))}&destination=${encodeURIComponent(address(toSite))}&travelmode=driving`
    : '';

  return (
    <form className="entry-form" onSubmit={submit} onKeyDown={submitOnCtrlEnter}>
      <div className="form-top">
        <div className="seg" role="group" aria-label="Category">
          {CATEGORIES.map(([c, text]) => (
            <button type="button" key={c} className={category === c ? 'on' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>{text}</button>
          ))}
        </div>
        <label className="inline check">
          <input type="checkbox" checked={drive} onChange={(e) => toggleDrive(e.target.checked)} /> Drive
        </label>
        <span className="muted small">{categoryHelp(category)}</span>
      </div>
      <div className="form-grid">
        <label className="f-date">
          <span>Date</span>
          <input type="date" value={date} onChange={(e) => { setDate(e.target.value); refreshSite(e.target.value, start); }} required />
        </label>
        <label className="f-start">
          <span>Start</span>
          <div className="with-btn">
            <input type="time" value={start} onChange={(e) => { setStart(e.target.value); refreshSite(date, e.target.value); }} placeholder="now" />
            <button type="button" className="ghost sm" onClick={() => { const t = clockTime(); setStart(t); refreshSite(date, t); }}>Now</button>
          </div>
          <small>{start ? startHint : 'Blank = now'}</small>
        </label>
        <label className="f-end">
          <span>End</span>
          <div className="with-btn">
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            <button type="button" className="ghost sm" onClick={() => setEnd(clockTime())}>Now</button>
          </div>
          <small>{overnight ? 'Ends after midnight' : end ? '' : 'Blank = timer keeps running'}</small>
        </label>

        <label className="f-project">
          <span>Project</span>
          <input list="dl-projects" value={project} onChange={(e) => changeProject(e.target.value)} placeholder="Optional, add later" autoComplete="off" />
        </label>
        <label className="f-type">
          <span>Type</span>
          <input list="dl-types" value={type} onChange={(e) => setType(e.target.value)} placeholder="Optional, add later" autoComplete="off" />
        </label>
        {drive ? (
          <fieldset className="f-drive">
            <legend>Drive</legend>
            <label>
              <span>From</span>
              <input list="dl-sites" value={fromSite} onChange={(e) => { setFromSite(e.target.value); prefillMiles(e.target.value, toSite); }} placeholder="e.g. Home" autoComplete="off" />
            </label>
            <label>
              <span>To</span>
              <input list="dl-sites" value={toSite} onChange={(e) => { setToSite(e.target.value); prefillMiles(fromSite, e.target.value); }} placeholder="e.g. MIVC" autoComplete="off" />
            </label>
            <label>
              <span>Miles</span>
              <input type="number" min="0" step="0.1" inputMode="decimal" value={miles} onChange={(e) => { setMiles(e.target.value); setMilesAuto(false); }} />
              <small>{milesAuto && miles ? 'Your usual for this route' : ''}</small>
            </label>
            <label>
              <span>Odometer start</span>
              <input type="number" min="0" step="0.1" inputMode="decimal" value={odoStart} onChange={(e) => changeOdo(e.target.value, odoEnd)} placeholder="Optional" />
            </label>
            <label>
              <span>Odometer end</span>
              <input type="number" min="0" step="0.1" inputMode="decimal" value={odoEnd} onChange={(e) => changeOdo(odoStart, e.target.value)} placeholder="Optional" />
              <small>{toNum(odoStart) !== null && toNum(odoEnd) !== null ? 'Fills in Miles' : ''}</small>
            </label>
            <label className="inline check f-outlier">
              <input type="checkbox" checked={outlier} onChange={(e) => setOutlier(e.target.checked)} />
              Outlier: leave out of drive-time averages (e.g. drove somewhere else instead of home)
            </label>
            <p className="muted small f-drive-note">
              {driveNote({ category, drive, fromSite, toSite, date, start, end, settings })}
              {mapsUrl && <> · <a href={mapsUrl} target="_blank" rel="noreferrer">Open route in Maps</a></>}
            </p>
          </fieldset>
        ) : category !== 'personal' && (
          <label className="f-site">
            <span>Site</span>
            <input list="dl-sites" value={site} onChange={(e) => { setSite(e.target.value); setSiteTouched(true); }} placeholder={settings.usualSite || 'e.g. MCRP'} autoComplete="off" />
            <small>{siteTouched ? '' : site ? 'Where your last drive ended. Change it if that\'s wrong.' : 'Set a usual site in Settings to fill this in'}</small>
          </label>
        )}

        <label className="f-notes">
          <span>Notes</span>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you work on?" />
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="primary">{label}</button>
        {onSaveAndNext && <button type="button" className="ghost" onClick={() => submit(undefined, true)}>Save &amp; next untitled</button>}
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>Cancel</button>}
        {onDelete && (
          <button type="button" className="danger ghost push-right" onClick={onDelete}>Delete</button>
        )}
        {isNew && <span className="kbd-hint">Ctrl+Enter to submit</span>}
      </div>
    </form>
  );
}

function categoryHelp(c: Category) {
  if (c === 'break') return "Shown with your work day; doesn't count as work.";
  if (c === 'personal') return "Kept in your personal log; doesn't count as work.";
  return 'Counts toward your hours.';
}

/** Explains how this drive will be counted, e.g. that a normal commute doesn't count. */
function driveNote(p: { category: Category; drive: boolean; fromSite: string; toSite: string; date: string; start: string; end: string; settings: Settings }) {
  const { settings: s } = p;
  if (p.category === 'personal') return 'Personal drive: tracked, not counted as work.';
  if (p.category === 'break') return "Logged as a break: it won't count as work.";
  const kind = commuteKind(makeEntry({ id: '', date: '', start: '00:00', end: null, category: 'work', drive: true, fromSite: p.fromSite, toSite: p.toSite }), s.homeSite);
  if (!kind) return p.fromSite && p.toSite ? 'Between sites: counts as work.' : `Between sites counts as work. A drive from or to "${s.homeSite}" is a commute.`;
  const normal = normalCommute(kind, s);
  const base = `Commute ${kind === 'to-work' ? 'to work' : 'home'}: counts as work only past ${normal + s.commuteGraceMin} min (normal ${normal} + ${s.commuteGraceMin} grace), then the time over ${normal} min.`;
  if (!p.start || !p.end) return base;
  let min = (atTime('2000-01-01', p.end).getTime() - atTime('2000-01-01', p.start).getTime()) / 60_000;
  if (min < 0) min += 1440;
  const counted = min > normal + s.commuteGraceMin ? min - normal : 0;
  return `${base} This one: ${fmtDuration(min)} → ${counted ? `${fmtDuration(counted)} counts` : 'nothing counts'}.`;
}
