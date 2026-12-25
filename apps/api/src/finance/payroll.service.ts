import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { MoneyService } from './money.service';
import {
  Actor,
  Funding,
  TX_OPTIONS,
  Tx,
  assertMonthKey,
  money,
  monthKey,
  monthRange,
  num,
  requireReason,
  resolveDate,
  round2,
  sumBy,
  text,
} from './finance.util';

export interface EmployeeInput {
  name?: string;
  jobTitle?: string;
  phone?: string;
  userId?: string | null;
  monthlySalary?: number;
  isActive?: boolean;
}

/** Owner only: enforced on the controller. */
@Injectable()
export class PayrollService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
  ) {}

  async listEmployees() {
    const [employees, users] = await Promise.all([
      this.prisma.employee.findMany({
        include: { advances: { where: { cancelledAt: null }, include: { payrollItem: { include: { run: true } } } } },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.user.findMany({
        where: { isActive: true, employee: null, role: { not: 'OWNER' } },
        select: { id: true, name: true, role: true, customRole: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return {
      employees: employees.map(({ advances, ...e }) => ({
        ...e,
        monthlySalary: num(e.monthlySalary),
        openAdvance: sumBy(advances.filter((a) => a.payrollItem?.run.status !== 'APPROVED'), (a) => a.amount),
        advances: advances
          .sort((a, b) => b.date.getTime() - a.date.getTime())
          .map((a) => ({
            id: a.id,
            amount: num(a.amount),
            date: a.date,
            notes: a.notes,
            settledMonth: a.payrollItem?.run.status === 'APPROVED' ? a.payrollItem.run.month : null,
          })),
      })),
      // Logins that can still be linked to an employee
      logins: users.map((u) => ({ id: u.id, name: u.name, role: u.customRole || u.role })),
    };
  }

  async createEmployee(input: EmployeeInput) {
    const name = text(input.name, 120);
    if (!name) throw new BadRequestException('Employee name is required.');
    const monthlySalary = money(input.monthlySalary, 'Monthly salary');
    return this.prisma.$transaction(async (tx) => {
      const employee = await tx.employee.create({
        data: {
          name,
          monthlySalary,
          jobTitle: text(input.jobTitle, 80),
          phone: text(input.phone, 40),
          userId: await this.checkLogin(tx, input.userId),
        },
      });
      await this.syncDrafts(tx);
      return employee;
    }, TX_OPTIONS);
  }

  async updateEmployee(id: string, input: EmployeeInput) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.employee.findUnique({ where: { id } }))) throw new NotFoundException('Employee not found');
      const data: Prisma.EmployeeUncheckedUpdateInput = {};
      if (input.name !== undefined) {
        const name = text(input.name, 120);
        if (!name) throw new BadRequestException('Employee name is required.');
        data.name = name;
      }
      if (input.monthlySalary !== undefined) data.monthlySalary = money(input.monthlySalary, 'Monthly salary');
      if (input.jobTitle !== undefined) data.jobTitle = text(input.jobTitle, 80);
      if (input.phone !== undefined) data.phone = text(input.phone, 40);
      if (input.userId !== undefined) data.userId = await this.checkLogin(tx, input.userId, id);
      if (input.isActive !== undefined) data.isActive = !!input.isActive;
      const employee = await tx.employee.update({ where: { id }, data });
      await this.syncDrafts(tx);
      return employee;
    }, TX_OPTIONS);
  }

  async getMonth(monthInput?: string) {
    const month = monthInput ? assertMonthKey(monthInput) : monthKey();
    const run = await this.prisma.payrollRun.findUnique({
      where: { month },
      include: { items: { include: { moneyOut: true, employee: { select: { jobTitle: true } } }, orderBy: { employeeName: 'asc' } } },
    });
    if (!run) return { month, run: null };
    const items = run.items.map(({ moneyOut, employee, ...i }) => ({
      ...i,
      jobTitle: employee.jobTitle,
      baseSalary: num(i.baseSalary),
      bonus: num(i.bonus),
      deduction: num(i.deduction),
      advance: num(i.advance),
      netPay: num(i.netPay),
      sources: MoneyService.sources(moneyOut),
    }));
    return {
      month,
      run: {
        ...run,
        items,
        totals: {
          cost: round2(sumBy(items, (i) => i.baseSalary + i.bonus - i.deduction)),
          advances: sumBy(items, (i) => i.advance),
          netPay: sumBy(items, (i) => i.netPay),
          unpaid: sumBy(items.filter((i) => !i.paidAt), (i) => i.netPay),
        },
      },
    };
  }

  async prepare(monthInput: string) {
    const month = assertMonthKey(monthInput);
    if (month > monthKey()) throw new BadRequestException('You cannot prepare payroll for a future month.');
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      if (await tx.payrollRun.findUnique({ where: { month } })) {
        throw new BadRequestException('Payroll for this month already exists.');
      }
      if ((await tx.employee.count({ where: { isActive: true } })) === 0) {
        throw new BadRequestException('Add your employees first.');
      }
      await tx.payrollRun.create({ data: { month } });
      await this.syncDrafts(tx);
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async updateItem(id: string, input: { bonus?: number; deduction?: number; notes?: string }) {
    const month = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const item = await tx.payrollItem.findUnique({ where: { id }, include: { run: true } });
      if (!item) throw new NotFoundException('Payroll line not found');
      if (item.run.status !== 'DRAFT') throw new BadRequestException('This payroll is already approved.');
      const bonus = input.bonus === undefined ? num(item.bonus) : money(input.bonus, 'Bonus', { allowZero: true });
      const deduction =
        input.deduction === undefined ? num(item.deduction) : money(input.deduction, 'Deduction', { allowZero: true });
      if (deduction > num(item.baseSalary) + bonus) throw new BadRequestException('The deduction is more than the salary.');
      await tx.payrollItem.update({
        where: { id },
        data: { bonus, deduction, ...(input.notes !== undefined ? { notes: text(input.notes) } : {}) },
      });
      await this.syncDrafts(tx);
      return item.run.month;
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async approve(month: string, user: Actor) {
    const done = await this.prisma.payrollRun.updateMany({
      where: { month: assertMonthKey(month), status: 'DRAFT' },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedByName: user.name },
    });
    if (done.count === 0) throw new BadRequestException('There is no draft payroll for this month.');
    return this.getMonth(month);
  }

  async reopen(month: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const run = await tx.payrollRun.findUnique({ where: { month: assertMonthKey(month) }, include: { items: true } });
      if (run?.status !== 'APPROVED') throw new BadRequestException('This payroll is not approved.');
      if (run.items.some((i) => i.paidAt)) throw new BadRequestException('Some staff are already paid. Undo those payments first.');
      await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'DRAFT', approvedAt: null, approvedByName: null } });
      await this.syncDrafts(tx);
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async payItem(id: string, funding: Funding, user: Actor) {
    const month = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      return this.pay(tx, id, () => funding, user);
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async payAll(monthInput: string, source: 'DAILY_CASH' | 'OWNER', user: Actor) {
    const month = assertMonthKey(monthInput);
    if (source !== 'DAILY_CASH' && source !== 'OWNER') throw new BadRequestException('Choose where the money comes from.');
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const items = await tx.payrollItem.findMany({ where: { run: { month }, paidAt: null }, select: { id: true } });
      if (items.length === 0) throw new BadRequestException('Everyone is already paid.');
      for (const { id } of items) {
        await this.pay(tx, id, (net) => (source === 'OWNER' ? { owner: net } : { dailyCash: net }), user);
      }
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async undoPayment(id: string, reasonInput: string) {
    const reason = requireReason(reasonInput);
    const month = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const item = await tx.payrollItem.findUnique({ where: { id }, include: { run: true } });
      if (!item?.paidAt) throw new BadRequestException('This person is not marked as paid.');
      await this.money.cancel(tx, { payrollItemId: id }, reason);
      await tx.payrollItem.update({ where: { id }, data: { paidAt: null } });
      return item.run.month;
    }, TX_OPTIONS);
    return this.getMonth(month);
  }

  async giveAdvance(input: { employeeId: string; amount: number; date?: string; notes?: string; funding: Funding }, user: Actor) {
    const amount = money(input.amount, 'Amount');
    const date = resolveDate(input.date, user);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const employee = await tx.employee.findUnique({
        where: { id: String(input.employeeId ?? '') },
        include: { advances: { where: { cancelledAt: null }, include: { payrollItem: { include: { run: true } } } } },
      });
      if (!employee || !employee.isActive) throw new NotFoundException('Employee not found');
      const open = sumBy(employee.advances.filter((a) => a.payrollItem?.run.status !== 'APPROVED'), (a) => a.amount);
      if (open + amount > num(employee.monthlySalary)) {
        throw new BadRequestException(
          `Advances cannot be more than one month's salary (${num(employee.monthlySalary).toFixed(2)}, already taken ${open.toFixed(2)}).`,
        );
      }
      const advance = await tx.salaryAdvance.create({
        data: { employeeId: employee.id, amount, date, notes: text(input.notes), recordedByName: user.name },
      });
      await this.money.record(tx, {
        kind: 'SALARY_ADVANCE',
        funding: input.funding,
        total: amount,
        date,
        description: employee.name,
        user,
        refs: { salaryAdvanceId: advance.id },
      });
      await this.syncDrafts(tx);
    }, TX_OPTIONS);
    return this.listEmployees();
  }

  async cancelAdvance(id: string, reasonInput: string) {
    const reason = requireReason(reasonInput);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const advance = await tx.salaryAdvance.findUnique({ where: { id }, include: { payrollItem: { include: { run: true } } } });
      if (!advance || advance.cancelledAt) throw new BadRequestException('This advance was not found or is already cancelled.');
      if (advance.payrollItem?.run.status === 'APPROVED') {
        throw new BadRequestException('This advance was already deducted in an approved payroll.');
      }
      await tx.salaryAdvance.update({
        where: { id },
        data: { cancelledAt: new Date(), cancelReason: reason, payrollItemId: null },
      });
      await this.money.cancel(tx, { salaryAdvanceId: id }, reason);
      await this.syncDrafts(tx);
    }, TX_OPTIONS);
    return this.listEmployees();
  }

  private async pay(tx: Tx, id: string, funding: (net: number) => Funding, user: Actor) {
    const item = await tx.payrollItem.findUnique({ where: { id }, include: { run: true } });
    if (!item) throw new NotFoundException('Payroll line not found');
    if (item.run.status !== 'APPROVED') throw new BadRequestException('Approve the payroll before paying.');
    if (item.paidAt) throw new BadRequestException(`${item.employeeName} is already paid.`);
    const net = num(item.netPay);
    const date = new Date();
    await tx.payrollItem.update({ where: { id }, data: { paidAt: date } });
    if (net > 0) {
      await this.money.record(tx, {
        kind: 'PAYROLL',
        funding: funding(net),
        total: net,
        date,
        description: `${item.employeeName} (${item.run.month})`,
        user,
        refs: { payrollItemId: id },
      });
    }
    return item.run.month;
  }

  /** Payroll changes run one at a time, so nobody can be paid twice by a double click. */
  private lock(tx: Tx) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(740002)`;
  }

  /**
   * Bring every draft up to date with the employee list and open advances, oldest month
   * first. An advance that does not fit into one salary is carried to the next month.
   */
  private async syncDrafts(tx: Tx) {
    const runs = await tx.payrollRun.findMany({ where: { status: 'DRAFT' }, include: { items: true }, orderBy: { month: 'asc' } });
    if (runs.length === 0) return;
    await tx.salaryAdvance.updateMany({ where: { payrollItem: { run: { status: 'DRAFT' } } }, data: { payrollItemId: null } });
    const employees = await tx.employee.findMany({ where: { isActive: true } });

    for (const run of runs) {
      await tx.payrollItem.deleteMany({ where: { runId: run.id, employeeId: { notIn: employees.map((e) => e.id) } } });
      for (const employee of employees) {
        const old = run.items.find((i) => i.employeeId === employee.id);
        const bonus = num(old?.bonus);
        const base = num(employee.monthlySalary);
        const deduction = Math.min(num(old?.deduction), round2(base + bonus));
        const data = { employeeName: employee.name, baseSalary: base, deduction, advance: 0, netPay: round2(base + bonus - deduction) };
        const item = await tx.payrollItem.upsert({
          where: { runId_employeeId: { runId: run.id, employeeId: employee.id } },
          create: { runId: run.id, employeeId: employee.id, ...data },
          update: data,
        });
        const open = await tx.salaryAdvance.findMany({
          where: { employeeId: employee.id, payrollItemId: null, cancelledAt: null, date: { lt: monthRange(run.month).end } },
          orderBy: { date: 'asc' },
        });
        let advance = 0;
        const fits: string[] = [];
        for (const a of open) {
          if (round2(advance + num(a.amount)) > data.netPay) break;
          advance = round2(advance + num(a.amount));
          fits.push(a.id);
        }
        if (fits.length > 0) {
          await tx.salaryAdvance.updateMany({ where: { id: { in: fits } }, data: { payrollItemId: item.id } });
          await tx.payrollItem.update({ where: { id: item.id }, data: { advance, netPay: round2(data.netPay - advance) } });
        }
      }
    }
  }

  private async checkLogin(tx: Tx, userId: string | null | undefined, employeeId?: string) {
    if (!userId) return null;
    const user = await tx.user.findUnique({ where: { id: userId }, include: { employee: true } });
    if (!user) throw new BadRequestException('Login not found.');
    if (user.employee && user.employee.id !== employeeId) throw new BadRequestException('This login already belongs to an employee.');
    return userId;
  }
}
