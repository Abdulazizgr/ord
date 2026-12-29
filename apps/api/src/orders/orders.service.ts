import { timeframeRange } from '../common/dates';
import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import {
  OrderStatus,
  OrderType,
  PaymentStatus,
  PaymentMethod,
  ItemPrepStatus,
  LocationType,
  InventoryTransactionType,
} from '@cafe/shared-types';
import { Prisma, TableStatus } from '@prisma/client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val));
}

@Injectable()
export class OrdersService {
  // Concurrency & deduplication guard to prevent duplicate order submissions (4-second window)
  private recentOrderSubmissions = new Map<string, { timestamp: number; promise: Promise<any> }>();

  constructor(
    private prisma: PrismaService,
    private eventsGateway: EventsGateway,
    private notificationsService: NotificationsService,
  ) {}

  private formatOrderRef(order: any) {
    const orderNum = order?.orderNumber ? `#${String(order.orderNumber).replace(/^#+/, '')}` : 'Order';
    const tbl = order?.table?.tableNumber
      ? `Table ${order.table.tableNumber}`
      : order?.orderType === 'TAKEAWAY'
      ? 'Takeaway'
      : order?.orderType === 'DELIVERY'
      ? 'beU Delivery'
      : 'Dining';
    return { orderNum, tbl };
  }

  private async notifyOrderConfirmedRoles(order: any, excludeUserId?: string) {
    const { orderNum, tbl } = this.formatOrderRef(order);
    const items = Array.isArray(order?.items) ? order.items.filter((i: any) => i.status !== 'CANCELLED') : [];
    const hasKitchen = items.length === 0 || items.some((i: any) => i.menuItem?.prepSection !== 'BAR_COFFEE');
    const hasBarista = items.some((i: any) => i.menuItem?.prepSection === 'BAR_COFFEE');

    if (hasKitchen) {
      await this.notificationsService.notifyRoles({
        type: 'ORDER_CREATED',
        title: 'New Kitchen Order!',
        message: `${orderNum} (${tbl}) is queued for Kitchen preparation.`,
        url: '/kds',
        targetRoles: ['HEAD_CHEF', 'KITCHEN_STAFF'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId,
        dedupKey: `CONFIRMED-KDS-${order.id}`,
      });
    }
    if (hasBarista) {
      await this.notificationsService.notifyRoles({
        type: 'ORDER_CREATED',
        title: 'New Barista Order!',
        message: `${orderNum} (${tbl}) is queued for Barista preparation.`,
        url: '/barista',
        targetRoles: ['BARISTA'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId,
        dedupKey: `CONFIRMED-BAR-${order.id}`,
      });
    }
    if (order?.orderType !== 'DELIVERY') {
      await this.notificationsService.notifyRoles({
        type: 'ORDER_CREATED',
        title: 'Order Confirmed & Sent to Kitchen',
        message: `${orderNum} (${tbl}) is now queued for preparation.`,
        url: '/waiter#tracker',
        targetRoles: ['WAITER'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId,
        dedupKey: `CONFIRMED-WAITER-${order.id}`,
      });
    }
  }

  private cleanOldSubmissions() {
    const now = Date.now();
    if (this.recentOrderSubmissions.size > 50) {
      for (const [k, v] of this.recentOrderSubmissions.entries()) {
        if (now - v.timestamp > 15000) {
          this.recentOrderSubmissions.delete(k);
        }
      }
    }
  }

  // 1. Waiter creates Digital Order Note (Draft slip sent to cashier)
  async createWaiterDraftNote(data: {
    tableId?: string;
    customerName?: string;
    waiterId?: string;
    orderType?: OrderType;
    notes?: string;
    discount?: number;
    discountPercent?: number;
    items: {
      menuItemId: string;
      quantity: number;
      specialInstructions?: string;
      selectedAddonIds?: string[];
      selectedAddons?: any[];
    }[];
  }) {
    if (data.orderType === OrderType.DINE_IN && !data.tableId) {
      throw new BadRequestException('A dining table is required for Dine-In orders.');
    }

    // Deduplication check: if identical items for same table/takeaway submitted within 4s, return the in-flight or completed order
    const itemsKey = (data.items || [])
      .map((i) => `${i.menuItemId}:${i.quantity}:${i.specialInstructions || ''}:${(i.selectedAddonIds || []).sort().join(',')}`)
      .sort()
      .join('|');
    const idempotencyKey = `draft_${data.waiterId || 'any'}_${data.tableId || 'takeaway'}_${data.orderType || 'DINE_IN'}_${itemsKey}`;

    this.cleanOldSubmissions();
    const existingSubmission = this.recentOrderSubmissions.get(idempotencyKey);
    if (existingSubmission && (Date.now() - existingSubmission.timestamp < 4000)) {
      return existingSubmission.promise;
    }

    const task = this.executeCreateWaiterDraftNote(data);
    this.recentOrderSubmissions.set(idempotencyKey, { timestamp: Date.now(), promise: task });
    return task;
  }

  private async executeCreateWaiterDraftNote(data: {
    tableId?: string;
    customerName?: string;
    waiterId?: string;
    orderType?: OrderType;
    notes?: string;
    discount?: number;
    discountPercent?: number;
    items: {
      menuItemId: string;
      quantity: number;
      specialInstructions?: string;
      selectedAddonIds?: string[];
      selectedAddons?: any[];
    }[];
  }) {

    // Resolve table safely (support both UUID and tableNumber)
    let resolvedTableId = isUuid(data.tableId) ? data.tableId : null;
    if (data.tableId && !resolvedTableId) {
      try {
        const table = await this.prisma.diningTable.findFirst({
          where: {
            OR: [
              { tableNumber: data.tableId },
              { tableNumber: { startsWith: data.tableId } },
            ],
          },
        });
        resolvedTableId = table ? table.id : null;
      } catch (_) {}
    }

    // Ensure valid user foreign keys safely (avoid querying non-UUIDs)
    let waiter = null;
    if (isUuid(data.waiterId)) {
      try {
        waiter = await this.prisma.user.findUnique({ where: { id: data.waiterId! } });
      } catch (_) {}
    }
    if (!waiter) {
      waiter = await this.prisma.user.findFirst({ where: { role: 'WAITER', isActive: true } });
    }
    let cashier = await this.prisma.user.findFirst({
      where: { role: 'CASHIER', isActive: true },
    });
    if (!cashier) {
      cashier = waiter || (await this.prisma.user.findFirst({ where: { isActive: true } })) || (await this.prisma.user.findFirst());
    }

    // Fetch items with price and recipes to compute subtotal and portion cost snapshot
    const itemIds = data.items.map((i) => i.menuItemId);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: itemIds } },
      include: {
        recipe: {
          include: {
            ingredients: {
              include: { ingredient: true },
            },
          },
        },
        directIngredient: true,
      },
    });

    // Fetch any referenced addons to ensure exact pricing & ingredient deduction
    const allAddonIds: string[] = [];
    for (const itm of data.items) {
      if (Array.isArray(itm.selectedAddonIds)) {
        allAddonIds.push(...itm.selectedAddonIds);
      }
      if (Array.isArray(itm.selectedAddons)) {
        for (const a of itm.selectedAddons) {
          if (a?.id) allAddonIds.push(a.id);
        }
      }
    }
    const dbAddons = allAddonIds.length > 0
      ? await this.prisma.menuItemAddon.findMany({
          where: { id: { in: Array.from(new Set(allAddonIds)) } },
          include: { ingredient: { include: { baseUnit: true } }, unit: true },
        })
      : [];

    let subtotal = 0;
    let totalTip = 0;
    const orderItemsCreate = data.items.map((cartItem) => {
      const mi = menuItems.find((m) => m.id === cartItem.menuItemId);
      if (!mi) throw new NotFoundException(`Item not found`);

      // Resolve selected addons
      const selectedAddonsSnapshot: any[] = [];
      let addonsPriceTotal = 0;
      let addonsCostTotal = 0;

      const itemAddonIds = [
        ...(cartItem.selectedAddonIds || []),
        ...(cartItem.selectedAddons?.map((a: any) => a.id) || []),
      ];
      const uniqueAddonIds = Array.from(new Set(itemAddonIds.filter(Boolean)));

      for (const addonId of uniqueAddonIds) {
        const addon = dbAddons.find((a) => a.id === addonId);
        if (addon) {
          const aPrice = Number(addon.price);
          const aQty = Number(addon.quantity || 0);
          const aCost = addon.ingredient
            ? Number(addon.ingredient.currentCostPerBaseUnit) * aQty
            : 0;

          addonsPriceTotal += aPrice;
          addonsCostTotal += aCost;
          selectedAddonsSnapshot.push({
            id: addon.id,
            name: addon.name,
            price: aPrice,
            ingredientId: addon.ingredientId,
            ingredientName: addon.ingredient?.name,
            quantity: aQty,
            unitSymbol: addon.ingredient?.baseUnit?.symbol || addon.unit?.symbol || 'g',
            costAtSale: Number(aCost.toFixed(4)),
          });
        }
      }

      const unitPrice = Number(mi.price) + addonsPriceTotal;
      const tipPerItem = Number((cartItem as any).tip || 0);
      const lineSubtotal = unitPrice * cartItem.quantity;
      const lineTip = tipPerItem * cartItem.quantity;
      subtotal += lineSubtotal;
      totalTip += lineTip;

      // Calculate cost at sale (base recipe + addon ingredients)
      let costPerPortion = 0;
      if (mi.isDirectSale && mi.directIngredient) {
        costPerPortion = Number(mi.directIngredient.currentCostPerBaseUnit);
      } else if (mi.recipe) {
        for (const ri of mi.recipe.ingredients) {
          costPerPortion += Number(ri.ingredient.currentCostPerBaseUnit) * Number(ri.quantity);
        }
      }
      costPerPortion += addonsCostTotal;

      return {
        menuItemId: mi.id,
        quantity: cartItem.quantity,
        unitPrice: unitPrice,
        tip: tipPerItem,
        subtotal: lineSubtotal,
        specialInstructions: cartItem.specialInstructions,
        status: ItemPrepStatus.PENDING,
        costAtSale: Number(costPerPortion.toFixed(4)),
        selectedAddons: selectedAddonsSnapshot.length > 0 ? selectedAddonsSnapshot : undefined,
      };
    });

    // Ensure valid user foreign keys
    if (!waiter && data.waiterId) {
      waiter = await this.prisma.user.findUnique({ where: { id: data.waiterId } });
    }
    if (!waiter) {
      waiter = await this.prisma.user.findFirst({ where: { role: 'WAITER', isActive: true } });
    }
    if (!cashier) {
      cashier = await this.prisma.user.findFirst({ where: { role: 'CASHIER', isActive: true } });
    }
    const resolvedCashierId = cashier?.id || waiter?.id || (await this.prisma.user.findFirst())?.id || '';

    const discountAmount = data.discount != null && !isNaN(Number(data.discount))
      ? Number(data.discount)
      : (data.discountPercent ? (subtotal * Number(data.discountPercent)) / 100 : 0);
    const taxableAmount = Math.max(0, subtotal - discountAmount);
    // Menu prices already include tax (tax-inclusive): do not add extra tax on top
    const tax = taxableAmount > 0 ? Number(((taxableAmount * 0.15) / 1.15).toFixed(2)) : 0;
    const totalAmount = taxableAmount + totalTip;

