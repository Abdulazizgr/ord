import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { supplierBalance } from './balance';
import { Actor, Funding, TX_OPTIONS, Tx, isOwner, money, num, resolveDate, round2, text } from './finance.util';
import { MoneyService } from './money.service';
import { PURCHASE_INCLUDE, purchaseView } from './purchase-view';

export interface SupplierInput {
  name?: string;
  phone?: string;
  notes?: string;
  openingBalance?: number;
  isActive?: boolean;
}

@Injectable()
export class SuppliersService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
  ) {}

  async list() {
    const suppliers = await this.prisma.supplier.findMany({
      include: {
        purchases: { select: { id: true, totalAmount: true, receivedAt: true, isTracked: true, cancelledAt: true } },
        payments: { select: { amount: true, purchaseOrderId: true, cancelledAt: true } },
      },
      orderBy: { name: 'asc' },
    });
    return suppliers.map((s) => {
      const { bought, paid, owed } = supplierBalance(s.openingBalance, s.purchases, s.payments);
      return { id: s.id, name: s.name, phone: s.phone, isActive: s.isActive, bought, paid, owed };
    });
  }

  async profile(id: string, user: Actor) {
    const [supplier, units] = await Promise.all([
      this.prisma.supplier.findUnique({
        where: { id },
        include: {
          purchases: { include: PURCHASE_INCLUDE, orderBy: { receivedAt: 'desc' } },
          payments: { include: { moneyOut: { where: { cancelledAt: null } } }, orderBy: { date: 'desc' } },
        },
      }),
      this.prisma.unit.findMany(),
    ]);
    if (!supplier) throw new NotFoundException('Supplier not found.');
    const { due, bought, paid, owed } = supplierBalance(supplier.openingBalance, supplier.purchases, supplier.payments);
    return {
      id: supplier.id,
      name: supplier.name,
      phone: supplier.phone,
      notes: supplier.notes,
      isActive: supplier.isActive,
      openingBalance: num(supplier.openingBalance),
      bought,
      paid,
      owed,
      purchases: supplier.purchases.map((p) => purchaseView(p, due.get(p.id) ?? 0, units, user, this.money)),
      payments: supplier.payments.map((p) => ({
        id: p.id,
        date: p.date,
        amount: num(p.amount),
        withPurchase: p.atDelivery,
        note: p.notes,
        recordedByName: p.recordedByName,
        cancelledAt: p.cancelledAt,
        cancelReason: p.cancelReason,
        // What the company paid is not shown to managers
        sources: isOwner(user) ? MoneyService.sources(p.moneyOut) : null,
        canChange: !p.cancelledAt && this.money.canChange(user, p.recordedById, p.date, p.moneyOut),
      })),
    };
  }

  async create(input: SupplierInput, user: Actor) {
    const name = await this.freeName(this.prisma, input.name);
    const openingBalance = money(input.openingBalance ?? 0, 'Old debt', { allowZero: true });
    if (openingBalance > 0 && !isOwner(user)) throw new ForbiddenException('Only the owner can enter an old debt.');
    const created = await this.prisma.supplier.create({
      data: { name, phone: text(input.phone, 40), notes: text(input.notes), openingBalance },
    });
    return { id: created.id, name: created.name };
  }

  async update(id: string, input: SupplierInput, user: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const { supplier, balance } = await this.lock(tx, id);
      const data: Prisma.SupplierUpdateInput = {};
      if (input.name !== undefined) data.name = await this.freeName(tx, input.name, id);
      if (input.phone !== undefined) data.phone = text(input.phone, 40);
      if (input.notes !== undefined) data.notes = text(input.notes);
      if (input.openingBalance !== undefined) {
        const next = money(input.openingBalance, 'Old debt', { allowZero: true });
        const change = round2(next - num(supplier.openingBalance));
        if (change !== 0) {
          if (!isOwner(user)) throw new ForbiddenException('Only the owner can change an old debt.');
          if (balance.owed + change < 0) throw new BadRequestException('More than this was already paid to the supplier.');
          data.openingBalance = next;
          await tx.auditLog.create({
            data: {
              userId: user.id,
              action: 'SUPPLIER_DEBT_EDITED',
              entityName: 'SUPPLIER',
              entityId: id,
              oldValue: { openingBalance: num(supplier.openingBalance) },
              newValue: { openingBalance: next },
            },
          });
          balance.owed = round2(balance.owed + change);
        }
      }
      if (input.isActive !== undefined) {
        if (!input.isActive && balance.owed > 0) {
          throw new BadRequestException(`You still owe this supplier ${balance.owed.toFixed(2)} ETB. Pay it first.`);
        }
        data.isActive = !!input.isActive;
      }
      await tx.supplier.update({ where: { id }, data });
      return { id };
    }, TX_OPTIONS);
  }

  /** Pays credit. The oldest debt is cleared first. */
  async pay(id: string, input: { amount: number; funding: Funding; note?: string; date?: string }, user: Actor) {
    const amount = money(input.amount, 'Amount');
    const date = resolveDate(input.date, user);
    return this.prisma.$transaction(async (tx) => {
      const { supplier, balance } = await this.lock(tx, id);
      if (amount > balance.owed) {
        throw new BadRequestException(`You owe ${balance.owed.toFixed(2)} ETB. A payment cannot be more than that.`);
      }
      const payment = await tx.supplierPayment.create({
        data: { supplierId: id, amount, date, notes: text(input.note), recordedById: user.id, recordedByName: user.name },
      });
      await this.money.record(tx, {
        kind: 'SUPPLIER_PAYMENT',
        funding: input.funding,
        total: amount,
        date,
        description: supplier.name,
        user,
        refs: { supplierPaymentId: payment.id },
      });
      return { id: payment.id };
    }, TX_OPTIONS);
  }

  /** The amount becomes credit again. */
  async cancelPayment(paymentId: string, reasonInput: unknown, user: Actor) {
    const reason = text(reasonInput);
    if (!reason) throw new BadRequestException('Write a reason.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SupplierPayment" WHERE id = ${paymentId} FOR UPDATE`;
      const payment = await tx.supplierPayment.findUnique({
        where: { id: paymentId },
        include: { moneyOut: { where: { cancelledAt: null } } },
      });
      if (!payment) throw new NotFoundException('Payment not found.');
      if (payment.cancelledAt) throw new BadRequestException('This payment is already cancelled.');
      if (!this.money.canChange(user, payment.recordedById, payment.date, payment.moneyOut)) {
        throw new ForbiddenException('You can cancel only what you recorded today. Please ask the owner.');
      }
      await tx.supplierPayment.update({ where: { id: paymentId }, data: { cancelledAt: new Date(), cancelReason: reason } });
      await this.money.cancel(tx, { supplierPaymentId: paymentId }, reason);
      return { id: paymentId };
    }, TX_OPTIONS);
  }

  /** Two people paying the same supplier wait for each other, so nobody can pay more than is owed. */
  async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${id} FOR UPDATE`;
    const supplier = await tx.supplier.findUnique({ where: { id }, include: { purchases: true, payments: true } });
    if (!supplier) throw new NotFoundException('Supplier not found.');
    return { supplier, balance: supplierBalance(supplier.openingBalance, supplier.purchases, supplier.payments) };
  }

  private async freeName(db: Tx | PrismaService, input: unknown, ownId?: string) {
    const name = text(input, 120)?.replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Write the supplier name.');
    const same = await db.supplier.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, id: { not: ownId } } });
    if (same) throw new BadRequestException(`There is already a supplier named "${same.name}".`);
    return name;
  }
}
