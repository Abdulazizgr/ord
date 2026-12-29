import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Expense, MoneyOutKind, MoneySource, Prisma } from '@prisma/client';
import { dateKey } from '../common/dates';
import { PrismaService } from '../prisma.service';
import { CategoriesService } from './categories.service';
import { Actor, Funding, TX_OPTIONS, Tx, daysRange, isOwner, money, num, resolveDate, round2, sumBy, text } from './finance.util';
import { MoneyService } from './money.service';

export interface ExpenseInput {
  category: string;
  amount: number;
  note?: string;
  date?: string;
  funding: Funding;
}

type RowType = 'EXPENSE' | 'STOCK' | 'SUPPLIER' | 'SALARY';
// Tips belong to the staff, so handing them out is not an expense and has no type here
export const TYPE_OF: Partial<Record<MoneyOutKind, RowType>> = {
  EXPENSE: 'EXPENSE',
  PURCHASE: 'STOCK',
  SUPPLIER_PAYMENT: 'SUPPLIER',
  PAYROLL: 'SALARY',
  SALARY_ADVANCE: 'SALARY',
};
/** Money paid together with a purchase is for stock. Only a later payment is for credit. */
export const typeOf = (m: { kind: MoneyOutKind; supplierPayment: { atDelivery: boolean } | null }): RowType =>
  m.supplierPayment?.atDelivery ? 'STOCK' : TYPE_OF[m.kind]!;

