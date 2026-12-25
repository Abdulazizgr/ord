# Suppliers, Expenses and Payroll: code reference

Status: **built and tested locally on 2026-12-25, not deployed yet.** See "Before deploying" at the end.
Part 1 describes the code as it was before this work. Parts 2 to 6 describe how the feature works. Part 7 lists the decisions, and Part 8 the technical design.

---

## 1. The project before this work

| Part | Where | Notes |
|---|---|---|
| Database | `apps/api/prisma/schema.prisma` | PostgreSQL + Prisma. No migration files; deploys use `prisma db push --accept-data-loss` |
| API | `apps/api/src/<module>/` | NestJS. Modules: auth, users, menu, inventory, orders, analytics, notifications |
| Web | `apps/web/app/(app)/<page>/page.tsx` | Next.js. Each page loads one large component from `apps/web/components/` |
| API calls | `apps/web/lib/api.ts` | `fetchApi()` for all requests |
| Translations | `apps/web/lib/i18n.ts` | Every label needs English and Amharic |
| Menu bar | `apps/web/components/Navbar.tsx` | `allNavItems` |
| Page access | `apps/web/lib/permissions.ts`, `lib/route-guard.ts` | Owner edits role access in Staff |
| Profit | `apps/api/src/analytics/analytics.service.ts`, `components/AnalyticsView.tsx` | Sales - food cost - wastage - expenses |

### What already exists for these tasks

- **Suppliers:** `Supplier`, `PurchaseOrder` and `PurchaseOrderItem` tables, with API routes to list, create, edit and delete suppliers and to record a delivery to the Main or Kitchen store.
- **Delivery screen:** `PurchaseOrderModal.tsx` is written, but **no page opens it**.
- **Credit:** the modal has Paid / Credit / Partial, but saves it only as text in the notes. The system cannot add up what is owed.
- **Expenses:** an `Expense` table that the profit report reads. There is no API or screen to add one.
- **Cash shifts:** a `CashierShift` table that nothing uses.
- **Payroll:** nothing.

### Problems found, all fixed in this work

Line numbers refer to the code before the change.

| # | Problem | Where | Effect |
|---|---|---|---|
| 1 | The daily view divides all expenses by 30 | `analytics.service.ts:112` | A 3,000 ETB expense today would show as 100 |
| 2 | "Today" uses the server clock; no timezone is set, and Vercel runs on UTC | `analytics.service.ts:10` | The day would start at 3:00 AM Addis time |
| 3 | "Month" means the last 30 days | `analytics.service.ts:18` | Cannot match monthly rent or salaries |
| 4 | Profit access is checked from a `role` value the browser sends, and is skipped if it is missing | `analytics.controller.ts` | Any logged-in staff member could read profit |
| 5 | Supplier and purchase routes only check that the user is logged in | `inventory.controller.ts:253` | Any staff member could record a purchase |
| 6 | Average cost looks only at the store receiving the goods | `inventory.service.ts:2106` | Wrong food cost when the other store also has stock |
| 7 | "Add stock" adds quantity with no supplier, price or payment | `inventory.service.ts:2202` | Purchases can bypass the new records |
| 8 | Tips added to an order are counted as sales | `orders.service.ts:316` | Sales and profit look higher than they are |
| 9 | A tip typed on the payment screen is only added to the amount paid, not saved as a tip | `PaymentModal.tsx`, `orders.service.ts:1800` | The system cannot tell how much to give staff |

---

## 2. The main idea: every purchase is an expense

**Rule:** a purchase is an expense once. Food cost per dish and damaged or expired items are **analysis only** and are never subtracted from profit, because those goods were already counted when they were bought.

### Daily and monthly

- **Daily:** sales minus what was paid from the daily cash. The owner's big purchases do not affect the day.
- **Monthly:** sales minus purchases, expenses and payroll. The value of the stock still on hand is shown next to it, so a big purchase at the end of a month is not confusing.

### The credit switch (monthly report)

Example: goods worth 10,000 are received in December, 4,000 is paid now and 6,000 in January.

| View | December | January | Total |
|---|---:|---:|---:|
| **With credit** (what we bought) | 10,000 | 0 | 10,000 |
| **Without credit** (what we paid) | 4,000 | 6,000 | 10,000 |

