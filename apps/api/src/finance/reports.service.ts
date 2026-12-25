import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { computeBalance } from './suppliers.service';
import { Range, Tx, assertMonthKey, monthKey, monthRange, monthShares, nextMonth, num, round2, sumBy } from './finance.util';

/** Orders that count as sales. */
export const SOLD: Prisma.OrderWhereInput = {
  status: { not: 'CANCELLED' },
  OR: [{ paymentStatus: 'PAID' }, { status: 'COMPLETED' }],
};

/** Tips belong to the staff, so they are never part of sales. */
export const orderSales = (o: { totalAmount: Prisma.Decimal; tip: Prisma.Decimal }) => num(o.totalAmount) - num(o.tip);

export const costSelect = {
  directIngredient: { select: { currentCostPerBaseUnit: true } },
  recipe: {
    select: {
      yieldPortions: true,
      ingredients: { select: { quantity: true, ingredient: { select: { currentCostPerBaseUnit: true } } } },
    },
  },
} satisfies Prisma.MenuItemSelect;

type Costed = {
  costAtSale: Prisma.Decimal | null;
  menuItem: {
    directIngredient: { currentCostPerBaseUnit: Prisma.Decimal } | null;
    recipe: {
      yieldPortions: Prisma.Decimal;
      ingredients: { quantity: Prisma.Decimal; ingredient: { currentCostPerBaseUnit: Prisma.Decimal } }[];
    } | null;
  };
};

