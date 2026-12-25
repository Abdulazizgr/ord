import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { LocationType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { MoneyService } from './money.service';
import {
  Actor,
  Funding,
  TX_OPTIONS,
  Tx,
  assertDateKey,
  assertMonthKey,
  dateKey,
  isOwner,
  money,
  monthRange,
  num,
  parseFunding,
  requireReason,
  resolveDate,
  round2,
  sumBy,
  text,
} from './finance.util';

export interface SupplierInput {
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  openingBalance?: number;
  isActive?: boolean;
}

export interface DeliveryInput {
  supplierId?: string | null;
  store: 'MAIN_STORE' | 'KITCHEN_STORE';
  items: { ingredientId: string; quantity: number; unitId?: string; totalCost: number }[];
  invoiceNumber?: string;
  notes?: string;
  dueDate?: string | null;
  date?: string;
  funding?: Funding;
}

interface PurchaseForBalance {
  id: string;
  totalAmount: Prisma.Decimal;
  receivedAt: Date;
  isTracked: boolean;
  dueDate: string | null;
  cancelledAt: Date | null;
}
interface PaymentForBalance {
  amount: Prisma.Decimal;
  purchaseOrderId: string | null;
  cancelledAt: Date | null;
}

interface UnitLike {
  type: string;
  symbol: string;
  baseMultiplier: Prisma.Decimal;
}

/** Quantity and price in the unit people talk about: 10 kg at 650 per kg, not 10,000 g at 0.65. */
function readableLine(
  line: { quantity: Prisma.Decimal; totalCost: Prisma.Decimal; ingredient: { baseUnit: UnitLike } },
  units: UnitLike[],
) {
  const base = line.ingredient.baseUnit;
  const factorOf = (u: UnitLike) => num(u.baseMultiplier) / (num(base.baseMultiplier) || 1) || 1;
  const large = units.filter((u) => u.type === base.type).reduce((a, u) => (factorOf(u) > factorOf(a) ? u : a), base);
  const quantity = num(line.quantity);
  const shown = quantity >= factorOf(large) ? large : base;
  return {
    quantity: Number((quantity / factorOf(shown)).toFixed(3)),
    unit: shown.symbol,
    unitPrice: quantity > 0 ? round2((num(line.totalCost) / quantity) * factorOf(large)) : 0,
    priceUnit: large.symbol,
    totalCost: num(line.totalCost),
  };
}

const oldestFirst = (a: { receivedAt: Date; id: string }, b: { receivedAt: Date; id: string }) =>
  a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id);

/**
 * Balances are always derived, never stored. A payment made for one delivery goes to
 * that delivery first; everything else clears the oldest debt first.
 */
export function computeBalance(openingBalance: Prisma.Decimal | number, purchases: PurchaseForBalance[], payments: PaymentForBalance[]) {
  const active = purchases.filter((p) => !p.cancelledAt);
  const tracked = active
    .filter((p) => p.isTracked)
    .sort(oldestFirst);
  const due = new Map(tracked.map((p) => [p.id, num(p.totalAmount)]));

  let pool = 0;
  for (const pay of payments.filter((p) => !p.cancelledAt)) {
    const target = pay.purchaseOrderId ? due.get(pay.purchaseOrderId) ?? 0 : 0;
    const used = Math.min(target, num(pay.amount));
    if (pay.purchaseOrderId && used > 0) due.set(pay.purchaseOrderId, round2(target - used));
    pool = round2(pool + num(pay.amount) - used);
  }
  const takeFromPool = (amount: number) => {
    const used = Math.min(amount, pool);
    pool = round2(pool - used);
    return round2(amount - used);
  };
  const openingDue = takeFromPool(num(openingBalance));
  for (const p of tracked) due.set(p.id, takeFromPool(due.get(p.id) ?? 0));

  const open = tracked.filter((p) => (due.get(p.id) ?? 0) > 0);
  const nextDueDate = open.map((p) => p.dueDate).filter((d): d is string => !!d).sort()[0] ?? null;
  const today = dateKey();
  const legacyTotal = sumBy(active.filter((p) => !p.isTracked), (p) => p.totalAmount);
  const totalBought = sumBy(active, (p) => p.totalAmount);
  const totalPaid = round2(legacyTotal + sumBy(payments.filter((p) => !p.cancelledAt), (p) => p.amount));
  return {
    due,
    openingDue,
    totalBought,
    totalPaid,
    owed: round2(num(openingBalance) + totalBought - totalPaid),
    unpaidDeliveries: open.length,
    nextDueDate,
    overdue: open.some((p) => p.dueDate && p.dueDate < today),
  };
}

