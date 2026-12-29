// The business runs on Addis Ababa time (UTC+3, no daylight saving), while the server usually runs on UTC.
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface Range {
  start: Date;
  end: Date; // exclusive
}

/** Shifted date whose getUTC*() methods return Addis Ababa values. */
export const toAddis = (d: Date) => new Date(d.getTime() + ADDIS_OFFSET_MS);
export const dateKey = (d: Date = new Date()) => toAddis(d).toISOString().slice(0, 10);

function monthRange(year: number, month: number): Range {
  // Months above 12 roll over to the next year
  const startOf = (m: number) => new Date(Date.UTC(year, m - 1, 1) - ADDIS_OFFSET_MS);
  return { start: startOf(month), end: startOf(month + 1) };
}

/** Range used by the profit dashboard. Month and year are calendar periods. */
export function timeframeRange(timeframe: 'day' | 'week' | 'month' | 'year', now = new Date()): Range {
  const [year, month] = dateKey(now).split('-').map(Number);
  if (timeframe === 'month') return monthRange(year, month);
  if (timeframe === 'year') return { start: monthRange(year, 1).start, end: monthRange(year + 1, 1).start };
  const today = new Date(`${dateKey(now)}T00:00:00+03:00`);
  const end = new Date(today.getTime() + DAY_MS);
  return { start: timeframe === 'week' ? new Date(today.getTime() - 6 * DAY_MS) : today, end };
}
