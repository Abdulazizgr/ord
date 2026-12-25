import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ExpenseKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { MoneyService } from './money.service';
import {
  Actor,
  Funding,
  TX_OPTIONS,
  assertMonthKey,
  isOwner,
  money,
  monthKey,
  monthRange,
  num,
  requireReason,
  resolveDate,
  sumBy,
  text,
} from './finance.util';

export const EXPENSE_CATEGORIES = ['RENT', 'ELECTRICITY', 'WATER', 'TRANSPORT', 'MAINTENANCE', 'CLEANING', 'OTHER'];

/** Bills that pay for a month. Everything else belongs to the day it was paid. */
const MONTHLY_CATEGORIES = ['RENT', 'ELECTRICITY', 'WATER'];
const MAX_COVER_MONTHS = 24;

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
    const own = await this.prisma.expenseCategory.findMany({ select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
    return { builtIn: EXPENSE_CATEGORIES, own };
  }

  async addCategory(nameInput: string) {
    const name = text(nameInput, 40)?.replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Write the category name.');
    const key = name.toLowerCase();
    const reserved = [...EXPENSE_CATEGORIES, 'RAW MATERIAL', 'RAW_MATERIAL'].some((c) => c.toLowerCase() === key);
    if (reserved) throw new ConflictException('This category already exists.');
    try {
      return await this.prisma.expenseCategory.create({ data: { name, key }, select: { id: true, name: true } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This category already exists.');
      }
      throw e;
    }
  }

  /** Expenses already recorded with this category keep it. */
  async removeCategory(id: string) {
    await this.prisma.expenseCategory.deleteMany({ where: { id } });
    return { success: true };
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
          ...(owner ? {} : { moneyOut: { some: {}, every: { source: 'DAILY_CASH' } } }),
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
    const known =
      EXPENSE_CATEGORIES.includes(input.category) ||
      (await this.prisma.expenseCategory.findFirst({ where: { name: String(input.category ?? '') } }));
    if (!known) throw new BadRequestException('Choose a category.');
    const title = text(input.title, 120);
    if (input.category === 'OTHER' && !title) throw new BadRequestException('Write what the expense was for.');
    const amount = money(input.amount, 'Amount');
    const date = resolveDate(input.date, user);
    const monthly = MONTHLY_CATEGORIES.includes(input.category);
    const kind = monthly ? ExpenseKind.BUSINESS : ExpenseKind.DAILY;
    const periodMonth = monthly ? assertMonthKey(input.periodMonth || monthKey(date)) : null;
    const coverMonths = monthly ? Number(input.coverMonths ?? 1) : 1;
    if (!Number.isInteger(coverMonths) || coverMonths < 1 || coverMonths > MAX_COVER_MONTHS) {
      throw new BadRequestException(`The number of months must be between 1 and ${MAX_COVER_MONTHS}.`);
    }

    const expense = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          title: title ?? input.category,
          category: input.category,
          kind,
          periodMonth,
          coverMonths,
          amount,
          date,
          notes: text(input.notes),
          recordedById: user.id,
        },
      });
      await this.money.record(tx, {
        kind: 'EXPENSE',
        funding: input.funding,
        total: amount,
        date,
        description: created.title,
        user,
        refs: { expenseId: created.id },
      });
      return created;
    }, TX_OPTIONS);
    await this.money.notifyOwner(user, `${amount.toFixed(2)} ETB, ${expense.title}`, expense.id);
    return { id: expense.id };
  }

  async cancel(id: string, reasonInput: string, user: Actor) {
    const reason = requireReason(reasonInput);
    await this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense) throw new NotFoundException('Expense not found');
      this.money.assertCanCancel(user, expense.recordedById, expense.date);
      const done = await tx.expense.updateMany({
        where: { id, cancelledAt: null },
        data: { cancelledAt: new Date(), cancelReason: reason },
      });
      if (done.count === 0) throw new BadRequestException('This expense is already cancelled.');
      await this.money.cancel(tx, { expenseId: id }, reason);
    }, TX_OPTIONS);
    return { success: true };
  }
}