@Injectable()
export class ExpensesService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
    private categories: CategoriesService,
  ) {}

  /** Every payment made in the period, whatever it was for. Managers see only what came out of the daily cash. */
  async list(from: string, to: string, user: Actor) {
    const { start, end } = daysRange(from, to);
    const owner = isOwner(user);
    const [paid, cancelled] = await Promise.all([
      this.prisma.moneyOut.findMany({
        where: {
          date: { gte: start, lt: end },
          cancelledAt: null,
          kind: { in: Object.keys(TYPE_OF) as MoneyOutKind[] },
          ...(owner ? {} : { source: MoneySource.DAILY_CASH }),
        },
        include: {
          expense: { include: { moneyOut: { where: { cancelledAt: null }, select: { source: true } } } },
          supplierPayment: { select: { supplierId: true, atDelivery: true } },
          payrollItem: { select: { run: { select: { month: true } } } },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          date: { gte: start, lt: end },
          cancelledAt: { not: null },
          ...(owner ? {} : { moneyOut: { every: { source: MoneySource.DAILY_CASH } } }),
        },
        include: { recordedBy: { select: { name: true } } },
      }),
    ]);

    // A payment from both sources is two rows in the table and one row here
    const payments = new Map<string, typeof paid>();
    for (const m of paid) {
      const key = m.expenseId ?? m.supplierPaymentId ?? m.purchaseOrderId ?? m.payrollItemId ?? m.salaryAdvanceId ?? m.id;
      payments.set(key, [...(payments.get(key) ?? []), m]);
    }
    const rows = [...payments].map(([id, parts]) => {
      const [first] = parts;
      const { expense } = first;
      const type = typeOf(first);
      return {
        id,
        type,
        // A salary paid from the daily cash is shown to managers without the name
        title: type === 'SALARY' && !owner ? '' : expense?.title ?? first.description,
        category: expense?.category ?? type,
        note: expense?.notes ?? null,
        date: first.date,
        amount: sumBy(parts, (p) => p.amount),
        ...MoneyService.sources(parts),
        recordedByName: first.recordedByName,
        cancelledAt: null as Date | null,
        cancelReason: null as string | null,
        supplierId: first.supplierPayment?.supplierId ?? null,
        payrollMonth: owner ? first.payrollItem?.run.month ?? null : null,
        canChange: !!expense && this.money.canChange(user, expense.recordedById, expense.date, expense.moneyOut),
      };
    });
    rows.push(
      ...cancelled.map((e) => ({
        id: e.id,
        type: 'EXPENSE' as const,
        title: e.title,
        category: e.category,
        note: e.notes,
        date: e.date,
        amount: num(e.amount),
        dailyCash: 0,
        company: 0,
        recordedByName: e.recordedBy.name,
        cancelledAt: e.cancelledAt,
        cancelReason: e.cancelReason,
        supplierId: null,
        payrollMonth: null,
        canChange: false,
      })),
    );
    return rows.sort((a, b) => b.date.getTime() - a.date.getTime());
  }

  /** Cash the cashier should hand over for one day. Tips, mobile and bank money are kept apart. */
  async cashToCollect(date: string) {
    const { start, end } = daysRange(date, date);
    const inDay = { gte: start, lt: end };
    const [payments, out] = await Promise.all([
      this.prisma.payment.findMany({
        where: { createdAt: inDay, order: { status: { not: 'CANCELLED' } } },
        select: { amount: true, tipAmount: true, paymentMethod: true, order: { select: { totalAmount: true, tip: true } } },
      }),
      this.prisma.moneyOut.aggregate({
        where: { date: inDay, cancelledAt: null, source: MoneySource.DAILY_CASH, kind: { in: Object.keys(TYPE_OF) as MoneyOutKind[] } },
        _sum: { amount: true },
      }),
    ]);
    let cashSales = 0;
    let cashTips = 0;
    let mobile = 0;
    let bank = 0;
    for (const p of payments) {
      const bill = num(p.amount) - num(p.tipAmount);
      const orderTotal = num(p.order.totalAmount);
      // A tip added to the order itself is part of the bill, so it is taken out in proportion
      const tipInBill = orderTotal > 0 ? num(p.order.tip) * Math.min(1, bill / orderTotal) : 0;
      if (p.paymentMethod === 'CASH') {
        cashSales += bill - tipInBill;
        cashTips += num(p.tipAmount) + tipInBill;
      } else if (p.paymentMethod === 'MOBILE_PAY') mobile += bill - tipInBill;
      else bank += bill - tipInBill;
    }
    const paidOut = round2(num(out._sum.amount));
    return {
      date,
      cashSales: round2(cashSales),
      paidOut,
      toCollect: round2(cashSales - paidOut),
      cashTips: round2(cashTips),
      mobile: round2(mobile),
      bank: round2(bank),
    };
  }

  async create(input: ExpenseInput, user: Actor) {
    const data = await this.validate(input);
    const date = resolveDate(input.date, user);
    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({ data: { ...data, kind: 'DAILY', date, recordedById: user.id } });
      await this.recordMoney(tx, expense, input.funding, user);
      return { id: expense.id };
    }, TX_OPTIONS);
  }

  /** The old payment is cancelled and a new one recorded, and the old values go to the audit log. */
  async update(id: string, input: ExpenseInput, user: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const old = await this.lockForChange(tx, id, user);
      const data = await this.validate(input, old);
      const date = !input.date || input.date === dateKey(old.date) ? old.date : resolveDate(input.date, user);
      const updated = await tx.expense.update({ where: { id }, data: { ...data, date } });
      await this.money.cancel(tx, { expenseId: id }, `Edited by ${user.name}`);
      // The expense still belongs to whoever recorded it first
      const recorder = await tx.user.findUnique({ where: { id: old.recordedById }, select: { id: true, name: true } });
      await this.recordMoney(tx, updated, input.funding, user, recorder ?? user);
      const values = (e: Expense) => ({ category: e.category, amount: num(e.amount), date: dateKey(e.date), note: e.notes });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'EXPENSE_EDITED',
          entityName: 'EXPENSE',
          entityId: id,
          oldValue: { ...values(old), ...MoneyService.sources(old.moneyOut) },
          newValue: { ...values(updated), ...this.money.parseFunding(input.funding, num(updated.amount), user) },
        },
      });
      return { id };
    }, TX_OPTIONS);
  }

  async cancel(id: string, reasonInput: unknown, user: Actor) {
    const reason = text(reasonInput);
    if (!reason) throw new BadRequestException('Write a reason.');
    return this.prisma.$transaction(async (tx) => {
      await this.lockForChange(tx, id, user);
      await tx.expense.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: reason } });
      await this.money.cancel(tx, { expenseId: id }, reason);
      return { id };
    }, TX_OPTIONS);
  }

  /** Two people correcting the same expense wait for each other, so no payment is counted twice. */
  private async lockForChange(tx: Tx, id: string, user: Actor) {
    await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${id} FOR UPDATE`;
    const expense = await tx.expense.findUnique({ where: { id }, include: { moneyOut: { where: { cancelledAt: null } } } });
    if (!expense) throw new NotFoundException('Expense not found.');
    if (expense.cancelledAt) throw new BadRequestException('This expense is already cancelled.');
    if (!this.money.canChange(user, expense.recordedById, expense.date, expense.moneyOut)) {
      throw new ForbiddenException('You can change only what you recorded today. Please ask the owner.');
    }
    return expense;
  }

  private recordMoney(tx: Tx, expense: Expense, funding: Funding, user: Actor, recorder: { id: string; name: string } = user) {
    // The role of the person acting decides what they may pay from; the name shown is the recorder's
    return this.money.record(tx, {
      kind: 'EXPENSE',
      funding,
      total: num(expense.amount),
      date: expense.date,
      description: expense.title,
      user: { ...user, ...recorder },
      refs: { expenseId: expense.id },
    });
  }

  private async validate(input: ExpenseInput, old?: Expense): Promise<Pick<Prisma.ExpenseUncheckedCreateInput, 'title' | 'category' | 'amount' | 'notes'> & { amount: number }> {
    await this.categories.ensureDefaults();
    const name = String(input.category ?? '');
    const category = await this.prisma.expenseCategory.findFirst({ where: { name, isActive: true } });
    // An old expense may keep a category that was removed later
    if (!category && name !== old?.category) throw new BadRequestException('Choose a category.');
    const notes = text(input.note);
    if (category?.code === 'OTHER' && !notes) throw new BadRequestException('Write what the expense was for.');
    return { title: name, category: name, amount: money(input.amount, 'Amount'), notes };
  }
}
