import { useTranslation } from '@/lib/i18n';
import { dayKey } from './shared';

// Months are written "YYYY-MM", like on the server
export const thisMonth = () => dayKey().slice(0, 7);
export const shiftMonth = (month: string, by: number) => {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

export function useMonthLabel() {
  const { lang } = useTranslation();
  return (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString(lang === 'am' ? 'am' : 'en-GB', { month: 'long', year: 'numeric' });
}
