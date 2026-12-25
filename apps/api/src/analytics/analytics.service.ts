import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { OrderStatus } from '@cafe/shared-types';
import { ReportsService, SOLD, costSelect, orderSales, portionCost } from '../finance/reports.service';
import { dateKey, timeframeRange, toAddis } from '../finance/finance.util';

@Injectable()
export class AnalyticsService {
  constructor(
    private prisma: PrismaService,
    private reports: ReportsService,
  ) {}

  async getExecutiveDashboard(timeframe: 'day' | 'week' | 'month' | 'year' = 'day') {
    const now = new Date();
    const range = timeframeRange(timeframe, now);
    const startDate = range.start;

    // 1. Sales & Revenue
    const completedOrders = await this.prisma.order.findMany({
      where: {
        ...SOLD,
        createdAt: { gte: startDate },
      },
      include: {
        items: {
          include: {
            menuItem: {
              select: { name: true, imageUrl: true, category: { select: { name: true } }, ...costSelect },
            },
          },
        },
        payments: true,
        waiter: { select: { id: true, name: true, avatarUrl: true } },
        cashier: { select: { id: true, name: true } },
        table: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const totalRevenue = completedOrders.reduce((sum, o) => sum + orderSales(o), 0);

    // 2. Food cost of the dishes sold (analysis only: the goods were an expense when bought)
    let totalCogs = 0;
    for (const order of completedOrders) {
      for (const item of order.items) totalCogs += portionCost(item) * (item.quantity || 1);
    }

    // 3. Wastage Cost in Timeframe
    const wastage = await this.prisma.inventoryTransaction.findMany({
      where: {
        transactionType: 'WASTAGE',
        createdAt: { gte: startDate },
      },
    });
    const totalWastageCost = wastage.reduce(
      (sum, w) => sum + Math.abs(Number(w.totalCost || 0)),
      0,
    );

    // 4. Costs. Day and week follow the daily cash; month and year use every purchase, expense and salary.
    const totalExpenses = await this.reports.dashboardCosts(timeframe, range);

    // 5. Net profit
    const grossProfit = totalRevenue - totalCogs;
    const netProfit = totalRevenue - totalExpenses;
    const netMarginPercent = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
    const grossMarginPercent = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

    // 6. Active Orders Pipeline
    const pendingOrdersCount = await this.prisma.order.count({
      where: { status: { in: [OrderStatus.DRAFT_NOTE, OrderStatus.CONFIRMED] } },
    });
    const inProgressCount = await this.prisma.order.count({
      where: { status: OrderStatus.IN_PREPARATION },
    });
    const readyOrdersCount = await this.prisma.order.count({
      where: { status: OrderStatus.READY },
    });

    // 7. Table Occupancy
    const totalTables = await this.prisma.diningTable.count();
    const activeTables = await this.prisma.diningTable.count({
      where: {
        OR: [
          { status: 'OCCUPIED' },
          {
            orders: {
              some: {
                status: { in: [OrderStatus.CONFIRMED, OrderStatus.IN_PREPARATION, OrderStatus.READY, OrderStatus.SERVED] },
              },
            },
          },
        ],
      },
    });

    // 8. Quality Score & Cancellations
    const cancelledOrders = await this.prisma.order.findMany({
      where: {
        createdAt: { gte: startDate },
        status: OrderStatus.CANCELLED,
      },
      take: 5,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        orderNumber: true,
        cancellationReason: true,
        notes: true,
        updatedAt: true,
      },
    });
    const totalTrackedOrders = completedOrders.length + cancelledOrders.length;
    const customerSatisfactionScore =
      totalTrackedOrders > 0
        ? Math.round((completedOrders.length / totalTrackedOrders) * 100)
        : 100;

    // 9. Top Selling Dishes in Timeframe
    const itemSalesMap = new Map<
      string,
      { name: string; count: number; revenue: number; imageUrl: string; cogs: number }
    >();

    for (const order of completedOrders) {
      for (const itm of order.items) {
        const id = itm.menuItemId;
        const existing = itemSalesMap.get(id) || {
          name: itm.menuItem?.name || 'Item',
          count: 0,
          revenue: 0,
          imageUrl: itm.menuItem?.imageUrl || '',
          cogs: 0,
        };
        existing.count += itm.quantity;
        existing.revenue += Number(itm.subtotal || 0);
        existing.cogs += portionCost(itm) * itm.quantity;
        itemSalesMap.set(id, existing);
      }
    }

    const topDishes = Array.from(itemSalesMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // 10. Stock Valuations
    const balances = await this.prisma.inventoryBalance.findMany({
      include: {
        location: true,
        ingredient: true,
      },
    });

    let mainStoreValuation = 0;
    let kitchenStoreValuation = 0;

    for (const b of balances) {
      const val = Number(b.quantity || 0) * Number(b.ingredient?.currentCostPerBaseUnit || 0);
      if (b.location?.type === 'MAIN_STORE') {
        mainStoreValuation += val;
      } else {
        kitchenStoreValuation += val;
      }
    }

    // 11. Business Settings
    const settings =
      (await this.prisma.businessSettings.findUnique({ where: { id: 'default' } })) ||
      (await this.prisma.businessSettings.findFirst());

    // 12. Recent Transactions (Formatted for Table)
    const recentTransactions = completedOrders.slice(0, 8).map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName || 'Walk-in Guest',
      tableNumber: o.table?.tableNumber || (o.orderType === 'TAKEAWAY' ? 'Takeaway' : 'Dine-In'),
      waiterName: o.waiter?.name || (o.cashier?.name ? `${o.cashier.name} (Cashier)` : 'Staff'),
      waiterAvatar: o.waiter?.avatarUrl,
      itemsSummary: o.items.map((i) => `${i.quantity}x ${i.menuItem?.name || 'Item'}`).join(', ') || 'No items',
      totalAmount: Number(o.totalAmount || 0),
      paymentMethod: o.payments[0]?.paymentMethod || 'CASH',
      createdAt: o.createdAt,
    }));

    // 13. Trend chart, in Addis Ababa time
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const DAY_MS = 24 * 60 * 60 * 1000;
    let labels: { day: string; label: string }[];
    let bucketOf: (createdAt: Date) => number;

    if (timeframe === 'day') {
      // 2-hour slots; earlier and later sales go to the first and last slot
      labels = [8, 10, 12, 14, 16, 18, 20, 22].map((h) => {
        const label = `${String(h).padStart(2, '0')}:00`;
        return { day: label, label };
      });
      bucketOf = (d) => Math.min(7, Math.max(0, Math.floor((toAddis(d).getUTCHours() - 8) / 2)));
    } else if (timeframe === 'week') {
      const keys = Array.from({ length: 7 }, (_, i) => dateKey(new Date(startDate.getTime() + i * DAY_MS)));
      labels = keys.map((key) => {
        const day = dayNames[new Date(`${key}T00:00:00Z`).getUTCDay()];
        return { day, label: `${day} ${Number(key.slice(8))}` };
      });
      bucketOf = (d) => keys.indexOf(dateKey(d));
    } else if (timeframe === 'month') {
      labels = [1, 2, 3, 4].map((w) => ({ day: `Wk ${w}`, label: `Week ${w}` }));
      bucketOf = (d) => Math.min(3, Math.floor((toAddis(d).getUTCDate() - 1) / 7));
    } else {
      labels = monthNames.map((m) => ({ day: m, label: m }));
      bucketOf = (d) => toAddis(d).getUTCMonth();
    }

    const weeklyTrend = labels.map((l) => ({
      ...l,
      revenue: 0,
      profit: 0, // Sales minus food cost
      cogs: 0,
      coffee: 0,
      food: 0,
      tea: 0,
      total: 0,
      orders: 0,
    }));
    for (const o of completedOrders) {
      const bucket = weeklyTrend[bucketOf(o.createdAt)];
      if (!bucket) continue;
      const rev = orderSales(o);
      let cost = 0;
      for (const item of o.items) {
        cost += portionCost(item) * item.quantity;
        const category = item.menuItem?.category?.name?.toLowerCase() || '';
        const group = category.includes('coffee') ? 'coffee' : category.includes('tea') ? 'tea' : 'food';
        bucket[group] += Number(item.subtotal || 0);
      }
      bucket.revenue += rev;
      bucket.total += rev;
      bucket.cogs += cost;
      bucket.profit += rev - cost;
      bucket.orders += 1;
    }

    // Dynamic Peak calculation
    let peakEntry = weeklyTrend[0];
    for (const b of weeklyTrend) {
      if ((b.revenue || b.total) > (peakEntry.revenue || peakEntry.total)) {
        peakEntry = b;
      }
    }
    const peakAmount = Math.max(0, peakEntry?.revenue || peakEntry?.total || 0);
    const peakBadge =
      peakAmount > 0
        ? `Peak: ${peakEntry.label || peakEntry.day} (${peakAmount.toFixed(2)} ETB)`
        : 'No peak sales recorded';

    return {
      kpis: {
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalOrdersToday: completedOrders.length,
        averageOrderValue:
          completedOrders.length > 0
            ? Number((totalRevenue / completedOrders.length).toFixed(2))
            : 0,
        cogs: Number(totalCogs.toFixed(2)),
        wastageCost: Number(totalWastageCost.toFixed(2)),
        expenses: Number(totalExpenses.toFixed(2)),
        grossProfit: Number(grossProfit.toFixed(2)),
        grossMarginPercent: Number(grossMarginPercent.toFixed(1)),
        netProfit: Number(netProfit.toFixed(2)),
        netMarginPercent: Number(netMarginPercent.toFixed(1)),
        pendingOrders: pendingOrdersCount,
        ordersInProgress: inProgressCount,
        readyOrders: readyOrdersCount,
        availableTables: `${Math.max(0, totalTables - activeTables)}/${totalTables}`,
        customerSatisfactionScore,
      },
      qualityMetrics: {
        satisfactionScore: customerSatisfactionScore,
        completedOrdersCount: completedOrders.length,
        cancelledOrdersCount: cancelledOrders.length,
        recentCancellations: cancelledOrders.map((c) => ({
          orderNumber: c.orderNumber,
          reason: c.cancellationReason || c.notes || 'Order cancelled before prep',
          time: c.updatedAt,
        })),
      },
      stockValuation: {
        mainStoreValuation: Number(mainStoreValuation.toFixed(2)),
        kitchenStoreValuation: Number(kitchenStoreValuation.toFixed(2)),
        totalCombined: Number((mainStoreValuation + kitchenStoreValuation).toFixed(2)),
      },
      topDishes,
      topWaiters: (() => {
        const waiterMap = new Map<string, { name: string; orderCount: number; totalRevenue: number }>();
        for (const o of completedOrders) {
          const wName = (o as any).waiter?.name || 'POS / Direct';
          const cur = waiterMap.get(wName) || { name: wName, orderCount: 0, totalRevenue: 0 };
          cur.orderCount += 1;
          cur.totalRevenue += orderSales(o);
          waiterMap.set(wName, cur);
        }
        return Array.from(waiterMap.values())
          .sort((a, b) => b.orderCount - a.orderCount || b.totalRevenue - a.totalRevenue)
          .slice(0, 6);
      })(),
      foodTiming: await (async () => {
        const orderIds = completedOrders.map((o) => o.id);
        const timingLogs = orderIds.length
          ? await this.prisma.auditLog.findMany({
              where: { entityName: 'ORDER_TIMING', entityId: { in: orderIds } },
            })
          : [];
        const timingMap = new Map<string, { firedAt?: number; readyAt?: number }>();
        for (const l of timingLogs) {
          const val = (l.newValue as Record<string, any>) || {};
          const cur = timingMap.get(l.entityId) || {};
          if (l.action === 'FIRED' && val.firedAt) cur.firedAt = new Date(val.firedAt).getTime();
          if (l.action === 'READY' && val.readyAt) cur.readyAt = new Date(val.readyAt).getTime();
          timingMap.set(l.entityId, cur);
        }

        let preFireSum = 0;
        let preFireCount = 0;
        let prepSum = 0;
        let prepCount = 0;
        const itemTimingMap = new Map<string, { name: string; totalPrepSec: number; count: number }>();

        for (const o of completedOrders) {
          const t = timingMap.get(o.id);
          const createdMs = new Date(o.createdAt).getTime();
          const firedMs = t?.firedAt;
          const readyMs = t?.readyAt || new Date(o.updatedAt).getTime();

          if (firedMs && createdMs) {
            const sec = Math.max(0, (firedMs - createdMs) / 1000);
            preFireSum += sec;
            preFireCount += 1;
          }
          if (readyMs && (firedMs || createdMs)) {
            const startMs = firedMs || createdMs;
            const sec = Math.max(0, (readyMs - startMs) / 1000);
            prepSum += sec;
            prepCount += 1;
            for (const itm of (o as any).items || []) {
              const name = itm.menuItem?.name || 'Item';
              const cur = itemTimingMap.get(name) || { name, totalPrepSec: 0, count: 0 };
              cur.totalPrepSec += sec;
              cur.count += 1;
              itemTimingMap.set(name, cur);
            }
          }
        }

        return {
          avgPreFireSeconds: preFireCount > 0 ? Math.round(preFireSum / preFireCount) : 0,
          avgPrepSeconds: prepCount > 0 ? Math.round(prepSum / prepCount) : 0,
          perItemTiming: Array.from(itemTimingMap.values())
            .map((i) => ({ name: i.name, avgPrepSeconds: Math.round(i.totalPrepSec / i.count), orders: i.count }))
            .sort((a, b) => b.orders - a.orders)
            .slice(0, 8),
        };
      })(),
      weeklyTrend,
      chartMeta: {
        peakBadge,
        peakAmount,
        peakPeriod: peakEntry?.label || peakEntry?.day || '',
      },
      recentTransactions,
      settings,
    };
  }
}
