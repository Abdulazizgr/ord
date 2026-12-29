import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { dateKey } from '../common/dates';
import { Actor, assertDateKey, isOwner, money, num, text } from '../finance/finance.util';
import { PrismaService } from '../prisma.service';
import { CreateUserDto, UsersService } from './users.service';

/** Salary details. Only the owner may see or send them. */
export interface PayInput {
  salary?: number;
  startedOn?: string;
}
export interface EmployeeInput extends PayInput {
  name?: string;
  jobTitle?: string;
  phone?: string;
}

/** People without a login, and the salary of everyone. */
@Injectable()
export class EmployeesService {
  constructor(
    private prisma: PrismaService,
    private users: UsersService,
  ) {}

  async list(user: Actor) {
    const owner = isOwner(user);
    const employees = await this.prisma.employee.findMany({ where: owner ? {} : { userId: null }, orderBy: { name: 'asc' } });
    return employees.map((e) => ({
      id: e.id,
      userId: e.userId,
      name: e.name,
      jobTitle: e.jobTitle,
      phone: e.phone,
      isActive: e.isActive,
      createdAt: e.createdAt,
      ...(owner ? { salary: num(e.monthlySalary) || null, startedOn: dateKey(e.startedAt ?? e.createdAt) } : {}),
    }));
  }

  async create(input: EmployeeInput, user: Actor) {
    const pay = this.parsePay(input, user);
    const created = await this.prisma.employee.create({
      data: { name: this.parseName(input.name), jobTitle: text(input.jobTitle, 80), phone: text(input.phone, 40), monthlySalary: 0, ...pay },
    });
    if (pay.monthlySalary) await this.logSalary(created.id, 0, pay.monthlySalary, user);
    return { id: created.id };
  }

  async update(id: string, input: EmployeeInput) {
    await this.withoutLogin(id);
    const data: Prisma.EmployeeUpdateInput = {};
    if (input.name !== undefined) data.name = this.parseName(input.name);
    if (input.jobTitle !== undefined) data.jobTitle = text(input.jobTitle, 80);
    if (input.phone !== undefined) data.phone = text(input.phone, 40);
    await this.prisma.employee.update({ where: { id }, data });
    return { id };
  }

  /** Paid months keep the salary they were paid with. */
  async setPay(who: { employeeId?: string; userId?: string }, input: PayInput, user: Actor) {
    const pay = this.parsePay(input, user);
    if (!pay.monthlySalary) throw new BadRequestException('Write the monthly salary.');
    let old = who.userId
      ? await this.prisma.employee.findUnique({ where: { userId: who.userId } })
      : await this.prisma.employee.findUnique({ where: { id: String(who.employeeId ?? '') } });
    if (!old) {
      const login = who.userId ? await this.prisma.user.findUnique({ where: { id: who.userId } }) : null;
      if (!login) throw new NotFoundException('Staff member not found.');
      if (login.role === 'OWNER') throw new BadRequestException('The owner is not part of payroll.');
      old = await this.prisma.employee.create({
        data: { userId: login.id, name: login.name, isActive: login.isActive, monthlySalary: 0, startedAt: login.createdAt },
      });
    }
    await this.prisma.employee.update({ where: { id: old.id }, data: pay });
    if (num(old.monthlySalary) !== pay.monthlySalary) await this.logSalary(old.id, num(old.monthlySalary), pay.monthlySalary, user);
    return { id: old.id };
  }

  async toggleStatus(id: string) {
    const employee = await this.withoutLogin(id);
    await this.users.setEmployeeActive({ id }, !employee.isActive);
    return { id, isActive: !employee.isActive };
  }

  /** The person keeps the same record, so the payment history stays with them. */
  async giveLogin(id: string, dto: CreateUserDto, user: Actor) {
    const employee = await this.withoutLogin(id);
    if (!employee.isActive) throw new BadRequestException('Enable this person first.');
    const login = await this.users.createUser({ ...dto, name: employee.name, isActive: true }, user.id);
    const linked = await this.prisma.employee.updateMany({ where: { id, userId: null }, data: { userId: login.id } });
    if (linked.count === 0) {
      await this.prisma.user.delete({ where: { id: login.id } });
      throw new BadRequestException('This person already has a login.');
    }
    return login;
  }

  /** People who were paid before are only disabled, so old months stay complete. */
  async remove(id: string) {
    const employee = await this.withoutLogin(id);
    const [items, advances] = await Promise.all([
      this.prisma.payrollItem.count({ where: { employeeId: id } }),
      this.prisma.salaryAdvance.count({ where: { employeeId: id } }),
    ]);
    if (items + advances > 0) {
      if (employee.isActive) await this.users.setEmployeeActive({ id }, false);
      return { removed: false };
    }
    await this.prisma.employee.delete({ where: { id } });
    return { removed: true };
  }

  parsePay(input: PayInput, user: Actor): { monthlySalary?: number; startedAt?: Date } {
    const hasSalary = input.salary !== undefined && input.salary !== null;
    if ((hasSalary || input.startedOn) && !isOwner(user)) throw new ForbiddenException('Only the owner can enter salaries.');
    return {
      ...(hasSalary ? { monthlySalary: money(input.salary, 'Monthly salary') } : {}),
      ...(input.startedOn ? { startedAt: new Date(`${assertDateKey(input.startedOn, 'Start date')}T12:00:00+03:00`) } : {}),
    };
  }

  private parseName(value: unknown) {
    const name = text(value, 120)?.replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Write the name.');
    return name;
  }

  private async withoutLogin(id: string) {
    const employee = await this.prisma.employee.findUnique({ where: { id } });
    if (!employee) throw new NotFoundException('Staff member not found.');
    if (employee.userId) throw new BadRequestException('This person already has a login.');
    return employee;
  }

  private logSalary(id: string, from: number, to: number, user: Actor) {
    return this.prisma.auditLog.create({
      data: { userId: user.id, action: 'SALARY_CHANGED', entityName: 'EMPLOYEE', entityId: id, oldValue: { salary: from }, newValue: { salary: to } },
    });
  }
}
