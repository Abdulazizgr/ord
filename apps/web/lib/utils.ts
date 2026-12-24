import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function compareByOrderNumber(a: { orderNumber?: string | number | null }, b: { orderNumber?: string | number | null }): number {
  const strA = String(a?.orderNumber ?? '');
  const strB = String(b?.orderNumber ?? '');
  const numA = parseInt(strA.replace(/\D/g, ''), 10);
  const numB = parseInt(strB.replace(/\D/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return strA.localeCompare(strB, undefined, { numeric: true });
}
