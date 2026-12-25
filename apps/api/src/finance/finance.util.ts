import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type Tx = Prisma.TransactionClient;
export interface Actor {
  id: string;
  name: string;
  role: string;
}
export interface Funding {
  dailyCash?: number;
  owner?: number;
}

export const isOwner = (user: Actor) => user.role === 'OWNER';

// Remote databases are slow enough that long deliveries can pass Prisma's 5s default
export const TX_OPTIONS = { timeout: 30000, maxWait: 10000 };

// ---------------------------------------------------------------------------
// Dates. The business runs on Addis Ababa time (UTC+3, no daylight saving),
// while the server usually runs on UTC.
// ---------------------------------------------------------------------------
const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Shifted date whose getUTC*() methods return Addis Ababa values. */
export const toAddis = (d: Date) => new Date(d.getTime() + ADDIS_OFFSET_MS);
export const dateKey = (d: Date = new Date()) => toAddis(d).toISOString().slice(0, 10);
export const monthKey = (d: Date = new Date()) => dateKey(d).slice(0, 7);

export interface Range {
  start: Date;
  end: Date; // exclusive
}

export function assertDateKey(key: unknown, label = 'Date'): string {
  const s = String(key ?? '');
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !isNaN(Date.parse(`${s}T00:00:00Z`)) &&
    new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  if (!valid) throw new BadRequestException(`${label} is not valid.`);
  return s;
}

export function assertMonthKey(key: unknown): string {
  const s = String(key ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new BadRequestException('Month is not valid.');
  return s;
}

export function dayRange(key: string): Range {
  const start = new Date(`${key}T00:00:00+03:00`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

export function nextMonth(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function monthRange(key: string): Range {
  return {
    start: new Date(`${key}-01T00:00:00+03:00`),
    end: new Date(`${nextMonth(key)}-01T00:00:00+03:00`),
  };
}

/** Divides an amount equally over months. The last month takes the rounding difference. */
export function monthShares(amount: number, firstMonth: string, count: number): { month: string; amount: number }[] {
  const share = Math.floor((amount * 100) / count + 1e-6) / 100;
  const out: { month: string; amount: number }[] = [];
  for (let i = 0, month = firstMonth; i < count; i++, month = nextMonth(month)) {
    out.push({ month, amount: i === count - 1 ? round2(amount - share * (count - 1)) : share });
  }
  return out;
}

/** Range used by the profit dashboard. Month and year are calendar periods. */
export function timeframeRange(timeframe: 'day' | 'week' | 'month' | 'year', now = new Date()): Range {
  const today = dayRange(dateKey(now));
  if (timeframe === 'week') return { start: new Date(today.start.getTime() - 6 * DAY_MS), end: today.end };
  if (timeframe === 'month') return monthRange(monthKey(now));
  if (timeframe === 'year') {
    const y = Number(dateKey(now).slice(0, 4));
    return { start: monthRange(`${y}-01`).start, end: monthRange(`${y + 1}-01`).start };
  }
  return today;
}

/** Only the owner may record something on an earlier day. Returns the moment to store. */
export function resolveDate(input: string | undefined, user: Actor): Date {
  const today = dateKey();
  if (!input || input === today) return new Date();
  const key = assertDateKey(input);
  if (key > today) throw new BadRequestException('The date cannot be in the future.');
  if (!isOwner(user)) throw new BadRequestException('Only the owner can record something for an earlier day.');
  return new Date(`${key}T12:00:00+03:00`);
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------
const MAX_MONEY = 99_999_999.99;
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: Prisma.Decimal | number | string | null | undefined) => Number(v ?? 0);
export const sumBy = <T>(rows: T[], pick: (row: T) => Prisma.Decimal | number | null | undefined) =>
  round2(rows.reduce((s, r) => s + num(pick(r)), 0));

export function money(value: unknown, label: string, opts: { allowZero?: boolean } = {}): number {
  const n = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) {
    throw new BadRequestException(`${label} must be a number.`);
  }
  const r = round2(n);
  if (r < 0 || (r === 0 && !opts.allowZero)) throw new BadRequestException(`${label} must be more than 0.`);
  if (r > MAX_MONEY) throw new BadRequestException(`${label} is too large.`);
  return r;
}

export function parseFunding(funding: Funding | undefined): { dailyCash: number; owner: number; total: number } {
  const dailyCash = money(funding?.dailyCash ?? 0, 'Daily cash amount', { allowZero: true });
  const owner = money(funding?.owner ?? 0, "Owner's amount", { allowZero: true });
  return { dailyCash, owner, total: round2(dailyCash + owner) };
}

export const text = (v: unknown, max = 500): string | null => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

export function requireReason(v: unknown): string {
  const s = text(v);
  if (!s) throw new BadRequestException('Please write a reason.');
  return s;
}
