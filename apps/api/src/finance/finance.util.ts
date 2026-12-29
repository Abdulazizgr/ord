import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Range, dateKey } from '../common/dates';

export type Tx = Prisma.TransactionClient;

/** The person acting. Always taken from the login token, never from the request body. */
export interface Actor {
  id: string;
  name: string;
  role: string;
}
export const isOwner = (user: Actor) => user.role === 'OWNER';

/** Where a payment comes from. Company money is stored as OWNER in the database. */
export interface Funding {
  dailyCash?: number;
  company?: number;
}

// The database is remote, so longer transactions can pass Prisma's 5 second default
export const TX_OPTIONS = { timeout: 30000, maxWait: 10000 };

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 400;

export function assertDateKey(value: unknown, label = 'Date'): string {
  const key = String(value ?? '');
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(key) ? new Date(`${key}T00:00:00Z`) : null;
  if (!parsed || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== key) {
    throw new BadRequestException(`${label} is not valid.`);
  }
  return key;
}

/** Whole Addis Ababa days, both included. */
export function daysRange(from: unknown, to: unknown): Range {
  const start = new Date(`${assertDateKey(from, 'Start date')}T00:00:00+03:00`);
  const end = new Date(new Date(`${assertDateKey(to, 'End date')}T00:00:00+03:00`).getTime() + DAY_MS);
  if (end <= start) throw new BadRequestException('The end date is before the start date.');
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) throw new BadRequestException('Choose a shorter period.');
  return { start, end };
}

/** The moment to store for a chosen day. Only the owner may record something on an earlier day. */
export function resolveDate(input: string | undefined, user: Actor): Date {
  const today = dateKey();
  if (!input || input === today) return new Date();
  const key = assertDateKey(input);
  if (key > today) throw new BadRequestException('The date cannot be in the future.');
  if (!isOwner(user)) throw new BadRequestException('Only the owner can record something for an earlier day.');
  return new Date(`${key}T12:00:00+03:00`);
}

const MAX_MONEY = 99_999_999.99;
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);
export const sumBy = <T>(rows: T[], pick: (row: T) => Prisma.Decimal | number | null | undefined) =>
  round2(rows.reduce((sum, row) => sum + num(pick(row)), 0));

export function money(value: unknown, label: string, opts: { allowZero?: boolean } = {}): number {
  const n = value === null || value === undefined || value === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) throw new BadRequestException(`${label} must be a number.`);
  const amount = round2(n);
  if (amount < 0 || (amount === 0 && !opts.allowZero)) throw new BadRequestException(`${label} must be more than 0.`);
  if (amount > MAX_MONEY) throw new BadRequestException(`${label} is too large.`);
  return amount;
}

export const text = (value: unknown, max = 500): string | null => String(value ?? '').trim().slice(0, max) || null;
