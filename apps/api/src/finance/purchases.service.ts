import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { dateKey } from '../common/dates';
import { EventsGateway } from '../events/events.gateway';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma.service';
import { supplierBalance } from './balance';
import { Actor, Funding, TX_OPTIONS, Tx, daysRange, money, num, resolveDate, round2, sumBy, text } from './finance.util';
import { MoneyService } from './money.service';
import { PURCHASE_INCLUDE, purchaseView } from './purchase-view';
import { SuppliersService } from './suppliers.service';

export interface PurchaseInput {
  /** Empty when bought without a supplier, for example at the market */
  supplierId?: string | null;
  store: 'MAIN_STORE' | 'KITCHEN_STORE';
  items: { ingredientId: string; unitId: string; quantity: number; unitPrice: number }[];
  paid: number;
  funding?: Funding;
  note?: string;
  date?: string;
}

@Injectable()
export class PurchasesService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
    private suppliers: SuppliersService,
    private inventory: InventoryService,
    private events: EventsGateway,
  ) {}

  async list(from: string, to: string, user: Actor) {
    const { start, end } = daysRange(from, to);
    const [purchases, units] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where: { receivedAt: { gte: start, lt: end } },
        include: PURCHASE_INCLUDE,
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.unit.findMany(),
    ]);
    // What is still unpaid depends on every purchase and payment of the supplier
    const suppliers = await this.prisma.supplier.findMany({
      where: { id: { in: [...new Set(purchases.flatMap((p) => p.supplierId ?? []))] } },
      include: { purchases: true, payments: true },
    });
    const due = new Map(suppliers.flatMap((s) => [...supplierBalance(s.openingBalance, s.purchases, s.payments).due]));
    // A purchase without a supplier is always paid in full
    return purchases.map((p) => purchaseView(p, p.supplierId ? due.get(p.id) ?? 0 : 0, units, user, this.money));
  }

  /** What can be bought, with the units each item can be entered in, largest first. */
  async items() {
    const [ingredients, units, meta] = await Promise.all([
      this.prisma.ingredient.findMany({ where: { isActive: true }, include: { baseUnit: true }, orderBy: { name: 'asc' } }),
      this.prisma.unit.findMany({ orderBy: { baseMultiplier: 'desc' } }),
      this.inventory.getIngredientMetaMap(),
    ]);
    return ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      counted: meta.get(i.id)?.isCountable !== false,
      costPerBaseUnit: num(i.currentCostPerBaseUnit),
      units: units
        .filter((u) => u.type === i.baseUnit.type)
        .map((u) => ({ id: u.id, symbol: u.symbol, factor: num(u.baseMultiplier) / num(i.baseUnit.baseMultiplier) })),
    }));
  }

  /** Stock, credit and expense are saved together, or not at all. */
  async create(input: PurchaseInput, user: Actor) {
    if (input.store !== 'MAIN_STORE' && input.store !== 'KITCHEN_STORE') throw new BadRequestException('Choose a store.');
    const date = resolveDate(input.date, user);
    const [lines, meta] = await Promise.all([this.parseLines(input.items), this.inventory.getIngredientMetaMap()]);
    const total = money(sumBy(lines, (l) => l.totalCost), 'Total');
    const paid = money(input.paid, 'Paid now', { allowZero: true });
    if (paid > total) throw new BadRequestException('The amount paid is more than the total.');
    if (!input.supplierId && paid !== total) {
      throw new BadRequestException('Without a supplier, the purchase must be paid in full. Choose a supplier to buy on credit.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const store = await tx.inventoryLocation.findUniqueOrThrow({ where: { type: input.store } });
      const supplier = input.supplierId ? (await this.suppliers.lock(tx, input.supplierId)).supplier : null;
      if (supplier && !supplier.isActive) throw new BadRequestException('This supplier is no longer used.');

      const purchase = await tx.purchaseOrder.create({
        data: {
          poNumber: await this.nextNumber(tx),
          supplierId: supplier?.id ?? null,
          locationId: store.id,
          totalAmount: total,
          isTracked: true,
          notes: text(input.note),
          createdById: user.id,
          createdByName: user.name,
          receivedAt: date,
          items: {
            create: lines.map((l) => ({
              ingredientId: l.ingredient.id,
              unitId: l.unitId,
              quantity: l.quantity,
              unitCost: l.totalCost / l.quantity,
              totalCost: l.totalCost,
            })),
          },
        },
      });

      for (const line of lines) {
        const ingredientId = line.ingredient.id;
        const unitCost = line.totalCost / line.quantity;
        const before = await this.lockStock(tx, ingredientId);
        // Items that are not counted have no stock amount. Using them is never recorded, so an amount would only grow.
        if (meta.get(ingredientId)?.isCountable === false) {
          await tx.ingredient.update({ where: { id: ingredientId }, data: { currentCostPerBaseUnit: unitCost } });
          // The old price, for when the purchase is cancelled
          await tx.auditLog.create({
            data: { userId: user.id, action: 'PRICE_CHANGED', entityName: 'PURCHASE_PRICE', entityId: ingredientId, reason: purchase.id, oldValue: { cost: before.cost }, newValue: { cost: unitCost } },
          });
          continue;
        }
        await tx.ingredient.update({
          where: { id: ingredientId },
          data: { currentCostPerBaseUnit: (before.quantity * before.cost + line.totalCost) / (before.quantity + line.quantity) },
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
            unitCost,
            totalCost: line.totalCost,
            referenceId: purchase.poNumber,
            reason: supplier ? `Bought from ${supplier.name} (${purchase.poNumber})` : `Bought without a supplier (${purchase.poNumber})`,
            userId: user.id,
          },
        });
      }

      if (paid > 0) {
        const names = lines.map((l) => l.ingredient.name).join(', ');
        const payment =
          supplier &&
          (await tx.supplierPayment.create({
            data: { supplierId: supplier.id, purchaseOrderId: purchase.id, atDelivery: true, amount: paid, date, recordedById: user.id, recordedByName: user.name },
          }));
        await this.money.record(tx, {
          kind: payment ? 'SUPPLIER_PAYMENT' : 'PURCHASE',
          funding: input.funding ?? {},
          total: paid,
          date,
          description: (supplier ? `${supplier.name} (${names})` : names).slice(0, 300),
          user,
          refs: payment ? { supplierPaymentId: payment.id } : { purchaseOrderId: purchase.id },
        });
      }
      return { id: purchase.id, total, paid, credit: round2(total - paid) };
    }, TX_OPTIONS);

    // The items were bought, so a "1 day left" flag from the kitchen is finished
    for (const { ingredient } of lines) {
      if (meta.get(ingredient.id)?.manualLowStockFlag) {
        await this.inventory.setIngredientMeta(ingredient.id, { manualLowStockFlag: false }, user.id).catch(() => undefined);
      }
    }
    this.events.broadcastInventoryUpdated();
    return result;
  }

  /** Takes the stock out again and cancels the money paid with the purchase. */
  async cancel(id: string, reasonInput: unknown, user: Actor) {
    const reason = text(reasonInput);
    if (!reason) throw new BadRequestException('Write a reason.');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
      const purchase = await tx.purchaseOrder.findUnique({ where: { id }, include: PURCHASE_INCLUDE });
      if (!purchase) throw new NotFoundException('Purchase not found.');
      if (purchase.cancelledAt) throw new BadRequestException('This purchase is already cancelled.');
      if (!purchase.isTracked) throw new BadRequestException('This old purchase cannot be cancelled.');
      const paidRows = [...purchase.moneyOut, ...purchase.payments.flatMap((p) => p.moneyOut)];
      if (!this.money.canChange(user, purchase.createdById, purchase.receivedAt, paidRows)) {
        throw new ForbiddenException('You can cancel only what you recorded today. Please ask the owner.');
      }
      if (purchase.supplierId) await this.suppliers.lock(tx, purchase.supplierId);

      const receipts = await tx.inventoryTransaction.findMany({
        where: { referenceId: purchase.poNumber, transactionType: 'PURCHASE_RECEIPT' },
        select: { ingredientId: true },
      });
      const items = [...purchase.items].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId));
      for (const item of items) {
        const before = await this.lockStock(tx, item.ingredientId);
        if (!receipts.some((r) => r.ingredientId === item.ingredientId)) {
          // Not counted, so no stock was added. The old price returns, unless a later purchase changed it again.
          const log = await tx.auditLog.findFirst({ where: { entityName: 'PURCHASE_PRICE', entityId: item.ingredientId, reason: id } });
          if (log && Math.abs(before.cost - num(item.unitCost)) < 0.00001) {
            await tx.ingredient.update({ where: { id: item.ingredientId }, data: { currentCostPerBaseUnit: (log.oldValue as { cost: number }).cost } });
          }
          continue;
        }
        const removed = await tx.inventoryBalance.updateMany({
          where: { locationId: purchase.locationId, ingredientId: item.ingredientId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (removed.count === 0) {
          throw new BadRequestException(`Some of the ${item.ingredient.name} was already used or moved, so this purchase cannot be cancelled.`);
        }
        const left = before.quantity - num(item.quantity);
        const cost = left > 0 ? (before.quantity * before.cost - num(item.totalCost)) / left : 0;
        if (cost > 0) await tx.ingredient.update({ where: { id: item.ingredientId }, data: { currentCostPerBaseUnit: cost } });
        await tx.inventoryTransaction.create({
          data: {
            transactionType: 'ADJUSTMENT',
            sourceLocationId: purchase.locationId,
            ingredientId: item.ingredientId,
            quantity: -num(item.quantity),
            unitCost: item.unitCost,
            totalCost: item.totalCost,
            referenceId: purchase.poNumber,
            reason: `Purchase ${purchase.poNumber} cancelled: ${reason}`,
            userId: user.id,
          },
        });
      }

      const cancelled = { cancelledAt: new Date(), cancelReason: reason };
      const paymentIds = purchase.payments.map((p) => p.id);
      await this.money.cancel(tx, { OR: [{ purchaseOrderId: id }, { supplierPaymentId: { in: paymentIds } }] }, reason);
      await tx.supplierPayment.updateMany({ where: { id: { in: paymentIds } }, data: cancelled });
      await tx.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED', ...cancelled } });
      if (purchase.supplierId && (await this.suppliers.lock(tx, purchase.supplierId)).balance.owed < 0) {
        throw new BadRequestException('Credit for this purchase was already paid. Cancel that payment first.');
      }
    }, TX_OPTIONS);
    this.events.broadcastInventoryUpdated();
    return { id };
  }

  private async parseLines(items: PurchaseInput['items']) {
    if (!Array.isArray(items) || items.length === 0) throw new BadRequestException('Add at least one item.');
    if (new Set(items.map((i) => i.ingredientId)).size !== items.length) throw new BadRequestException('Add each item only once.');
    const [ingredients, units] = await Promise.all([
      this.prisma.ingredient.findMany({ where: { id: { in: items.map((i) => i.ingredientId) }, isActive: true }, include: { baseUnit: true } }),
      this.prisma.unit.findMany(),
    ]);
    return items
      .map((item) => {
        const ingredient = ingredients.find((i) => i.id === item.ingredientId);
        if (!ingredient) throw new BadRequestException('One of the items was not found.');
        const unit = units.find((u) => u.id === item.unitId);
        if (!unit || unit.type !== ingredient.baseUnit.type) throw new BadRequestException(`Choose a unit for ${ingredient.name}.`);
        const entered = Number(item.quantity);
        const quantity = Number(((entered * num(unit.baseMultiplier)) / num(ingredient.baseUnit.baseMultiplier)).toFixed(4));
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 99_999_999) {
          throw new BadRequestException(`Write the quantity of ${ingredient.name}.`);
        }
        const price = Number(item.unitPrice);
        return { ingredient, unitId: unit.id, quantity, totalCost: money(entered * price, `Price of ${ingredient.name}`) };
      })
      .sort((a, b) => a.ingredient.id.localeCompare(b.ingredient.id)); // The same order everywhere, so two saves cannot block each other
  }

  /** Stock of both stores together, because they share one average cost. */
  private async lockStock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM "Ingredient" WHERE id = ${id} FOR UPDATE`;
    const ingredient = await tx.ingredient.findUniqueOrThrow({ where: { id }, include: { balances: true } });
    return { quantity: ingredient.balances.reduce((s, b) => s + Math.max(0, num(b.quantity)), 0), cost: num(ingredient.currentCostPerBaseUnit) };
  }

  private async nextNumber(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(740001)`;
    const prefix = `PO-${dateKey().slice(0, 4)}-`;
    const rows = await tx.purchaseOrder.findMany({ where: { poNumber: { startsWith: prefix } }, select: { poNumber: true } });
    const last = rows.reduce((max, r) => Math.max(max, parseInt(r.poNumber.slice(prefix.length), 10) || 0), 0);
    return `${prefix}${String(last + 1).padStart(4, '0')}`;
  }
}
