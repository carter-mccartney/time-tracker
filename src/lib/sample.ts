import { addDays, isoDate, parseDate, pad } from './time';
import { makeEntry, type Entry } from './types';

/** Made-up entries for demo mode, so a visitor sees a filled-in dashboard and reports. */
export function makeSampleEntries(today = isoDate()): Entry[] {
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T,>(items: T[]) => items[Math.floor(rand() * items.length)];

  const work: [string, string, string[]][] = [
    ['Website Redesign', 'Project', ['Built the new pricing page layout.', 'Fixed mobile menu spacing.', 'Reviewed design feedback and updated mockups.']],
    ['Inventory System', 'Project', ['Wrote the stock-level report query.', 'Tested barcode import with sample files.', 'Cleaned up duplicate part numbers.']],
    ['Helpdesk', 'Task', ['Reset a printer queue for accounting.', 'Set up a laptop for a new hire.', 'Answered VPN questions.']],
    ['Client Onboarding', 'Project', ['Drafted the onboarding checklist.', 'Prepared training slides.']],
    ['Email', 'Emails', ['Inbox cleanup and replies.']],
    ['Team Sync', 'Meeting', ['Weekly priorities and blockers.']],
    ['Vendor Call', 'Meeting', ['Reviewed renewal options with the vendor.']],
    ['Learning', 'Learning', ['Worked through a SQL performance course.']],
  ];

  const out: Entry[] = [];
  const fmt = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  let here = 'Main Office';
  const add = (date: string, start: number, end: number | null, project: string, type: string, notes: string, extra: Partial<Entry> = {}) =>
    out.push(makeEntry({ id: crypto.randomUUID(), date, start: fmt(start), end: end === null ? null : fmt(end), project, type, notes, site: here, ...extra }));
  const drive = (date: string, start: number, len: number, from: string, to: string, miles: number) => {
    add(date, start, start + len, 'Travel', 'Travel', '', { drive: true, site: '', fromSite: from, toSite: to, miles });
    here = to;
  };

  for (let back = 14; back >= 0; back--) {
    const date = addDays(today, -back);
    const dow = parseDate(date).getDay();
    if (dow === 0 || dow === 6) continue;
    const isToday = back === 0;
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    let t = 8 * 60 + Math.floor(rand() * 4) * 5; // starts 8:00–8:15
    here = 'Home';
    const commuteIn = 28 + Math.floor(rand() * 6);
    drive(date, t - commuteIn, commuteIn, 'Home', 'Main Office', 21.4);
    // Some afternoons are spent at the plant.
    const plantDay = !isToday && rand() < 0.35;
    let hadLunch = false;
    let wentToPlant = false;
    while (t < 17 * 60 + 30) {
      if (plantDay && !wentToPlant && t >= 13 * 60) {
        drive(date, t, 24, 'Main Office', 'North Plant', 14.2);
        t += 24;
        wentToPlant = true;
        continue;
      }
      if (isToday && t >= nowMin - 5) break; // nothing in the future
      if (!hadLunch && t >= 11 * 60 + 45) {
        const len = 25 + Math.floor(rand() * 4) * 5;
        if (isToday && t + len > nowMin) break;
        add(date, t, t + len, 'Lunch', 'Lunch', '');
        t += len;
        hadLunch = true;
        continue;
      }
      const [project, type, notes] = pick(work);
      const len = type === 'Meeting' ? 30 : 30 + Math.floor(rand() * 7) * 15;
      if (isToday && t + len > nowMin) {
        // Today: one finished-but-untitled entry and a running timer, to show "fill in later".
        if (nowMin - t > 10) add(date, t, nowMin - 5, '', '', '');
        add(date, Math.max(t, nowMin - 5), null, 'Website Redesign', 'Project', 'Working on the contact form.');
        break;
      }
      add(date, t, t + len, project, type, pick(notes));
      t += len;
      if (rand() < 0.08) {
        add(date, t, t + 10, 'Break', 'Break', 'Coffee', { category: 'break' });
        t += 10;
      }
    }
    if (!isToday) {
      // Home from the plant is a long drive: the part over normal counts as work.
      if (here === 'North Plant') drive(date, t, 55 + Math.floor(rand() * 6), 'North Plant', 'Home', 33.8);
      else drive(date, t, 33 + Math.floor(rand() * 10), 'Main Office', 'Home', 21.6);
      if (dow === 2) add(date, 19 * 60, 20 * 60, 'Gym', 'Exercise', '', { category: 'personal', site: '' });
    }
  }
  return out;
}
