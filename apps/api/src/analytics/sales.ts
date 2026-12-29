import { Prisma } from '@prisma/client';

const num = (v: Prisma.Decimal | null | undefined) => Number(v ?? 0);

/** Orders that count as sales. */
export const SOLD: Prisma.OrderWhereInput = {
  status: { not: 'CANCELLED' },
  OR: [{ paymentStatus: 'PAID' }, { status: 'COMPLETED' }],
};

/** Tips belong to the staff, so they are never part of sales. */
export const orderSales = (o: { totalAmount: Prisma.Decimal; tip: Prisma.Decimal }) => num(o.totalAmount) - num(o.tip);

export const costSelect = {
  directIngredient: { select: { currentCostPerBaseUnit: true } },
  recipe: {
    select: {
      yieldPortions: true,
      ingredients: { select: { quantity: true, ingredient: { select: { currentCostPerBaseUnit: true } } } },
    },
  },
} satisfies Prisma.MenuItemSelect;

type Costed = {
  costAtSale: Prisma.Decimal | null;
  menuItem: {
    directIngredient: { currentCostPerBaseUnit: Prisma.Decimal } | null;
    recipe: {
      yieldPortions: Prisma.Decimal;
      ingredients: { quantity: Prisma.Decimal; ingredient: { currentCostPerBaseUnit: Prisma.Decimal } }[];
    } | null;
  };
};

/** Cost of one portion: the cost saved at the sale, or today's recipe cost if none was saved. */
export function portionCost(item: Costed): number {
  const saved = num(item.costAtSale);
  if (saved > 0) return saved;
  const { recipe, directIngredient } = item.menuItem;
  if (recipe?.ingredients.length) {
    const sum = recipe.ingredients.reduce((s, r) => s + num(r.quantity) * num(r.ingredient.currentCostPerBaseUnit), 0);
    return sum / (num(recipe.yieldPortions) || 1);
  }
  return num(directIngredient?.currentCostPerBaseUnit);
}