    // Signature for database-backed duplicate detection across serverless instances
    const incomingItemsSig = orderItemsCreate
      .map((i) => `${i.menuItemId}:${i.quantity}:${i.specialInstructions || ''}`)
      .sort()
      .join('|');
    const resolvedOrderType = data.orderType || OrderType.DINE_IN;
    const resolvedWaiterId = waiter ? waiter.id : null;

    // Atomic locked transaction prevents race conditions across concurrent requests / serverless instances
    const { order, isDuplicateHit } = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(90421001)`;

      // 1. DB-backed deduplication: if an identical DRAFT_NOTE was created in the last 20 seconds, return it instead of creating another
      const twentySecondsAgo = new Date(Date.now() - 20000);
      const recentCandidates = await tx.order.findMany({
        where: {
          status: OrderStatus.DRAFT_NOTE,
          orderType: resolvedOrderType,
          tableId: resolvedTableId || null,
          waiterId: resolvedWaiterId,
          createdAt: { gte: twentySecondsAgo },
        },
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });

      for (const candidate of recentCandidates) {
        const candidateSig = (candidate.items || [])
          .map((i: any) => `${i.menuItemId}:${i.quantity}:${i.specialInstructions || ''}`)
          .sort()
          .join('|');
        if (
          candidateSig === incomingItemsSig &&
          Math.abs(Number(candidate.totalAmount) - totalAmount) < 0.01
        ) {
          return { order: candidate, isDuplicateHit: true };
        }
      }

      // 2. Dine-In requires an available dining table (checked inside the advisory lock)
      if (resolvedTableId && resolvedOrderType !== OrderType.TAKEAWAY) {
        const table = await tx.diningTable.findUnique({
          where: { id: resolvedTableId },
        });
        const existingActiveOrder = await tx.order.findFirst({
          where: {
            tableId: resolvedTableId,
            status: { in: ['DRAFT_NOTE', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
            paymentStatus: { not: PaymentStatus.PAID },
          },
          select: { id: true, orderNumber: true },
        });
        if ((table && table.status === TableStatus.OCCUPIED) || existingActiveOrder) {
          throw new BadRequestException(
            `Table "${table?.tableNumber || resolvedTableId}" is currently seated with an active bill. The cashier must settle the bill to free the table before a new order can be placed.`,
          );
        }
      }

      // 3. Compute daily sequential order number inside the locked transaction
      const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
      const nowUtc = new Date();
      const eatNow = new Date(nowUtc.getTime() + EAT_OFFSET_MS);
      const startOfEatDay = new Date(
        Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate(), 0, 0, 0, 0) - EAT_OFFSET_MS,
      );
      const endOfEatDay = new Date(
        Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate(), 23, 59, 59, 999) - EAT_OFFSET_MS,
      );

      const todayOrders = await tx.order.findMany({
        where: {
          createdAt: {
            gte: startOfEatDay,
            lte: endOfEatDay,
          },
        },
        select: { orderNumber: true },
      });

      let maxDailySeq = 0;
      for (const o of todayOrders) {
        if (!o.orderNumber) continue;
        const cleaned = String(o.orderNumber).replace(/^[^\d]+/, '').trim();
        const parsed = parseInt(cleaned, 10);
        if (!isNaN(parsed) && parsed < 10000 && parsed > maxDailySeq) {
          maxDailySeq = parsed;
        }
      }

      const nextOrderSeq = maxDailySeq + 1;
      const orderNumber = `#${nextOrderSeq}`;

