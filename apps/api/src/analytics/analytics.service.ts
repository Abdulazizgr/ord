import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { OrderStatus, PaymentStatus } from '@cafe/shared-types';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async getExecutiveDashboard(timeframe: 'day' | 'week' | 'month' | 'year' = 'day') {
    const now = new Date();
    const startDate = new Date(now);

    if (timeframe === 'day') {
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'week') {
      startDate.setDate(now.getDate() - 6);
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'month') {
      startDate.setDate(now.getDate() - 29);
      startDate.setHours(0, 0, 0, 0);
    } else if (timeframe === 'year') {
      startDate.setFullYear(now.getFullYear() - 1);
      startDate.setHours(0, 0, 0, 0);
    }

    // 1. Sales & Revenue
    const completedOrders = await this.prisma.order.findMany({
      where: {
        createdAt: { gte: startDate },
        OR: [
          { paymentStatus: PaymentStatus.PAID },
          { status: OrderStatus.COMPLETED },
        ],
      },
      include: {
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                directIngredient: true,
                recipe: {
                  include: {
                    ingredients: {
                      include: { ingredient: true },
                    },
                  },
                },
              },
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

    const totalRevenue = completedOrders.reduce(
      (sum, o) => sum + Number(o.totalAmount || 0),
      0,
    );

    // 2. Exact COGS (Cost of Goods Sold)
    let totalCogs = 0;
    for (const order of completedOrders) {
      for (const item of order.items) {
        let itemPortionCost = Number(item.costAtSale || 0);

        // Fallback: If snapshot was 0 or not captured, calculate from recipe or direct ingredient
        if (itemPortionCost <= 0 && item.menuItem) {
          if (item.menuItem.recipe && item.menuItem.recipe.ingredients?.length) {
            const recipeSum = item.menuItem.recipe.ingredients.reduce((acc, ri) => {
              const unitCost = Number(ri.ingredient?.currentCostPerBaseUnit || 0);
              const qty = Number(ri.quantity || 0);
              return acc + unitCost * qty;
            }, 0);
            const yieldPortions = Number(item.menuItem.recipe.yieldPortions || 1);
            itemPortionCost = yieldPortions > 0 ? recipeSum / yieldPortions : recipeSum;
          } else if (item.menuItem.directIngredient) {
            itemPortionCost = Number(item.menuItem.directIngredient.currentCostPerBaseUnit || 0);
          }
        }

        totalCogs += itemPortionCost * (item.quantity || 1);
      }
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

    // 4. Operating Expenses in Timeframe
    const expenses = await this.prisma.expense.findMany({
      where: { date: { gte: startDate } },
    });
    let totalExpenses = expenses.reduce(
      (sum, e) => sum + Number(e.amount || 0),
      0,
    );

    if (timeframe === 'day' && totalExpenses > 0) {
      // Amortize monthly fixed overheads over 30 days for daily view
      totalExpenses = totalExpenses / 30;
    }

    // 5. Net Profit Formula: Revenue - COGS - Wastage - Operating Expenses
    const grossProfit = totalRevenue - totalCogs;
    const netProfit = grossProfit - totalWastageCost - totalExpenses;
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
        existing.cogs += Number(itm.costAtSale || 0) * itm.quantity;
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

    // 13. Dynamic Trend Chart Construction based on timeframe
    const weeklyTrend: Array<{
      day: string;
      label: string;
      revenue: number;
      profit: number;
      cogs: number;
      coffee: number;
      food: number;
      tea: number;
      total: number;
      orders: number;
    }> = [];

    if (timeframe === 'day') {
      // 8 time slots across the day (08:00 to 22:00 in 2-hour increments)
      const hours = [8, 10, 12, 14, 16, 18, 20, 22];
      for (const h of hours) {
        const slotLabel = `${h < 10 ? '0' + h : h}:00`;
        weeklyTrend.push({
          day: slotLabel,
          label: slotLabel,
          revenue: 0,
          profit: 0,
          cogs: 0,
          coffee: 0,
          food: 0,
          tea: 0,
          total: 0,
          orders: 0,
        });
      }

      for (const o of completedOrders) {
        const oHour = new Date(o.createdAt).getHours();
        // find closest or matching bucket
        let bucketIdx = weeklyTrend.findIndex((b) => {
          const bHour = parseInt(b.label.split(':')[0], 10);
          return Math.abs(bHour - oHour) < 2;
        });
        if (bucketIdx === -1) bucketIdx = weeklyTrend.length - 1;

        const rev = Number(o.totalAmount || 0);
        let cogsForOrder = 0;
        for (const item of o.items) {
          const cost = Number(item.costAtSale || 0) * item.quantity;
          cogsForOrder += cost;
          const catName = item.menuItem?.category?.name?.toLowerCase() || '';
          if (catName.includes('coffee')) {
            weeklyTrend[bucketIdx].coffee += Number(item.subtotal || 0);
          } else if (catName.includes('tea')) {
            weeklyTrend[bucketIdx].tea += Number(item.subtotal || 0);
          } else {
            weeklyTrend[bucketIdx].food += Number(item.subtotal || 0);
          }
        }
        weeklyTrend[bucketIdx].revenue += rev;
        weeklyTrend[bucketIdx].cogs += cogsForOrder;
        weeklyTrend[bucketIdx].profit += rev - cogsForOrder;
        weeklyTrend[bucketIdx].total += rev;
        weeklyTrend[bucketIdx].orders += 1;
      }
    } else if (timeframe === 'week') {
      // Past 7 days
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const dayName = days[d.getDay()];
        const label = `${dayName} ${d.getDate()}`;
        weeklyTrend.push({
          day: dayName,
          label: label,
          revenue: 0,
          profit: 0,
          cogs: 0,
          coffee: 0,
          food: 0,
          tea: 0,
          total: 0,
          orders: 0,
        });
      }

      for (const o of completedOrders) {
        const oDate = new Date(o.createdAt);
        const diffDays = Math.floor(
          (now.getTime() - oDate.getTime()) / (1000 * 60 * 60 * 24),
        );
        if (diffDays >= 0 && diffDays < 7) {
          const bucketIdx = 6 - diffDays;
          if (weeklyTrend[bucketIdx]) {
            const rev = Number(o.totalAmount || 0);
            let cogsForOrder = 0;
            for (const item of o.items) {
              const cost = Number(item.costAtSale || 0) * item.quantity;
              cogsForOrder += cost;
              const catName = item.menuItem?.category?.name?.toLowerCase() || '';
              if (catName.includes('coffee')) {
                weeklyTrend[bucketIdx].coffee += Number(item.subtotal || 0);
              } else if (catName.includes('tea')) {
                weeklyTrend[bucketIdx].tea += Number(item.subtotal || 0);
              } else {
                weeklyTrend[bucketIdx].food += Number(item.subtotal || 0);
              }
            }
            weeklyTrend[bucketIdx].revenue += rev;
            weeklyTrend[bucketIdx].cogs += cogsForOrder;
            weeklyTrend[bucketIdx].profit += rev - cogsForOrder;
            weeklyTrend[bucketIdx].total += rev;
            weeklyTrend[bucketIdx].orders += 1;
          }
        }
      }
    } else if (timeframe === 'month') {
      // 4 weeks of the month
      for (let w = 1; w <= 4; w++) {
        weeklyTrend.push({
          day: `Wk ${w}`,
          label: `Week ${w}`,
          revenue: 0,
          profit: 0,
          cogs: 0,
          coffee: 0,
          food: 0,
          tea: 0,
          total: 0,
          orders: 0,
        });
      }
      for (const o of completedOrders) {
        const oDate = new Date(o.createdAt);
        const diffDays = Math.floor(
          (now.getTime() - oDate.getTime()) / (1000 * 60 * 60 * 24),
        );
        const weekIdx = Math.min(3, Math.max(0, 3 - Math.floor(diffDays / 7)));
        const rev = Number(o.totalAmount || 0);
        let cogsForOrder = 0;
        for (const item of o.items) {
          const cost = Number(item.costAtSale || 0) * item.quantity;
          cogsForOrder += cost;
          const catName = item.menuItem?.category?.name?.toLowerCase() || '';
          if (catName.includes('coffee')) {
            weeklyTrend[weekIdx].coffee += Number(item.subtotal || 0);
          } else if (catName.includes('tea')) {
            weeklyTrend[weekIdx].tea += Number(item.subtotal || 0);
          } else {
            weeklyTrend[weekIdx].food += Number(item.subtotal || 0);
          }
        }
        weeklyTrend[weekIdx].revenue += rev;
        weeklyTrend[weekIdx].cogs += cogsForOrder;
        weeklyTrend[weekIdx].profit += rev - cogsForOrder;
        weeklyTrend[weekIdx].total += rev;
        weeklyTrend[weekIdx].orders += 1;
      }
    } else {
      // 12 Months
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (let m = 0; m < 12; m++) {
        weeklyTrend.push({
          day: monthNames[m],
          label: monthNames[m],
          revenue: 0,
          profit: 0,
          cogs: 0,
          coffee: 0,
          food: 0,
          tea: 0,
          total: 0,
          orders: 0,
        });
      }
      for (const o of completedOrders) {
        const m = new Date(o.createdAt).getMonth();
        const rev = Number(o.totalAmount || 0);
        let cogsForOrder = 0;
        for (const item of o.items) {
          const cost = Number(item.costAtSale || 0) * item.quantity;
          cogsForOrder += cost;
          const catName = item.menuItem?.category?.name?.toLowerCase() || '';
          if (catName.includes('coffee')) {
            weeklyTrend[m].coffee += Number(item.subtotal || 0);
          } else if (catName.includes('tea')) {
            weeklyTrend[m].tea += Number(item.subtotal || 0);
          } else {
            weeklyTrend[m].food += Number(item.subtotal || 0);
          }
        }
        weeklyTrend[m].revenue += rev;
        weeklyTrend[m].cogs += cogsForOrder;
        weeklyTrend[m].profit += rev - cogsForOrder;
        weeklyTrend[m].total += rev;
        weeklyTrend[m].orders += 1;
      }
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
          cur.totalRevenue += Number(o.totalAmount || 0);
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
