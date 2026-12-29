import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { TX_OPTIONS, text } from './finance.util';

/** Categories every restaurant starts with. The name of an untouched one equals its code, which the web app translates. */
const DEFAULT_CODES = ['KITCHEN_SUPPLIES', 'TRANSPORT', 'RENT', 'ELECTRICITY', 'WATER', 'CLEANING', 'MAINTENANCE', 'OTHER'];

@Injectable()
export class CategoriesService {
  constructor(private prisma: PrismaService) {}

  async list() {
    await this.ensureDefaults();
    const rows = await this.prisma.expenseCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { createdAt: 'asc' },
    });
    // The default order first, then the owner's own, and "Other" at the end
    const place = (code: string | null) => (code === 'OTHER' ? 99 : code ? DEFAULT_CODES.indexOf(code) : 50);
    return rows.sort((a, b) => place(a.code) - place(b.code));
  }

  async add(input: { name?: string }) {
    await this.ensureDefaults();
    const { name, key } = this.parseName(input.name);
    const existing = await this.prisma.expenseCategory.findUnique({ where: { key } });
    if (existing?.isActive) throw new ConflictException('This category already exists.');
    // Adding a removed category again brings it back
    if (existing) return this.prisma.expenseCategory.update({ where: { key }, data: { isActive: true } });
    return this.uniqueName(() => this.prisma.expenseCategory.create({ data: { name, key } }));
  }

  /** The new name is also given to the expenses already recorded with this category. */
  async rename(id: string, input: { name?: string }) {
    const { name, key } = this.parseName(input.name);
    return this.uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        const category = await tx.expenseCategory.findUnique({ where: { id } });
        if (!category?.isActive) throw new NotFoundException('Category not found.');
        const taken = await tx.expenseCategory.findUnique({ where: { key } });
        if (taken && taken.id !== id) {
          if (taken.isActive) throw new ConflictException('This category already exists.');
          await tx.expenseCategory.update({ where: { id: taken.id }, data: { key: `${key}#${taken.id}` } });
        }
        await tx.expense.updateMany({ where: { category: category.name, title: category.name }, data: { title: name } });
        await tx.expense.updateMany({ where: { category: category.name }, data: { category: name } });
        return tx.expenseCategory.update({ where: { id }, data: { name, key } });
      }, TX_OPTIONS),
    );
  }

  /** Only hides it from the form. Expenses already recorded keep it. */
  async remove(id: string) {
    if ((await this.prisma.expenseCategory.count({ where: { isActive: true, id: { not: id } } })) === 0) {
      throw new BadRequestException('Keep at least one category.');
    }
    await this.prisma.expenseCategory.updateMany({ where: { id }, data: { isActive: false } });
    return { success: true };
  }

  async ensureDefaults() {
    if ((await this.prisma.expenseCategory.count({ where: { code: { in: DEFAULT_CODES } } })) === DEFAULT_CODES.length) return;
    await this.prisma.expenseCategory.createMany({
      data: DEFAULT_CODES.map((code) => ({ code, name: code, key: code.toLowerCase() })),
      skipDuplicates: true,
    });
  }

  private parseName(input: unknown) {
    const name = text(input, 40)?.replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Write the category name.');
    return { name, key: name.toLowerCase() };
  }

  private async uniqueName<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This category already exists.');
      }
      throw e;
    }
  }
}
