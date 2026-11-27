/**
 * What an entry is, for counting:
 * - work: counts toward hours (lunch rule and commute rule still apply).
 * - break: shown with your work day, never counted.
 * - personal: kept apart from work (its own view), never counted.
 */
export type Category = 'work' | 'break' | 'personal';
export const CATEGORIES: [Category, string][] = [['work', 'Work'], ['break', 'Break'], ['personal', 'Personal']];

/** One row of the time log. `end === null` means the timer is still running. */
export interface Entry {
  id: string;
  date: string; // YYYY-MM-DD (local)
  start: string; // HH:MM or HH:MM:SS
  end: string | null;
  project: string;
  type: string;
  notes: string;
  category: Category;
  /** Where you were (work entries). Prefilled from where your last drive ended. */
  site: string;
  /** A drive from `fromSite` to `toSite`. */
  drive: boolean;
  fromSite: string;
  toSite: string;
  miles: number | null;
  odoStart: number | null;
  odoEnd: number | null;
  /** Left out of drive-time averages (e.g. drove somewhere else instead of home). */
  outlier: boolean;
}

/** Fields every entry gets when older data (the workbook, backups, the calendar) doesn't have them. */
export const ENTRY_DEFAULTS = {
  category: 'work' as Category,
  site: '',
  drive: false,
  fromSite: '',
  toSite: '',
  miles: null as number | null,
  odoStart: null as number | null,
  odoEnd: null as number | null,
  outlier: false,
};

type Base = Pick<Entry, 'id' | 'date' | 'start' | 'end'> & Partial<Omit<Entry, 'id' | 'date' | 'start' | 'end'>>;

/** A complete entry from the basics, filling every missing field with its default. */
export function makeEntry(e: Base): Entry {
  const category = e.category === 'break' || e.category === 'personal' ? e.category : 'work';
  const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    ...ENTRY_DEFAULTS,
    project: '',
    type: '',
    notes: '',
    ...e,
    category,
    miles: num(e.miles),
    odoStart: num(e.odoStart),
    odoEnd: num(e.odoEnd),
    drive: !!e.drive,
    outlier: !!e.outlier,
    site: e.site ?? '',
    fromSite: e.fromSite ?? '',
    toSite: e.toSite ?? '',
  };
}

export interface Settings {
  /** Target hours per day (the workbook's "Daily Hours"). */
  dailyHours: number;
  /** Minutes of lunch that count as work time; anything longer is subtracted. */
  lunchAllowanceMin: number;
  /** Name of the site that means "home" in drives (a work drive to or from it is a commute). */
  homeSite: string;
  /** Where you usually work; used for the Site field when no drive says otherwise. */
  usualSite: string;
  /** Normal commute minutes, home → work and work → home. */
  commuteToWorkMin: number;
  commuteHomeMin: number;
  /** A commute only counts once it's this many minutes over normal; then everything over normal counts. */
  commuteGraceMin: number;
}

export const DEFAULT_SETTINGS: Settings = {
  dailyHours: 9,
  lunchAllowanceMin: 30,
  homeSite: 'Home',
  usualSite: '',
  commuteToWorkMin: 30,
  commuteHomeMin: 35,
  commuteGraceMin: 15,
};

/** A place you drive to. The name is what entries use (e.g. a site code like MCRP). */
export interface Site {
  name: string;
  address: string;
}
