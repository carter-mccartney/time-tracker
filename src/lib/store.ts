import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_SETTINGS, makeEntry, type Entry, type Settings, type Site } from './types';

/** Where entries live. The app talks only to this interface, so local and cloud behave the same. */
export interface Store {
  /** local = this browser; cloud = your own account; shared = someone else's log shared with you. */
  kind: 'local' | 'cloud' | 'shared';
  list(): Promise<Entry[]>;
  /** Insert or update (matched by id). */
  saveMany(entries: Entry[]): Promise<void>;
  remove(id: string): Promise<void>;
  loadSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<void>;
  /** Your sites (names and addresses). Not shared with people you share your log with. */
  loadSites(): Promise<Site[]>;
  saveSite(site: Site, oldName?: string): Promise<void>;
  removeSite(name: string): Promise<void>;
}

// ---------- This device only (browser storage) ----------

const ENTRIES_KEY = 'tt.entries.v1';
const SETTINGS_KEY = 'tt.settings.v1';
const SITES_KEY = 'tt.sites.v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const localStore: Store = {
  kind: 'local',
  async list() {
    return readJson<Entry[]>(ENTRIES_KEY, []).map(makeEntry);
  },
  async saveMany(changed) {
    const byId = new Map(readJson<Entry[]>(ENTRIES_KEY, []).map((e) => [e.id, e]));
    for (const e of changed) byId.set(e.id, e);
    localStorage.setItem(ENTRIES_KEY, JSON.stringify([...byId.values()]));
  },
  async remove(id) {
    const rest = readJson<Entry[]>(ENTRIES_KEY, []).filter((e) => e.id !== id);
    localStorage.setItem(ENTRIES_KEY, JSON.stringify(rest));
  },
  async loadSettings() {
    return { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>(SETTINGS_KEY, {}) };
  },
  async saveSettings(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  },
  async loadSites() {
    return readJson<Site[]>(SITES_KEY, []);
  },
  async saveSite(site, oldName) {
    const rest = readJson<Site[]>(SITES_KEY, []).filter((x) => x.name !== site.name && x.name !== oldName);
    localStorage.setItem(SITES_KEY, JSON.stringify([...rest, site]));
  },
  async removeSite(name) {
    localStorage.setItem(SITES_KEY, JSON.stringify(readJson<Site[]>(SITES_KEY, []).filter((x) => x.name !== name)));
  },
};

/** Erases this browser's offline copy (used after it has been copied to the cloud). */
export function clearLocalEntries() {
  localStorage.removeItem(ENTRIES_KEY);
  localStorage.removeItem(SETTINGS_KEY);
  localStorage.removeItem(SITES_KEY);
}

// ---------- Supabase (cloud, signed in) ----------

interface Row {
  id: string;
  date: string;
  start_time: string;
  end_time: string | null;
  project: string;
  type: string;
  notes: string;
  category: string;
  site: string;
  drive: boolean;
  from_site: string;
  to_site: string;
  miles: number | string | null;
  odo_start: number | string | null;
  odo_end: number | string | null;
  outlier: boolean;
}

const COLUMNS = 'id,date,start_time,end_time,project,type,notes,category,site,drive,from_site,to_site,miles,odo_start,odo_end,outlier';
const SETTINGS_COLUMNS = 'daily_hours,lunch_allowance_min,home_site,usual_site,commute_to_work_min,commute_home_min,commute_grace_min';
const PAGE = 1000; // Supabase returns at most 1000 rows per request

const toRow = (e: Entry, userId: string) => ({
  id: e.id,
  user_id: userId,
  date: e.date,
  start_time: e.start,
  end_time: e.end,
  project: e.project,
  type: e.type,
  notes: e.notes,
  category: e.category,
  site: e.site,
  drive: e.drive,
  from_site: e.fromSite,
  to_site: e.toSite,
  miles: e.miles,
  odo_start: e.odoStart,
  odo_end: e.odoEnd,
  outlier: e.outlier,
});

type SettingsRow = Record<string, unknown>;

function settingsFrom(data: SettingsRow | null, error: unknown): Settings {
  if (error) throw error;
  if (!data) return DEFAULT_SETTINGS;
  const n = (v: unknown, fallback: number) => (v === null || v === undefined ? fallback : Number(v));
  const t = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
  const d = DEFAULT_SETTINGS;
  return {
    dailyHours: n(data.daily_hours, d.dailyHours),
    lunchAllowanceMin: n(data.lunch_allowance_min, d.lunchAllowanceMin),
    homeSite: t(data.home_site, d.homeSite),
    usualSite: t(data.usual_site, d.usualSite),
    commuteToWorkMin: n(data.commute_to_work_min, d.commuteToWorkMin),
    commuteHomeMin: n(data.commute_home_min, d.commuteHomeMin),
    commuteGraceMin: n(data.commute_grace_min, d.commuteGraceMin),
  };
}

