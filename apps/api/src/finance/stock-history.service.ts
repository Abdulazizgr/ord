import { BadRequestException, Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { monthStart, shiftMonth, thisMonth } from '../common/months';
import { stockValue } from '../common/stock-value';
import { PrismaService } from '../prisma.service';
import { Actor, num, round2 } from './finance.util';

/**
 * One stock value for the end of each month.
 * Stock changes only through this API, so at the first request of a month it is still worth
 * what it was worth when the last month ended. That is the moment the value is saved.
 */
@Injectable()
export class StockHistoryService {
  private readonly logger = new Logger(StockHistoryService.name);
  private savedIn: string | null = null;

  constructor(private prisma: PrismaService) {}

  async saveLastMonth() {
    const current = thisMonth();
    if (this.savedIn === current) return;
    const month = shiftMonth(current, -1);
    const started = monthStart(current);
    const saved = await this.prisma.stockValueSnapshot.findUnique({ where: { month } });
    if (!saved || saved.takenAt < started) {
      const { main, kitchen } = await stockValue(this.prisma);
      const data = { mainValue: main, kitchenValue: kitchen, takenAt: new Date() };
      // Another server may do the same now. The first value is kept.
      await this.prisma.stockValueSnapshot.createMany({ data: { month, ...data }, skipDuplicates: true });
      await this.prisma.stockValueSnapshot.updateMany({ where: { month, takenAt: { lt: started } }, data });
    }
    this.savedIn = current;
  }

  /** Value at the end of a month. Nothing changed in a month without a saved value, so the one before it is still right. */
  async endOf(month: string) {
    const row = await this.prisma.stockValueSnapshot.findFirst({ where: { month: { lte: month } }, orderBy: { month: 'desc' } });
    return row && { value: round2(num(row.mainValue) + num(row.kitchenValue)), savedAt: row.takenAt };
  }

  /** The very first value is saved on the first day of use, which can be after the month started. */
  async firstSaved() {
    return this.prisma.stockValueSnapshot.findFirst({ orderBy: { month: 'asc' }, select: { month: true, takenAt: true } });
  }

  /** Only the first month starts from a value saved during the month, and only that one can be taken again. */
  async canRestart() {
    const current = thisMonth();
    return (await this.prisma.stockValueSnapshot.count({ where: { month: { lt: shiftMonth(current, -1) } } })) === 0;
  }

  async restart(user: Actor) {
    if (!(await this.canRestart())) throw new BadRequestException('The starting stock can be changed only in the first month.');
    const month = shiftMonth(thisMonth(), -1);
    const [old, { main, kitchen, total }] = await Promise.all([this.endOf(month), stockValue(this.prisma)]);
    const data = { mainValue: main, kitchenValue: kitchen, takenAt: new Date() };
    await this.prisma.$transaction([
      this.prisma.stockValueSnapshot.upsert({ where: { month }, create: { month, ...data }, update: data }),
      this.prisma.auditLog.create({
        data: { userId: user.id, action: 'STARTING_STOCK_CHANGED', entityName: 'STOCK_VALUE', entityId: month, oldValue: { value: old?.value ?? null }, newValue: { value: total } },
      }),
    ]);
    return { value: total };
  }

  logFailure(e: unknown) {
    this.logger.error(`The stock value of last month was not saved: ${(e as Error)?.message}`);
  }
}

/** Runs before every request, because the value has to be saved before the first stock change of the month. */
@Injectable()
export class StockHistoryMiddleware implements NestMiddleware {
  constructor(private history: StockHistoryService) {}

  async use(_req: Request, _res: Response, next: NextFunction) {
    // Taking orders must go on even when saving fails. The next request tries again.
    await this.history.saveLastMonth().catch((e) => this.history.logFailure(e));
    next();
  }
}
