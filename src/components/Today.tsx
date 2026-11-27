import { CalendarCard } from './CalendarCard';
import { EntryForm } from './EntryForm';
import type { CalendarSync } from '../lib/useCalendarSync';
import { EntryList } from './EntryList';
import {
  atTime, entryMinutes, fmtClock, fmtDay, fmtDuration, inputTime, isoDate, toSeconds,
  weekStart, workedMinutes, workedMinutesByDay,
} from '../lib/time';
import { makeEntry, type Entry, type Settings, type Site } from '../lib/types';

interface Props {
  entries: Entry[];
  settings: Settings;
  now: Date;
  running: Entry | undefined;
  needDetails: Entry[];
  /** Viewing someone else's log with view-only access. */
  readOnly?: boolean;
  /** Present when calendar sync is set up. */
  calendar?: CalendarSync;
  onAdd(entry: Entry): void;
  /** One tap: end the running entry now (if any) and start a new, untitled one. */
  onNext(): void;
  /** The entry you paused, while nothing is running. */
  paused?: Entry;
  /** Start a new timer now with this entry's project, type and notes. */
  onResume(entry: Entry): void;
  /** End the running entry now and offer it as "Continue". */
  onPause(): void;
  /** End what's running and start a drive from where you are. */
  onStartDrive(): void;
  sites: Site[];
  onStop(): void;
  onEdit?(entry: Entry): void;
}

