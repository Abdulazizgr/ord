import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** What all stock is worth at this moment. The dashboard and Finance both use it, so they always agree. */
export async function stockValue(db: PrismaService | Prisma.TransactionClient) {
  const balances = await db.inventoryBalance.findMany({
    select: { quantity: true, location: { select: { type: true } }, ingredient: { select: { currentCostPerBaseUnit: true } } },
  });
  let main = 0;
  let kitchen = 0;
  for (const b of balances) {
    const value = Number(b.quantity) * Number(b.ingredient.currentCostPerBaseUnit);
    if (b.location.type === 'MAIN_STORE') main += value;
    else kitchen += value;
  }
  return { main: round2(main), kitchen: round2(kitchen), total: round2(main + kitchen) };
}
