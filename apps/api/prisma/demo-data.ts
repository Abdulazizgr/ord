/**
 * Test data for the Finance pages: orders, suppliers, credit, expenses, payroll and daily cash
 * from the start of last month until now.
 *
 *   pnpm --filter @cafe/api run demo:add      add the test data
 *   pnpm --filter @cafe/api run demo:remove   take it out again
 *
 * Every row created here has an id starting with "demo-". Users, menu, recipes and item prices
 * are only read. Deliveries add stock, and removing the data takes that stock out again.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { dateKey, dayRange, monthKey, monthRange, round2 } from '../src/finance/finance.util';

const prisma = new PrismaClient();
const TX = { timeout: 180_000, maxWait: 20_000 };
const DEMO = { startsWith: 'demo-' };
const DAY = 24 * 60 * 60 * 1000;

// Fixed sequence, so every run gives similar data
let seed = 20261225;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];

async function add() {
  if (await prisma.order.count({ where: { id: DEMO } })) throw new Error('The test data is already there. Run demo:remove first.');
  if (await prisma.order.count()) throw new Error('This database has real orders. Test data would mix with real sales, so nothing was added.');
  const existing = [await prisma.moneyOut.count(), await prisma.cashDay.count(), await prisma.payrollRun.count(), await prisma.employee.count()];
  if (existing.some(Boolean)) throw new Error('This database already has finance records, so nothing was added.');

  const user = async (role: 'OWNER' | 'MANAGER' | 'CASHIER') => {
    const found = await prisma.user.findFirst({ where: { role, isActive: true }, orderBy: { createdAt: 'asc' } });
    if (!found) throw new Error(`No active user with role ${role}.`);
    return found;
  };
  const [owner, manager, cashier] = [await user('OWNER'), await user('MANAGER'), await user('CASHIER')];
  const waiters = await prisma.user.findMany({ where: { role: 'WAITER', isActive: true } });

  const balances = await prisma.inventoryBalance.findMany({ include: { ingredient: { include: { baseUnit: true } }, location: true } });
  const units = await prisma.unit.findMany();
  const menu = (
    await prisma.menuItem.findMany({
      where: { isAvailable: true, price: { gt: 0 }, recipe: { isNot: null } },
      include: { recipe: { include: { ingredients: { include: { ingredient: true } } } } },
      orderBy: { name: 'asc' },
    })
  )
    .map((m) => ({
      id: m.id,
      price: Number(m.price),
      cost: m.recipe!.ingredients.reduce((s, r) => s + Number(r.quantity) * Number(r.ingredient.currentCostPerBaseUnit), 0) / (Number(m.recipe!.yieldPortions) || 1),
    }))
    .filter((m) => m.cost > 10 && m.price <= 1500);
  if (menu.length === 0) throw new Error('No menu items with a recipe cost were found.');

  const now = new Date();
  const today = dateKey(now);
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(monthRange(thisMonth).start.getTime() - DAY));
  const firstDay = monthRange(lastMonth).start;
  const days: string[] = [];
  for (let t = firstDay.getTime(); dateKey(new Date(t)) <= today; t += DAY) days.push(dateKey(new Date(t)));
  const dayAt = (index: number) => days[Math.max(0, Math.min(days.length - 1, index))];
  const at = (day: string, hour: number, minute = 0) => {
    const d = new Date(dayRange(day).start.getTime() + (hour * 60 + minute) * 60_000);
    return d < now ? d : new Date(now.getTime() - 60_000);
  };

  let n = 0;
  const id = (kind: string) => `demo-${kind}-${String(++n).padStart(5, '0')}`;

  const orders: Prisma.OrderCreateManyInput[] = [];
  const orderItems: Prisma.OrderItemCreateManyInput[] = [];
  const payments: Prisma.PaymentCreateManyInput[] = [];
  const moneyOut: Prisma.MoneyOutCreateManyInput[] = [];
  const suppliers: Prisma.SupplierCreateManyInput[] = [];
  const purchases: Prisma.PurchaseOrderCreateManyInput[] = [];
  const purchaseItems: Prisma.PurchaseOrderItemCreateManyInput[] = [];
  const supplierPayments: Prisma.SupplierPaymentCreateManyInput[] = [];
  const stockMoves: Prisma.InventoryTransactionCreateManyInput[] = [];
  const expenses: Prisma.ExpenseCreateManyInput[] = [];
  const stockChange = new Map<string, number>(); // balance id -> quantity

  type Person = { id: string; name: string };
  type Split = { cash?: number; own?: number };
  const pay = (
    kind: Prisma.MoneyOutCreateManyInput['kind'],
    split: Split,
    date: Date,
    description: string,
    by: Person,
    refs: Partial<Prisma.MoneyOutCreateManyInput> = {},
  ) => {
    const base = { kind, date, createdAt: date, description, recordedById: by.id, recordedByName: by.name, ...refs };
    if (split.cash) moneyOut.push({ ...base, id: id('money'), source: 'DAILY_CASH', amount: split.cash });
    if (split.own) moneyOut.push({ ...base, id: id('money'), source: 'OWNER', amount: split.own });
  };

  // ---- Sales -------------------------------------------------------------------------------
  const cashIn = new Map<string, { sales: number; tips: number }>();
  days.forEach((day, dayIndex) => {
    const totals = { sales: 0, tips: 0 };
    cashIn.set(day, totals);
    const weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
    const count = between(9, 13) + (weekend ? 5 : 0);
    const open = dayRange(day).start.getTime();
    const from = day === today ? Math.min(open + 8 * 3600_000, now.getTime() - 3600_000) : open + 8 * 3600_000;
    const until = day === today ? now.getTime() - 60_000 : open + 21 * 3600_000;
    const times = Array.from({ length: count }, () => new Date(Math.max(open, from + rand() * (until - from)))).sort((a, b) => +a - +b);
    times.forEach((createdAt, i) => {
      const orderId = id('order');
      const cancelled = i === 3 && dayIndex % 9 === 4;
      let total = 0;
      const dishes = new Map<string, number>();
      for (let k = between(1, 3); k > 0; k--) dishes.set(pick(menu).id, between(1, 2));
      for (const [menuItemId, quantity] of dishes) {
        const dish = menu.find((m) => m.id === menuItemId)!;
        const subtotal = round2(dish.price * quantity);
        total = round2(total + subtotal);
        orderItems.push({
          id: id('item'), orderId, menuItemId, quantity, unitPrice: dish.price, subtotal,
          costAtSale: dish.cost.toFixed(4), status: cancelled ? 'CANCELLED' : 'SERVED',
        });
      }
      orders.push({
        id: orderId, orderNumber: `#${i + 1}`, orderType: rand() < 0.7 ? 'DINE_IN' : 'TAKEAWAY', customerName: 'Test guest',
        cashierId: cashier.id, waiterId: waiters.length ? pick(waiters).id : null,
        status: cancelled ? 'CANCELLED' : 'COMPLETED', paymentStatus: cancelled ? 'UNPAID' : 'PAID',
        cancellationReason: cancelled ? 'Test: customer left' : null, subtotal: total, totalAmount: total, createdAt,
      });
      if (cancelled) return;
      const r = rand();
      const paymentMethod = r < 0.6 ? 'CASH' : r < 0.85 ? 'MOBILE_PAY' : 'BANK_TRANSFER';
      const tipAmount = rand() < 0.25 ? between(2, 10) * 10 : 0;
      payments.push({ id: id('payment'), orderId, paymentMethod, tipAmount, amount: round2(total + tipAmount), createdAt });
      if (paymentMethod === 'CASH') {
        totals.sales = round2(totals.sales + total);
        totals.tips += tipAmount;
      }
    });
    if (totals.tips > 0 && day !== today) pay('TIP_PAYOUT', { cash: totals.tips }, at(day, 21, 15), 'Test: cash tips of the day', manager);
  });

  // ---- Suppliers and deliveries ------------------------------------------------------------
  const supplier = (name: string, contactPerson: string, openingBalance = 0) => {
    const row = { id: id('supplier'), name: `${name} (Test)`, contactPerson, phone: '0900 000 000', openingBalance, createdAt: firstDay };
    suppliers.push(row);
    return row;
  };
  let poNumber = 0;
  const deliver = (
    from: { id: string; name: string } | null,
    store: 'MAIN_STORE' | 'KITCHEN_STORE',
    dayIndex: number,
    goods: [ingredient: string, baseQuantity: number][],
    paid: 'all-cash' | 'all-own' | Split,
    by: Person,
    dueInDays?: number,
  ) => {
    const day = dayAt(dayIndex);
    const date = at(day, 10);
    const poId = id('po');
    const number = `PO-TEST-${String(++poNumber).padStart(3, '0')}`;
    let total = 0;
    for (const [name, quantity] of goods) {
      const row = balances.find((b) => b.location.type === store && b.ingredient.name.startsWith(name));
      if (!row) {
        console.log(`  skipped ${name}: not in ${store}`);
        continue;
      }
      // Current price, so the average cost of the item does not change
      const unitCost = Number(row.ingredient.currentCostPerBaseUnit);
      const totalCost = round2(unitCost * quantity);
      total = round2(total + totalCost);
      const base = row.ingredient.baseUnit;
      const unit = units.find((u) => u.type === base.type && Number(u.baseMultiplier) === 1000) ?? base;
      purchaseItems.push({ id: id('poitem'), purchaseOrderId: poId, ingredientId: row.ingredientId, quantity, unitCost, totalCost, unitId: unit.id });
      stockMoves.push({
        id: id('stock'), transactionType: 'PURCHASE_RECEIPT', destLocationId: row.locationId, ingredientId: row.ingredientId,
        quantity, unitCost, totalCost, referenceId: number, reason: `Test delivery (${number})`, userId: by.id, createdAt: date,
      });
      stockChange.set(row.id, (stockChange.get(row.id) ?? 0) + quantity);
    }
    if (total === 0) throw new Error(`No goods found for ${from?.name ?? 'market purchase'}.`);
    const split: Split = paid === 'all-cash' ? { cash: total } : paid === 'all-own' ? { own: total } : paid;
    const amount = round2((split.cash ?? 0) + (split.own ?? 0));
    if (amount > total) throw new Error(`${number}: paid ${amount} is more than ${total}.`);
    const location = balances.find((b) => b.location.type === store)!.locationId;
    purchases.push({
      id: poId, poNumber: number, supplierId: from?.id ?? null, locationId: location, totalAmount: total, isTracked: true,
      createdById: by.id, createdByName: by.name, receivedAt: date, createdAt: date, notes: 'Test data',
      dueDate: dueInDays !== undefined && amount < total ? dateKey(new Date(date.getTime() + dueInDays * DAY)) : null,
    });
    if (amount > 0) {
      const label = `${from?.name ?? 'Market purchase'} (${goods.map((g) => g[0]).join(', ')})`;
      if (!from) pay('PURCHASE', split, date, label, by, { purchaseOrderId: poId });
      else {
        const paymentId = id('spay');
        supplierPayments.push({ id: paymentId, supplierId: from.id, purchaseOrderId: poId, atDelivery: true, amount, date, createdAt: date, recordedById: by.id, recordedByName: by.name });
        pay('SUPPLIER_PAYMENT', split, date, label, by, { supplierPaymentId: paymentId });
      }
    }
    return total;
  };
  const settle = (to: { id: string; name: string }, dayIndex: number, split: Split, by: Person, notes: string) => {
    const date = at(dayAt(dayIndex), 15);
    const paymentId = id('spay');
    supplierPayments.push({
      id: paymentId, supplierId: to.id, amount: round2((split.cash ?? 0) + (split.own ?? 0)), date, createdAt: date, notes, recordedById: by.id, recordedByName: by.name,
    });
    pay('SUPPLIER_PAYMENT', split, date, to.name, by, { supplierPaymentId: paymentId });
  };

  const last = days.length - 1;
  const poultry = supplier('Alem Poultry', 'Alem');
  const vegetables = supplier('Hawassa Vegetables', 'Meron');
  const dairy = supplier('Sheno Dairy', 'Bekele');
  const drinks = supplier('Addis Drinks', 'Yonas', 8000);
  const dryGoods = supplier('Merkato Dry Goods', 'Hassan');

  // Weekly chicken and beef, part paid on delivery and part on credit
  for (let d = 1; d <= last; d += 7) {
    deliver(poultry, 'KITCHEN_STORE', d, [['Fresh Chicken Breast', 18000], ['Fresh Ground Beef', 9000]], { cash: 2000, own: 7000 }, owner, 14);
    if (d + 10 <= last) settle(poultry, d + 10, { own: 8000 }, owner, 'Test: part of the credit');
    deliver(vegetables, 'KITCHEN_STORE', Math.min(d + 1, last), [['Fresh Plum Tomatoes', 12000], ['Red Onions', 9000]], 'all-cash', manager);
  }
  // Fully on credit: the first is settled, the second is overdue, the third is not due yet
  const milk = deliver(dairy, 'MAIN_STORE', 3, [['Fresh Whole Milk', 40000], ['Mozzarella Cheese', 6000]], {}, manager, 15);
  settle(dairy, 17, { own: milk }, owner, 'Test: paid in full');
  deliver(dairy, 'MAIN_STORE', last - 22, [['Fresh Whole Milk', 40000], ['Mozzarella Cheese', 5000]], {}, manager, 10);
  deliver(dairy, 'MAIN_STORE', last - 4, [['Fresh Whole Milk', 30000]], {}, manager, 15);
  // Has an old debt from before the system
  deliver(drinks, 'MAIN_STORE', 5, [['Coca-Cola', 200], ['Yes Spring Water', 300]], 'all-own', owner);
  settle(drinks, 20, { cash: 2500 }, manager, 'Test: old debt, paid from daily cash');
  deliver(drinks, 'MAIN_STORE', last - 12, [['Coca-Cola', 150], ['Yes Spring Water', 200]], { cash: 2000 }, manager, 20);
  // Always paid in full: this supplier shows no credit
  for (const d of [2, last - 20]) deliver(dryGoods, 'MAIN_STORE', d, [['Durum Wheat Pasta', 20000], ['Finest Pizza Flour', 25000], ['Pure Vegetable Cooking Oil', 20000]], 'all-own', owner);
  deliver(null, 'KITCHEN_STORE', 9, [['Fresh Brioche', 40]], 'all-cash', manager);
  deliver(null, 'KITCHEN_STORE', last - 2, [['Fresh Brioche', 60]], 'all-cash', manager);

  // ---- Expenses ----------------------------------------------------------------------------
  const spend = (title: string, category: string, date: Date, split: Split, by: Person, periodMonth: string | null) => {
    const expenseId = id('expense');
    expenses.push({
      id: expenseId, title, category, kind: periodMonth ? 'BUSINESS' : 'DAILY', periodMonth, date, notes: 'Test data', recordedById: by.id,
      amount: round2((split.cash ?? 0) + (split.own ?? 0)),
    });
    pay('EXPENSE', split, date, category, by, { expenseId });
  };
  for (const month of [lastMonth, thisMonth]) {
    const on = (d: number) => (`${month}-${String(d).padStart(2, '0')}` <= today ? `${month}-${String(d).padStart(2, '0')}` : null);
    const bill = (d: number, title: string, category: string, split: Split, monthly = true) => {
      const day = on(d);
      if (day) spend(title, category, at(day, 11), split, owner, monthly ? month : null);
    };
    bill(1, 'Shop rent', 'RENT', { cash: 2000, own: 38000 });
    bill(8, 'Electricity bill', 'ELECTRICITY', { own: month === lastMonth ? 7400 : 8150 });
    bill(9, 'Water bill', 'WATER', { own: 1850 });
    bill(15, 'Fridge repair', 'MAINTENANCE', { own: 3200 }, false);
  }
  days.forEach((day, i) => {
    if (i % 3 === 0) spend('Transport', 'TRANSPORT', at(day, 9, 30), { cash: between(3, 8) * 50 }, manager, null);
    if (i % 6 === 2) spend('Cleaning supplies', 'CLEANING', at(day, 13), { cash: between(4, 9) * 50 }, manager, null);
  });

  // ---- Damaged goods (analysis only) --------------------------------------------------------
  for (const [name, quantity, dayIndex] of [['Fresh Plum Tomatoes', 2500, 12], ['Fresh Whole Milk', 3000, last - 15], ['Fresh Chicken Breast', 1200, last - 6]] as const) {
    const row = balances.find((b) => b.location.type === 'KITCHEN_STORE' && b.ingredient.name.startsWith(name));
    if (!row) continue;
    const unitCost = Number(row.ingredient.currentCostPerBaseUnit);
    stockMoves.push({
      id: id('stock'), transactionType: 'WASTAGE', sourceLocationId: row.locationId, ingredientId: row.ingredientId, quantity, unitCost,
      totalCost: round2(unitCost * quantity), reason: 'Test: expired', userId: manager.id, createdAt: at(dayAt(dayIndex), 17),
    });
    stockChange.set(row.id, (stockChange.get(row.id) ?? 0) - quantity);
  }

  // ---- Payroll: last month approved and paid, this month still a draft -----------------------
  const employees = (
    [['Hana Bekele', 'Cashier', 9000], ['Dawit Alemu', 'Head cook', 15000], ['Mekdes Girma', 'Cook', 10000], ['Yared Tesfa', 'Waiter', 6500], ['Tsion Haile', 'Waiter', 6500], ['Kebede Worku', 'Guard', 5000]] as const
  ).map(([name, jobTitle, monthlySalary]) => ({ id: id('employee'), name: `${name} (Test)`, jobTitle, monthlySalary, phone: '0900 000 000', createdAt: firstDay }));
  const runs: Prisma.PayrollRunCreateManyInput[] = [];
  const payrollItems: Prisma.PayrollItemCreateManyInput[] = [];
  const advances: Prisma.SalaryAdvanceCreateManyInput[] = [];
  const lastDayOfLastMonth = dateKey(new Date(monthRange(thisMonth).start.getTime() - DAY));
  for (const month of [lastMonth, thisMonth]) {
    const done = month === lastMonth;
    const runId = id('run');
    const paidAt = at(lastDayOfLastMonth, 18);
    runs.push({ id: runId, month, status: done ? 'APPROVED' : 'DRAFT', approvedAt: done ? paidAt : null, approvedByName: done ? owner.name : null });
    employees.forEach((e, i) => {
      const itemId = id('payitem');
      const bonus = done && i === 1 ? 1500 : 0;
      const deduction = done && i === 3 ? 300 : 0;
      const advance = (done && i === 2) || (!done && i === 4) ? 2000 : 0;
      const netPay = e.monthlySalary + bonus - deduction - advance;
      payrollItems.push({ id: itemId, runId, employeeId: e.id, employeeName: e.name, baseSalary: e.monthlySalary, bonus, deduction, advance, netPay, paidAt: done ? paidAt : null });
      if (advance) {
        const date = at(done ? days[14] : `${month}-01`, 12);
        const advanceId = id('advance');
        advances.push({ id: advanceId, employeeId: e.id, amount: advance, date, createdAt: date, notes: 'Test data', payrollItemId: itemId, recordedByName: owner.name });
        pay('SALARY_ADVANCE', { cash: advance }, date, e.name, owner, { salaryAdvanceId: advanceId });
      }
      if (done) pay('PAYROLL', { own: netPay }, paidAt, `${e.name} (${month})`, owner, { payrollItemId: itemId });
    });
  }

  // ---- Daily cash: earlier days are closed, today is open ------------------------------------
  const cashDays: Prisma.CashDayCreateManyInput[] = days.map((day, i) => {
    const out = moneyOut.filter((m) => m.source === 'DAILY_CASH' && dateKey(m.date as Date) === day).reduce((s, m) => s + Number(m.amount), 0);
    const { sales, tips } = cashIn.get(day)!;
    // More opening cash on days with big payments, so the drawer never goes below 500
    const openingCash = Math.max(3000, Math.ceil((out + 500 - sales - tips) / 500) * 500);
    const base = { id: id('cashday'), date: day, openingCash, openedByName: manager.name };
    if (day === today) return base;
    const expectedCash = round2(openingCash + sales + tips - out);
    const countedCash = expectedCash + (i % 17 === 6 ? -150 : i % 23 === 11 ? 50 : 0);
    return { ...base, expectedCash, countedCash, closedAt: at(day, 22), closedByName: manager.name };
  });

  await prisma.$transaction(async (tx) => {
    await tx.order.createMany({ data: orders });
    await tx.orderItem.createMany({ data: orderItems });
    await tx.payment.createMany({ data: payments });
    await tx.supplier.createMany({ data: suppliers });
    await tx.purchaseOrder.createMany({ data: purchases });
    await tx.purchaseOrderItem.createMany({ data: purchaseItems });
    await tx.supplierPayment.createMany({ data: supplierPayments });
    await tx.inventoryTransaction.createMany({ data: stockMoves });
    await tx.expense.createMany({ data: expenses });
    await tx.employee.createMany({ data: employees });
    await tx.payrollRun.createMany({ data: runs });
    await tx.payrollItem.createMany({ data: payrollItems });
    await tx.salaryAdvance.createMany({ data: advances });
    await tx.moneyOut.createMany({ data: moneyOut });
    await tx.cashDay.createMany({ data: cashDays });
    for (const [balanceId, quantity] of stockChange) {
      await tx.inventoryBalance.update({ where: { id: balanceId }, data: { quantity: { increment: quantity } } });
    }
  }, TX);
  console.log(
    `Added ${days[0]} to ${today}: ${orders.length} orders, ${suppliers.length} suppliers, ${purchases.length} deliveries, ` +
      `${expenses.length} expenses, ${employees.length} employees, ${cashDays.length} cash days.`,
  );
}

/** Also removes what was recorded on top of the test data, such as a payment to a test supplier. */
async function remove() {
  await prisma.$transaction(async (tx) => {
    const goods = await tx.purchaseOrder.findMany({ where: { OR: [{ id: DEMO }, { supplierId: DEMO }] }, include: { items: true } });
    const poIds = goods.map((p) => p.id);
    const change = new Map<string, { locationId: string; ingredientId: string; quantity: number }>();
    const move = (locationId: string, ingredientId: string, quantity: number) => {
      const key = `${locationId}|${ingredientId}`;
      const row = change.get(key) ?? { locationId, ingredientId, quantity: 0 };
      row.quantity += quantity;
      change.set(key, row);
    };
    // A cancelled delivery has already given its stock back
    for (const po of goods) if (!po.cancelledAt) po.items.forEach((i) => move(po.locationId, i.ingredientId, -Number(i.quantity)));
    const waste = await tx.inventoryTransaction.findMany({ where: { id: DEMO, transactionType: 'WASTAGE' } });
    waste.forEach((w) => move(w.sourceLocationId!, w.ingredientId, Number(w.quantity)));
    for (const { locationId, ingredientId, quantity } of change.values()) {
      const where = { locationId_ingredientId: { locationId, ingredientId } };
      const balance = await tx.inventoryBalance.findUnique({ where });
      if (balance) await tx.inventoryBalance.update({ where, data: { quantity: Math.max(0, Number(balance.quantity) + quantity) } });
    }

    await tx.moneyOut.deleteMany({
      where: {
        OR: [
          { id: DEMO },
          { expenseId: DEMO },
          { purchaseOrderId: { in: poIds } },
          { supplierPayment: { supplierId: DEMO } },
          { payrollItem: { employeeId: DEMO } },
          { salaryAdvance: { employeeId: DEMO } },
        ],
      },
    });
    await tx.supplierPayment.deleteMany({ where: { supplierId: DEMO } });
    await tx.inventoryTransaction.deleteMany({ where: { OR: [{ id: DEMO }, { referenceId: { in: goods.map((p) => p.poNumber) } }] } });
    await tx.purchaseOrder.deleteMany({ where: { id: { in: poIds } } });
    await tx.supplier.deleteMany({ where: { id: DEMO } });
    await tx.expense.deleteMany({ where: { id: DEMO } });
    await tx.salaryAdvance.deleteMany({ where: { employeeId: DEMO } });
    await tx.payrollItem.deleteMany({ where: { employeeId: DEMO } });
    await tx.payrollRun.deleteMany({ where: { items: { none: {} } } });
    await tx.employee.deleteMany({ where: { id: DEMO } });
    await tx.cashDay.deleteMany({ where: { id: DEMO } });
    await tx.payment.deleteMany({ where: { orderId: DEMO } });
    const { count } = await tx.order.deleteMany({ where: { id: DEMO } });
    console.log(`Removed the test data (${count} orders, ${poIds.length} deliveries).`);
  }, TX);
}

const command = process.argv[2];
const job = command === 'add' ? add : command === 'remove' ? remove : null;
if (!job) {
  console.error('Use: demo-data.ts add | remove');
  process.exit(1);
}
job()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