export function Today({ entries, settings, now, running, needDetails, readOnly, calendar, onAdd, onNext, paused, onResume, onPause, onStop, onStartDrive, onEdit, sites }: Props) {
  const today = isoDate(now);
  const todays = entries.filter((e) => e.date === today);
  // "Worked" only counts time that has already happened; "logged" also includes entries added ahead of time.
  const worked = workedMinutes(todays, settings, now, true);
  const logged = workedMinutes(todays, settings, now);
  const target = settings.dailyHours * 60;
  const left = target - worked;
  const monday = weekStart(today);
  const weekMin = [...workedMinutesByDay(entries.filter((e) => e.date >= monday && e.date <= today), settings, now, true).values()]
    .reduce((a, b) => a + b, 0);
  const pctOf = (min: number) => Math.min(100, Math.max(0, (min / target) * 100));

  // Like the workbook: the next entry starts where the last one ended.
  const lastEnded = todays.filter((e) => e.end).sort((a, b) => toSeconds(b.end!) - toSeconds(a.end!))[0];
  const defaultStart = running ? '' : lastEnded ? inputTime(lastEnded.end) : '';
  // What "Back to …" resumes: while a timer runs, the latest earlier task today with different details
  // (e.g. the training that was interrupted); otherwise the last task that ended.
  const resumeTarget = running
    ? [...todays].reverse().find((e) => e.id !== running.id && e.end && e.project.trim()
        && toSeconds(e.start) <= toSeconds(running.start) && !sameDetails(e, running))
    : paused ?? (lastEnded?.project.trim() ? lastEnded : undefined);
  const pausedAt = paused?.end ? atTime(paused.date, paused.end) : null;
  const blank = makeEntry({ id: '', date: today, start: defaultStart, end: null });

  return (
    <div className="stack">
      <section className="stats" aria-label="Today at a glance">
        <div className="stat">
          <span className="stat-label">Worked today</span>
          <span className="stat-value">{fmtDuration(worked)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{left >= 0 ? 'Time left' : 'Over target'}</span>
          <span className="stat-value">{fmtDuration(Math.abs(left))}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Probable end</span>
          <span className="stat-value">{left > 0 ? fmtClock(new Date(now.getTime() + left * 60_000)) : 'Done'}</span>
        </div>
        <div className="stat">
          <span className="stat-label">This week</span>
          <span className="stat-value">{fmtDuration(weekMin)}</span>
        </div>
        <ProgressRow label="So far" hint="Time that has already happened" minutes={worked} pct={pctOf(worked)} target={settings.dailyHours} />
        <ProgressRow label="Logged" hint="Includes entries logged ahead of time" minutes={logged} pct={pctOf(logged)} target={settings.dailyHours} upcoming />
        {logged - worked >= 1 && (
          <p className="progress-note muted small">{fmtDuration(logged - worked)} of today's logged time hasn't happened yet.</p>
        )}
      </section>

      <section className={`card quick${running ? ' is-running' : paused ? ' is-paused' : ''}`} aria-label="Quick log">
        <div className="running-info">
          <span className={running ? 'pulse' : paused ? 'paused-icon' : 'idle-dot'} aria-hidden />
          <div>
            <div className="running-title">
              {running ? (running.project || <span className="untitled">Untitled</span>)
                : paused ? <>Paused · {paused.project || <span className="untitled">Untitled</span>}</>
                : 'Not tracking'}
              {(running ?? paused)?.type && <span className="pill">{(running ?? paused)!.type}</span>}
            </div>
            <div className="muted small">
              {running
                ? <>Since {fmtClock(running.start)}{running.date !== today && ` on ${fmtDay(running.date, false)}`}
                    {running.drive && ` · ${running.fromSite || '?'} → ${running.toSite || 'where to? Tap Details'}`}{running.notes && ` · ${running.notes}`}</>
                : paused && pausedAt
                ? <>Paused at {fmtClock(pausedAt)}{paused.date !== today && ` on ${fmtDay(paused.date, false)}`} · break {fmtDuration((now.getTime() - pausedAt.getTime()) / 60_000)} (not logged){paused.notes && ` · ${paused.notes}`}</>
                : lastEnded ? `Last entry ended at ${fmtClock(lastEnded.end!)}` : 'Tap Start when you begin.'}
            </div>
          </div>
        </div>
        <div className="running-actions">
          {running && <span className="running-elapsed">{fmtDuration(entryMinutes(running, now))}</span>}
          {readOnly ? null : running ? (
            <>
              <button className="primary" onClick={onNext} title="End this entry now and start a new one">Next</button>
              <button className="ghost" onClick={onPause} title="End this entry now and continue it later; the break isn't logged">Pause</button>
              <button className="ghost" onClick={onStop}>Stop</button>
              <button className="ghost" onClick={() => onEdit?.(running)}>Details</button>
              {resumeTarget && <ResumeButton entry={resumeTarget} label="Back to" onResume={onResume} />}
              {!running.drive && <DriveButton onClick={onStartDrive} />}
            </>
          ) : paused ? (
            <>
              <button className="primary" onClick={() => onResume(paused)}
                title="Start a new entry now with the same project, type and notes">▶ Continue</button>
              <button className="ghost" onClick={onNext}>Start something new</button>
              <DriveButton onClick={onStartDrive} />
            </>
          ) : (
            <>
              <button className="primary" onClick={onNext}>Start now</button>
              {resumeTarget && <ResumeButton entry={resumeTarget} label="Resume" onResume={onResume} />}
              <DriveButton onClick={onStartDrive} />
            </>
          )}
        </div>
        {!readOnly && <p className="quick-help muted small">
          {running
            ? <><strong>Next</strong> ends this entry at {fmtClock(now)} and starts a new one. Add project and notes whenever you have a moment.
                {resumeTarget && <> <strong>Back to</strong> ends it and picks <em>{resumeTarget.project}</em> up again with the same details.</>}</>
            : paused
            ? <><strong>Continue</strong> starts a new {paused.project ? <em>{paused.project}</em> : 'entry'} entry at {fmtClock(now)} with the same details. The break stays unlogged.</>
            : <><strong>Start now</strong> begins an untitled entry at {fmtClock(now)}. You can name it later.
                {resumeTarget && <> <strong>Resume</strong> picks <em>{resumeTarget.project}</em> back up with the same details.</>}</>}
        </p>}
      </section>

      {calendar && !readOnly && <CalendarCard calendar={calendar} />}

      {!readOnly && needDetails.length > 0 && (
        <p className="notice needs" role="status">
          {needDetails.length === 1 ? '1 entry needs' : `${needDetails.length} entries need`} a project.
          <button className="ghost sm" onClick={() => onEdit?.(needDetails[0])}>Fill in details</button>
        </p>
      )}

      <section className="card">
        <h2>Today · {fmtDay(today)}</h2>
        <EntryList entries={todays} now={now} onEdit={onEdit} onResume={readOnly ? undefined : onResume} />
      </section>

      {!readOnly && <details className="card add-entry">
        <summary><h2>Add an entry with specific times</h2></summary>
        <p className="muted small">For time you didn't track live. Only the times are needed; the rest can wait. Leaving End blank starts a timer{running ? ' and stops the current one' : ''}.</p>
        <EntryForm
          key={`${entries.length}-${running?.id ?? ''}-${lastEnded?.id ?? ''}`}
          initial={blank}
          isNew
          onSubmit={onAdd}
          startHint={lastEnded ? 'Picks up where your last entry ended' : ''}
          entries={entries}
          settings={settings}
          sites={sites}
        />
      </details>}
    </div>
  );
}

function ProgressRow({ label, hint, minutes, pct, target, upcoming }: {
  label: string; hint: string; minutes: number; pct: number; target: number; upcoming?: boolean;
}) {
  return (
    <div className="progress-row" title={hint}>
      <span className="progress-name">{label}</span>
      <div className={`progress${upcoming ? ' upcoming' : ''}`} role="progressbar" aria-label={`${label}: ${hint}`}
        aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="progress-value">{fmtDuration(minutes)} · {Math.round(pct)}% of {target}h</span>
    </div>
  );
}

const sameDetails = (a: Entry, b: Entry) =>
  a.project.trim() === b.project.trim() && a.type.trim() === b.type.trim() && a.notes.trim() === b.notes.trim();

function ResumeButton({ entry, label, onResume }: { entry: Entry; label: string; onResume(e: Entry): void }) {
  return (
    <button className="ghost resume" onClick={() => onResume(entry)}
      title={`Start a new timer now for ${entry.project}${entry.type ? ` · ${entry.type}` : ''}, with the same notes`}>
      ↻ {label} {entry.project}
    </button>
  );
}

function DriveButton({ onClick }: { onClick(): void }) {
  return (
    <button className="ghost resume" onClick={onClick} title="End what you're doing and start a drive from where you are">
      🚗 Drive
    </button>
  );
}