/** Cost of one portion: the cost saved at the sale, or today's recipe cost if none was saved. */
export function portionCost(item: Costed): number {
  const saved = num(item.costAtSale);
  if (saved > 0) return saved;
  const { recipe, directIngredient } = item.menuItem;
  if (recipe?.ingredients.length) {
    const sum = recipe.ingredients.reduce((s, r) => s + num(r.quantity) * num(r.ingredient.currentCostPerBaseUnit), 0);
    return sum / (num(recipe.yieldPortions) || 1);
  }
  return num(directIngredient?.currentCostPerBaseUnit);
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  /** Money received from customers, with tips separated from sales. */
  async takings({ start, end }: Range, db: Tx | PrismaService = this.prisma) {
    const payments = await db.payment.findMany({
      where: { createdAt: { gte: start, lt: end }, order: { status: { not: 'CANCELLED' } } },
      select: { amount: true, tipAmount: true, paymentMethod: true, order: { select: { totalAmount: true, tip: true } } },
    });
    const out = { cashSales: 0, cashTips: 0, mobileSales: 0, bankSales: 0, otherTips: 0 };
    for (const p of payments) {
      const bill = num(p.amount) - num(p.tipAmount);
      const orderTotal = num(p.order.totalAmount);
      const tipInBill = orderTotal > 0 ? num(p.order.tip) * Math.min(1, bill / orderTotal) : 0;
      const tips = num(p.tipAmount) + tipInBill;
      const sales = bill - tipInBill;
      if (p.paymentMethod === 'CASH') {
        out.cashSales += sales;
        out.cashTips += tips;
      } else {
        out[p.paymentMethod === 'MOBILE_PAY' ? 'mobileSales' : 'bankSales'] += sales;
        out.otherTips += tips;
      }
    }
    for (const key of Object.keys(out) as (keyof typeof out)[]) out[key] = round2(out[key]);
    return out;
  }

  /** What came out of the daily cash, without tips. */
  async paidFrom(source: 'DAILY_CASH' | 'OWNER', { start, end }: Range) {
    const r = await this.prisma.moneyOut.aggregate({
      where: { source, cancelledAt: null, kind: { not: 'TIP_PAYOUT' }, date: { gte: start, lt: end } },
      _sum: { amount: true },
    });
    return round2(num(r._sum.amount));
  }

  /**
   * Costs of one or more whole months.
   * withCredit: everything bought or approved. withoutCredit: only what was really paid.
   */
  async costs(months: string[]) {
    const start = monthRange(months[0]).start;
    const end = monthRange(months[months.length - 1]).end;
    const inRange = { gte: start, lt: end };
    const [purchases, expenses, payrollItems, paid] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where: { receivedAt: inRange, cancelledAt: null },
        select: { totalAmount: true, isTracked: true },
      }),
      this.prisma.expense.findMany({
        where: { cancelledAt: null, OR: [{ date: inRange }, { periodMonth: { in: months } }, { coverMonths: { gt: 1 }, periodMonth: { lt: months[0] } }] },
        select: { amount: true, kind: true, date: true, periodMonth: true, coverMonths: true, category: true },
      }),
      this.prisma.payrollItem.findMany({
        where: { run: { status: 'APPROVED', month: { in: months } } },
        select: { baseSalary: true, bonus: true, deduction: true },
      }),
      this.prisma.moneyOut.groupBy({
        by: ['kind'],
        where: { cancelledAt: null, date: inRange },
        _sum: { amount: true },
      }),
    ]);
    const paidFor = (...kinds: string[]) => sumBy(paid.filter((p) => kinds.includes(p.kind)), (p) => p._sum.amount);
    const paidInRange = expenses.filter((e) => e.date >= start && e.date < end);
    // A bill counts in the months it pays for, whenever it was paid
    const ofPeriod = expenses
      .map((e) => ({
        ...e,
        amount: e.periodMonth
          ? sumBy(monthShares(num(e.amount), e.periodMonth, e.coverMonths).filter((s) => months.includes(s.month)), (s) => s.amount)
          : e.date >= start && e.date < end
            ? num(e.amount)
            : 0,
      }))
      .filter((e) => e.amount > 0);
    const build = (list: { kind: string; category: string; amount: Prisma.Decimal | number }[], purchasesTotal: number, payroll: number) => {
      const dailyExpenses = sumBy(list.filter((e) => e.kind === 'DAILY'), (e) => e.amount);
      const business = list.filter((e) => e.kind === 'BUSINESS');
      const byCategory = [...new Set(list.map((e) => e.category))]
        .map((category) => ({ category, amount: sumBy(list.filter((e) => e.category === category), (e) => e.amount) }))
        .sort((a, b) => b.amount - a.amount);
      const businessExpenses = sumBy(business, (e) => e.amount);
      return {
        purchases: purchasesTotal,
        dailyExpenses,
        businessExpenses,
        byCategory,
        payroll,
        total: round2(purchasesTotal + dailyExpenses + businessExpenses + payroll),
      };
    };
    const oldPurchases = sumBy(purchases.filter((p) => !p.isTracked), (p) => p.totalAmount);
    return {
      withCredit: build(
        ofPeriod,
        sumBy(purchases, (p) => p.totalAmount),
        sumBy(payrollItems, (i) => num(i.baseSalary) + num(i.bonus) - num(i.deduction)),
      ),
      withoutCredit: build(
        paidInRange,
        round2(oldPurchases + paidFor('PURCHASE', 'SUPPLIER_PAYMENT')),
        paidFor('PAYROLL', 'SALARY_ADVANCE'),
      ),
    };
  }

  async monthly(monthInput?: string) {
    const month = monthInput ? assertMonthKey(monthInput) : monthKey();
    const range = monthRange(month);
    const inMonth = { gte: range.start, lt: range.end };
    await this.refreshStockValue();

    const [orders, costs, wastage, suppliers, unpaidItems, openAdvances, stock, takings, tipsPaid, paidDaily, paidOwner] =
      await Promise.all([
        this.prisma.order.findMany({
          where: { ...SOLD, createdAt: inMonth },
          select: {
            totalAmount: true,
            tip: true,
            items: {
              where: { status: { not: 'CANCELLED' } },
              select: {
                menuItemId: true,
                quantity: true,
                subtotal: true,
                costAtSale: true,
                menuItem: { select: { name: true, price: true, ...costSelect } },
              },
            },
          },
        }),
        this.costs([month]),
        this.prisma.inventoryTransaction.findMany({
          where: { transactionType: 'WASTAGE', createdAt: inMonth },
          select: { totalCost: true, quantity: true, ingredient: { select: { name: true, baseUnit: { select: { symbol: true } } } } },
        }),
        this.prisma.supplier.findMany({ include: { purchases: true, payments: true } }),
        this.prisma.payrollItem.findMany({ where: { paidAt: null, run: { status: 'APPROVED' } }, select: { netPay: true } }),
        this.prisma.salaryAdvance.findMany({
          where: { cancelledAt: null, OR: [{ payrollItemId: null }, { payrollItem: { run: { status: 'DRAFT' } } }] },
          select: { amount: true },
        }),
        this.prisma.stockValueSnapshot.findUnique({ where: { month } }),
        this.takings(range),
        this.prisma.moneyOut.aggregate({
          where: { kind: 'TIP_PAYOUT', cancelledAt: null, date: inMonth },
          _sum: { amount: true },
        }),
        this.paidFrom('DAILY_CASH', range),
        this.paidFrom('OWNER', range),
      ]);

    const sales = round2(orders.reduce((s, o) => s + orderSales(o), 0));
    const dishes = new Map<string, { name: string; price: number; sold: number; sales: number; cost: number }>();
    for (const item of orders.flatMap((o) => o.items)) {
      const d = dishes.get(item.menuItemId) ?? { name: item.menuItem.name, price: num(item.menuItem.price), sold: 0, sales: 0, cost: 0 };
      d.sold += item.quantity;
      d.sales += num(item.subtotal);
      d.cost += portionCost(item) * item.quantity;
      dishes.set(item.menuItemId, d);
    }
    const wasted = new Map<string, { name: string; unit: string; quantity: number; cost: number }>();
    for (const w of wastage) {
      const row = wasted.get(w.ingredient.name) ?? { name: w.ingredient.name, unit: w.ingredient.baseUnit.symbol, quantity: 0, cost: 0 };
      row.quantity += Math.abs(num(w.quantity));
      row.cost += Math.abs(num(w.totalCost));
      wasted.set(w.ingredient.name, row);
    }
    const view = (c: typeof costs.withCredit) => ({ ...c, profit: round2(sales - c.total) });
    const dishRows = [...dishes.values()].map((d) => ({ ...d, sales: round2(d.sales), cost: round2(d.cost) }));
    const wasteRows = [...wasted.values()].map((w) => ({ ...w, cost: round2(w.cost) })).sort((a, b) => b.cost - a.cost);

    return {
      month,
      isCurrent: month === monthKey(),
      sales,
      orders: orders.length,
      withCredit: view(costs.withCredit),
      withoutCredit: view(costs.withoutCredit),
      // As of now, not as of the selected month
      owedNow: {
        suppliers: sumBy(suppliers, (s) => Math.max(0, computeBalance(s.openingBalance, s.purchases, s.payments).owed)),
        salaries: sumBy(unpaidItems, (i) => i.netPay),
        advances: sumBy(openAdvances, (a) => a.amount),
      },
      stock: stock
        ? { main: num(stock.mainValue), kitchen: num(stock.kitchenValue), total: round2(num(stock.mainValue) + num(stock.kitchenValue)), takenAt: stock.takenAt }
        : null,
      paidFrom: { dailyCash: paidDaily, owner: paidOwner },
      tips: { received: round2(takings.cashTips + takings.otherTips), paid: round2(num(tipsPaid._sum.amount)) },
      analysis: {
        foodCost: sumBy(dishRows, (d) => d.cost),
        dishes: dishRows.sort((a, b) => b.sales - a.sales),
        wastageCost: sumBy(wasteRows, (w) => w.cost),
        wastage: wasteRows,
      },
    };
  }

  /** Net profit shown on the dashboard, following the rules in docs/FINANCE_PLAN.md. */
  async dashboardCosts(timeframe: 'day' | 'week' | 'month' | 'year', range: Range) {
    if (timeframe === 'day' || timeframe === 'week') return this.paidFrom('DAILY_CASH', range);
    const months: string[] = [];
    for (let m = monthKey(range.start); monthRange(m).start < range.end; m = nextMonth(m)) months.push(m);
    return (await this.costs(months)).withCredit.total;
  }

  /**
   * Keeps the stock value of the running month. It stops changing when the month ends,
   * which is the only record of what the stock was worth then.
   */
  async refreshStockValue() {
    const month = monthKey();
    const existing = await this.prisma.stockValueSnapshot.findUnique({ where: { month } });
    if (existing && Date.now() - existing.takenAt.getTime() < 10 * 60 * 1000) return;
    const balances = await this.prisma.inventoryBalance.findMany({
      select: { quantity: true, location: { select: { type: true } }, ingredient: { select: { currentCostPerBaseUnit: true } } },
    });
    const value = (type: string) =>
      round2(
        balances
          .filter((b) => b.location.type === type)
          .reduce((s, b) => s + Math.max(0, num(b.quantity)) * num(b.ingredient.currentCostPerBaseUnit), 0),
      );
    const data = { mainValue: value('MAIN_STORE'), kitchenValue: value('KITCHEN_STORE'), takenAt: new Date() };
    await this.prisma.stockValueSnapshot.upsert({ where: { month }, create: { month, ...data }, update: data });
  }
}
