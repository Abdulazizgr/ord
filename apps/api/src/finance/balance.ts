import { Prisma } from '@prisma/client';
import { num, round2, sumBy } from './finance.util';

interface PurchaseForBalance {
  id: string;
  totalAmount: Prisma.Decimal;
  receivedAt: Date;
  isTracked: boolean;
  cancelledAt: Date | null;
}
interface PaymentForBalance {
  amount: Prisma.Decimal;
  purchaseOrderId: string | null;
  cancelledAt: Date | null;
}

/**
 * What is owed to a supplier. Always calculated, never stored, so it cannot disagree with the records.
 * Money paid with a purchase belongs to that purchase. Every other payment clears the oldest debt first.
 */
export function supplierBalance(openingBalance: Prisma.Decimal, purchases: PurchaseForBalance[], payments: PaymentForBalance[]) {
  const active = purchases.filter((p) => !p.cancelledAt);
  const paid = payments.filter((p) => !p.cancelledAt);
  // Purchases from before payments were recorded count as paid
  const tracked = active
    .filter((p) => p.isTracked)
    .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id));
  const due = new Map(tracked.map((p) => [p.id, num(p.totalAmount)]));

  let pool = 0;
  for (const p of paid) {
    const target = (p.purchaseOrderId && due.get(p.purchaseOrderId)) || 0;
    const used = Math.min(target, num(p.amount));
    if (used > 0) due.set(p.purchaseOrderId!, round2(target - used));
    pool = round2(pool + num(p.amount) - used);
  }
  const clear = (amount: number) => {
    const used = Math.min(amount, pool);
    pool = round2(pool - used);
    return round2(amount - used);
  };
  clear(num(openingBalance));
  for (const p of tracked) due.set(p.id, clear(due.get(p.id)!));

  const bought = sumBy(active, (p) => p.totalAmount);
  const untracked = sumBy(active.filter((p) => !p.isTracked), (p) => p.totalAmount);
  const totalPaid = round2(untracked + sumBy(paid, (p) => p.amount));
  return { due, bought, paid: totalPaid, owed: round2(num(openingBalance) + bought - totalPaid) };
}