@Injectable()
export class SuppliersService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
    private events: EventsGateway,
  ) {}

  async list() {
    const suppliers = await this.prisma.supplier.findMany({
      include: {
        purchases: {
          select: { id: true, totalAmount: true, receivedAt: true, isTracked: true, dueDate: true, cancelledAt: true },
        },
        payments: { select: { amount: true, purchaseOrderId: true, cancelledAt: true } },
      },
      orderBy: { name: 'asc' },
    });
    return suppliers.map(({ purchases, payments, ...s }) => {
      const { due, ...balance } = computeBalance(s.openingBalance, purchases, payments);
      const last = purchases.filter((p) => !p.cancelledAt).sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0];
      return { ...s, openingBalance: num(s.openingBalance), ...balance, lastDeliveryAt: last?.receivedAt ?? null };
    });
  }

  async profile(id: string, user: Actor) {
    const units = await this.prisma.unit.findMany();
    const supplier = await this.prisma.supplier.findUnique({
      where: { id },
      include: {
        purchases: {
          include: {
            location: { select: { type: true } },
            items: { include: { ingredient: { include: { baseUnit: true } } } },
          },
        },
        payments: { include: { moneyOut: true } },
      },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');
    const { purchases, payments, ...rest } = supplier;
    const { due, ...balance } = computeBalance(supplier.openingBalance, purchases, payments);

    return {
      ...rest,
      openingBalance: num(rest.openingBalance),
      ...balance,
      deliveries: purchases
        .sort((a, b) => oldestFirst(b, a))
        .map((p) => ({
          id: p.id,
          poNumber: p.poNumber,
          invoiceNumber: p.invoiceNumber,
          store: p.location.type,
          date: p.receivedAt,
          dueDate: p.dueDate,
          total: num(p.totalAmount),
          due: p.cancelledAt ? 0 : due.get(p.id) ?? 0,
          notes: p.notes,
          recordedByName: p.createdByName,
          cancelledAt: p.cancelledAt,
          cancelReason: p.cancelReason,
          items: p.items.map((i) => ({ id: i.id, name: i.ingredient.name, ...readableLine(i, units) })),
        })),
      payments: payments
        .sort((a, b) => b.date.getTime() - a.date.getTime())
        .map((p) => ({
          id: p.id,
          date: p.date,
          amount: num(p.amount),
          purchaseOrderId: p.purchaseOrderId,
          atDelivery: p.atDelivery,
          notes: p.notes,
          recordedByName: p.recordedByName,
          cancelledAt: p.cancelledAt,
          cancelReason: p.cancelReason,
          // The owner's own spending is not shown to managers
          sources: isOwner(user) ? MoneyService.sources(p.moneyOut) : null,
        })),
    };
  }

  async create(input: SupplierInput, user: Actor) {
    const name = text(input.name, 120);
    if (!name) throw new BadRequestException('Supplier name is required.');
    const same = await this.prisma.supplier.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
    if (same) throw new BadRequestException(`A supplier named "${same.name}" already exists.`);
    const openingBalance = money(input.openingBalance ?? 0, 'Opening balance', { allowZero: true });
    if (openingBalance > 0 && !isOwner(user)) {
      throw new BadRequestException('Only the owner can enter an old debt.');
    }
    return this.prisma.supplier.create({ data: { ...this.contactFields(input), name, openingBalance } });
  }

  async update(id: string, input: SupplierInput, user: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const { supplier, balance } = await this.lockWithBalance(tx, id);
      const data: Prisma.SupplierUpdateInput = this.contactFields(input);
      if (input.name !== undefined) {
        const name = text(input.name, 120);
        if (!name) throw new BadRequestException('Supplier name is required.');
        data.name = name;
      }
      if (input.openingBalance !== undefined) {
        const next = money(input.openingBalance, 'Opening balance', { allowZero: true });
        const change = round2(next - num(supplier.openingBalance));
        if (change !== 0) {
          if (!isOwner(user)) throw new BadRequestException('Only the owner can change an old debt.');
          if (balance.owed + change < 0) throw new BadRequestException('More than this has already been paid to the supplier.');
          data.openingBalance = next;
        }
      }
      if (input.isActive !== undefined) {
        if (!input.isActive && balance.owed > 0) {
          throw new BadRequestException(`You still owe this supplier ${balance.owed.toFixed(2)} ETB.`);
        }
        data.isActive = !!input.isActive;
      }
      return tx.supplier.update({ where: { id }, data });
    }, TX_OPTIONS);
  }

  /** Goods received: stock, supplier balance and money out change together or not at all. */
  async receiveDelivery(input: DeliveryInput, user: Actor) {
    if (input.store !== 'MAIN_STORE' && input.store !== 'KITCHEN_STORE') throw new BadRequestException('Choose a store.');
    if (!Array.isArray(input.items) || input.items.length === 0) throw new BadRequestException('Add at least one item.');
    if (new Set(input.items.map((i) => i.ingredientId)).size !== input.items.length) {
      throw new BadRequestException('Each item can be added only once.');
    }
    const date = resolveDate(input.date, user);
    const dueDate = input.dueDate ? assertDateKey(input.dueDate, 'Due date') : null;
    const paid = parseFunding(input.funding).total;

    const ingredients = await this.prisma.ingredient.findMany({
      where: { id: { in: input.items.map((i) => i.ingredientId) } },
      include: { baseUnit: true },
    });
    const units = new Map((await this.prisma.unit.findMany()).map((u) => [u.id, u]));
    const lines = input.items
      .map((item) => {
        const ingredient = ingredients.find((i) => i.id === item.ingredientId);
        if (!ingredient) throw new BadRequestException('One of the items was not found.');
        const unit = units.get(item.unitId || ingredient.baseUnitId);
        if (!unit || unit.type !== ingredient.baseUnit.type) {
          throw new BadRequestException(`Wrong unit for ${ingredient.name}.`);
        }
        const entered = Number(item.quantity);
        const quantity = Number(((entered * num(unit.baseMultiplier)) / num(ingredient.baseUnit.baseMultiplier)).toFixed(4));
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 99_999_999) {
          throw new BadRequestException(`Enter a valid quantity for ${ingredient.name}.`);
        }
        const totalCost = money(item.totalCost, `Price for ${ingredient.name}`);
        return { ingredient, unitId: unit.id, quantity, totalCost, unitCost: totalCost / quantity };
      })
      // A fixed order keeps two deliveries saved at once from blocking each other
      .sort((a, b) => a.ingredient.id.localeCompare(b.ingredient.id));
    const total = sumBy(lines, (l) => l.totalCost);
    money(total, 'Total');
    if (paid > total) throw new BadRequestException('The amount paid is more than the total.');
    if (!input.supplierId && paid !== total) {
      throw new BadRequestException('A market purchase must be paid in full. Choose a supplier to buy on credit.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const store = await tx.inventoryLocation.findUnique({ where: { type: input.store as LocationType } });
      if (!store) throw new BadRequestException('Store not found.');
      const supplier = input.supplierId ? (await this.lockWithBalance(tx, input.supplierId)).supplier : null;
      if (supplier && !supplier.isActive) throw new BadRequestException('This supplier is not active.');

      const po = await tx.purchaseOrder.create({
        data: {
          poNumber: await this.nextPoNumber(tx),
          invoiceNumber: text(input.invoiceNumber, 80),
          supplierId: supplier?.id ?? null,
          locationId: store.id,
          totalAmount: total,
          status: 'RECEIVED',
          isTracked: true,
          dueDate: paid < total ? dueDate : null,
          notes: text(input.notes),
          createdById: user.id,
          createdByName: user.name,
          receivedAt: date,
          items: {
            create: lines.map((l) => ({
              ingredientId: l.ingredient.id,
              quantity: l.quantity,
              unitCost: l.unitCost,
              totalCost: l.totalCost,
              unitId: l.unitId,
            })),
          },
        },
      });

      const from = supplier?.name ?? 'Market purchase';
      for (const line of lines) {
        const ingredientId = line.ingredient.id;
        const { quantity: before, cost } = await this.lockIngredient(tx, ingredientId);
        await tx.ingredient.update({
          where: { id: ingredientId },
          data: { currentCostPerBaseUnit: (before * cost + line.totalCost) / (before + line.quantity) },
        });
        await tx.inventoryBalance.upsert({
          where: { locationId_ingredientId: { locationId: store.id, ingredientId } },
          update: { quantity: { increment: line.quantity } },
          create: { locationId: store.id, ingredientId, quantity: line.quantity },
        });
        await tx.inventoryTransaction.create({
          data: {
            transactionType: 'PURCHASE_RECEIPT',
            destLocationId: store.id,
            ingredientId,
            quantity: line.quantity,
            unitCost: line.unitCost,
            totalCost: line.totalCost,
            referenceId: po.poNumber,
            reason: `Goods receipt (${store.name}) from ${from} (${po.poNumber})`,
            userId: user.id,
          },
        });
      }

      if (paid > 0) {
        const payment = supplier
          ? await tx.supplierPayment.create({
              data: {
                supplierId: supplier.id,
                purchaseOrderId: po.id,
                atDelivery: true,
                amount: paid,
                date,
                recordedById: user.id,
                recordedByName: user.name,
              },
            })
          : null;
        await this.money.record(tx, {
          kind: supplier ? 'SUPPLIER_PAYMENT' : 'PURCHASE',
          funding: input.funding!,
          total: paid,
          date,
          description: `${from} (${lines.map((l) => l.ingredient.name).join(', ')})`.slice(0, 300),
          user,
          refs: payment ? { supplierPaymentId: payment.id } : { purchaseOrderId: po.id },
        });
      }
      return { id: po.id, poNumber: po.poNumber, total, paid, due: round2(total - paid), from };
    }, TX_OPTIONS);

    this.events.broadcastInventoryUpdated();
    if (paid > 0) await this.money.notifyOwner(user, `${paid.toFixed(2)} ETB, ${result.from}`, result.id);
    return result;
  }

  async cancelDelivery(id: string, reasonInput: string, user: Actor) {
    const reason = requireReason(reasonInput);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { items: { include: { ingredient: { include: { baseUnit: true } } }, orderBy: { ingredientId: 'asc' } }, location: true },
      });
      if (!po) throw new NotFoundException('Delivery not found');
      if (po.cancelledAt) throw new BadRequestException('This delivery is already cancelled.');
      if (!po.isTracked) throw new BadRequestException('This old delivery cannot be cancelled.');
      this.money.assertCanCancel(user, po.createdById, po.createdAt);
      if (po.supplierId) await this.lockWithBalance(tx, po.supplierId);

      for (const item of po.items) {
        const { quantity: before, cost } = await this.lockIngredient(tx, item.ingredientId);
        const qty = num(item.quantity);
        const removed = await tx.inventoryBalance.updateMany({
          where: { locationId: po.locationId, ingredientId: item.ingredientId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (removed.count === 0) {
          throw new BadRequestException(
            `Some of the ${item.ingredient.name} from this delivery was already used or moved, so it cannot be cancelled.`,
          );
        }
        const after = before - qty;
        const restored = after > 0 ? (before * cost - num(item.totalCost)) / after : 0;
        if (restored > 0) {
          await tx.ingredient.update({ where: { id: item.ingredientId }, data: { currentCostPerBaseUnit: restored } });
        }
        await tx.inventoryTransaction.create({
          data: {
            transactionType: 'ADJUSTMENT',
            sourceLocationId: po.locationId,
            ingredientId: item.ingredientId,
            quantity: -qty,
            unitCost: item.unitCost,
            totalCost: item.totalCost,
            referenceId: po.poNumber,
            reason: `Delivery ${po.poNumber} cancelled: ${reason}`,
            userId: user.id,
          },
        });
      }

      const cancelled = { cancelledAt: new Date(), cancelReason: reason };
      const initial = await tx.supplierPayment.findMany({ where: { purchaseOrderId: id, atDelivery: true, cancelledAt: null } });
      await this.money.cancel(
        tx,
        { OR: [{ purchaseOrderId: id }, { supplierPaymentId: { in: initial.map((p) => p.id) } }] },
        reason,
      );
      await tx.supplierPayment.updateMany({ where: { id: { in: initial.map((p) => p.id) } }, data: cancelled });
      await tx.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED', ...cancelled } });

      if (po.supplierId && (await this.lockWithBalance(tx, po.supplierId)).balance.owed < 0) {
        throw new BadRequestException('Later payments already cover this delivery. Cancel those payments first.');
      }
    }, TX_OPTIONS);
    this.events.broadcastInventoryUpdated();
    return { success: true };
  }

  async pay(
    supplierId: string,
    input: { funding: Funding; purchaseOrderId?: string | null; notes?: string; date?: string },
    user: Actor,
  ) {
    const date = resolveDate(input.date, user);
    const amount = money(parseFunding(input.funding).total, 'Amount');
    const { payment, name } = await this.prisma.$transaction(async (tx) => {
      const { supplier, balance } = await this.lockWithBalance(tx, supplierId);
      if (amount > balance.owed) {
        throw new BadRequestException(`You owe ${balance.owed.toFixed(2)} ETB. The payment cannot be more than that.`);
      }
      if (input.purchaseOrderId) {
        const due = balance.due.get(input.purchaseOrderId) ?? 0;
        if (amount > due) throw new BadRequestException(`Only ${due.toFixed(2)} ETB is unpaid on this delivery.`);
      }
      const created = await tx.supplierPayment.create({
        data: {
          supplierId,
          purchaseOrderId: input.purchaseOrderId || null,
          amount,
          date,
          notes: text(input.notes),
          recordedById: user.id,
          recordedByName: user.name,
        },
      });
      await this.money.record(tx, {
        kind: 'SUPPLIER_PAYMENT',
        funding: input.funding,
        total: amount,
        date,
        description: supplier.name,
        user,
        refs: { supplierPaymentId: created.id },
      });
      return { payment: created, name: supplier.name };
    }, TX_OPTIONS);
    await this.money.notifyOwner(user, `${amount.toFixed(2)} ETB, credit paid to ${name}`, payment.id);
    return { id: payment.id, amount };
  }

  async cancelPayment(id: string, reasonInput: string, user: Actor) {
    const reason = requireReason(reasonInput);
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.supplierPayment.findUnique({ where: { id } });
      if (!payment) throw new NotFoundException('Payment not found');
      this.money.assertCanCancel(user, payment.recordedById, payment.createdAt);
      const done = await tx.supplierPayment.updateMany({
        where: { id, cancelledAt: null },
        data: { cancelledAt: new Date(), cancelReason: reason },
      });
      if (done.count === 0) throw new BadRequestException('This payment is already cancelled.');
      await this.money.cancel(tx, { supplierPaymentId: id }, reason);
    }, TX_OPTIONS);
    return { success: true };
  }

  /** Items that can be bought, with the units each can be entered in. */
  /** Every product bought, newest first: what, how much, at which price and from whom. */
  async purchaseHistory(monthInput?: string) {
    const range = monthInput ? monthRange(assertMonthKey(monthInput)) : null;
    const [lines, units] = await Promise.all([
      this.prisma.purchaseOrderItem.findMany({
        where: { purchaseOrder: { cancelledAt: null, ...(range ? { receivedAt: { gte: range.start, lt: range.end } } : {}) } },
        include: {
          ingredient: { include: { baseUnit: true } },
          purchaseOrder: { select: { receivedAt: true, supplier: { select: { id: true, name: true } }, location: { select: { type: true } } } },
        },
        orderBy: [{ purchaseOrder: { receivedAt: 'desc' } }, { purchaseOrderId: 'asc' }, { id: 'asc' }],
        take: 3000,
      }),
      this.prisma.unit.findMany(),
    ]);
    return lines.map((l) => ({
      id: l.id,
      date: l.purchaseOrder.receivedAt,
      item: l.ingredient.name,
      supplier: l.purchaseOrder.supplier, // Null = market purchase
      store: l.purchaseOrder.location.type,
      ...readableLine(l, units),
    }));
  }

  async purchasableItems() {
    const [ingredients, units] = await Promise.all([
      this.prisma.ingredient.findMany({ where: { isActive: true }, include: { baseUnit: true }, orderBy: { name: 'asc' } }),
      this.prisma.unit.findMany({ orderBy: { baseMultiplier: 'desc' } }),
    ]);
    return ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      baseUnitId: i.baseUnitId,
      costPerBaseUnit: num(i.currentCostPerBaseUnit),
      units: units
        .filter((u) => u.type === i.baseUnit.type)
        .map((u) => ({ id: u.id, symbol: u.symbol, factor: num(u.baseMultiplier) / num(i.baseUnit.baseMultiplier) })),
    }));
  }

  private contactFields(input: SupplierInput) {
    const out: Record<string, string | null> = {};
    for (const key of ['contactPerson', 'phone', 'email', 'address', 'notes'] as const) {
      if (input[key] !== undefined) out[key] = text(input[key]);
    }
    return out;
  }

  private async lockWithBalance(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${id} FOR UPDATE`;
    const supplier = await tx.supplier.findUnique({ where: { id }, include: { purchases: true, payments: true } });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return { supplier, balance: computeBalance(supplier.openingBalance, supplier.purchases, supplier.payments) };
  }

  /** Stock across both stores, because one average cost is shared by both. */
  private async lockIngredient(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "Ingredient" WHERE id = ${id} FOR UPDATE`;
    const ingredient = await tx.ingredient.findUniqueOrThrow({ where: { id }, include: { balances: true } });
    return {
      quantity: ingredient.balances.reduce((s, b) => s + Math.max(0, num(b.quantity)), 0),
      cost: num(ingredient.currentCostPerBaseUnit),
    };
  }

  private async nextPoNumber(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(740001)`;
    const prefix = `PO-${dateKey().slice(0, 4)}-`;
    const rows = await tx.purchaseOrder.findMany({ where: { poNumber: { startsWith: prefix } }, select: { poNumber: true } });
    const last = rows.reduce((m, r) => Math.max(m, parseInt(r.poNumber.slice(prefix.length), 10) || 0), 0);
    return `${prefix}${String(last + 1).padStart(4, '0')}`;
  }
}
