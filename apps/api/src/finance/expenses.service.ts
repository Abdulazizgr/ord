import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Expense, ExpenseKind, MoneySource, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { MoneyService } from './money.service';
import {
  Actor,
  Funding,
  TX_OPTIONS,
  Tx,
  assertMonthKey,
  dateKey,
  isOwner,
  money,
  monthKey,
  monthRange,
  num,
  parseFunding,
  requireReason,
  resolveDate,
  sumBy,
  text,
} from './finance.util';

/** Categories every restaurant starts with. The owner can rename or delete them. */
const DEFAULT_CATEGORIES = [
  { code: 'TRANSPORT', isMonthly: false },
  { code: 'CLEANING', isMonthly: false },
  { code: 'MAINTENANCE', isMonthly: false },
  { code: 'RENT', isMonthly: true },
  { code: 'ELECTRICITY', isMonthly: true },
  { code: 'WATER', isMonthly: true },
  { code: 'OTHER', isMonthly: false },
];
const MAX_COVER_MONTHS = 24;

export interface CategoryInput {
  name?: string;
  isMonthly?: boolean;
}

export interface ExpenseInput {
  category: string;
  title?: string;
  periodMonth?: string;
  coverMonths?: number;
  amount: number;
  date?: string;
  notes?: string;
  funding: Funding;
}