      // 4. Create the order and lock the dining table atomically
      const created = await tx.order.create({
        data: {
          orderNumber,
          orderType: resolvedOrderType,
          tableId: resolvedTableId || null,
          customerName: data.customerName || 'Guest',
          waiterId: resolvedWaiterId,
          cashierId: resolvedCashierId,
          status: OrderStatus.DRAFT_NOTE,
          subtotal,
          tip: totalTip,
          tax,
          discount: discountAmount,
          totalAmount,
          paymentStatus: PaymentStatus.UNPAID,
          notes: data.notes || null,
          items: {
            create: orderItemsCreate,
          },
        },
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
        },
      });

      if (resolvedTableId) {
        await tx.diningTable.update({
          where: { id: resolvedTableId },
          data: { status: TableStatus.OCCUPIED },
        });
      }

      return { order: created, isDuplicateHit: false };
    });

    if (isDuplicateHit) {
      return order;
    }

    // Broadcast updated tables & live slip only for newly created orders
    if (resolvedTableId) {
      try {
        const allTables = await this.prisma.diningTable.findMany({
          orderBy: { tableNumber: 'asc' },
          include: {
            orders: {
              where: {
                status: { in: ['DRAFT_NOTE', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
                paymentStatus: { not: PaymentStatus.PAID },
              },
              select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
            },
          },
        });
        this.eventsGateway.broadcastTablesUpdated(allTables);
      } catch (tableErr) {
        console.error('Failed to broadcast table status update:', tableErr);
      }
    }

    // Broadcast live event to Cashier screen!
    this.eventsGateway.broadcastWaiterNote(order);
    const { orderNum, tbl } = this.formatOrderRef(order);
    await this.notificationsService.notifyRoles({
      type: 'WAITER_NOTE',
      title: 'New Waiter Slip Submitted',
      message: `${orderNum} (${tbl}) received from Waiter. Ready for cashier review.`,
      url: '/pos',
      targetRoles: ['CASHIER', 'MANAGER'],
      orderNumber: orderNum,
      tableNumber: tbl,
      dedupKey: `WAITER_NOTE-${order.id}`,
    });
    return order;
  }

  // 1b. Waiter edits an existing draft note before it is fired to kitchen
  async updateWaiterDraftNote(
    orderId: string,
    data: {
      waiterId?: string;
      tableId?: string;
      customerName?: string;
      notes?: string;
      items: {
        menuItemId: string;
        quantity: number;
        specialInstructions?: string;
        selectedAddonIds?: string[];
        selectedAddons?: any[];
      }[];
    },
  ) {
    const existing = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, table: true },
    });

    if (!existing) {
      throw new NotFoundException(`Order with id ${orderId} not found`);
    }

    if (existing.status !== OrderStatus.DRAFT_NOTE) {
      throw new BadRequestException(
        'This order has already been fired to the kitchen. You can append new items, but cannot edit already-fired items.',
      );
    }

    // Resolve table
    let resolvedTableId = data.tableId !== undefined ? data.tableId : existing.tableId;
    if (resolvedTableId && !isUuid(resolvedTableId)) {
      try {
        const table = await this.prisma.diningTable.findFirst({
          where: {
            OR: [
              { tableNumber: resolvedTableId },
              { tableNumber: { startsWith: resolvedTableId } },
            ],
          },
        });
        resolvedTableId = table ? table.id : existing.tableId;
      } catch (_) {
        resolvedTableId = existing.tableId;
      }
    }

    // Fetch items with price and recipes to compute subtotal and portion cost snapshot
    const itemIds = data.items.map((i) => i.menuItemId);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: itemIds } },
      include: {
        recipe: {
          include: {
            ingredients: {
              include: { ingredient: true },
            },
          },
        },
        directIngredient: true,
      },
    });

    // Fetch any referenced addons
    const allAddonIds: string[] = [];
    for (const itm of data.items) {
      if (Array.isArray(itm.selectedAddonIds)) {
        allAddonIds.push(...itm.selectedAddonIds);
      }
      if (Array.isArray(itm.selectedAddons)) {
        for (const a of itm.selectedAddons) {
          if (a?.id) allAddonIds.push(a.id);
        }
      }
    }
    const dbAddons =
      allAddonIds.length > 0
        ? await this.prisma.menuItemAddon.findMany({
            where: { id: { in: Array.from(new Set(allAddonIds)) } },
            include: { ingredient: { include: { baseUnit: true } }, unit: true },
          })
        : [];

    let subtotal = 0;
    let totalTip = 0;
    const orderItemsCreate = data.items.map((cartItem) => {
      const mi = menuItems.find((m) => m.id === cartItem.menuItemId);
      if (!mi) throw new NotFoundException(`Item not found`);

      const selectedAddonsSnapshot: any[] = [];
      let addonsPriceTotal = 0;
      let addonsCostTotal = 0;

      const itemAddonIds = [
        ...(cartItem.selectedAddonIds || []),
        ...(cartItem.selectedAddons?.map((a: any) => a.id) || []),
      ];
      const uniqueAddonIds = Array.from(new Set(itemAddonIds.filter(Boolean)));

      for (const addonId of uniqueAddonIds) {
        const addon = dbAddons.find((a) => a.id === addonId);
        if (addon) {
          const aPrice = Number(addon.price);
          const aQty = Number(addon.quantity || 0);
          const aCost = addon.ingredient
            ? Number(addon.ingredient.currentCostPerBaseUnit) * aQty
            : 0;

          addonsPriceTotal += aPrice;
          addonsCostTotal += aCost;
          selectedAddonsSnapshot.push({
            id: addon.id,
            name: addon.name,
            price: aPrice,
            ingredientId: addon.ingredientId,
            ingredientName: addon.ingredient?.name,
            quantity: aQty,
            unitSymbol: addon.ingredient?.baseUnit?.symbol || addon.unit?.symbol || 'g',
            costAtSale: Number(aCost.toFixed(4)),
          });
        }
      }

      const unitPrice = Number(mi.price) + addonsPriceTotal;
      const tipPerItem = Number((cartItem as any).tip || 0);
      const lineSubtotal = unitPrice * cartItem.quantity;
      const lineTip = tipPerItem * cartItem.quantity;
      subtotal += lineSubtotal;
      totalTip += lineTip;

      let costPerPortion = 0;
      if (mi.isDirectSale && mi.directIngredient) {
        costPerPortion = Number(mi.directIngredient.currentCostPerBaseUnit);
      } else if (mi.recipe) {
        for (const ri of mi.recipe.ingredients) {
          costPerPortion += Number(ri.ingredient.currentCostPerBaseUnit) * Number(ri.quantity);
        }
      }
      costPerPortion += addonsCostTotal;

      return {
        menuItemId: mi.id,
        quantity: cartItem.quantity,
        unitPrice: unitPrice,
        tip: tipPerItem,
        subtotal: lineSubtotal,
        specialInstructions: cartItem.specialInstructions,
        status: ItemPrepStatus.PENDING,
        costAtSale: Number(costPerPortion.toFixed(4)),
        selectedAddons: selectedAddonsSnapshot.length > 0 ? selectedAddonsSnapshot : undefined,
      };
    });

    const discountAmount = Number(existing.discount || 0);
    const taxableAmount = Math.max(0, subtotal - discountAmount);
    const tax = taxableAmount > 0 ? Number(((taxableAmount * 0.15) / 1.15).toFixed(2)) : 0;
    const totalAmount = taxableAmount + totalTip;

    // Replace items transactionally
    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.deleteMany({ where: { orderId } });
      for (const item of orderItemsCreate) {
        await tx.orderItem.create({
          data: {
            orderId,
            ...item,
          },
        });
      }
    });

    const updatePayload: any = {
      subtotal,
      tip: totalTip,
      tax,
      totalAmount,
      customerName: data.customerName || existing.customerName,
      tableId: resolvedTableId,
    };
    if (data.notes !== undefined) {
      updatePayload.notes = data.notes || null;
    }

    let updated;
    try {
      updated = await this.prisma.order.update({
        where: { id: orderId },
        data: updatePayload,
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
        },
      });
    } catch (_) {
      delete updatePayload.notes;
      updated = await this.prisma.order.update({
        where: { id: orderId },
        data: updatePayload,
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
        },
      });
    }

    // Ensure table is occupied
    if (resolvedTableId) {
      try {
        await this.prisma.diningTable.update({
          where: { id: resolvedTableId },
          data: { status: TableStatus.OCCUPIED },
        });
        const allTables = await this.prisma.diningTable.findMany({
          orderBy: { tableNumber: 'asc' },
          include: {
            orders: {
              where: {
                status: { in: ['DRAFT_NOTE', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
                paymentStatus: { not: PaymentStatus.PAID },
              },
              select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
            },
          },
        });
        this.eventsGateway.broadcastTablesUpdated(allTables);
      } catch (tableErr) {
        console.error('Failed to update table status in updateWaiterDraftNote:', tableErr);
      }
    }

    this.eventsGateway.broadcastWaiterNote(updated);
    this.eventsGateway.broadcastOrderUpdated(updated);
    return updated;
  }

  // 2. Cashier Confirms & Fires Order to Kitchen (or direct POS entry)
  async confirmOrder(orderId: string, cashierId: string) {
    let validCashier = isUuid(cashierId)
      ? await this.prisma.user.findUnique({ where: { id: cashierId } })
      : null;
    if (!validCashier) {
      validCashier = await this.prisma.user.findFirst({ where: { role: 'CASHIER', isActive: true } });
    }
    if (!validCashier) {
      validCashier = await this.prisma.user.findFirst({ where: { isActive: true } });
    }
    const resolvedCashierId = validCashier ? validCashier.id : (await this.prisma.user.findFirst())?.id || '';

    const existing = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            menuItem: {
              include: { directIngredient: true },
            },
          },
        },
      },
    });

    if (!existing) throw new NotFoundException('Order not found');

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        cashierId: resolvedCashierId,
        status: OrderStatus.CONFIRMED,
      },
      include: {
        table: true,
        waiter: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });

    // Deduct direct retail items right away if any
    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });

    if (kitchenStore) {
      for (const itm of existing.items) {
        if (itm.menuItem.isDirectSale && itm.menuItem.directIngredientId) {
          const qty = itm.quantity;
          const ingId = itm.menuItem.directIngredientId;
          const unitCost = itm.menuItem.directIngredient?.currentCostPerBaseUnit || 0;

          await this.prisma.$transaction(async (tx) => {
            await tx.inventoryBalance.updateMany({
              where: { locationId: kitchenStore.id, ingredientId: ingId },
              data: { quantity: { decrement: qty } },
            });

            await tx.inventoryTransaction.create({
              data: {
                transactionType: InventoryTransactionType.DIRECT_SALE_DEDUCT,
                sourceLocationId: kitchenStore.id,
                ingredientId: ingId,
                quantity: qty,
                unitCost,
                totalCost: new Prisma.Decimal(qty).mul(unitCost),
                referenceId: updated.orderNumber,
                reason: `Direct sale: ${itm.menuItem.name} x${qty}`,
                userId: resolvedCashierId,
              },
            });
          });
        }
      }
    }

    // Broadcast to Kitchen Display System (KDS) & update table status if dine-in
    if (updated.tableId) {
      await this.prisma.diningTable.update({
        where: { id: updated.tableId },
        data: { status: TableStatus.OCCUPIED },
      });
      const allTables = await this.prisma.diningTable.findMany({
        orderBy: { tableNumber: 'asc' },
        include: {
          orders: {
            where: {
              status: { in: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
              paymentStatus: { not: PaymentStatus.PAID },
            },
            select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
          },
        },
      });
      this.eventsGateway.broadcastTablesUpdated(allTables);
    }

    const firedAtIso = new Date().toISOString();
    await this.prisma.auditLog.create({
      data: {
        userId: updated.cashierId || updated.waiterId,
        action: 'FIRED',
        entityName: 'ORDER_TIMING',
        entityId: updated.id,
        reason: 'Order fired to kitchen',
        newValue: { firedAt: firedAtIso },
      },
    }).catch(() => {});

    const updatedWithFired = { ...updated, firedAt: firedAtIso };
    this.eventsGateway.broadcastOrderConfirmed(updatedWithFired);
    this.eventsGateway.broadcastOrderUpdated(updatedWithFired);
    await this.notifyOrderConfirmedRoles(updatedWithFired, cashierId);
    return updatedWithFired;
  }

  // Update Draft Note items & details, and confirm/fire to kitchen (or save draft only if confirm === false)
  async updateAndConfirmDraftNote(
    orderId: string,
    data: {
      cashierId: string;
      confirm?: boolean;
      tableId?: string | null;
      customerName?: string;
      orderType?: OrderType;
      discount?: number;
      discountPercent?: number;
      items: {
        menuItemId: string;
        quantity: number;
        tip?: number;
        specialInstructions?: string;
        selectedAddonIds?: string[];
        selectedAddons?: any[];
      }[];
    },
  ) {
    const existing = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!existing) {
      throw new NotFoundException(`Order with id ${orderId} not found`);
    }

    const orderType = data.orderType || existing.orderType || OrderType.DINE_IN;
    const isTakeaway = orderType === OrderType.TAKEAWAY;
    const rawTableId = isTakeaway ? null : (data.tableId !== undefined ? data.tableId : existing.tableId);
    let resolvedTableId = isUuid(rawTableId) ? rawTableId : null;
    if (rawTableId && !resolvedTableId) {
      try {
        const t = await this.prisma.diningTable.findFirst({
          where: {
            OR: [
              { tableNumber: rawTableId },
              { tableNumber: { startsWith: rawTableId } },
            ],
          },
        });
        resolvedTableId = t ? t.id : existing.tableId;
      } catch (_) {
        resolvedTableId = existing.tableId;
      }
    }
    if (orderType === OrderType.DINE_IN && !resolvedTableId) {
      resolvedTableId = existing.tableId;
    }

    if (orderType === OrderType.DINE_IN && !resolvedTableId) {
      throw new BadRequestException('A dining table is required for Dine-In orders.');
    }

    // Resolve valid cashier safely
    let validCashier = isUuid(data.cashierId)
      ? await this.prisma.user.findUnique({ where: { id: data.cashierId } })
      : null;
    if (!validCashier) {
      validCashier = await this.prisma.user.findFirst({ where: { role: 'CASHIER', isActive: true } });
    }
    if (!validCashier) {
      validCashier = await this.prisma.user.findFirst({ where: { isActive: true } });
    }
    const resolvedCashierId = validCashier ? validCashier.id : (await this.prisma.user.findFirst())?.id || '';

    // Fetch items with price and recipes to compute subtotal and portion cost snapshot
    const itemIds = data.items.map((i) => i.menuItemId);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: itemIds } },
      include: {
        recipe: {
          include: {
            ingredients: {
              include: { ingredient: true },
            },
          },
        },
        directIngredient: true,
      },
    });

    // Fetch any referenced addons to ensure exact pricing & ingredient deduction
    const allAddonIds: string[] = [];
    for (const itm of data.items) {
      if (Array.isArray(itm.selectedAddonIds)) {
        allAddonIds.push(...itm.selectedAddonIds);
      }
      if (Array.isArray(itm.selectedAddons)) {
        for (const a of itm.selectedAddons) {
          if (a?.id) allAddonIds.push(a.id);
        }
      }
    }
    const dbAddons = allAddonIds.length > 0
      ? await this.prisma.menuItemAddon.findMany({
          where: { id: { in: Array.from(new Set(allAddonIds)) } },
          include: { ingredient: { include: { baseUnit: true } }, unit: true },
        })
      : [];

    let subtotal = 0;
    let totalTip = 0;
    const orderItemsCreate = data.items.map((cartItem) => {
      const mi = menuItems.find((m) => m.id === cartItem.menuItemId);
      if (!mi) throw new NotFoundException(`Item not found`);

      // Resolve selected addons
      const selectedAddonsSnapshot: any[] = [];
      let addonsPriceTotal = 0;
      let addonsCostTotal = 0;

      const itemAddonIds = [
        ...(cartItem.selectedAddonIds || []),
        ...(cartItem.selectedAddons?.map((a: any) => a.id) || []),
      ];
      const uniqueAddonIds = Array.from(new Set(itemAddonIds.filter(Boolean)));

      for (const addonId of uniqueAddonIds) {
        const addon = dbAddons.find((a) => a.id === addonId);
        if (addon) {
          const aPrice = Number(addon.price);
          const aQty = Number(addon.quantity || 0);
          const aCost = addon.ingredient
            ? Number(addon.ingredient.currentCostPerBaseUnit) * aQty
            : 0;

          addonsPriceTotal += aPrice;
          addonsCostTotal += aCost;
          selectedAddonsSnapshot.push({
            id: addon.id,
            name: addon.name,
            price: aPrice,
            ingredientId: addon.ingredientId,
            ingredientName: addon.ingredient?.name,
            quantity: aQty,
            unitSymbol: addon.ingredient?.baseUnit?.symbol || addon.unit?.symbol || 'g',
            costAtSale: Number(aCost.toFixed(4)),
          });
        }
      }

      const unitPrice = Number(mi.price) + addonsPriceTotal;
      const tipPerItem = Number((cartItem as any).tip || 0);
      const lineSubtotal = unitPrice * cartItem.quantity;
      const lineTip = tipPerItem * cartItem.quantity;
      subtotal += lineSubtotal;
      totalTip += lineTip;

      // Calculate cost at sale (base recipe + addon ingredients)
      let costPerPortion = 0;
      if (mi.isDirectSale && mi.directIngredient) {
        costPerPortion = Number(mi.directIngredient.currentCostPerBaseUnit);
      } else if (mi.recipe) {
        for (const ri of mi.recipe.ingredients) {
          costPerPortion += Number(ri.ingredient.currentCostPerBaseUnit) * Number(ri.quantity);
        }
      }
      costPerPortion += addonsCostTotal;

      return {
        menuItemId: mi.id,
        quantity: cartItem.quantity,
        unitPrice: unitPrice,
        tip: tipPerItem,
        subtotal: lineSubtotal,
        specialInstructions: cartItem.specialInstructions,
        status: ItemPrepStatus.PENDING,
        costAtSale: Number(costPerPortion.toFixed(4)),
        selectedAddons: selectedAddonsSnapshot.length > 0 ? selectedAddonsSnapshot : undefined,
      };
    });

    const discountAmount = data.discount != null && !isNaN(Number(data.discount))
      ? Number(data.discount)
      : (data.discountPercent ? (subtotal * Number(data.discountPercent)) / 100 : 0);
    const taxableAmount = Math.max(0, subtotal - discountAmount);
    // Menu prices already include tax (tax-inclusive): do not add extra tax on top
    const tax = taxableAmount > 0 ? Number(((taxableAmount * 0.15) / 1.15).toFixed(2)) : 0;
    const totalAmount = taxableAmount + totalTip;

    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.deleteMany({
        where: { orderId },
      });

      await tx.order.update({
        where: { id: orderId },
        data: {
          orderType,
          tableId: resolvedTableId || null,
          customerName: isTakeaway ? (data.customerName || 'Takeaway Customer') : (data.customerName || existing.customerName || 'Guest'),
          subtotal,
          tip: totalTip,
          tax,
          discount: discountAmount,
          totalAmount,
          items: {
            create: orderItemsCreate,
          },
        },
      });
    });

    if (data.confirm === false) {
      const updatedOrder = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            include: {
              menuItem: true,
            },
          },
          table: true,
          waiter: true,
          cashier: true,
        },
      });
      if (updatedOrder) {
        this.eventsGateway.broadcastWaiterNote(updatedOrder);
        this.eventsGateway.broadcastOrderUpdated(updatedOrder);
      }
      return updatedOrder;
    }

    return this.confirmOrder(orderId, resolvedCashierId);
  }

  // 3. Direct POS Order Entry by Cashier (Walk-in / Dine-in / Takeaway)
  async createPosOrder(data: {
    cashierId: string;
    confirm?: boolean;
    tableId?: string;
    customerName?: string;
    waiterId?: string;
    orderType: OrderType;
    discount?: number;
    discountPercent?: number;
    items: {
      menuItemId: string;
      quantity: number;
      specialInstructions?: string;
    }[];
  }) {
    // If dine-in on an occupied table with an active open bill, append to that single order!
    if (data.tableId && data.orderType === OrderType.DINE_IN) {
      const activeOrder = await this.prisma.order.findFirst({
        where: {
          tableId: data.tableId,
          paymentStatus: { not: PaymentStatus.PAID },
          status: {
            in: [
              OrderStatus.DRAFT_NOTE,
              OrderStatus.CONFIRMED,
              OrderStatus.IN_PREPARATION,
              OrderStatus.READY,
              OrderStatus.SERVED,
            ],
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (activeOrder) {
        return this.appendItemsToOrder(activeOrder.id, {
          cashierId: data.cashierId,
          items: data.items,
        });
      }
    }

    const draft = await this.createWaiterDraftNote({
      tableId: data.tableId,
      customerName: data.customerName,
      waiterId: data.waiterId || data.cashierId,
      orderType: data.orderType,
      discount: data.discount,
      discountPercent: data.discountPercent,
      items: data.items,
    });

    if (data.confirm === false) {
      return draft;
    }

    return this.confirmOrder(draft.id, data.cashierId);
  }

  /** Deducts exact recipe / direct / fallback ingredient quantities from Kitchen Store once per item. */
  private async deductKitchenInventoryForOrder(
    order: any,
    status: OrderStatus,
    resolvedUserId: string,
    onlyItemIds?: string[],
  ) {
    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });
    if (!kitchenStore || !order?.items?.length) return;

    const alreadyDeductedLogs = await this.prisma.auditLog.findMany({
      where: {
        entityName: 'ORDER_ITEM_DEDUCTED',
        entityId: { in: order.items.map((i: any) => i.id) },
      },
      select: { entityId: true },
    }).catch(() => []);
    const deductedItemIds = new Set(alreadyDeductedLogs.map((l) => l.entityId));

    const allIngredients = await this.prisma.ingredient.findMany({
      where: { isActive: true },
      include: { baseUnit: true },
    });

    const ingByName = (matchStr: string) =>
      allIngredients.find(
        (i) =>
          i.name.toLowerCase().includes(matchStr.toLowerCase()) ||
          (i.sku && i.sku.toLowerCase().includes(matchStr.toLowerCase())),
      );

    const metaLogs = await this.prisma.auditLog.findMany({
      where: { entityName: 'INGREDIENT_META' },
      orderBy: { createdAt: 'asc' },
    });
    const nonCountableIds = new Set<string>();
    for (const m of metaLogs) {
      const val = (m.newValue as Record<string, any>) || {};
      if (val.isCountable === false) nonCountableIds.add(m.entityId);
      else nonCountableIds.delete(m.entityId);
    }

    let deductedAny = false;
    const touchedIngredientIds = new Set<string>();

    await this.prisma.$transaction(async (tx) => {
      for (const itm of order.items) {
        if (onlyItemIds && !onlyItemIds.includes(itm.id)) {
          continue;
        }
        // Guard against double deduction per OrderItem (tracked via ORDER_ITEM_DEDUCTED audit log)
        if (itm.status === ItemPrepStatus.CANCELLED || deductedItemIds.has(itm.id)) {
          continue;
        }

        const portionQty = Number(itm.quantity || 1);
        const itemDeductions: { ingredientId: string; quantity: number; unitCost: Prisma.Decimal; name: string }[] = [];

        // 1. Explicit recipe-based deduction (normalized by yieldPortions & unit conversion factor)
        if (itm.menuItem?.recipe && itm.menuItem.recipe.ingredients?.length > 0) {
          const yieldPortions = Math.max(1, Number(itm.menuItem.recipe.yieldPortions || 1));
          for (const ri of itm.menuItem.recipe.ingredients) {
            const recipeUnitMult = Number(ri.unit?.baseMultiplier || 1);
            const ingBaseMult = Math.max(0.000001, Number(ri.ingredient?.baseUnit?.baseMultiplier || 1));
            const baseQtyPerYield = Number(ri.quantity || 0) * (recipeUnitMult / ingBaseMult);
            const qtyToDeduct = Number(((baseQtyPerYield / yieldPortions) * portionQty).toFixed(4));
            if (qtyToDeduct > 0) {
              itemDeductions.push({
                ingredientId: ri.ingredientId,
                quantity: qtyToDeduct,
                unitCost: ri.ingredient.currentCostPerBaseUnit,
                name: ri.ingredient.name,
              });
            }
          }
        } else if (itm.menuItem?.isDirectSale && itm.menuItem?.directIngredientId) {
          // 2. Direct retail item deduction (skip if already deducted on confirm/append)
          const alreadyDeductedDirect = await tx.inventoryTransaction.findFirst({
            where: {
              referenceId: order.orderNumber,
              ingredientId: itm.menuItem.directIngredientId,
              transactionType: InventoryTransactionType.DIRECT_SALE_DEDUCT,
            },
            select: { id: true },
          });
          if (!alreadyDeductedDirect) {
            const directIng = allIngredients.find((i) => i.id === itm.menuItem.directIngredientId);
            if (directIng) {
              itemDeductions.push({
                ingredientId: directIng.id,
                quantity: portionQty,
                unitCost: directIng.currentCostPerBaseUnit,
                name: directIng.name,
              });
            }
          }
        } else if (itm.menuItem) {
          // 3. Category & dish fallback matching
          const nameLower = (itm.menuItem.name || '').toLowerCase();
          const catLower = (itm.menuItem.category?.name || '').toLowerCase();

          if (nameLower.includes('burger') || catLower.includes('burger')) {
            const bun = ingByName('bun') || ingByName('brioche');
            if (bun) itemDeductions.push({ ingredientId: bun.id, quantity: 1 * portionQty, unitCost: bun.currentCostPerBaseUnit, name: bun.name });
            if (nameLower.includes('chicken')) {
              const chicken = ingByName('chicken');
              if (chicken) itemDeductions.push({ ingredientId: chicken.id, quantity: 150 * portionQty, unitCost: chicken.currentCostPerBaseUnit, name: chicken.name });
            } else if (!nameLower.includes('fasting') && !nameLower.includes('vegi')) {
              const beef = ingByName('ground beef') || ingByName('beef');
              if (beef) itemDeductions.push({ ingredientId: beef.id, quantity: 150 * portionQty, unitCost: beef.currentCostPerBaseUnit, name: beef.name });
            }
            if (nameLower.includes('cheese')) {
              const cheese = ingByName('mozzarella') || ingByName('cheese');
              if (cheese) itemDeductions.push({ ingredientId: cheese.id, quantity: 30 * portionQty, unitCost: cheese.currentCostPerBaseUnit, name: cheese.name });
            }
          } else if (nameLower.includes('pizza') || catLower.includes('pizza')) {
            const flour = ingByName('flour');
            if (flour) itemDeductions.push({ ingredientId: flour.id, quantity: 200 * portionQty, unitCost: flour.currentCostPerBaseUnit, name: flour.name });
            const cheese = ingByName('mozzarella') || ingByName('cheese');
            if (cheese) itemDeductions.push({ ingredientId: cheese.id, quantity: 100 * portionQty, unitCost: cheese.currentCostPerBaseUnit, name: cheese.name });
            const tomato = ingByName('tomato');
            if (tomato) itemDeductions.push({ ingredientId: tomato.id, quantity: 60 * portionQty, unitCost: tomato.currentCostPerBaseUnit, name: tomato.name });
            if (nameLower.includes('chicken')) {
              const chicken = ingByName('chicken');
              if (chicken) itemDeductions.push({ ingredientId: chicken.id, quantity: 100 * portionQty, unitCost: chicken.currentCostPerBaseUnit, name: chicken.name });
            } else if (nameLower.includes('meet') || nameLower.includes('beef') || nameLower.includes('meat')) {
              const beef = ingByName('ground beef') || ingByName('beef');
              if (beef) itemDeductions.push({ ingredientId: beef.id, quantity: 100 * portionQty, unitCost: beef.currentCostPerBaseUnit, name: beef.name });
            }
          } else if (nameLower.includes('pasta') || catLower.includes('pasta')) {
            const pasta = ingByName('pasta');
            if (pasta) itemDeductions.push({ ingredientId: pasta.id, quantity: 120 * portionQty, unitCost: pasta.currentCostPerBaseUnit, name: pasta.name });
            const tomato = ingByName('tomato');
            if (tomato) itemDeductions.push({ ingredientId: tomato.id, quantity: 50 * portionQty, unitCost: tomato.currentCostPerBaseUnit, name: tomato.name });
            if (nameLower.includes('chicken')) {
              const chicken = ingByName('chicken');
              if (chicken) itemDeductions.push({ ingredientId: chicken.id, quantity: 100 * portionQty, unitCost: chicken.currentCostPerBaseUnit, name: chicken.name });
            } else if (nameLower.includes('meat') || nameLower.includes('bolognese')) {
              const beef = ingByName('ground beef') || ingByName('beef');
              if (beef) itemDeductions.push({ ingredientId: beef.id, quantity: 80 * portionQty, unitCost: beef.currentCostPerBaseUnit, name: beef.name });
            }
          } else if (nameLower.includes('chicken') || catLower.includes('chicken')) {
            const chicken = ingByName('chicken');
            if (chicken) itemDeductions.push({ ingredientId: chicken.id, quantity: 180 * portionQty, unitCost: chicken.currentCostPerBaseUnit, name: chicken.name });
            const oil = ingByName('oil');
            if (oil) itemDeductions.push({ ingredientId: oil.id, quantity: 25 * portionQty, unitCost: oil.currentCostPerBaseUnit, name: oil.name });
          } else if (
            nameLower.includes('coffee') ||
            nameLower.includes('americano') ||
            nameLower.includes('espresso') ||
            nameLower.includes('latte') ||
            nameLower.includes('cappuccino') ||
            nameLower.includes('macchiato') ||
            catLower.includes('coffee') ||
            catLower.includes('hot drink')
          ) {
            const coffee = ingByName('coffee') || ingByName('arabica');
            if (coffee) itemDeductions.push({ ingredientId: coffee.id, quantity: 18 * portionQty, unitCost: coffee.currentCostPerBaseUnit, name: coffee.name });
            if (nameLower.includes('latte') || nameLower.includes('cappuccino') || nameLower.includes('macchiato')) {
              const milk = ingByName('milk');
              if (milk) itemDeductions.push({ ingredientId: milk.id, quantity: 180 * portionQty, unitCost: milk.currentCostPerBaseUnit, name: milk.name });
            }
          } else if (nameLower.includes('tea') || catLower.includes('tea')) {
            const tea = ingByName('tea');
            if (tea) itemDeductions.push({ ingredientId: tea.id, quantity: 5 * portionQty, unitCost: tea.currentCostPerBaseUnit, name: tea.name });
          } else if (nameLower.includes('coke') || nameLower.includes('coca') || nameLower.includes('soft drink')) {
            const coke = ingByName('coca') || ingByName('coke');
            if (coke) itemDeductions.push({ ingredientId: coke.id, quantity: 1 * portionQty, unitCost: coke.currentCostPerBaseUnit, name: coke.name });
          } else if (nameLower.includes('water') || nameLower.includes('ውሃ')) {
            const water = ingByName('water') || ingByName('yes');
            if (water) itemDeductions.push({ ingredientId: water.id, quantity: 1 * portionQty, unitCost: water.currentCostPerBaseUnit, name: water.name });
          }
        }

        const decrementKitchenBalance = async (ingredientId: string, qty: number) => {
          touchedIngredientIds.add(ingredientId);
          const existingBal = await tx.inventoryBalance.findUnique({
            where: {
              locationId_ingredientId: {
                locationId: kitchenStore.id,
                ingredientId,
              },
            },
          });
          if (existingBal) {
            await tx.inventoryBalance.update({
              where: { id: existingBal.id },
              data: { quantity: { decrement: qty } },
            });
          } else {
            await tx.inventoryBalance.create({
              data: {
                locationId: kitchenStore.id,
                ingredientId,
                quantity: -qty,
              },
            });
          }
        };

        for (const d of itemDeductions) {
          if (nonCountableIds.has(d.ingredientId)) continue;
          await decrementKitchenBalance(d.ingredientId, d.quantity);
          await tx.inventoryTransaction.create({
            data: {
              transactionType: InventoryTransactionType.PRODUCTION_CONSUMPTION,
              sourceLocationId: kitchenStore.id,
              ingredientId: d.ingredientId,
              quantity: d.quantity,
              unitCost: d.unitCost,
              totalCost: new Prisma.Decimal(d.quantity).mul(d.unitCost),
              referenceId: order.orderNumber,
              reason: `Plate Served for Order ${order.orderNumber}: ${itm.menuItem.name} x${portionQty}`,
              userId: resolvedUserId,
            },
          });
          deductedAny = true;
        }

        const itmAddons = (itm.selectedAddons as any[]) || [];
        if (Array.isArray(itmAddons) && itmAddons.length > 0) {
          for (const addon of itmAddons) {
            if (addon.ingredientId && Number(addon.quantity) > 0) {
              const totalAddonGrams = Number(addon.quantity) * portionQty;
              const addonIng = allIngredients.find((i) => i.id === addon.ingredientId);
              const unitCost = addonIng ? addonIng.currentCostPerBaseUnit : new Prisma.Decimal(0);

              await decrementKitchenBalance(addon.ingredientId, totalAddonGrams);
              await tx.inventoryTransaction.create({
                data: {
                  transactionType: InventoryTransactionType.PRODUCTION_CONSUMPTION,
                  sourceLocationId: kitchenStore.id,
                  ingredientId: addon.ingredientId,
                  quantity: totalAddonGrams,
                  unitCost,
                  totalCost: new Prisma.Decimal(totalAddonGrams).mul(unitCost),
                  referenceId: order.orderNumber,
                  reason: `Add-on Plate Served for Order ${order.orderNumber}: ${addon.name} for ${itm.menuItem.name} x${portionQty}`,
                  userId: resolvedUserId,
                },
              });
              deductedAny = true;
            }
          }
        }

        const targetItemStatus = status === OrderStatus.SERVED || status === OrderStatus.COMPLETED
          ? ItemPrepStatus.SERVED
          : ItemPrepStatus.READY;
        await tx.orderItem.update({
          where: { id: itm.id },
          data: { status: targetItemStatus },
        });
        await tx.auditLog.create({
          data: {
            userId: resolvedUserId,
            action: 'DEDUCTED',
            entityName: 'ORDER_ITEM_DEDUCTED',
            entityId: itm.id,
            reason: `Stock deducted for order ${order.orderNumber}`,
            newValue: { orderId: order.id, orderNumber: order.orderNumber },
          },
        });
      }
    });

    if (deductedAny) {
      this.eventsGateway.broadcastInventoryUpdated();

      if (touchedIngredientIds.size > 0) {
        const updatedBalances = await this.prisma.inventoryBalance.findMany({
          where: {
            locationId: kitchenStore.id,
            ingredientId: { in: Array.from(touchedIngredientIds) },
          },
          include: {
            ingredient: { include: { baseUnit: true } },
            location: true,
          },
        });
        for (const bal of updatedBalances) {
          const threshold = Number(bal.ingredient.reorderThresholdKitchen);
          const currentQty = Number(bal.quantity);
          if (threshold > 0 && currentQty <= threshold) {
            this.eventsGateway.broadcastStockAlert({
              ingredientId: bal.ingredientId,
              itemName: bal.ingredient.name,
              currentStock: currentQty,
              minThreshold: threshold,
              unit: bal.ingredient.baseUnit?.symbol || '',
              locationName: bal.location.name,
            });
          }
        }
      }
    }
  }

  // 4. Update Kitchen Preparation Status (KDS)
  async updateOrderStatus(orderId: string, status: OrderStatus, actorUserId?: string) {
    let validUser = null;
    if (actorUserId) {
      validUser = await this.prisma.user.findUnique({ where: { id: actorUserId } });
    }
    if (!validUser) {
      validUser = await this.prisma.user.findFirst({
        where: {
          role: { in: ['HEAD_CHEF', 'KITCHEN_STAFF', 'MANAGER', 'OWNER'] },
          isActive: true,
        },
      });
    }
    const resolvedUserId = validUser ? validUser.id : (actorUserId || '');
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                recipe: {
                  include: {
                    ingredients: {
                      include: {
                        ingredient: { include: { baseUnit: true } },
                        unit: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Order not found');

    // If order reaches READY, SERVED, or COMPLETED, ensure undeducted plates/items
    // have their exact ingredients reduced from the Kitchen Store inventory!
    if (
      status === OrderStatus.READY ||
      status === OrderStatus.SERVED ||
      status === OrderStatus.COMPLETED
    ) {
      await this.deductKitchenInventoryForOrder(order, status, resolvedUserId);
    }

    if (status === OrderStatus.SERVED) {
      await this.prisma.orderItem.updateMany({
        where: { orderId: order.id, status: { not: ItemPrepStatus.CANCELLED } },
        data: { status: ItemPrepStatus.SERVED },
      });
    }

    // Automatic Wastage Logging when cancelling an in-prep or ready order (BUG-038)
    if (status === OrderStatus.CANCELLED && (order.status === OrderStatus.IN_PREPARATION || order.status === OrderStatus.READY)) {
      const kitchenStore = await this.prisma.inventoryLocation.findUnique({
        where: { type: LocationType.KITCHEN_STORE },
      });
      if (kitchenStore) {
        const [deductedLogs, metaLogs] = await Promise.all([
          this.prisma.auditLog.findMany({
            where: { entityName: 'ORDER_ITEM_DEDUCTED', entityId: { in: order.items.map((i) => i.id) } },
            select: { entityId: true },
          }),
          this.prisma.auditLog.findMany({ where: { entityName: 'INGREDIENT_META' }, orderBy: { createdAt: 'asc' } }),
        ]);
        const deducted = new Set(deductedLogs.map((l) => l.entityId));
        const isCountable = new Map(metaLogs.map((m) => [m.entityId, (m.newValue as Record<string, any>)?.isCountable !== false]));
        await this.prisma.$transaction(async (tx) => {
          for (const itm of order.items) {
            // A dish removed from cooking earlier was already recorded as waste
            if (itm.status === ItemPrepStatus.CANCELLED || !itm.menuItem.recipe) continue;
            const yieldPortions = Math.max(1, Number(itm.menuItem.recipe.yieldPortions || 1));
            for (const ri of itm.menuItem.recipe.ingredients) {
              if (isCountable.get(ri.ingredientId) === false) continue;
              const unitFactor = Number(ri.unit?.baseMultiplier || 1) / Math.max(0.000001, Number(ri.ingredient.baseUnit?.baseMultiplier || 1));
              const quantity = Number((((Number(ri.quantity) * unitFactor) / yieldPortions) * itm.quantity).toFixed(4));
              if (quantity <= 0) continue;
              // The food is gone, so it leaves the stock too, unless that happened when the dish was ready
              if (!deducted.has(itm.id)) {
                const key = { locationId: kitchenStore.id, ingredientId: ri.ingredientId };
                await tx.inventoryBalance.upsert({
                  where: { locationId_ingredientId: key },
                  create: { ...key, quantity: -quantity },
                  update: { quantity: { decrement: quantity } },
                });
              }
              const unitCost = ri.ingredient.currentCostPerBaseUnit;
              await tx.inventoryTransaction.create({
                data: {
                  transactionType: InventoryTransactionType.WASTAGE,
                  isDish: true,
                  sourceLocationId: kitchenStore.id,
                  ingredientId: ri.ingredientId,
                  quantity,
                  unitCost,
                  totalCost: new Prisma.Decimal(quantity).mul(unitCost),
                  referenceId: order.orderNumber,
                  reason: `Cancelled In-Prep Order Wastage: ${order.orderNumber} - ${itm.menuItem.name} x${itm.quantity}`,
                  userId: resolvedUserId,
                },
              });
            }
          }
        }, { timeout: 30000, maxWait: 10000 });
        this.eventsGateway.broadcastInventoryUpdated();
      }
    }

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { status },
      include: {
        table: true,
        waiter: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });

    if (status === OrderStatus.READY) {
      await this.prisma.auditLog.create({
        data: {
          userId: validUser?.id || updated.waiterId,
          action: 'READY',
          entityName: 'ORDER_TIMING',
          entityId: updated.id,
          reason: 'Order marked ready',
          newValue: { readyAt: new Date().toISOString() },
        },
      }).catch(() => {});
    }

    // Auto-release dining table when order is cancelled or completed (BUG-011)
    if (order.tableId && (status === OrderStatus.CANCELLED || status === OrderStatus.COMPLETED)) {
      const otherActiveOrders = await this.prisma.order.findFirst({
        where: {
          tableId: order.tableId,
          id: { not: orderId },
          status: { in: [OrderStatus.CONFIRMED, OrderStatus.IN_PREPARATION, OrderStatus.READY, OrderStatus.SERVED] },
        },
      });

      if (!otherActiveOrders) {
        await this.prisma.diningTable.update({
          where: { id: order.tableId },
          data: { status: TableStatus.AVAILABLE },
        });

        const allTables = await this.prisma.diningTable.findMany({
          orderBy: { tableNumber: 'asc' },
          include: {
            orders: {
              where: {
                status: { in: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
                paymentStatus: { not: PaymentStatus.PAID },
              },
              select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
            },
          },
        });
        this.eventsGateway.broadcastTablesUpdated(allTables);
      }
    }

    this.eventsGateway.broadcastOrderStatus(updated);
    const { orderNum, tbl } = this.formatOrderRef(updated);
    if (status === OrderStatus.IN_PREPARATION) {
      await this.notificationsService.notifyRoles({
        type: 'STATUS_UPDATE',
        title: 'Order Now Preparing',
        message: `${orderNum} (${tbl}) is now being prepared.`,
        url: '/waiter#tracker',
        targetRoles: ['WAITER'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId: resolvedUserId,
        dedupKey: `PREP-${updated.id}`,
      });
    } else if (status === OrderStatus.READY) {
      await this.notificationsService.notifyRoles({
        type: 'ORDER_READY',
        title: 'Order Ready for Pickup!',
        message: `${orderNum} (${tbl}) is marked READY.`,
        url: '/waiter#tracker',
        targetRoles: ['WAITER', 'CASHIER', 'MANAGER', 'OWNER'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId: resolvedUserId,
        dedupKey: `READY-${updated.id}`,
      });
    } else if (status === OrderStatus.SERVED) {
      await this.notificationsService.notifyRoles({
        type: 'STATUS_UPDATE',
        title: 'Order Served',
        message: `${orderNum} (${tbl}) has been served to the customer.`,
        url: '/pos',
        targetRoles: ['CASHIER', 'MANAGER'],
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId: resolvedUserId,
        dedupKey: `SERVED-${updated.id}`,
      });
    } else if (status === OrderStatus.CANCELLED) {
      const items = Array.isArray(updated.items) ? updated.items : [];
      const hasKitchen = items.length === 0 || items.some((i: any) => i.menuItem?.prepSection !== 'BAR_COFFEE');
      const hasBarista = items.some((i: any) => i.menuItem?.prepSection === 'BAR_COFFEE');
      const targetRoles = [
        'WAITER',
        'CASHIER',
        'MANAGER',
        'OWNER',
        ...(hasKitchen ? ['HEAD_CHEF', 'KITCHEN_STAFF'] : []),
        ...(hasBarista ? ['BARISTA'] : []),
      ];
      await this.notificationsService.notifyRoles({
        type: 'STATUS_UPDATE',
        title: 'Order Cancelled',
        message: `${orderNum} (${tbl}) was cancelled.`,
        url: '/pos',
        targetRoles,
        orderNumber: orderNum,
        tableNumber: tbl,
        excludeUserId: resolvedUserId,
        dedupKey: `CANCELLED-${updated.id}`,
      });
    }
    return updated;
  }

  // Station-scoped status update (KITCHEN vs BARISTA) so mixed food + coffee orders stay ONE order
  async updateStationOrderStatus(
    orderId: string,
    station: 'KITCHEN' | 'BARISTA',
    itemStatus: ItemPrepStatus | 'PENDING' | 'PREPARING' | 'READY' | 'SERVED',
    actorUserId?: string,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                recipe: {
                  include: {
                    ingredients: {
                      include: {
                        ingredient: { include: { baseUnit: true } },
                        unit: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!order) throw new NotFoundException('Order not found');

    const isBaristaItem = (prepSection?: string | null) => prepSection === 'BAR_COFFEE';
    const targetItemIds = order.items
      .filter((itm) =>
        itm.status !== ItemPrepStatus.CANCELLED &&
        (station === 'BARISTA' ? isBaristaItem(itm.menuItem?.prepSection) : !isBaristaItem(itm.menuItem?.prepSection)),
      )
      .map((itm) => itm.id);

    if (
      targetItemIds.length > 0 &&
      (itemStatus === ItemPrepStatus.READY || itemStatus === ItemPrepStatus.SERVED)
    ) {
      let resolvedUserId = actorUserId;
      if (resolvedUserId) {
        const validUser = await this.prisma.user.findUnique({
          where: { id: resolvedUserId },
          select: { id: true },
        });
        if (!validUser) resolvedUserId = undefined;
      }
      if (!resolvedUserId) {
        resolvedUserId = order.cashierId || order.waiterId || undefined;
      }
      if (resolvedUserId) {
        await this.deductKitchenInventoryForOrder(
          order,
          itemStatus === ItemPrepStatus.SERVED ? OrderStatus.SERVED : OrderStatus.READY,
          resolvedUserId,
          targetItemIds,
        );
      }
    }

    if (targetItemIds.length > 0) {
      await this.prisma.orderItem.updateMany({
        where: { id: { in: targetItemIds } },
        data: { status: itemStatus as ItemPrepStatus },
      });
    }

    const refreshedItems = await this.prisma.orderItem.findMany({
      where: { orderId, status: { not: ItemPrepStatus.CANCELLED } },
    });

    let nextOrderStatus: OrderStatus = order.status;
    if (refreshedItems.length > 0) {
      const allServed = refreshedItems.every((i) => i.status === ItemPrepStatus.SERVED);
      const allReadyOrServed = refreshedItems.every(
        (i) => i.status === ItemPrepStatus.READY || i.status === ItemPrepStatus.SERVED,
      );
      const anyPreparingOrReady = refreshedItems.some(
        (i) => i.status === ItemPrepStatus.PREPARING || i.status === ItemPrepStatus.READY,
      );

      if (allServed) {
        nextOrderStatus = OrderStatus.SERVED;
      } else if (allReadyOrServed) {
        nextOrderStatus = OrderStatus.READY;
      } else if (anyPreparingOrReady && order.status === OrderStatus.CONFIRMED) {
        nextOrderStatus = OrderStatus.IN_PREPARATION;
      } else if (
        itemStatus === ItemPrepStatus.PENDING &&
        !anyPreparingOrReady &&
        order.status === OrderStatus.IN_PREPARATION
      ) {
        nextOrderStatus = OrderStatus.CONFIRMED;
      }
    }

    if (nextOrderStatus !== order.status) {
      return this.updateOrderStatus(orderId, nextOrderStatus, actorUserId);
    }

    const updated = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        table: true,
        waiter: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });
    if (updated) {
      this.eventsGateway.broadcastOrderUpdated(updated);
      if (itemStatus === ItemPrepStatus.READY) {
        const { orderNum, tbl } = this.formatOrderRef(updated);
        const isBar = station === 'BARISTA';
        await this.notificationsService.notifyRoles({
          type: 'ORDER_READY',
          title: isBar ? 'Barista Ready for Pickup!' : 'Kitchen Ready for Pickup!',
          message: isBar
            ? `Drink items on ${orderNum} (${tbl}) are READY.`
            : `Food items on ${orderNum} (${tbl}) are READY.`,
          url: '/waiter#tracker',
          targetRoles: ['WAITER'],
          orderNumber: orderNum,
          tableNumber: tbl,
          excludeUserId: actorUserId,
          dedupKey: `STATION-READY-${station}-${updated.id}`,
        });
      }
    }
    return updated;
  }

  // 5. Process Payment (Split payment, Cash, Card, Mobile Pay)
  async recordPayment(orderId: string, data: {
    amount: number; // Includes tipAmount
    tipAmount?: number;
    paymentMethod: PaymentMethod;
    transactionRef?: string;
  }) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        payments: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                recipe: {
                  include: {
                    ingredients: {
                      include: {
                        ingredient: { include: { baseUnit: true } },
                        unit: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    // A tip added on the payment screen belongs to the staff and does not pay the bill
    const tipAmount = Math.min(Math.max(0, Number(data.tipAmount) || 0), data.amount);

    const payment = await this.prisma.payment.create({
      data: {
        orderId,
        amount: data.amount,
        tipAmount,
        paymentMethod: data.paymentMethod,
        transactionRef: data.transactionRef,
      },
    });

    const totalPaid = order.payments.reduce((sum, p) => sum + Number(p.amount) - Number(p.tipAmount), 0) + data.amount - tipAmount;
    const isFullyPaid = totalPaid >= Number(order.totalAmount);

    if (isFullyPaid) {
      const actorId = order.cashierId || order.waiterId || '';
      await this.deductKitchenInventoryForOrder(order, OrderStatus.COMPLETED, actorId);
    }

    const updatedOrder = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: isFullyPaid ? PaymentStatus.PAID : PaymentStatus.PARTIALLY_PAID,
        status: isFullyPaid ? OrderStatus.COMPLETED : order.status,
      },
      include: {
        payments: true,
        table: true,
        cashier: { select: { id: true, name: true } },
        waiter: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });

    if (isFullyPaid && updatedOrder.tableId) {
      // Clear the table seat immediately upon bill settlement
      await this.prisma.diningTable.update({
        where: { id: updatedOrder.tableId },
        data: { status: TableStatus.AVAILABLE },
      });

      const allTables = await this.prisma.diningTable.findMany({
        orderBy: { tableNumber: 'asc' },
        include: {
          orders: {
            where: {
              status: { in: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
              paymentStatus: { not: PaymentStatus.PAID },
            },
            select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
          },
        },
      });
      this.eventsGateway.broadcastTablesUpdated(allTables);
    }

    this.eventsGateway.broadcastOrderUpdated(updatedOrder);
    return { payment, order: updatedOrder };
  }

  // 5b. Append additional items to an existing open order (e.g. extra drinks/food rounds)
  async appendItemsToOrder(
    orderId: string,
    data: {
      cashierId?: string;
      notes?: string;
      items: {
        menuItemId: string;
        quantity: number;
        specialInstructions?: string;
        selectedAddonIds?: string[];
        selectedAddons?: any[];
      }[];
    },
  ) {
    // Deduplication check for append-items (4-second window)
    const itemsKey = (data.items || [])
      .map((i) => `${i.menuItemId}:${i.quantity}:${i.specialInstructions || ''}:${(i.selectedAddonIds || []).sort().join(',')}`)
      .sort()
      .join('|');
    const idempotencyKey = `append_${orderId}_${itemsKey}`;

    this.cleanOldSubmissions();
    const existingSubmission = this.recentOrderSubmissions.get(idempotencyKey);
    if (existingSubmission && (Date.now() - existingSubmission.timestamp < 4000)) {
      return existingSubmission.promise;
    }

    const task = this.executeAppendItemsToOrder(orderId, data);
    this.recentOrderSubmissions.set(idempotencyKey, { timestamp: Date.now(), promise: task });
    return task;
  }

  private async executeAppendItemsToOrder(
    orderId: string,
    data: {
      cashierId?: string;
      notes?: string;
      items: {
        menuItemId: string;
        quantity: number;
        specialInstructions?: string;
        selectedAddonIds?: string[];
        selectedAddons?: any[];
      }[];
    },
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === PaymentStatus.PAID) {
      throw new BadRequestException('Cannot append items to an already settled order.');
    }

    const itemIds = data.items.map((i) => i.menuItemId);
    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: itemIds } },
      include: {
        recipe: { include: { ingredients: { include: { ingredient: true } } } },
        directIngredient: true,
      },
    });

    // Fetch referenced addons
    const allAddonIds: string[] = [];
    for (const itm of data.items) {
      if (Array.isArray(itm.selectedAddonIds)) {
        allAddonIds.push(...itm.selectedAddonIds);
      }
      if (Array.isArray(itm.selectedAddons)) {
        for (const a of itm.selectedAddons) {
          if (a?.id) allAddonIds.push(a.id);
        }
      }
    }
    const dbAddons = allAddonIds.length > 0
      ? await this.prisma.menuItemAddon.findMany({
          where: { id: { in: Array.from(new Set(allAddonIds)) } },
          include: { ingredient: { include: { baseUnit: true } }, unit: true },
        })
      : [];

    let addedSubtotal = 0;
    let addedTip = 0;
    for (const cartItem of data.items) {
      const mi = menuItems.find((m) => m.id === cartItem.menuItemId);
      if (!mi) continue;

      // Resolve selected addons
      const selectedAddonsSnapshot: any[] = [];
      let addonsPriceTotal = 0;
      let addonsCostTotal = 0;

      const itemAddonIds = [
        ...(cartItem.selectedAddonIds || []),
        ...(cartItem.selectedAddons?.map((a: any) => a.id) || []),
      ];
      const uniqueAddonIds = Array.from(new Set(itemAddonIds.filter(Boolean)));

      for (const addonId of uniqueAddonIds) {
        const addon = dbAddons.find((a) => a.id === addonId);
        if (addon) {
          const aPrice = Number(addon.price);
          const aQty = Number(addon.quantity || 0);
          const aCost = addon.ingredient
            ? Number(addon.ingredient.currentCostPerBaseUnit) * aQty
            : 0;

          addonsPriceTotal += aPrice;
          addonsCostTotal += aCost;
          selectedAddonsSnapshot.push({
            id: addon.id,
            name: addon.name,
            price: aPrice,
            ingredientId: addon.ingredientId,
            ingredientName: addon.ingredient?.name,
            quantity: aQty,
            unitSymbol: addon.ingredient?.baseUnit?.symbol || addon.unit?.symbol || 'g',
            costAtSale: Number(aCost.toFixed(4)),
          });
        }
      }

      const unitPrice = Number(mi.price) + addonsPriceTotal;
      const tipPerItem = Number((cartItem as any).tip || 0);
      const lineSubtotal = unitPrice * cartItem.quantity;
      const lineTip = tipPerItem * cartItem.quantity;
      addedSubtotal += lineSubtotal;
      addedTip += lineTip;

      let costPerPortion = 0;
      if (mi.isDirectSale && mi.directIngredient) {
        costPerPortion = Number(mi.directIngredient.currentCostPerBaseUnit);
      } else if (mi.recipe) {
        for (const ri of mi.recipe.ingredients) {
          costPerPortion += Number(ri.ingredient.currentCostPerBaseUnit) * Number(ri.quantity);
        }
      }
      costPerPortion += addonsCostTotal;

      await this.prisma.orderItem.create({
        data: {
          orderId,
          menuItemId: mi.id,
          quantity: cartItem.quantity,
          unitPrice: unitPrice,
          tip: tipPerItem,
          subtotal: lineSubtotal,
          specialInstructions: cartItem.specialInstructions,
          status: ItemPrepStatus.PENDING,
          costAtSale: Number(costPerPortion.toFixed(4)),
          selectedAddons: selectedAddonsSnapshot.length > 0 ? selectedAddonsSnapshot : undefined,
        },
      });
    }

    // Deduct direct retail items right away if any
    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });

    // Ensure a valid userId for direct inventory logs
    let validUserId = isUuid(data.cashierId) ? data.cashierId : null;
    if (validUserId) {
      try {
        const userExists = await this.prisma.user.findUnique({ where: { id: validUserId } });
        if (!userExists) validUserId = null;
      } catch (_) {
        validUserId = null;
      }
    }
    if (!validUserId) {
      const anyUser = await this.prisma.user.findFirst();
      validUserId = anyUser ? anyUser.id : order.cashierId;
    }

    if (kitchenStore) {
      for (const cartItem of data.items) {
        const mi = menuItems.find((m) => m.id === cartItem.menuItemId);
        if (mi?.isDirectSale && mi.directIngredientId) {
          const qty = cartItem.quantity;
          const ingId = mi.directIngredientId;
          const unitCost = mi.directIngredient?.currentCostPerBaseUnit || 0;

          await this.prisma.$transaction(async (tx) => {
            await tx.inventoryBalance.updateMany({
              where: { locationId: kitchenStore.id, ingredientId: ingId },
              data: { quantity: { decrement: qty } },
            });

            await tx.inventoryTransaction.create({
              data: {
                transactionType: InventoryTransactionType.DIRECT_SALE_DEDUCT,
                sourceLocationId: kitchenStore.id,
                ingredientId: ingId,
                quantity: qty,
                unitCost,
                totalCost: new Prisma.Decimal(qty).mul(unitCost),
                referenceId: order.orderNumber,
                reason: `Direct sale item appended to ${order.orderNumber}: ${mi.name} x${qty}`,
                userId: validUserId,
              },
            });
          });
        }
      }
    }

    const newSubtotal = Number(order.subtotal) + addedSubtotal;
    const newTip = Number((order as any).tip || 0) + addedTip;
    const discount = Number(order.discount || 0);
    const taxable = Math.max(0, newSubtotal - discount);
    // Menu prices already include tax (tax-inclusive): do not add extra tax on top
    const newTax = taxable > 0 ? Number(((taxable * 0.15) / 1.15).toFixed(2)) : 0;
    const newTotal = taxable + newTip;

    const orderUpdatePayload: any = {
      subtotal: newSubtotal,
      tip: newTip,
      tax: newTax,
      totalAmount: newTotal,
      status: order.status === OrderStatus.DRAFT_NOTE ? OrderStatus.DRAFT_NOTE : OrderStatus.CONFIRMED,
    };
    if (data.notes) {
      orderUpdatePayload.notes = (order as any).notes
        ? `${(order as any).notes} | ${data.notes}`
        : data.notes;
    }

    let updated;
    try {
      updated = await this.prisma.order.update({
        where: { id: orderId },
        data: orderUpdatePayload,
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
          payments: true,
        },
      });
    } catch (updateErr: any) {
      delete orderUpdatePayload.notes;
      updated = await this.prisma.order.update({
        where: { id: orderId },
        data: orderUpdatePayload,
        include: {
          table: true,
          waiter: { select: { id: true, name: true } },
          cashier: { select: { id: true, name: true } },
          items: { include: { menuItem: true } },
          payments: true,
        },
      });
    }

    if (updated.tableId) {
      try {
        await this.prisma.diningTable.update({
          where: { id: updated.tableId },
          data: { status: TableStatus.OCCUPIED },
        });
        const allTables = await this.prisma.diningTable.findMany({
          orderBy: { tableNumber: 'asc' },
          include: {
            orders: {
              where: {
                status: { in: ['DRAFT_NOTE', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
                paymentStatus: { not: PaymentStatus.PAID },
              },
              select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
            },
          },
        });
        this.eventsGateway.broadcastTablesUpdated(allTables);
      } catch (_) {}
    }

    let resultOrder: any = updated;
    if (order.status === OrderStatus.DRAFT_NOTE) {
      this.eventsGateway.broadcastWaiterNote(updated);
    } else {
      const firedAtIso = new Date().toISOString();
      await this.prisma.auditLog.create({
        data: {
          userId: updated.cashierId || updated.waiterId,
          action: 'FIRED',
          entityName: 'ORDER_TIMING',
          entityId: updated.id,
          reason: 'Order fired to kitchen',
          newValue: { firedAt: firedAtIso },
        },
      }).catch(() => {});

      resultOrder = { ...updated, firedAt: firedAtIso };
      this.eventsGateway.broadcastOrderConfirmed(resultOrder);
      await this.notifyOrderConfirmedRoles(resultOrder, data.cashierId);
    }
    this.eventsGateway.broadcastOrderUpdated(resultOrder);
    return resultOrder;
  }

  // 6. Get Active Orders (Filterable by status e.g. for KDS or Cashier)
  async getOrders(params?: {
    statuses?: OrderStatus[];
    tableId?: string;
    waiterId?: string;
    limit?: number;
  }) {
    const orders = await this.prisma.order.findMany({
      where: {
        ...(params?.statuses ? { status: { in: params.statuses } } : {}),
        ...(params?.tableId ? { tableId: params.tableId } : {}),
        ...(params?.waiterId ? { waiterId: params.waiterId } : {}),
      },
      include: {
        table: true,
        waiter: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take: params?.limit || 100,
    });

    if (orders.length === 0) return [];

    const timingLogs = await this.prisma.auditLog.findMany({
      where: {
        entityName: 'ORDER_TIMING',
        action: 'FIRED',
        entityId: { in: orders.map((o) => o.id) },
      },
      orderBy: { createdAt: 'desc' },
    }).catch(() => []);

    const firedMap = new Map<string, string>();
    for (const log of timingLogs) {
      if (!firedMap.has(log.entityId)) {
        const val = (log.newValue as any)?.firedAt || log.createdAt.toISOString();
        firedMap.set(log.entityId, val);
      }
    }

    return orders.map((o) => ({
      ...o,
      firedAt: firedMap.get(o.id) || o.createdAt,
    }));
  }

  // 7. Get Waiter Draft Slips for Cashier Screen
  async getWaiterDraftSlips() {
    return this.prisma.order.findMany({
      where: { status: OrderStatus.DRAFT_NOTE },
      include: {
        table: true,
        waiter: { select: { id: true, name: true, avatarUrl: true } },
        items: { include: { menuItem: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  // 8. Create beU Delivery Order (Direct to Kitchen/Chef, skips Cashier, tracked for Owner)
  async createBeuOrder(dto: {
    userId: string;
    customerName?: string;
    externalRef?: string;
    notes?: string;
    items: { menuItemId: string; quantity: number; notes?: string }[];
  }) {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one item is required for beU order');
    }

    const menuItems = await this.prisma.menuItem.findMany({
      where: { id: { in: dto.items.map((i) => i.menuItemId) } },
    });
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));

    let totalAmount = 0;
    const itemsData = dto.items.map((i) => {
      const m = menuMap.get(i.menuItemId);
      if (!m) throw new NotFoundException(`Menu item ${i.menuItemId} not found`);
      const unitPrice = Number(m.price);
      const qty = Number(i.quantity || 1);
      const lineTotal = unitPrice * qty;
      totalAmount += lineTotal;
      return {
        menuItemId: m.id,
        quantity: qty,
        unitPrice,
        subtotal: lineTotal,
        specialInstructions: i.notes || undefined,
        status: ItemPrepStatus.PENDING,
      };
    });

    let actor = dto.userId
      ? await this.prisma.user.findUnique({ where: { id: dto.userId } })
      : null;
    if (!actor) {
      actor = await this.prisma.user.findFirst({ where: { isActive: true } });
    }
    if (!actor) {
      throw new BadRequestException('No active staff user found to record order');
    }

    const orderNumber = `BEU-${Date.now().toString().slice(-5)}`;
    const beuTag = `[beU Delivery${dto.externalRef ? ` Ref:${dto.externalRef}` : ''}]`;

    const order = await this.prisma.order.create({
      data: {
        orderNumber,
        orderType: OrderType.DELIVERY,
        status: OrderStatus.CONFIRMED,
        paymentStatus: PaymentStatus.PAID,
        waiter: { connect: { id: actor.id } },
        cashier: { connect: { id: actor.id } },
        customerName: dto.customerName || 'beU Delivery',
        notes: `${beuTag} ${dto.notes || ''}`.trim(),
        subtotal: totalAmount,
        totalAmount,
        items: { create: itemsData },
      },
      include: {
        waiter: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });

    const orderWithFired = { ...order, firedAt: order.createdAt };
    try {
      this.eventsGateway.broadcastOrderConfirmed(orderWithFired);
    } catch {}
    const { orderNum, tbl } = this.formatOrderRef(orderWithFired);
    await this.notificationsService.notifyRoles({
      type: 'BEU_ORDER',
      title: 'New beU Delivery Order',
      message: `${orderNum} (${order.customerName || 'beU Delivery'}) • ${Number(order.totalAmount || 0).toFixed(2)} ETB`,
      url: '/dashboard',
      targetRoles: ['OWNER', 'MANAGER'],
      orderNumber: orderNum,
      tableNumber: tbl,
      excludeUserId: actor.id,
      dedupKey: `BEU-${order.id}`,
    });
    await this.notifyOrderConfirmedRoles(orderWithFired, actor.id);
    return orderWithFired;
  }

  // Record overcooked / removed dish directly from Cooking stage & reduce countable ingredients
  async recordCookingStageWaste(
    orderId: string,
    dto: {
      userId?: string;
      orderItemId: string;
      quantity: number;
      reason?: string;
      removeFromCooking?: boolean;
    },
  ) {
    const qty = Math.max(1, Number(dto.quantity || 1));
    const removeFromCooking = dto.removeFromCooking !== false;
    const reasonText = (dto.reason || 'Overcooked / Removed').trim();

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            menuItem: {
              include: {
                recipe: {
                  include: {
                    ingredients: {
                      include: {
                        ingredient: { include: { baseUnit: true } },
                        unit: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const targetItem = order.items.find((i) => i.id === dto.orderItemId);
    if (!targetItem) throw new NotFoundException('Order item not found');

    let resolvedUserId = dto.userId;
    if (resolvedUserId) {
      const u = await this.prisma.user.findUnique({ where: { id: resolvedUserId }, select: { id: true } });
      if (!u) resolvedUserId = undefined;
    }
    if (!resolvedUserId) {
      resolvedUserId = order.cashierId || order.waiterId || undefined;
    }
    if (!resolvedUserId) {
      const fallback = await this.prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
      resolvedUserId = fallback?.id;
    }
    if (!resolvedUserId) throw new BadRequestException('No active user found');

    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });

    const metaLogs = await this.prisma.auditLog.findMany({
      where: { entityName: 'INGREDIENT_META' },
      orderBy: { createdAt: 'asc' },
    });
    const nonCountableIds = new Set<string>();
    for (const m of metaLogs) {
      const val = (m.newValue as Record<string, any>) || {};
      if (val.isCountable === false) nonCountableIds.add(m.entityId);
      else nonCountableIds.delete(m.entityId);
    }

    const deductions: { ingredientId: string; quantity: number; unitCost: Prisma.Decimal }[] = [];
    if (targetItem.menuItem?.recipe && targetItem.menuItem.recipe.ingredients.length > 0) {
      const yieldPortions = Math.max(1, Number(targetItem.menuItem.recipe.yieldPortions || 1));
      for (const ri of targetItem.menuItem.recipe.ingredients) {
        if (nonCountableIds.has(ri.ingredientId)) continue;
        const recipeUnitMult = Number(ri.unit?.baseMultiplier || 1);
        const ingBaseMult = Math.max(0.000001, Number(ri.ingredient?.baseUnit?.baseMultiplier || 1));
        const baseQtyPerYield = Number(ri.quantity || 0) * (recipeUnitMult / ingBaseMult);
        const qtyToDeduct = Number(((baseQtyPerYield / yieldPortions) * qty).toFixed(4));
        if (qtyToDeduct > 0) {
          deductions.push({
            ingredientId: ri.ingredientId,
            quantity: qtyToDeduct,
            unitCost: ri.ingredient.currentCostPerBaseUnit,
          });
        }
      }
    } else if (
      targetItem.menuItem?.isDirectSale &&
      targetItem.menuItem?.directIngredientId &&
      !nonCountableIds.has(targetItem.menuItem.directIngredientId)
    ) {
      const ing = await this.prisma.ingredient.findUnique({
        where: { id: targetItem.menuItem.directIngredientId },
      });
      if (ing) {
        deductions.push({
          ingredientId: ing.id,
          quantity: qty,
          unitCost: ing.currentCostPerBaseUnit,
        });
      }
    }

    let orderCancelled = false;

    await this.prisma.$transaction(async (tx) => {
      if (kitchenStore && deductions.length > 0) {
        for (const d of deductions) {
          const existingBal = await tx.inventoryBalance.findUnique({
            where: {
              locationId_ingredientId: {
                locationId: kitchenStore.id,
                ingredientId: d.ingredientId,
              },
            },
          });
          if (existingBal) {
            await tx.inventoryBalance.update({
              where: { id: existingBal.id },
              data: { quantity: { decrement: d.quantity } },
            });
          } else {
            await tx.inventoryBalance.create({
              data: {
                locationId: kitchenStore.id,
                ingredientId: d.ingredientId,
                quantity: -d.quantity,
              },
            });
          }

          await tx.inventoryTransaction.create({
            data: {
              transactionType: InventoryTransactionType.WASTAGE,
              isDish: true,
              sourceLocationId: kitchenStore.id,
              ingredientId: d.ingredientId,
              quantity: d.quantity,
              unitCost: d.unitCost,
              totalCost: new Prisma.Decimal(d.quantity).mul(d.unitCost),
              referenceId: order.orderNumber,
              reason: `Cooking ${reasonText}: ${targetItem.menuItem?.name || 'Dish'} x${qty} (${order.orderNumber})`,
              userId: resolvedUserId!,
            },
          });
        }
      }

      if (removeFromCooking) {
        if (qty >= targetItem.quantity) {
          await tx.orderItem.update({
            where: { id: targetItem.id },
            data: { status: ItemPrepStatus.CANCELLED },
          });
        } else {
          const remainingQty = targetItem.quantity - qty;
          const unitPrice = Number(targetItem.unitPrice || 0);
          await tx.orderItem.update({
            where: { id: targetItem.id },
            data: {
              quantity: remainingQty,
              subtotal: new Prisma.Decimal(unitPrice * remainingQty),
            },
          });
        }

        const activeItems = await tx.orderItem.findMany({
          where: { orderId: order.id, status: { not: ItemPrepStatus.CANCELLED } },
        });

        const newSubtotal = activeItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
        const newTotal = Math.max(0, newSubtotal - Number(order.discount || 0));

        if (activeItems.length === 0) {
          orderCancelled = true;
          await tx.order.update({
            where: { id: order.id },
            data: {
              status: OrderStatus.CANCELLED,
              cancellationReason: `Kitchen ${reasonText}`,
              subtotal: new Prisma.Decimal(0),
              totalAmount: new Prisma.Decimal(0),
            },
          });
        } else {
          await tx.order.update({
            where: { id: order.id },
            data: {
              subtotal: new Prisma.Decimal(newSubtotal),
              totalAmount: new Prisma.Decimal(newTotal),
            },
          });
        }
      }
    });

    if (orderCancelled && order.tableId) {
      const otherActive = await this.prisma.order.findFirst({
        where: {
          tableId: order.tableId,
          id: { not: order.id },
          status: { in: [OrderStatus.CONFIRMED, OrderStatus.IN_PREPARATION, OrderStatus.READY, OrderStatus.SERVED] },
        },
      });
      if (!otherActive) {
        await this.prisma.diningTable.update({
          where: { id: order.tableId },
          data: { status: TableStatus.AVAILABLE },
        });
        const allTables = await this.prisma.diningTable.findMany({
          orderBy: { tableNumber: 'asc' },
          include: {
            orders: {
              where: {
                status: { in: ['CONFIRMED', 'IN_PREPARATION', 'READY', 'SERVED'] },
                paymentStatus: { not: PaymentStatus.PAID },
              },
              select: { id: true, orderNumber: true, totalAmount: true, status: true, paymentStatus: true },
            },
          },
        });
        this.eventsGateway.broadcastTablesUpdated(allTables);
      }
    }

    const updatedOrder = await this.prisma.order.findUnique({
      where: { id: order.id },
      include: {
        table: true,
        waiter: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
    });
    if (updatedOrder) {
      this.eventsGateway.broadcastOrderUpdated(updatedOrder);
    }
    if (deductions.length > 0) {
      this.eventsGateway.broadcastInventoryUpdated();
    }

    const { orderNum, tbl } = this.formatOrderRef(order);
    await this.notificationsService.notifyRoles({
      type: 'COOKING_WASTE',
      title: 'Dish Removed from Cooking (Wastage)',
      message: `${qty}x ${targetItem.menuItem?.name || 'Dish'} removed from ${orderNum} (${reasonText}) — ${deductions.length} ingredient(s) reduced.`,
      url: '/inventory#wastage',
      targetRoles: ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
      orderNumber: orderNum,
      tableNumber: tbl,
      excludeUserId: resolvedUserId,
      dedupKey: `COOK-WASTE-${order.id}-${targetItem.id}-${Date.now()}`,
    });

    return {
      dishName: targetItem.menuItem?.name || 'Dish',
      quantity: qty,
      deductedCount: deductions.length,
      orderCancelled,
    };
  }

  // 9. Get beU Delivery Orders for Owner visibility (filtered by timeframe matching dashboard)
  async getBeuOrders(timeframe?: 'day' | 'week' | 'month' | 'year') {
    return this.prisma.order.findMany({
      where: {
        ...(timeframe ? { createdAt: { gte: timeframeRange(timeframe).start } } : {}),
        OR: [
          { orderType: OrderType.DELIVERY },
          { orderNumber: { startsWith: 'BEU-' } },
          { notes: { contains: '[beU Delivery' } },
        ],
      },
      include: {
        waiter: { select: { id: true, name: true } },
        items: { include: { menuItem: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
  }
}
