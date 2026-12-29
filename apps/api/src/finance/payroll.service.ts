import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { dateKey } from '../common/dates';
import { assertMonth } from '../common/months';
import { PrismaService } from '../prisma.service';
import { Actor, Funding, TX_OPTIONS, Tx, money, num, resolveDate, round2, sumBy, text } from './finance.util';
import { MoneyService } from './money.service';

const monthOf = (d: Date) => dateKey(d).slice(0, 7);

/** Owner only: enforced on the controller. */
@Injectable()
export class PayrollService {
  constructor(
    private prisma: PrismaService,
    private money: MoneyService,
  ) {}

  /**
   * Everyone who worked in the month. A paid person is shown as paid at that time.
   * Everyone else is calculated from today's salary, so a new salary reaches unpaid months only.
   */
  async people(monthInput: unknown, db: Tx | PrismaService = this.prisma) {
    const month = assertMonth(monthInput);
    const [employees, noSalary, items] = await Promise.all([
      db.employee.findMany({ include: { user: { select: { name: true, role: true, customRole: true } } } }),
      db.user.findMany({ where: { isActive: true, role: { not: 'OWNER' }, employee: null } }),
      db.payrollItem.findMany({ where: { run: { month } }, include: { moneyOut: { where: { cancelledAt: null } } } }),
    ]);
    const itemOf = new Map(items.map((i) => [i.employeeId, i]));

    const rows = employees.flatMap((e) => {
      const item = itemOf.get(e.id);
      const worked = monthOf(e.startedAt ?? e.createdAt) <= month && (e.isActive || (!!e.leftAt && monthOf(e.leftAt) >= month));
      if (!item?.paidAt && !worked) return [];
      const salary = item?.paidAt ? num(item.baseSalary) : num(e.monthlySalary);
      const bonus = num(item?.bonus);
      const deduction = num(item?.deduction);
      return {
        employeeId: e.id as string | null,
        userId: e.userId,
        itemId: item?.id ?? null,
        name: e.user?.name ?? e.name,
        jobTitle: e.jobTitle,
        role: e.user ? e.user.customRole || e.user.role : null,
        hasLeft: !e.isActive,
        startedOn: dateKey(e.startedAt ?? e.createdAt),
        salary: salary || null,
        bonus,
        deduction,
        net: item?.paidAt ? num(item.netPay) : round2(salary + bonus - deduction),
        note: item?.notes ?? null,
        paidAt: item?.paidAt ?? null,
        sources: MoneyService.sources(item?.moneyOut ?? []),
      };
    });
    for (const u of noSalary) {
      if (monthOf(u.createdAt) > month) continue;
      rows.push({
        employeeId: null,
        userId: u.id,
        itemId: null,
        name: u.name,
        jobTitle: null,
        role: u.customRole || u.role,
        hasLeft: false,
        startedOn: dateKey(u.createdAt),
        salary: null,
        bonus: 0,
        deduction: 0,
        net: 0,
        note: null,
        paidAt: null,
        sources: { dailyCash: 0, company: 0 },
      });
    }
    return { month, people: rows.sort((a, b) => a.name.localeCompare(b.name)) };
  }

  async adjust(monthInput: unknown, employeeId: string, input: { bonus?: number; deduction?: number; note?: string }) {
    const bonus = money(input.bonus ?? 0, 'Bonus', { allowZero: true });
    const deduction = money(input.deduction ?? 0, 'Deduction', { allowZero: true });
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const { month, people } = await this.people(monthInput, tx);
      const person = this.payable(people, employeeId);
      const netPay = round2(person.salary! + bonus - deduction);
      if (netPay < 0) throw new BadRequestException('The deduction is more than the salary.');
      const data = { employeeName: person.name, baseSalary: person.salary!, bonus, deduction, advance: 0, netPay, notes: text(input.note) };
      await this.saveItem(tx, month, employeeId, data);
      return { employeeId };
    }, TX_OPTIONS);
  }

  /** Pays one person or many. All of them are paid, or none. */
  async pay(monthInput: unknown, input: { employeeIds: string[]; funding: Funding; date?: string }, user: Actor) {
    const ids = Array.isArray(input.employeeIds) ? [...new Set(input.employeeIds.map(String))] : [];
    if (ids.length === 0) throw new BadRequestException('Choose who to pay.');
    const date = resolveDate(input.date, user);
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const { month, people } = await this.people(monthInput, tx);
      const chosen = ids.map((id) => this.payable(people, id));
      const wrong = chosen.find((p) => p.net < 0);
      if (wrong) throw new BadRequestException(`The deduction of ${wrong.name} is more than the salary.`);
      const total = sumBy(chosen, (p) => p.net);
      // Also refuses when a salary was changed after the owner opened the list
      let { dailyCash } = this.money.parseFunding(input.funding, total, user);

      for (const p of chosen) {
        const item = await this.saveItem(tx, month, p.employeeId!, {
          employeeName: p.name,
          baseSalary: p.salary!,
          bonus: p.bonus,
          deduction: p.deduction,
          advance: 0,
          netPay: p.net,
          paidAt: date,
        });
        // The daily cash is used up first, then the company money
        const fromDaily = Math.min(dailyCash, p.net);
        dailyCash = round2(dailyCash - fromDaily);
        await this.money.record(tx, {
          kind: 'PAYROLL',
          funding: { dailyCash: fromDaily, company: round2(p.net - fromDaily) },
          total: p.net,
          date,
          description: `${p.name} (${month})`,
          user,
          refs: { payrollItemId: item.id },
        });
      }
      return { paid: chosen.length, total };
    }, TX_OPTIONS);
  }

  /** The expense is cancelled, and the month is unpaid again for this person. */
  async cancelPayment(itemId: string, reasonInput: unknown) {
    const reason = text(reasonInput);
    if (!reason) throw new BadRequestException('Write a reason.');
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      const item = await tx.payrollItem.findUnique({ where: { id: itemId } });
      if (!item) throw new NotFoundException('Payment not found.');
      if (!item.paidAt) throw new BadRequestException('This salary is not paid.');
      await this.money.cancel(tx, { payrollItemId: itemId }, reason);
      await tx.payrollItem.update({ where: { id: itemId }, data: { paidAt: null } });
      return { id: itemId };
    }, TX_OPTIONS);
  }

  private payable(people: Awaited<ReturnType<PayrollService['people']>>['people'], employeeId: string) {
    const person = people.find((p) => p.employeeId === employeeId);
    if (!person) throw new NotFoundException('This person is not in the payroll of this month.');
    if (person.paidAt) throw new BadRequestException(`${person.name} is already paid for this month.`);
    if (!person.salary) throw new BadRequestException(`Set the salary of ${person.name} first.`);
    return person;
  }

  private async saveItem(tx: Tx, month: string, employeeId: string, data: Omit<Parameters<Tx['payrollItem']['create']>[0]['data'], 'runId' | 'employeeId' | 'run' | 'employee' | 'id' | 'advances' | 'moneyOut'> & {
    employeeName: string;
    baseSalary: number;
    netPay: number;
  }) {
    const run = await tx.payrollRun.upsert({ where: { month }, create: { month }, update: {} });
    return tx.payrollItem.upsert({
      where: { runId_employeeId: { runId: run.id, employeeId } },
      create: { runId: run.id, employeeId, ...data },
      update: data,
    });
  }

  /** Payroll changes run one at a time, so a double click cannot pay somebody twice. */
  private lock(tx: Tx) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(740002)`;
  }

}