@Injectable()
export class ExpensesService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
  ) {}

  async categories() {
    await this.ensureDefaults();
    const rows = await this.prisma.expenseCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true, isMonthly: true },
      orderBy: { createdAt: 'asc' },
    });
    // The default order first, then the owner's own, and "Other" at the end
    const place = (code: string | null) => (code === 'OTHER' ? 99 : code ? DEFAULT_CATEGORIES.findIndex((d) => d.code === code) : 50);
    return rows.sort((a, b) => place(a.code) - place(b.code));
  }

  async addCategory(input: CategoryInput) {
    await this.ensureDefaults();
    const { name, key } = this.categoryName(input.name);
    const isMonthly = !!input.isMonthly;
    const existing = await this.prisma.expenseCategory.findUnique({ where: { key } });
    if (existing?.isActive) throw new ConflictException('This category already exists.');
    // Adding a deleted category again brings it back
    if (existing) return this.prisma.expenseCategory.update({ where: { key }, data: { isActive: true, isMonthly } });
    return this.uniqueName(() => this.prisma.expenseCategory.create({ data: { name, key, isMonthly } }));
  }

  /** A new name is also given to the expenses already recorded with this category. */
  async updateCategory(id: string, input: CategoryInput) {
    return this.uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        const category = await tx.expenseCategory.findUnique({ where: { id } });
        if (!category?.isActive) throw new NotFoundException('Category not found');
        const data: Prisma.ExpenseCategoryUpdateInput = {};
        if (input.isMonthly !== undefined) data.isMonthly = !!input.isMonthly;
        if (input.name !== undefined) {
          const { name, key } = this.categoryName(input.name);
          if (name !== category.name) {
            const taken = await tx.expenseCategory.findUnique({ where: { key } });
            if (taken && taken.id !== id) {
              if (taken.isActive) throw new ConflictException('This category already exists.');
              await tx.expenseCategory.update({ where: { id: taken.id }, data: { key: `${key}#${taken.id}` } });
            }
            Object.assign(data, { name, key });
            const old = category.name;
            await tx.moneyOut.updateMany({ where: { kind: 'EXPENSE', description: old, expense: { category: old } }, data: { description: name } });
            await tx.expense.updateMany({ where: { category: old, title: old }, data: { title: name } });
            await tx.expense.updateMany({ where: { category: old }, data: { category: name } });
          }
        }
        return tx.expenseCategory.update({ where: { id }, data });
      }, TX_OPTIONS),
    );
  }

  /** Expenses already recorded with this category keep it. */
  async removeCategory(id: string) {
    if ((await this.prisma.expenseCategory.count({ where: { isActive: true, id: { not: id } } })) === 0) {
      throw new BadRequestException('Keep at least one category.');
    }
    await this.prisma.expenseCategory.updateMany({ where: { id }, data: { isActive: false } });
    return { success: true };
  }

  private async ensureDefaults() {
    const codes = DEFAULT_CATEGORIES.map((d) => d.code);
    if ((await this.prisma.expenseCategory.count({ where: { code: { in: codes } } })) === codes.length) return;
    await this.prisma.expenseCategory.createMany({
      data: DEFAULT_CATEGORIES.map((d) => ({ ...d, name: d.code, key: d.code.toLowerCase() })),
      skipDuplicates: true,
    });
  }

  private categoryName(input: unknown) {
    const name = text(input, 40)?.replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Write the category name.');
    if (/^raw[ _]material$/i.test(name)) throw new ConflictException('Raw materials are recorded with Receive delivery.');
    return { name, key: name.toLowerCase() };
  }

  private async uniqueName<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This category already exists.');
      }
      throw e;
    }
  }

  /** Expenses and purchases recorded in one month, by payment date. Managers see only what came out of the daily cash. */
  async list(monthInput: string | undefined, user: Actor) {
    const month = monthInput ? assertMonthKey(monthInput) : monthKey();
    const { start, end } = monthRange(month);
    const inMonth = { gte: start, lt: end };
    const owner = isOwner(user);

    const [expenses, purchases] = await Promise.all([
      this.prisma.expense.findMany({
        where: {
          date: inMonth,
          ...(owner
            ? {}
            : {
                moneyOut: { some: {} },
                OR: [
                  { moneyOut: { every: { source: 'DAILY_CASH' } } },
                  // Corrected later: only the payment that still counts matters
                  { cancelledAt: null, moneyOut: { every: { OR: [{ source: 'DAILY_CASH' }, { cancelledAt: { not: null } }] } } },
                ],
              }),
        },
        include: { moneyOut: true, recordedBy: { select: { name: true } } },
      }),
      this.prisma.purchaseOrder.findMany({
        where: {
          receivedAt: inMonth,
          ...(owner ? {} : { OR: [{ supplierId: { not: null } }, { moneyOut: { every: { source: 'DAILY_CASH' } } }] }),
        },
        include: {
          supplier: { select: { name: true } },
          items: { include: { ingredient: { select: { name: true } } } },
          moneyOut: true,
          payments: { include: { moneyOut: true } },
        },
      }),
    ]);

    const rows = [
      ...expenses.map((e) => ({
        id: e.id,
        type: 'EXPENSE' as const,
        title: e.title,
        category: e.category,
        kind: e.kind as string,
        periodMonth: e.periodMonth,
        coverMonths: e.coverMonths,
        date: e.date,
        amount: num(e.amount),
        notes: e.notes,
        recordedByName: e.recordedBy.name,
        sources: MoneyService.sources(e.moneyOut) as { dailyCash: number; owner: number } | null,
        supplierId: null as string | null,
        cancelledAt: e.cancelledAt,
        cancelReason: e.cancelReason,
        canChange: owner || (e.recordedById === user.id && dateKey(e.date) === dateKey()),
      })),
      ...purchases.map((p) => ({
        id: p.id,
        type: 'PURCHASE' as const,
        title: p.items.map((i) => i.ingredient.name).join(', '),
        category: 'RAW_MATERIAL',
        kind: p.supplier?.name ?? '',
        periodMonth: null,
        coverMonths: 1,
        date: p.receivedAt,
        amount: num(p.totalAmount),
        notes: p.notes,
        recordedByName: p.createdByName ?? '',
        sources: owner ? MoneyService.sources([...p.moneyOut, ...p.payments.flatMap((x) => x.moneyOut)]) : null,
        supplierId: p.supplierId,
        cancelledAt: p.cancelledAt,
        cancelReason: p.cancelReason,
        canChange: p.isTracked && (owner || (p.createdById === user.id && dateKey(p.createdAt) === dateKey())),
      })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());

    const active = rows.filter((r) => !r.cancelledAt);
    return {
      month,
      rows,
      totals: {
        purchases: sumBy(active.filter((r) => r.type === 'PURCHASE'), (r) => r.amount),
        expenses: sumBy(active.filter((r) => r.type === 'EXPENSE'), (r) => r.amount),
      },
    };
  }

  async create(input: ExpenseInput, user: Actor) {
    const data = await this.validate(input);
    const date = resolveDate(input.date, user);
    const expense = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: { ...data, periodMonth: data.kind === 'BUSINESS' ? data.periodMonth ?? monthKey(date) : null, date, recordedById: user.id },
      });
      await this.recordMoney(tx, created, input.funding, user);
      return created;
    }, TX_OPTIONS);
    await this.money.notifyOwner(user, `${num(expense.amount).toFixed(2)} ETB, ${expense.title}`, expense.id);
    return { id: expense.id };
  }

  /**
   * Corrects an expense. When the amount, date or source changes, the old payment is
   * cancelled and a new one is recorded, so the daily cash is always right.
   */
  async update(id: string, input: ExpenseInput, user: Actor) {
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${id} FOR UPDATE`;
      const old = await tx.expense.findUnique({ where: { id }, include: { moneyOut: { where: { cancelledAt: null } } } });
      if (!old) throw new NotFoundException('Expense not found');
      if (old.cancelledAt) throw new BadRequestException('This expense is already deleted.');
      this.assertCanChange(user, old);

      const data = await this.validate(input, old);
      const date = !input.date || input.date === dateKey(old.date) ? old.date : resolveDate(input.date, user);
      const periodMonth = data.kind === 'BUSINESS' ? data.periodMonth ?? old.periodMonth ?? monthKey(date) : null;
      const updated = await tx.expense.update({ where: { id }, data: { ...data, periodMonth, date } });

      const paid = MoneyService.sources(old.moneyOut);
      const next = parseFunding(input.funding);
      const sameMoney = date.getTime() === old.date.getTime() && paid.dailyCash === next.dailyCash && paid.owner === next.owner && next.total === data.amount;
      if (sameMoney) {
        await tx.moneyOut.updateMany({ where: { expenseId: id, cancelledAt: null }, data: { description: updated.title } });
      } else {
        await this.money.cancel(tx, { expenseId: id }, `Edited by ${user.name}`);
        await this.recordMoney(tx, updated, input.funding, user);
      }
      const summary = (e: Expense) => ({ title: e.title, category: e.category, amount: num(e.amount), date: dateKey(e.date), periodMonth: e.periodMonth, coverMonths: e.coverMonths, notes: e.notes });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'EXPENSE_EDITED',
          entityName: 'EXPENSE',
          entityId: id,
          oldValue: { ...summary(old), ...paid },
          newValue: { ...summary(updated), dailyCash: next.dailyCash, owner: next.owner },
        },
      });
      return { before: old, after: updated };
    }, TX_OPTIONS);
    await this.money.notifyOwner(
      user,
      `changed an expense: ${before.title} ${num(before.amount).toFixed(2)} ETB to ${after.title} ${num(after.amount).toFixed(2)} ETB`,
      `${id}-${Date.now()}`,
    );
    return { id };
  }

  private assertCanChange(user: Actor, expense: Expense & { moneyOut: { source: MoneySource }[] }) {
    this.money.assertCanCancel(user, expense.recordedById, expense.date);
    if (!isOwner(user) && expense.moneyOut.some((m) => m.source === 'OWNER')) {
      throw new ForbiddenException('The owner paid this. Please ask the owner.');
    }
  }

  private recordMoney(tx: Tx, expense: Expense, funding: Funding, user: Actor) {
    return this.money.record(tx, {
      kind: 'EXPENSE',
      funding,
      total: num(expense.amount),
      date: expense.date,
      description: expense.title,
      user,
      refs: { expenseId: expense.id },
    });
  }

  private async validate(input: ExpenseInput, old?: Expense) {
    await this.ensureDefaults();
    const name = String(input.category ?? '');
    const category = await this.prisma.expenseCategory.findFirst({ where: { name }, orderBy: { isActive: 'desc' } });
    // An expense may keep a category that was deleted later
    if (!category?.isActive && name !== old?.category) throw new BadRequestException('Choose a category.');
    const monthly = category ? category.isMonthly : old?.kind === 'BUSINESS';
    const title = text(input.title, 120);
    if (category?.code === 'OTHER' && !title) throw new BadRequestException('Write what the expense was for.');
    const coverMonths = monthly ? Number(input.coverMonths ?? 1) : 1;
    if (!Number.isInteger(coverMonths) || coverMonths < 1 || coverMonths > MAX_COVER_MONTHS) {
      throw new BadRequestException(`The number of months must be between 1 and ${MAX_COVER_MONTHS}.`);
    }
    return {
      title: title ?? name,
      category: name,
      kind: monthly ? ExpenseKind.BUSINESS : ExpenseKind.DAILY,
      periodMonth: monthly && input.periodMonth ? assertMonthKey(input.periodMonth) : null,
      coverMonths,
      amount: money(input.amount, 'Amount'),
      notes: text(input.notes),
    };
  }

  async cancel(id: string, reasonInput: string, user: Actor) {
    const reason = requireReason(reasonInput);
    await this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id }, include: { moneyOut: { where: { cancelledAt: null } } } });
      if (!expense) throw new NotFoundException('Expense not found');
      this.assertCanChange(user, expense);
      const done = await tx.expense.updateMany({
        where: { id, cancelledAt: null },
        data: { cancelledAt: new Date(), cancelReason: reason },
      });
      if (done.count === 0) throw new BadRequestException('This expense is already deleted.');
      await this.money.cancel(tx, { expenseId: id }, reason);
    }, TX_OPTIONS);
    return { success: true };
  }
}
