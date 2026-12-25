import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { MoneyOutKind, MoneySource, Prisma } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { Actor, Funding, Tx, dateKey, isOwner, num, parseFunding } from './finance.util';

type MoneyOutRefs = Pick<
  Prisma.MoneyOutUncheckedCreateInput,
  'purchaseOrderId' | 'supplierPaymentId' | 'expenseId' | 'payrollItemId' | 'salaryAdvanceId'
>;

/** The only place that writes MoneyOut rows, so every payment follows the same rules. */
@Injectable()
export class MoneyService {
  constructor(private notifications: NotificationsService) {}

  async record(
    tx: Tx,
    args: { kind: MoneyOutKind; funding: Funding; total: number; date: Date; description: string; user: Actor; refs?: MoneyOutRefs },
  ) {
    const { dailyCash, owner, total } = parseFunding(args.funding);
    if (total !== args.total) {
      throw new BadRequestException(
        `Daily cash and owner's money must add up to ${args.total.toFixed(2)} (now ${total.toFixed(2)}).`,
      );
    }
    if (owner > 0 && !isOwner(args.user)) {
      throw new ForbiddenException("Only the owner can pay with the owner's money.");
    }
    if (dailyCash > 0) await this.assertDayOpen(tx, args.date);

    const parts: [MoneySource, number][] = [
      [MoneySource.DAILY_CASH, dailyCash],
      [MoneySource.OWNER, owner],
    ];
    await tx.moneyOut.createMany({
      data: parts
        .filter(([, amount]) => amount > 0)
        .map(([source, amount]) => ({
          source,
          amount,
          kind: args.kind,
          date: args.date,
          description: args.description,
          recordedById: args.user.id,
          recordedByName: args.user.name,
          ...args.refs,
        })),
    });
  }

  async cancel(tx: Tx, where: Prisma.MoneyOutWhereInput, reason: string) {
    const rows = await tx.moneyOut.findMany({ where: { ...where, cancelledAt: null } });
    for (const row of rows) {
      if (row.source === MoneySource.DAILY_CASH) await this.assertDayOpen(tx, row.date);
    }
    await tx.moneyOut.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { cancelledAt: new Date(), cancelReason: reason },
    });
  }

  /** Managers may undo only what they recorded themselves, on the same day. */
  assertCanCancel(user: Actor, recordedById: string, createdAt: Date) {
    if (isOwner(user)) return;
    if (recordedById !== user.id || dateKey(createdAt) !== dateKey()) {
      throw new ForbiddenException('You can only cancel what you recorded today. Please ask the owner.');
    }
  }

  private async assertDayOpen(tx: Tx, date: Date) {
    const key = dateKey(date);
    const day = await tx.cashDay.findUnique({ where: { date: key } });
    if (day?.closedAt) {
      throw new BadRequestException(`The daily cash for ${key} is already closed. The owner can reopen it.`);
    }
  }

  /** Tell the owner when somebody else takes money out. */
  async notifyOwner(user: Actor, message: string, dedupKey: string) {
    if (isOwner(user)) return;
    await this.notifications.notifyRoles({
      type: 'MONEY_OUT',
      title: 'Money paid out',
      message: `${user.name}: ${message}`,
      url: '/finance',
      targetRoles: ['OWNER'],
      excludeUserId: user.id,
      dedupKey: `MONEY-${dedupKey}`,
    });
  }

  static sources(rows: { source: MoneySource; amount: Prisma.Decimal; cancelledAt?: Date | null }[]) {
    const total = (s: MoneySource) =>
      rows.filter((r) => r.source === s && !r.cancelledAt).reduce((a, r) => a + num(r.amount), 0);
    return { dailyCash: total(MoneySource.DAILY_CASH), owner: total(MoneySource.OWNER) };
  }
}
