import { useState } from 'react';
import type { Entry, Settings, Site } from '../lib/types';

interface Props {
  settings: Settings;
  sites: Site[];
  /** Every site name in use or saved. */
  siteNames: string[];
  entries: Entry[];
  onSaveSettings(s: Settings): void;
  onSaveSite(site: Site, oldName?: string): Promise<void>;
  onRemoveSite(name: string): Promise<void>;
  onRenameSite(from: string, to: string): Promise<boolean>;
}

const lower = (s: string) => s.trim().toLowerCase();

/** Settings → Sites & commute: home, usual site, normal commute times, and site addresses. */
export function SitesSettings({ settings, sites, siteNames, entries, onSaveSettings, onSaveSite, onRemoveSite, onRenameSite }: Props) {
  const [home, setHome] = useState(settings.homeSite);
  const [usual, setUsual] = useState(settings.usualSite);
  const [toWork, setToWork] = useState(String(settings.commuteToWorkMin));
  const [toHome, setToHome] = useState(String(settings.commuteHomeMin));
  const [grace, setGrace] = useState(String(settings.commuteGraceMin));
  const [msg, setMsg] = useState('');
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');

  function saveCommute() {
    const a = Number(toWork), b = Number(toHome), g = Number(grace);
    const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 600;
    if (!home.trim()) return setMsg('Give your home a name, e.g. Home.');
    if (!ok(a) || !ok(b) || !ok(g)) return setMsg('Enter whole minutes between 0 and 600.');
    onSaveSettings({ ...settings, homeSite: home.trim(), usualSite: usual.trim(), commuteToWorkMin: a, commuteHomeMin: b, commuteGraceMin: g });
    setMsg('Saved.');
  }

  async function addSite() {
    const name = newName.trim();
    if (!name) return;
    await onSaveSite({ name, address: newAddress.trim() });
    setNewName('');
    setNewAddress('');
  }

  const uses = (name: string) =>
    entries.filter((e) => [e.site, e.fromSite, e.toSite].some((v) => lower(v) === lower(name))).length;
  const rows = siteNames.map((name) => ({ name, saved: sites.find((x) => lower(x.name) === lower(name)), count: uses(name) }));

  return (
    <section className="card">
      <h2>Sites &amp; commute</h2>
      <p className="muted small">
        A <strong>Work</strong> drive from or to your home is a commute. It doesn't count as work unless it runs more than the grace
        period over normal; then everything over normal counts. Drives between sites always count.
      </p>
      <div className="form-grid two">
        <label><span>Home is called</span><input list="dl-sites" value={home} onChange={(e) => setHome(e.target.value)} /></label>
        <label>
          <span>Usual work site</span>
          <input list="dl-sites" value={usual} onChange={(e) => setUsual(e.target.value)} placeholder="e.g. MCRP" />
          <small>Prefills Site when no drive says where you are.</small>
        </label>
        <label><span>Normal commute to work (min)</span><input type="number" min="0" max="600" value={toWork} onChange={(e) => setToWork(e.target.value)} /></label>
        <label><span>Normal commute home (min)</span><input type="number" min="0" max="600" value={toHome} onChange={(e) => setToHome(e.target.value)} /></label>
        <label>
          <span>Grace period (min)</span>
          <input type="number" min="0" max="600" value={grace} onChange={(e) => setGrace(e.target.value)} />
          <small>Rush-hour slack. A drive home of up to {(Number(toHome) || 0) + (Number(grace) || 0)} min counts nothing; a {(Number(toHome) || 0) + (Number(grace) || 0) + 10}-min drive counts {(Number(grace) || 0) + 10} min.</small>
        </label>
      </div>
      <div className="form-actions">
        <button className="primary" onClick={saveCommute}>Save</button>
        {msg && <span className="muted small" role="status">{msg}</span>}
      </div>

      <h3>Sites</h3>
      <p className="muted small">
        Use short names (like site codes) in drives and the Site field. Addresses are optional, stay private to you (even when you
        share your log), and add an "Open route in Maps" link to drives.
      </p>
      <table className="table sites-table">
        <thead><tr><th>Name</th><th>Address</th><th className="num">Entries</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <SiteRow
              key={r.name}
              name={r.name}
              address={r.saved?.address ?? ''}
              saved={!!r.saved}
              count={r.count}
              isHome={lower(r.name) === lower(settings.homeSite)}
              onSave={(address) => onSaveSite({ name: r.saved?.name ?? r.name, address })}
              onRemove={r.saved ? () => onRemoveSite(r.saved!.name) : undefined}
              onRename={onRenameSite}
            />
          ))}
          <tr>
            <td><input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New site, e.g. MIVC" aria-label="New site name" /></td>
            <td><input value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="Address (optional)" aria-label="New site address" /></td>
            <td />
            <td><button className="ghost sm" onClick={addSite} disabled={!newName.trim()}>Add</button></td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function SiteRow({ name, address, saved, count, isHome, onSave, onRemove, onRename }: {
  name: string; address: string; saved: boolean; count: number; isHome: boolean;
  onSave(address: string): Promise<void>; onRemove?(): void; onRename(from: string, to: string): Promise<boolean>;
}) {
  const [value, setValue] = useState(address);
  const dirty = value.trim() !== address.trim();

  async function rename() {
    const to = window.prompt(`Rename "${name}" to (use an existing name to merge):`, name)?.trim();
    if (to && to !== name) await onRename(name, to);
  }

  return (
    <tr>
      <td className="nowrap">{name}{isHome && <span className="pill">home</span>}</td>
      <td><input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Address (optional)" aria-label={`Address of ${name}`} /></td>
      <td className="num">{count}</td>
      <td className="nowrap">
        {dirty && <button className="ghost sm" onClick={() => onSave(value.trim())}>Save</button>}
        <button className="ghost sm" onClick={rename}>Rename</button>
        {onRemove && saved && count === 0 && <button className="ghost sm" onClick={onRemove}>Remove</button>}
      </td>
    </tr>
  );
}
