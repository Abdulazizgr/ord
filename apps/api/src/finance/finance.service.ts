import { BadRequestException, Injectable } from '@nestjs/common';
import { MoneyOutKind } from '@prisma/client';
import { SOLD, orderSales } from '../analytics/sales';
import { assertMonth, monthStart, shiftMonth, thisMonth } from '../common/months';
import { dateKey } from '../common/dates';
import { stockValue } from '../common/stock-value';
import { PrismaService } from '../prisma.service';
import { supplierBalance } from './balance';
import { TYPE_OF, typeOf } from './expenses.service';
import { num, round2, sumBy } from './finance.util';
import { PayrollService } from './payroll.service';
import { StockHistoryService } from './stock-history.service';

const MAX_MONTHS = 12;

/** Owner only: enforced on the controller. */
@Injectable()
export class FinanceService {
  constructor(
    private prisma: PrismaService,
    private payroll: PayrollService,
    private history: StockHistoryService,
  ) {}

  /**
   * Sales - expenses + stock, without and with the credit still to be paid.
   * range: what changed in these months. now: everything the owner has and owes today.
   */
  async report(fromInput: unknown, toInput: unknown) {
    const from = assertMonth(fromInput);
    const to = assertMonth(toInput);
    if (to < from) throw new BadRequestException('The last month is before the first month.');
    const months: string[] = [];
    for (let m = from; m <= to; m = shiftMonth(m, 1)) months.push(m);
    if (months.length > MAX_MONTHS) throw new BadRequestException(`Choose ${MAX_MONTHS} months or less.`);

    const start = monthStart(from);
    const end = monthStart(shiftMonth(to, 1));
    const inRange = { gte: start, lt: end };
    const isCurrent = to === thisMonth();

    const [orders, paid, suppliers, wasted, stockNow, stockStart, savedEnd, firstSaved, canRestart, payrolls] = await Promise.all([
      this.prisma.order.findMany({ where: { ...SOLD, createdAt: inRange }, select: { totalAmount: true, tip: true } }),
      this.prisma.moneyOut.findMany({
        where: { date: inRange, cancelledAt: null, kind: { in: Object.keys(TYPE_OF) as MoneyOutKind[] } },
        select: { amount: true, source: true, kind: true, expense: { select: { category: true } }, supplierPayment: { select: { atDelivery: true } } },
      }),
      this.prisma.supplier.findMany({ include: { purchases: true, payments: true } }),
      this.prisma.inventoryTransaction.findMany({
        where: { transactionType: 'WASTAGE', createdAt: inRange },
        select: { totalCost: true, quantity: true, isDish: true, ingredient: { select: { name: true, baseUnit: { select: { symbol: true } } } } },
      }),
      stockValue(this.prisma),
      this.history.endOf(shiftMonth(from, -1)),
      isCurrent ? null : this.history.endOf(to),
      this.history.firstSaved(),
      this.history.canRestart(),
      Promise.all(months.map((m) => this.payroll.people(m))),
    ]);

    const sales = round2(orders.reduce((s, o) => s + orderSales(o), 0));

    const byCategory = new Map<string, number>();
    for (const m of paid) {
      const category = m.expense?.category ?? typeOf(m);
      byCategory.set(category, round2((byCategory.get(category) ?? 0) + num(m.amount)));
    }
    const expenses = sumBy(paid, (m) => m.amount);

    const balances = suppliers.map((s) => ({ purchases: s.purchases, ...supplierBalance(s.openingBalance, s.purchases, s.payments) }));
    const creditNow = sumBy(balances, (b) => Math.max(0, b.owed));
    const creditRange = sumBy(balances, (b) =>
      sumBy(b.purchases.filter((p) => p.receivedAt >= start && p.receivedAt < end), (p) => b.due.get(p.id)),
    );

    const stockEnd = isCurrent ? { value: stockNow.total, savedAt: new Date() } : savedEnd;
    const stockChange = stockStart && stockEnd ? round2(stockEnd.value - stockStart.value) : null;

    // Without a saved stock value the result is only sales minus expenses, and the page says so
    const result = (stock: number | null, credit: number) => {
      const withoutCredit = round2(sales - expenses + (stock ?? 0));
      return { stock, withoutCredit, credit, withCredit: round2(withoutCredit - credit) };
    };
    const lost = (isDish: boolean) => {
      const items = new Map<string, { name: string; unit: string; quantity: number; cost: number }>();
      for (const w of wasted.filter((w) => w.isDish === isDish)) {
        const { name, baseUnit } = w.ingredient;
        const row = items.get(name) ?? { name, unit: baseUnit.symbol, quantity: 0, cost: 0 };
        row.quantity = round2(row.quantity + Math.abs(num(w.quantity)));
        row.cost = round2(row.cost + Math.abs(num(w.totalCost)));
        items.set(name, row);
      }
      const rows = [...items.values()].sort((a, b) => b.cost - a.cost);
      return { total: sumBy(rows, (r) => r.cost), items: rows };
    };

    return {
      from,
      to,
      sales,
      expenses,
      range: result(stockChange, creditRange),
      now: result(stockNow.total, creditNow),
      byCategory: [...byCategory].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
      dailyCash: sumBy(paid.filter((m) => m.source === 'DAILY_CASH'), (m) => m.amount),
      company: sumBy(paid.filter((m) => m.source === 'OWNER'), (m) => m.amount),
      unpaidSalaries: sumBy(payrolls.flatMap((p) => p.people), (p) => (p.paidAt || !p.salary ? 0 : Math.max(0, p.net))),
      stockCountedFrom: firstSaved?.month === shiftMonth(from, -1) && dateKey(firstSaved.takenAt) > `${from}-01` ? firstSaved.takenAt : null,
      stock: {
        start: stockStart,
        end: stockEnd,
        endIsNow: isCurrent,
        main: stockNow.main,
        kitchen: stockNow.kitchen,
        canRestart: canRestart && from === thisMonth(),
      },
      burned: lost(true),
      damaged: lost(false),
    };
  }
}
