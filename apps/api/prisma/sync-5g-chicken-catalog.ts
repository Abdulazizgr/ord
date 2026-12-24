import { PrismaClient, LocationType } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 Syncing 5G Chicken Menu Categories, Items & Bilingual Stock (production-safe)...');

  const [mainStore, kitchenStore, units] = await Promise.all([
    prisma.inventoryLocation.findUnique({ where: { type: LocationType.MAIN_STORE } }),
    prisma.inventoryLocation.findUnique({ where: { type: LocationType.KITCHEN_STORE } }),
    prisma.unit.findMany(),
  ]);

  const unitBySymbol = (sym: string) =>
    units.find((u) => u.symbol.toLowerCase() === sym.toLowerCase()) || units[0];

  // 1. Ensure Categories
  const ensureCategory = async (id: string, name: string, displayOrder: number) => {
    const existing = await prisma.category.findFirst({
      where: { OR: [{ id }, { name: { equals: name, mode: 'insensitive' } }] },
    });
    if (existing) return existing;
    return prisma.category.create({
      data: { id, name, displayOrder, isActive: true },
    });
  };

  const catBreakfast = await ensureCategory('cat_breakfast_10', 'Breakfast / ቁርስ', 10);
  const catFasting = await ensureCategory('cat_fasting_15', 'Fasting Menu (Food) / የጾም ምግብ', 15);
  const catShakes = await ensureCategory('cat_shakes_120', 'Shakes / ሼክ', 120);
  const catHotDrinks = await ensureCategory('cat_hotdrinks_130', 'Hot Drinks / ትኩስ መጠጦች', 130);
  const catTakeawayBox = await ensureCategory('cat_takeawaybox_170', 'Take away box / የመውሰጃ ሳጥን', 170);

  // 2. Ensure Missing Menu Items (do not overwrite existing items)
  const menuItemsToEnsure: Array<{
    name: string;
    price: number;
    categoryId: string;
    prepSection: string;
  }> = [
    { name: 'Special Egg Sandwich / ስፔሻል እንቁላል ሳንድዊች', price: 550, categoryId: catBreakfast.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Mango Shake / ማንጎ ሼክ', price: 440, categoryId: catShakes.id, prepSection: 'BAR_COFFEE' },
    { name: 'Machine Coffee / የማሽን ቡና', price: 100, categoryId: catHotDrinks.id, prepSection: 'BAR_COFFEE' },

    // Fasting Menu (Food)
    { name: 'Falafel Wrap / ፈላፍል ራፕ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Falafel with Fries / ፈላፍል በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Sambusa with Fries / ሳንቡሳ በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Spring Roll with Fries / ስፕሪንግ ሮል በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Fasting Salad — Avocado Salad / አቮካዶ ሳላድ', price: 700, categoryId: catFasting.id, prepSection: 'COLD_KITCHEN' },
    { name: 'Fasting Salad — Special Salad / ስፔሻል ሳላድ', price: 900, categoryId: catFasting.id, prepSection: 'COLD_KITCHEN' },

    // Take away box
    { name: 'Aluminum Foil / አሉሚኒየም ፎይል', price: 60, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Juice Box / የጁስ ሳጥን', price: 30, categoryId: catTakeawayBox.id, prepSection: 'BAR_COFFEE' },
    { name: 'Burger Box / የበርገር ሳጥን', price: 40, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
    { name: 'Pizza Box / የፒዛ ሳጥን', price: 60, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
  ];

  let addedMenuCount = 0;
  for (const m of menuItemsToEnsure) {
    const baseEn = m.name.split('/')[0].trim();
    const exists = await prisma.menuItem.findFirst({
      where: {
        OR: [
          { name: { equals: m.name, mode: 'insensitive' } },
          { name: { startsWith: baseEn, mode: 'insensitive' } },
        ],
      },
    });
    if (!exists) {
      await prisma.menuItem.create({
        data: {
          name: m.name,
          price: m.price,
          categoryId: m.categoryId,
          prepSection: m.prepSection,
          isAvailable: true,
        },
      });
      addedMenuCount++;
    }
  }

  // 3. Ensure Bilingual Stock Ingredients (preserve all existing balances)
  const stockItems: Array<{ name: string; category: string; unit: 'g' | 'ml' | 'pcs' }> = [
    { name: 'Bakela (Broad Beans) / ባቄላ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Eggs / እንቁላል', category: 'Dairy', unit: 'pcs' },
    { name: 'Black Pepper / ቁንዶ በርበሬ', category: 'Spices & Seasoning', unit: 'g' },
    { name: 'Garlic / ነጭ ሽንኩርት', category: 'Produce', unit: 'g' },
    { name: 'Green Chili / ቃሪያ', category: 'Produce', unit: 'g' },
    { name: 'Cumin / ካሞን', category: 'Spices & Seasoning', unit: 'g' },
    { name: 'Avocado / አቮካዶ', category: 'Produce', unit: 'g' },
    { name: 'Peanuts / ለውዝ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Aja Bread / የአጃ ዳቦ', category: 'Bakery', unit: 'pcs' },
    { name: 'Slice Bread / ስላይስ ዳቦ', category: 'Bakery', unit: 'pcs' },
    { name: 'Mini Bread / ሚኒ ዳቦ', category: 'Bakery', unit: 'pcs' },
    { name: 'Potatoes (Chips) / ድንች (ችብስ)', category: 'Produce', unit: 'g' },
    { name: 'Mayonnaise / ማዮኔዝ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Ketchup / ካቻፕ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Sliced Cheese / ስላይስ ቺዝ', category: 'Dairy', unit: 'g' },
    { name: 'Honey / ማር', category: 'Dry Goods & Grains', unit: 'ml' },
    { name: 'Sugar / ስኳር', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Cinnamon / ቀረፋ', category: 'Spices & Seasoning', unit: 'g' },
    { name: 'Vanilla Extract / ቫኒላ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Strawberry / እንጆሪ', category: 'Produce', unit: 'g' },
    { name: 'Banana / ሙዝ', category: 'Produce', unit: 'pcs' },
    { name: 'Chickpeas (Shumbra) / ሽንብራ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Lentils (Msr) / ምስር', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Canned Tuna / ቱና', category: 'Meat & Poultry', unit: 'pcs' },
    { name: 'Chicken Leg / የዶሮ እግር', category: 'Meat & Poultry', unit: 'pcs' },
    { name: 'Chicken Wings / የዶሮ ክንፍ', category: 'Meat & Poultry', unit: 'pcs' },
    { name: 'Olives / ዘይቱን', category: 'Produce', unit: 'g' },
    { name: 'Tomato Sauce / የቲማቲም ሶስ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'BBQ Sauce / ቢቢኪው ሶስ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Chili Sauce / ቺሊ ሶስ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Honey Mustard Sauce / ሃኒ መስተርድ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Pesto Sauce / ፔስቶ ሶስ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Creamy Alfredo Sauce / ክሪሚ ሶስ', category: 'Spices & Seasoning', unit: 'ml' },
    { name: 'Lettuce / ሰላጣ ቅጠል', category: 'Produce', unit: 'g' },
    { name: 'Carrot / ካሮት', category: 'Produce', unit: 'g' },
    { name: 'Cucumber / ኪያር', category: 'Produce', unit: 'g' },
    { name: 'Kidney Beans (Boleke) / ቦሎቄ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Sweet Corn (Beqolo) / በቆሎ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Ham / ሃም', category: 'Meat & Poultry', unit: 'g' },
    { name: 'Papaya / ፓፓያ', category: 'Produce', unit: 'g' },
    { name: 'Mango / ማንጎ', category: 'Produce', unit: 'g' },
    { name: 'Watermelon / ሀብሀብ', category: 'Produce', unit: 'g' },
    { name: 'Orange / ብርቱካን', category: 'Produce', unit: 'g' },
    { name: 'Pineapple / አናናስ', category: 'Produce', unit: 'g' },
    { name: 'Lemon / ሎሚ', category: 'Produce', unit: 'g' },
    { name: 'Fresh Mint / ናና', category: 'Produce', unit: 'g' },
    { name: 'Ginger / ዝንጅብል', category: 'Produce', unit: 'g' },
    { name: 'Flaxseed (Telba) / ተልባ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Dates (Temer) / ተምር', category: 'Dry Goods & Grains', unit: 'pcs' },
    { name: 'Peanut Butter (Lewz Kibe) / የለውዝ ቅቤ', category: 'Dry Goods & Grains', unit: 'g' },
    { name: 'Vimto Syrup / ቪምቶ', category: 'Beverage & Syrups', unit: 'ml' },
    { name: 'Ice Cubes / በረዶ', category: 'Beverage & Syrups', unit: 'g' },
    { name: 'Ambo Mineral Water / አምቦ ውሃ', category: 'Beverage & Syrups', unit: 'pcs' },
    { name: 'Aluminum Foil / አሉሚኒየም ፎይል', category: 'Packaging & Supplies', unit: 'pcs' },
    { name: 'Takeaway Juice Box / የጁስ ሳጥን', category: 'Packaging & Supplies', unit: 'pcs' },
    { name: 'Takeaway Burger Box / የበርገር ሳጥን', category: 'Packaging & Supplies', unit: 'pcs' },
    { name: 'Takeaway Pizza Box / የፒዛ ሳጥን', category: 'Packaging & Supplies', unit: 'pcs' },
  ];

  let addedStockCount = 0;
  for (const s of stockItems) {
    const baseEn = s.name.split('/')[0].split('(')[0].trim();
    const exists = await prisma.ingredient.findFirst({
      where: {
        OR: [
          { name: { equals: s.name, mode: 'insensitive' } },
          { name: { startsWith: baseEn, mode: 'insensitive' } },
        ],
      },
    });
    if (!exists) {
      const u = unitBySymbol(s.unit);
      const skuBase = baseEn.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 14);
      const sku = `ING-${skuBase}-${Date.now().toString().slice(-4)}-${addedStockCount + 1}`;
      const created = await prisma.ingredient.create({
        data: {
          name: s.name,
          sku,
          category: s.category,
          baseUnitId: u.id,
          currentCostPerBaseUnit: 0,
          reorderThresholdMain: s.unit === 'pcs' ? 20 : 1000,
          reorderThresholdKitchen: s.unit === 'pcs' ? 5 : 200,
          isActive: true,
        },
      });
      if (mainStore) {
        await prisma.inventoryBalance.create({
          data: { locationId: mainStore.id, ingredientId: created.id, quantity: 0 },
        });
      }
      if (kitchenStore) {
        await prisma.inventoryBalance.create({
          data: { locationId: kitchenStore.id, ingredientId: created.id, quantity: 0 },
        });
      }
      addedStockCount++;
    }
  }

  console.log(`✅ Sync complete: added ${addedMenuCount} menu item(s) and ${addedStockCount} bilingual stock item(s). All existing balances preserved.`);
}

main()
  .catch((err) => {
    console.error('❌ Sync failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
