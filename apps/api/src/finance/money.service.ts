import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { MoneyOutKind, MoneySource, Prisma } from '@prisma/client';
import { dateKey } from '../common/dates';
import { Actor, Funding, Tx, isOwner, money, num, round2, sumBy } from './finance.util';

type MoneyOutRefs = Pick<
  Prisma.MoneyOutUncheckedCreateInput,
  'purchaseOrderId' | 'supplierPaymentId' | 'expenseId' | 'payrollItemId' | 'salaryAdvanceId'
>;

/** The only place that writes MoneyOut rows, so every payment follows the same rules. */
@Injectable()
export class MoneyService {
  async record(
    tx: Tx,
    args: { kind: MoneyOutKind; funding: Funding; total: number; date: Date; description: string; user: Actor; refs?: MoneyOutRefs },
  ) {
    const { dailyCash, company } = this.parseFunding(args.funding, args.total, args.user);
    const parts: [MoneySource, number][] = [
      [MoneySource.DAILY_CASH, dailyCash],
      [MoneySource.OWNER, company],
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

  parseFunding(funding: Funding | undefined, total: number, user: Actor) {
    const dailyCash = money(funding?.dailyCash ?? 0, 'Daily cash amount', { allowZero: true });
    const company = money(funding?.company ?? 0, 'Company amount', { allowZero: true });
    if (company > 0 && !isOwner(user)) throw new ForbiddenException('Managers can pay from daily cash only.');
    if (round2(dailyCash + company) !== total) {
      throw new BadRequestException(
        `Daily cash and company must add up to ${total.toFixed(2)}. Now they add up to ${round2(dailyCash + company).toFixed(2)}.`,
      );
    }
    return { dailyCash, company };
  }

  /** Cancelled rows stay in the table as the history of a correction. */
  async cancel(tx: Tx, where: Prisma.MoneyOutWhereInput, reason: string) {
    await tx.moneyOut.updateMany({ where: { ...where, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
  }

  /** Managers may correct only what they recorded themselves today. */
  canChange(user: Actor, recordedById: string, date: Date, rows: { source: MoneySource }[]) {
    if (isOwner(user)) return true;
    return recordedById === user.id && dateKey(date) === dateKey() && rows.every((r) => r.source === MoneySource.DAILY_CASH);
  }

  static sources(rows: { source: MoneySource; amount: Prisma.Decimal }[]) {
    const from = (source: MoneySource) => sumBy(rows.filter((r) => r.source === source), (r) => num(r.amount));
    return { dailyCash: from(MoneySource.DAILY_CASH), company: from(MoneySource.OWNER) };
  }
}