const settingsRow = (s: Settings, userId: string) => ({
  user_id: userId,
  daily_hours: s.dailyHours,
  lunch_allowance_min: s.lunchAllowanceMin,
  home_site: s.homeSite,
  usual_site: s.usualSite,
  commute_to_work_min: s.commuteToWorkMin,
  commute_home_min: s.commuteHomeMin,
  commute_grace_min: s.commuteGraceMin,
});

const fromRow = (r: Row): Entry =>
  makeEntry({
    id: r.id,
    date: r.date,
    start: r.start_time,
    end: r.end_time,
    project: r.project,
    type: r.type,
    notes: r.notes,
    category: r.category as Entry['category'],
    site: r.site,
    drive: r.drive,
    fromSite: r.from_site,
    toSite: r.to_site,
    miles: r.miles as number | null,
    odoStart: r.odo_start as number | null,
    odoEnd: r.odo_end as number | null,
    outlier: r.outlier,
  });

export function cloudStore(db: SupabaseClient, userId: string): Store {
  return {
    kind: 'cloud',
    async list() {
      const out: Entry[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('entries')
          .select(COLUMNS)
          .eq('user_id', userId) // only your own rows, even if others share theirs with you
          .order('date')
          .order('start_time')
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) throw error;
        out.push(...(data as Row[]).map(fromRow));
        if (data.length < PAGE) return out;
      }
    },
    async saveMany(changed) {
      for (let i = 0; i < changed.length; i += 500) {
        const rows = changed.slice(i, i + 500).map((e) => toRow(e, userId));
        const { error } = await db.from('entries').upsert(rows);
        if (error) throw error;
      }
    },
    async remove(id) {
      const { error } = await db.from('entries').delete().eq('id', id);
      if (error) throw error;
    },
    async loadSettings() {
      const { data, error } = await db
        .from('settings')
        .select(SETTINGS_COLUMNS)
        .eq('user_id', userId)
        .maybeSingle();
      return settingsFrom(data, error);
    },
    async saveSettings(s) {
      const { error } = await db.from('settings').upsert(settingsRow(s, userId));
      if (error) throw error;
    },
    async loadSites() {
      const { data, error } = await db.from('sites').select('name,address').eq('user_id', userId).order('name');
      if (error) throw error;
      return data as Site[];
    },
    async saveSite(site, oldName) {
      if (oldName && oldName !== site.name) {
        const { error } = await db.from('sites').delete().eq('user_id', userId).eq('name', oldName);
        if (error) throw error;
      }
      const { error } = await db.from('sites').upsert({ user_id: userId, name: site.name, address: site.address });
      if (error) throw error;
    },
    async removeSite(name) {
      const { error } = await db.from('sites').delete().eq('user_id', userId).eq('name', name);
      if (error) throw error;
    },
  };
}

/**
 * Someone else's log that they shared with you. Reads go through shared_entries() so the
 * database can blank notes the owner chose to hide. Writes are allowed only with 'edit'
 * permission (enforced by the database too); deleting and changing their settings never are.
 */
export function sharedStore(db: SupabaseClient, ownerId: string, permission: 'view' | 'edit'): Store {
  const denied = () => Promise.reject(new Error("You can't make that change to a log shared with you."));
  return {
    kind: 'shared',
    async list() {
      const out: Entry[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .rpc('shared_entries', { p_owner: ownerId })
          .order('date')
          .order('start_time')
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) throw error;
        out.push(...(data as Row[]).map(fromRow));
        if (data.length < PAGE) return out;
      }
    },
    async saveMany(changed) {
      if (permission !== 'edit') return denied();
      for (let i = 0; i < changed.length; i += 500) {
        const rows = changed.slice(i, i + 500).map((e) => toRow(e, ownerId));
        const { error } = await db.from('entries').upsert(rows);
        if (error) throw error;
      }
    },
    remove: denied,
    async loadSettings() {
      const { data, error } = await db
        .from('settings')
        .select(SETTINGS_COLUMNS)
        .eq('user_id', ownerId)
        .maybeSingle();
      return settingsFrom(data, error);
    },
    saveSettings: denied,
    // Addresses stay private to their owner.
    loadSites: async () => [],
    saveSite: denied,
    removeSite: denied,
  };
}
