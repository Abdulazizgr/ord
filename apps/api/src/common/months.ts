import { BadRequestException } from '@nestjs/common';
import { dateKey } from './dates';

/** Months are written "YYYY-MM" and follow Addis Ababa time. */
export const thisMonth = () => dateKey().slice(0, 7);

export const shiftMonth = (month: string, by: number) => {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export const monthStart = (month: string) => new Date(`${month}-01T00:00:00+03:00`);

export function assertMonth(value: unknown): string {
  const month = String(value ?? '');
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Month is not valid.');
  if (month > thisMonth()) throw new BadRequestException('This month has not started yet.');
  return month;
}
