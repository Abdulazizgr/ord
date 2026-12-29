import { Prisma, Unit } from '@prisma/client';
import { Actor, num, round2 } from './finance.util';
import { MoneyService } from './money.service';

export const PURCHASE_INCLUDE = {
  location: { select: { type: true } },
  supplier: { select: { id: true, name: true } },
  items: { include: { ingredient: { include: { baseUnit: true } } } },
  // Paid without a supplier, or together with the purchase
  moneyOut: { where: { cancelledAt: null }, select: { source: true, amount: true } },
  payments: { where: { cancelledAt: null, atDelivery: true }, include: { moneyOut: { where: { cancelledAt: null }, select: { source: true, amount: true } } } },
} satisfies Prisma.PurchaseOrderInclude;

export type PurchaseWithItems = Prisma.PurchaseOrderGetPayload<{ include: typeof PURCHASE_INCLUDE }>;

/** One purchase the way people read it: 12 kg at 95 per kg, not 12,000 g at 0.095. */
export function purchaseView(p: PurchaseWithItems, due: number, units: Unit[], user: Actor, money: MoneyService) {
  const paidRows = [...p.moneyOut, ...p.payments.flatMap((x) => x.moneyOut)];
  return {
    id: p.id,
    number: p.poNumber,
    date: p.receivedAt,
    supplier: p.supplier,
    store: p.location.type,
    total: num(p.totalAmount),
    due: p.cancelledAt ? 0 : due,
    note: p.notes,
    recordedByName: p.createdByName,
    cancelledAt: p.cancelledAt,
    cancelReason: p.cancelReason,
    canChange: p.isTracked && !p.cancelledAt && money.canChange(user, p.createdById, p.receivedAt, paidRows),
    items: p.items.map((i) => {
      const base = num(i.ingredient.baseUnit.baseMultiplier) || 1;
      const factor = (u: Unit) => num(u.baseMultiplier) / base;
      const quantity = num(i.quantity);
      // The largest unit that still gives a whole or larger amount, so 500 g stays 500 g
      const unit =
        units
          .filter((u) => u.type === i.ingredient.baseUnit.type && factor(u) <= quantity)
          .sort((a, b) => factor(b) - factor(a))[0] ?? i.ingredient.baseUnit;
      return {
        id: i.id,
        name: i.ingredient.name,
        quantity: Number((quantity / factor(unit)).toFixed(3)),
        unit: unit.symbol,
        unitPrice: quantity > 0 ? round2((num(i.totalCost) / quantity) * factor(unit)) : 0,
        total: num(i.totalCost),
      };
    }),
  };
}