- With credit: counts the full delivery on the day it is received. Later payments are not a new expense.
- Without credit: counts supplier payments on the day they are made, including payments for old deliveries.
- The two views are never added together.
- The same switch applies to payroll: with credit counts approved salaries, without credit counts salaries paid.
- The report opens **with credit**, and always shows the unpaid amount, so a debt is not mistaken for profit.
- The daily view is always "without credit", because it follows the cash.

### Tips

Tips belong to the staff. They are not sales and not profit. A cash tip stays in the drawer until it is paid out, so Daily Cash shows it on its own line.

Every payment records its source: **Daily cash**, **Owner's money**, or a split of both.

---

## 3. Screens

The menu bar already has 9 items, so add **one** new item, **Finance**, with tabs:

```
Finance
 |- Daily Cash       owner, manager
 |- Suppliers        owner, manager     [ All suppliers | Credits ]
 |- Expenses         owner, manager     (manager: daily cash only)
 |- Payroll          owner
 '- Monthly Report   owner
```

The Stock page also gets a **Receive delivery** button that opens the same delivery form.

---

## 4. Task 1: Suppliers and credit

**All suppliers:** search, "Add supplier", and per supplier: name, phone, last delivery, total bought, amount owed.

**Credits:** total owed at the top, then only suppliers we owe, overdue first, each with a **Pay** button.

**Supplier profile**
- Total bought, total paid, balance owed
- History of deliveries and payments in date order, with a running balance
- Open a delivery to see items, prices, store, who recorded it and its payments
- Buttons: Receive delivery, Pay credit, Edit

**Receive delivery**
1. Choose the supplier, or add one without leaving the form.
2. Choose **Main Store** or **Kitchen Store**.
3. Add items: quantity in kg, litres or pieces, and the total price. The system works out the unit cost. (The old form asked for a price per gram.)
4. Enter **amount paid now**. Full = paid, zero = credit, in between = partial. The balance shows live.
5. If something was paid, choose the source. If something is owed, choose a due date.
6. Save. Stock, supplier balance and daily cash update together, or none of them do.

**Rules**
- The balance is always calculated from deliveries and payments, never typed by hand.
- A payment clears the oldest delivery first, unless a delivery is chosen.
- A payment cannot be more than the balance.
- An opening balance can be entered for debts from before the system.
- Mistakes are cancelled with a reason, not deleted.

---

## 5. Task 2: Expenses and daily cash

**Add expense**
1. Raw materials are not added here. They come from Receive delivery (Suppliers or Stock page), where the supplier is optional ("market purchase").
2. Choose a category (rent, electricity, water, transport, maintenance, cleaning, other, or one the owner added).
3. Enter the amount and a note.
4. Source:
   - **Manager:** always daily cash.
   - **Owner:** daily cash, own money, or both. Example: total 12,000, daily cash 4,000, owner 8,000. The two must equal the total.
5. Rent, electricity and water also ask **which month** they pay for. Rent can cover several months: the amount is divided equally over them in the "with credit" report. All other expenses belong to their payment date.
6. The owner can add, rename and delete every category, and mark one as a monthly bill. Renaming also renames old expenses. Deleting only removes it from the form.
7. Expenses can be edited or deleted. The daily cash and the report correct themselves, and the old version stays in the records. Managers can change only what they recorded that day. A closed day must be reopened first.
8. Raw material purchases cannot be edited in the expense list, because they also change stock and credit. Supplier purchases are cancelled on the supplier's page. Market purchases can be deleted in the list, which also takes the items out of the stock.

**Daily Cash tab**

```
 Opening cash          1,000
 Cash sales          +20,000
 Cash tips              +300
 Paid out             -5,000    (list: who, what, when)
 Tips given to staff    -300
 Expected in drawer   16,000
```

- Only cash payments count. Mobile and bank payments are shown separately.
- Taking out more than is available shows a warning.
- The manager enters the opening cash each day and the counted cash at closing. The system shows the difference.
- After closing, nothing more can be taken from that day's cash.
- If the owner pays a salary from daily cash, the manager sees the amount but not the employee's name, because the drawer has to balance.

---

## 6. Task 3: Payroll, and the monthly report

**Payroll**
1. Keep a list of employees with a monthly salary. An employee can be linked to a login, but does not need one (guard, cleaner).
2. Each month, press **Prepare payroll**. The system fills in everyone's salary.
3. Adjust bonus, deduction and advance per person, then **Approve**.
4. Mark people as paid, one by one or all together, and choose the source.

