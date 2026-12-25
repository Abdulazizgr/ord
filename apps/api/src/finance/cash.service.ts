import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { MoneyService } from './money.service';
import { ReportsService } from './reports.service';
import {
  Actor,
  TX_OPTIONS,
  Tx,
  assertDateKey,
  dateKey,
  dayRange,
  isOwner,
  money,
  num,
  requireReason,
  round2,
  sumBy,
  text,
} from './finance.util';

@Injectable()
export class CashService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
    private reports: ReportsService,
  ) {}

  async getDay(dateInput: string | undefined, user: Actor) {
    const date = this.pickDate(dateInput);
    const [figures, previous] = await Promise.all([
      this.figures(this.prisma, date),
      this.prisma.cashDay.findFirst({
        where: { date: { lt: date }, countedCash: { not: null } },
        orderBy: { date: 'desc' },
      }),
    ]);
    await this.reports.refreshStockValue();
    const { day, rows, ...totals } = figures;
    return {
      date,
      isToday: date === dateKey(),
      ...totals,
      openingEntered: !!day,
      suggestedOpening: previous ? num(previous.countedCash) : null,
      openedByName: day?.openedByName ?? null,
      closed: day?.closedAt
        ? {
            at: day.closedAt,
            byName: day.closedByName,
            counted: num(day.countedCash),
            expected: num(day.expectedCash),
            difference: round2(num(day.countedCash) - num(day.expectedCash)),
            notes: day.notes,
          }
        : null,
      movements: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        amount: num(r.amount),
        // Payroll details are for the owner only
        description: !isOwner(user) && (r.kind === 'PAYROLL' || r.kind === 'SALARY_ADVANCE') ? '' : r.description,
        recordedByName: r.recordedByName,
        date: r.date,
      })),
    };
  }

  async setOpening(input: { date?: string; openingCash: number }, user: Actor) {
    const date = this.pickDate(input.date, user);
    const openingCash = money(input.openingCash, 'Opening cash', { allowZero: true });
    const existing = await this.prisma.cashDay.findUnique({ where: { date } });
    if (existing?.closedAt) throw new BadRequestException('This day is already closed.');
    await this.prisma.cashDay.upsert({
      where: { date },
      create: { date, openingCash, openedByName: user.name },
      update: { openingCash, openedByName: user.name },
    });
    return this.getDay(date, user);
  }

  async close(input: { date?: string; countedCash: number; notes?: string }, user: Actor) {
    const date = this.pickDate(input.date, user);
    const countedCash = money(input.countedCash, 'Counted cash', { allowZero: true });
    const difference = await this.prisma.$transaction(async (tx) => {
      const { day, expected } = await this.figures(tx, date);
      if (!day) throw new BadRequestException('Enter the opening cash first.');
      if (day.closedAt) throw new BadRequestException('This day is already closed.');
      await tx.cashDay.update({
        where: { date },
        data: { countedCash, expectedCash: expected, closedAt: new Date(), closedByName: user.name, notes: text(input.notes) },
      });
      return round2(countedCash - expected);
    }, TX_OPTIONS);
    if (difference !== 0) {
      const word = difference < 0 ? 'short' : 'over';
      await this.money.notifyOwner(user, `daily cash ${date} is ${Math.abs(difference).toFixed(2)} ETB ${word}`, `CLOSE-${date}-${Date.now()}`);
    }
    return this.getDay(date, user);
  }

  async reopen(dateInput: string, user: Actor) {
    const date = this.pickDate(dateInput, user);
    await this.prisma.cashDay.updateMany({
      where: { date },
      data: { closedAt: null, closedByName: null, countedCash: null, expectedCash: null },
    });
    return this.getDay(date, user);
  }

  async payTips(input: { amount: number; notes?: string }, user: Actor) {
    const amount = money(input.amount, 'Amount');
    await this.prisma.$transaction(
      (tx) =>
        this.money.record(tx, {
          kind: 'TIP_PAYOUT',
          funding: { dailyCash: amount },
          total: amount,
          date: new Date(),
          description: text(input.notes, 200) ?? '',
          user,
        }),
      TX_OPTIONS,
    );
    await this.money.notifyOwner(user, `${amount.toFixed(2)} ETB, tips given to staff`, `TIPS-${Date.now()}`);
    return this.getDay(undefined, user);
  }

  async cancelTips(id: string, reasonInput: string, user: Actor) {
    const reason = requireReason(reasonInput);
    const row = await this.prisma.moneyOut.findUnique({ where: { id } });
    if (!row || row.kind !== 'TIP_PAYOUT') throw new NotFoundException('Tip payment not found');
    this.money.assertCanCancel(user, row.recordedById, row.createdAt);
    await this.prisma.$transaction((tx) => this.money.cancel(tx, { id }, reason), TX_OPTIONS);
    return { success: true };
  }

  private async figures(db: Tx | PrismaService, date: string) {
    const { start, end } = dayRange(date);
    const [day, takings, rows] = await Promise.all([
      db.cashDay.findUnique({ where: { date } }),
      this.reports.takings({ start, end }, db),
      db.moneyOut.findMany({
        where: { source: 'DAILY_CASH', cancelledAt: null, date: { gte: start, lt: end } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const openingCash = num(day?.openingCash);
    const tipsPaid = sumBy(rows.filter((r) => r.kind === 'TIP_PAYOUT'), (r) => r.amount);
    const paidOut = round2(sumBy(rows, (r) => r.amount) - tipsPaid);
    return {
      day,
      rows,
      openingCash,
      ...takings,
      tipsPaid,
      paidOut,
      expected: round2(openingCash + takings.cashSales + takings.cashTips - paidOut - tipsPaid),
    };
  }

  /** Without a user this is a read; with one it is a change, and managers may only change today. */
  private pickDate(input: string | undefined, user?: Actor) {
    const today = dateKey();
    if (!input) return today;
    const date = assertDateKey(input);
    if (date > today) throw new BadRequestException('The date cannot be in the future.');
    if (user && date !== today && !isOwner(user)) throw new ForbiddenException('Only the owner can change an earlier day.');
    return date;
  }
}