- One payroll per month, so salaries cannot be added twice.
- Changing a salary later does not change past months.
- An advance reduces cash on the day it is given and is deducted from that month's pay. It is not counted twice.

**Monthly Report** (calendar month, with a month picker)

```
 [ With credit | Without credit ]

 Sales (without tips)
 - Raw material purchases
 - Daily expenses
 - Business expenses (rent, electricity, water, transport...)
 - Payroll
 = Net profit

 Also shown: unpaid supplier credit, unpaid salaries, stock value now,
             paid from daily cash, paid by the owner

 Analysis only, not subtracted:
             food cost and margin per dish, damaged and expired items
```

Stock value is saved at the end of each month, because it cannot be worked out reliably later.

---

## 7. Decisions

| # | Decision |
|---|---|
| 1 | Raw material is an expense when bought. Food cost, damaged and expired items are analysis only |
| 2 | The monthly report can be shown with credit or without credit |
| 3 | Payroll, owner expenses and net profit are visible to the owner only |
| 4 | The manager can pay supplier credit from the daily cash, and the owner sees it |
| 5 | Tips belong to the staff and are kept separate from sales |
| 6 | Manager expenses need no approval, but the owner is notified |
| 7 | Months are Gregorian, as in the rest of the system |
| 8 | Opening cash is entered each day, and the drawer is counted at closing |

**Still open:** payroll does not calculate income tax or pension. To be decided with the client. Until then, a deduction can be entered by hand.

---

## 8. Technical design

### Database: additions only, no columns removed

| Table | Change |
|---|---|
| `Supplier` | add `openingBalance`, `isActive`, `notes` |
| `PurchaseOrder` | `supplierId` becomes optional; add `dueDate`, `createdByName`, `isTracked`, `cancelledAt`, `cancelReason` |
| `SupplierPayment` (new) | supplier, optional delivery it was paid for, amount, date, note, recorded by. What each delivery still owes is calculated, not stored |
| `Expense` | add `kind` (DAILY / BUSINESS), `periodMonth`, `coverMonths`, cancel fields |
| `ExpenseCategory` (new) | all expense categories: `name`, `code` (default ones), `isMonthly`, `isActive` |
| `Employee` (new) | name, job, optional `userId`, monthly salary, active |
| `PayrollRun` (new) | month (unique), status, approved by |
| `PayrollItem` (new) | employee, salary at that time, bonus, deduction, advance, net |
| `SalaryAdvance` (new) | employee, amount, date, payroll item that deducted it |
| `MoneyOut` (new) | source (DAILY_CASH / OWNER), amount, business date, and a link to the purchase, supplier payment, expense, payroll item or advance, or tip payout |
| `CashDay` (new) | date (unique), opening cash, counted cash, closed by |
| `Payment` | add `tipAmount`, so tips typed on the payment screen are saved |
| `StockValueSnapshot` (new) | month, store, stock value |

`MoneyOut` is the key table. A split payment creates two rows. Daily cash is then one query, whatever the money was spent on.

A market purchase is a `PurchaseOrder` without a supplier, not an `Expense`. This prevents double counting. The Expenses tab shows both.

### API

The `apps/api/src/finance/` module has one service each for suppliers, expenses, cash, payroll and reports. `money.service.ts` writes `MoneyOut`, and `finance.util.ts` holds the Addis Ababa date rules. Routes are in `finance.controller.ts`: one controller for manager and owner, one for the owner only. The user is always taken from the login token.

The supplier and purchase routes in the `inventory` module were removed, because they could change stock without recording the money.

### Web

- `apps/web/app/(app)/finance/page.tsx` and `apps/web/components/finance/`, one file per tab
- `DeliveryModal.tsx` is the delivery form, used by Finance and by the Stock page. It replaces `PurchaseOrderModal.tsx`, which was deleted
- Access to Finance and Profit is fixed in `lib/permissions.ts` to match the API, and cannot be changed in Staff
- Labels are in `lib/i18n-finance.ts`, in English and Amharic

### Before deploying

- Back up the database first: the deploy command accepts data loss.
- Create the new tables before the new code runs. The Vercel build does this (`vercel-build`); otherwise run `pnpm --filter @cafe/api run prisma:push`. Without them even payments fail.
- Purchases recorded before this work are not counted as credit. Enter old debts as the supplier's opening balance.
- Set `NEXT_PUBLIC_API_URL`. Without it, `apps/web/lib/api.ts` still sends live traffic to the old `nitsuh-ordering-system-orpin` server.
