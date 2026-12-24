import { Injectable, BadRequestException, NotFoundException, ForbiddenException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import {
  LocationType,
  TransferStatus,
  InventoryTransactionType,
} from '@cafe/shared-types';
import { EventsGateway } from '../events/events.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class InventoryService implements OnModuleInit {
  private recentWastageSubmissions = new Map<string, { timestamp: number; promise: Promise<any> }>();

  constructor(
    private prisma: PrismaService,
    private eventsGateway: EventsGateway,
    private notificationsService: NotificationsService,
  ) {}

  async onModuleInit() {
    // Run production-safe idempotent catalog & bilingual stock sync in background on startup
    this.syncFiveGChickenCatalogSafely().catch((err) => {
      console.error('5G Chicken catalog startup sync warning:', err?.message || err);
    });
  }

  async syncFiveGChickenCatalogSafely() {
    const [mainStore, kitchenStore, units] = await Promise.all([
      this.prisma.inventoryLocation.findUnique({ where: { type: LocationType.MAIN_STORE } }),
      this.prisma.inventoryLocation.findUnique({ where: { type: LocationType.KITCHEN_STORE } }),
      this.prisma.unit.findMany(),
    ]);
    if (!units.length) return;

    const unitBySymbol = (sym: string) =>
      units.find((u) => u.symbol.toLowerCase() === sym.toLowerCase()) || units[0];

    const ensureCategory = async (id: string, name: string, displayOrder: number, aliases: string[] = []) => {
      try {
        const existing = await this.prisma.category.findFirst({
          where: {
            OR: [
              { id },
              { name: { equals: name, mode: 'insensitive' } },
              ...aliases.map((a) => ({ name: { equals: a, mode: 'insensitive' as const } })),
            ],
          },
        });
        if (existing) {
          if (existing.name !== name || existing.displayOrder !== displayOrder || !existing.isActive) {
            const nameConflict = await this.prisma.category.findFirst({
              where: { name: { equals: name, mode: 'insensitive' }, id: { not: existing.id } },
            });
            if (nameConflict) return nameConflict;
            return await this.prisma.category.update({
              where: { id: existing.id },
              data: { name, displayOrder, isActive: true },
            });
          }
          return existing;
        }
        return await this.prisma.category.create({
          data: { id, name, displayOrder, isActive: true },
        });
      } catch (e: any) {
        console.error(`Category sync warning (${name}):`, e?.message || e);
        return await this.prisma.category.findFirst({
          where: { OR: [{ id }, { name: { equals: name, mode: 'insensitive' } }] },
        });
      }
    };

    const catBreakfast = await ensureCategory('cat_breakfast_10', 'Breakfast / ቁርስ', 10);
    const catFasting = await ensureCategory('cat_fasting_15', 'Fasting Menu (Food)', 15, ['Fasting Menu (Food) / የጾም ምግብ']);
    const catPizza = await ensureCategory('cat_pizza_30', 'Pizza', 20, ['Pizza / ፒዛ']);
    const catPizzaExtras = await ensureCategory('cat_pizza_extras_35', 'Pizza Extras', 25);
    const catBurgers = await ensureCategory('cat_burger_20', 'Burgers', 30, ['Burger / በርገር']);
    const catBurgerExtras = await ensureCategory('cat_burger_extras_25', 'Burger Extras', 35);
    const catClub = await ensureCategory('cat_clubsandwich_40', 'Club Sandwiches & Sandwiches', 40, ['Club Sandwich / ክለብ ሳንድዊች']);
    const catWraps = await ensureCategory('cat_wrap_50', 'Wraps', 50, ['Wrap / ራፕ']);
    const catChicken = await ensureCategory('cat_chicken_60', 'Chicken', 60, ['Chicken / ዶሮ']);
    const catSalads = await ensureCategory('cat_salad_70', 'Salads', 70, ['Salad / ሰላጣ']);
    const catPasta = await ensureCategory('cat_pasta_80', 'Pasta', 80, ['Pasta / ፓስታ']);
    const catJuices = await ensureCategory('cat_juices_110', 'Fresh Juices & Fruit Bowls', 90, ['Juices / ጁስ']);
    const catShakes = await ensureCategory('cat_shakes_120', 'Shakes', 100, ['Shakes / ሼክ']);
    const catMojitos = await ensureCategory('cat_mojito_90', 'Mojitos', 110, ['Mojito / ሞሂቶ']);
    const catSoftDrinks = await ensureCategory('cat_softdrinks_100', 'Soft Drinks & Water', 120, ['Soft Drinks / ለስላሳ መጠጦች']);
    const catHotDrinks = await ensureCategory('cat_hotdrinks_130', 'Hot Drinks / ትኩስ መጠጦች', 130);
    const catDesserts = await ensureCategory('cat_desserts_150', 'Desserts', 150, ['Desserts / ጣፋጮች']);
    const catDessertsKg = await ensureCategory('cat_dessertskg_160', 'Desserts (Per Kg)', 160, ['Desserts / KG']);
    const catTakeawayBox = await ensureCategory('cat_takeawaybox_170', 'Take Away Box', 170, ['Take away box / የመውሰጃ ሳጥን', 'Take away box']);

    // Deactivate empty placeholder categories ('new', 'Add-ons') if they have 0 active menu items
    const emptyPlaceholders = await this.prisma.category.findMany({
      where: {
        name: { in: ['new', 'Add-ons'], mode: 'insensitive' },
        isActive: true,
      },
      include: { _count: { select: { menuItems: { where: { isAvailable: true } } } } },
    });
    for (const ph of emptyPlaceholders) {
      if (ph._count.menuItems === 0) {
        await this.prisma.category.update({ where: { id: ph.id }, data: { isActive: false } });
      }
    }

    const menuItemsToEnsure = [
      { name: 'Special Egg Sandwich / ስፔሻል እንቁላል ሳንድዊች', price: 550, categoryId: catBreakfast.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Mango Shake / ማንጎ ሼክ', price: 440, categoryId: catShakes.id, prepSection: 'BAR_COFFEE' },
      { name: 'Machine Coffee / የማሽን ቡና', price: 100, categoryId: catHotDrinks.id, prepSection: 'BAR_COFFEE' },

      // Fasting Menu (Food) (6)
      { name: 'Falafel Wrap / ፈላፍል ራፕ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Falafel with Fries / ፈላፍል በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Sambusa with Fries / ሳንቡሳ በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Spring Roll with Fries / ስፕሪንግ ሮል በችብስ', price: 500, categoryId: catFasting.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Fasting Salad — Avocado Salad / አቮካዶ ሳላድ', price: 700, categoryId: catFasting.id, prepSection: 'COLD_KITCHEN' },
      { name: 'Fasting Salad — Special Salad / ስፔሻል ሳላድ', price: 900, categoryId: catFasting.id, prepSection: 'COLD_KITCHEN' },

      // Pizza Extras (5)
      { name: 'Boiled Egg (Pizza Extra) / የተቀቀለ እንቁላል', price: 60, categoryId: catPizzaExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Chili (Pizza Extra) / ቃሪያ', price: 60, categoryId: catPizzaExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Mozzarella Cheese (Pizza Extra) / ሞዛሬላ ቺዝ', price: 180, categoryId: catPizzaExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Tuna (Pizza Extra) / ቱና', price: 180, categoryId: catPizzaExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Chicken (Pizza Extra) / ዶሮ', price: 300, categoryId: catPizzaExtras.id, prepSection: 'HOT_KITCHEN' },

      // Burger Extras (4)
      { name: 'Fried Egg (Burger Extra) / የተጠበሰ እንቁላል', price: 60, categoryId: catBurgerExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Ketchup (Burger Extra) / ካቻፕ', price: 60, categoryId: catBurgerExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Mayonnaise (Burger Extra) / ማዮኔዝ', price: 80, categoryId: catBurgerExtras.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Sliced Cheese (Burger Extra) / ስላይስ ቺዝ', price: 60, categoryId: catBurgerExtras.id, prepSection: 'HOT_KITCHEN' },

      // Fresh Juices & Fruit Bowls missing items
      { name: 'Orange Juice / የብርቱካን ጁስ', price: 400, categoryId: catJuices.id, prepSection: 'BAR_COFFEE' },
      { name: 'Fruit Salad Bowl (Fruit Punch) / የፍራፍሬ ሳላድ', price: 500, categoryId: catJuices.id, prepSection: 'BAR_COFFEE' },
      { name: 'Protein Juice / ፕሮቲን ጁስ', price: 600, categoryId: catJuices.id, prepSection: 'BAR_COFFEE' },

      // Soft Drinks & Water (90 ETB canned/regular Soft Drink separate from 100 ETB Bottle Soft Drink)
      { name: 'Soft Drink / ለስላሳ መጠጥ', price: 90, categoryId: catSoftDrinks.id, prepSection: 'BAR_COFFEE' },

      // Take Away Box (4)
      { name: 'Aluminum Foil / አሉሚኒየም ፎይል', price: 60, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Juice Box / የጁስ ሳጥን', price: 30, categoryId: catTakeawayBox.id, prepSection: 'BAR_COFFEE' },
      { name: 'Burger Box / የበርገር ሳጥን', price: 40, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
      { name: 'Pizza Box / የፒዛ ሳጥን', price: 60, categoryId: catTakeawayBox.id, prepSection: 'HOT_KITCHEN' },
    ];

    for (const m of menuItemsToEnsure) {
      try {
        if (!m.categoryId) continue;
        const baseEn = m.name.split('/')[0].trim();
        const exists = await this.prisma.menuItem.findFirst({
          where: {
            OR: [
              { name: { equals: m.name, mode: 'insensitive' } },
              { name: { equals: baseEn, mode: 'insensitive' } },
              { name: { startsWith: `${baseEn} /`, mode: 'insensitive' } },
            ],
          },
        });
        if (!exists) {
          await this.prisma.menuItem.create({
            data: {
              name: m.name,
              price: m.price,
              categoryId: m.categoryId,
              prepSection: m.prepSection as any,
              isAvailable: true,
            },
          });
        }
      } catch (e: any) {
        console.error(`Menu item sync warning (${m.name}):`, e?.message || e);
      }
    }

    // Safely fix common spelling mistakes on owner-added ingredients without touching quantities
    const typoFixes: Array<[string, string]> = [
      ['chipse', 'Potatoes (Chips) / ድንች (ችብስ)'],
      ['dench', 'Potatoes (Chips) / ድንች (ችብስ)'],
      ['dinich', 'Potatoes (Chips) / ድንች (ችብስ)'],
      ['kachap', 'Ketchup / ካቻፕ'],
      ['vanlial', 'Vanilla Extract / ቫኒላ'],
      ['shenkurt', 'Red Onions / ቀይ ሽንኩርት'],
      ['timatim', 'Plum Tomatoes (Fresh) / ቲማቲም'],
      ['qariya', 'Green Chili / ቃሪያ'],
      ['chawu', 'Sea Salt / ጨው'],
      ['kerfa', 'Cinnamon / ቀረፋ'],
      ['duket', 'High-Grade Pizza Flour / ዱቄት'],
      ['enkulal', 'Eggs / እንቁላል'],
      ['vinto', 'Vimto Syrup / ቪምቶ'],
      ['habhab', 'Watermelon / ሀብሀብ'],
      ['ananas', 'Pineapple / አናናስ'],
    ];

    for (const [typo, fixedName] of typoFixes) {
      const wrong = await this.prisma.ingredient.findFirst({
        where: { name: { equals: typo, mode: 'insensitive' } },
      });
      if (wrong) {
        const alreadyRight = await this.prisma.ingredient.findFirst({
          where: { name: { equals: fixedName, mode: 'insensitive' } },
        });
        if (!alreadyRight) {
          await this.prisma.ingredient.update({
            where: { id: wrong.id },
            data: { name: fixedName },
          });
        }
      }
    }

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

    let idx = 0;
    for (const s of stockItems) {
      idx++;
      const baseEn = s.name.split('/')[0].split('(')[0].trim();
      const exists = await this.prisma.ingredient.findFirst({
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
        const sku = `ING-${skuBase}-${Date.now().toString().slice(-4)}-${idx}`;
        const created = await this.prisma.ingredient.create({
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
          await this.prisma.inventoryBalance.create({
            data: { locationId: mainStore.id, ingredientId: created.id, quantity: 0 },
          });
        }
        if (kitchenStore) {
          await this.prisma.inventoryBalance.create({
            data: { locationId: kitchenStore.id, ingredientId: created.id, quantity: 0 },
          });
        }
      }
    }

    // 4. Pre-classify unmeasured items as Non-Countable (only if not yet manually set)
    const [allIngs, existingMetaMap] = await Promise.all([
      this.prisma.ingredient.findMany({ where: { isActive: true }, include: { baseUnit: true } }),
      this.getIngredientMetaMap(),
    ]);
    const nonCountablePrefixes = [
      'black pepper', 'garlic', 'green chili', 'cumin', 'sea salt', 'extra virgin olive oil',
      'mayonnaise', 'ketchup', 'tomato sauce', 'bbq sauce', 'chili sauce', 'honey mustard',
      'pesto sauce', 'creamy alfredo', 'honey', 'sugar', 'cinnamon', 'vanilla',
      'lettuce', 'carrot', 'cucumber', 'olives', 'avocado', 'peanuts', 'red onions',
      'plum tomatoes', 'papaya', 'mango', 'watermelon', 'orange', 'pineapple',
      'lemon', 'fresh mint', 'ginger', 'flaxseed', 'peanut butter', 'vimto', 'ice cubes', 'lentils',
    ];
    const sysUserId = await this.resolveSystemUserId();
    for (const ing of allIngs) {
      if (existingMetaMap.has(ing.id)) continue;
      const lower = ing.name.toLowerCase();
      if (nonCountablePrefixes.some((p) => lower.includes(p))) {
        await this.setIngredientMeta(ing.id, { isCountable: false, manualLowStockFlag: false }, sysUserId);
      }
    }

    // 5. Auto-create missing Recipes from the Complete Menu (countable exact grams/pcs + non-countable reference)
    const findIng = (kw: string) => {
      const aliases: Record<string, string[]> = {
        'premium minced beef': ['premium minced beef', 'fresh ground beef', 'ground beef', 'beef'],
        'plum tomatoes': ['plum tomatoes', 'fresh plum tomatoes', 'tomato'],
        'pizza flour': ['pizza flour', 'high-grade pizza flour', 'flour', 'duket'],
        'whole fresh milk': ['whole fresh milk', 'fresh milk', 'milk'],
        'arabica coffee': ['arabica coffee', 'coffee beans', 'coffee'],
        'brioche burger buns': ['brioche burger buns', 'burger buns', 'burger bun'],
        'extra virgin olive oil': ['extra virgin olive oil', 'olive oil'],
      };
      const kws = aliases[kw.toLowerCase()] || [kw.toLowerCase()];
      for (const k of kws) {
        const hit = allIngs.find((i) => i.name.toLowerCase().includes(k));
        if (hit) return hit;
      }
      return undefined;
    };

    const recipeSpecs: Array<{ dish: string; items: Array<[string, number]> }> = [
      { dish: 'Foul Special', items: [['Bakela', 150], ['Eggs', 1], ['Black Pepper', 1], ['Garlic', 1], ['Green Chili', 1], ['Red Onions', 1], ['Plum Tomatoes', 1], ['Cumin', 1], ['Olive Oil', 1], ['Avocado', 1]] },
      { dish: 'Foul', items: [['Bakela', 150], ['Black Pepper', 1], ['Garlic', 1], ['Green Chili', 1], ['Red Onions', 1], ['Plum Tomatoes', 1], ['Cumin', 1], ['Olive Oil', 1], ['Avocado', 1], ['Peanuts', 1]] },
      { dish: 'Scrambled Egg with Meat', items: [['Eggs', 1], ['Premium Minced Beef', 40], ['Aja Bread', 2], ['Red Onions', 1], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Olive Oil', 1]] },
      { dish: 'Scrambled Egg', items: [['Eggs', 3], ['Aja Bread', 2], ['Olive Oil', 1]] },
      { dish: 'Special Egg Sandwich', items: [['Eggs', 2], ['Aja Bread', 1], ['Potatoes', 100], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Mayonnaise', 1], ['Ketchup', 1]] },
      { dish: 'Egg Sandwich', items: [['Eggs', 2], ['Aja Bread', 1], ['Potatoes', 100], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Mayonnaise', 1], ['Ketchup', 1]] },
      { dish: 'Special Omelet', items: [['Premium Minced Beef', 40], ['Sliced Cheese', 30], ['Eggs', 2], ['Slice Bread', 3], ['Sea Salt', 1], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Ketchup', 1]] },
      { dish: 'Omelet with Cheese', items: [['Sliced Cheese', 30], ['Eggs', 2], ['Slice Bread', 3], ['Sea Salt', 1], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Ketchup', 1]] },
      { dish: 'Omelet', items: [['Eggs', 2], ['Slice Bread', 3], ['Sea Salt', 1], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Ketchup', 1]] },
      { dish: 'Chechebsa with Egg', items: [['Eggs', 1], ['Pizza Flour', 150], ['Cinnamon', 1], ['Sea Salt', 1], ['Sugar', 1], ['Honey', 1]] },
      { dish: 'Chechebsa with Honey', items: [['Pizza Flour', 150], ['Cinnamon', 1], ['Sea Salt', 1], ['Sugar', 1], ['Honey', 1]] },
      { dish: 'Fetira with Egg', items: [['Eggs', 2], ['Pizza Flour', 300], ['Cinnamon', 1], ['Sea Salt', 1], ['Sugar', 1], ['Honey', 1]] },
      { dish: 'Fetira with Honey', items: [['Pizza Flour', 300], ['Cinnamon', 1], ['Sea Salt', 1], ['Sugar', 1], ['Honey', 1]] },
      { dish: 'Avocado Toast', items: [['Slice Bread', 4], ['Avocado', 1], ['Green Chili', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Black Pepper', 1]] },
      { dish: 'Beef & Cheese Sandwich', items: [['Aja Bread', 1], ['Premium Minced Beef', 50], ['Sliced Cheese', 50], ['Potatoes', 100], ['Mayonnaise', 1], ['Ketchup', 1]] },
      { dish: 'French Toast', items: [['Whole Fresh Milk', 60], ['Eggs', 2], ['Slice Bread', 4], ['Vanilla', 1], ['Honey', 1], ['Strawberry', 1], ['Banana', 1]] },
      { dish: 'Pancake', items: [['Whole Fresh Milk', 60], ['Eggs', 2], ['Strawberry', 2], ['Banana', 1], ['Pizza Flour', 25], ['Vanilla', 1], ['Honey', 1]] },
      // Fasting Menu
      { dish: 'Falafel Wrap', items: [['Chickpeas', 120], ['Pizza Flour', 150], ['Potatoes', 100]] },
      { dish: 'Falafel with Fries', items: [['Chickpeas', 120], ['Potatoes', 150]] },
      { dish: 'Sambusa with Fries', items: [['Potatoes', 150], ['Lentils', 1], ['Pizza Flour', 100]] },
      { dish: 'Spring Roll with Fries', items: [['Potatoes', 150]] },
      // Pizza
      { dish: 'House Special Pizza', items: [['Chicken Breast', 30], ['Eggs', 1], ['Premium Minced Beef', 65], ['Mozzarella Cheese', 160], ['Pizza Flour', 300], ['Tomato Sauce', 1], ['Olives', 1]] },
      { dish: 'Tuna Pizza', items: [['Canned Tuna', 0.5], ['Mozzarella Cheese', 160], ['Pizza Flour', 300], ['Tomato Sauce', 1]] },
      { dish: 'Chicken Pizza', items: [['Chicken Breast', 60], ['Mozzarella Cheese', 160], ['Pizza Flour', 300], ['Tomato Sauce', 1]] },
      { dish: 'Meat Pizza', items: [['Premium Minced Beef', 60], ['Mozzarella Cheese', 160], ['Pizza Flour', 300], ['Tomato Sauce', 1]] },
      { dish: 'Pizza Margherita', items: [['Mozzarella Cheese', 160], ['Pizza Flour', 300], ['Tomato Sauce', 1]] },
      { dish: 'Fasting Special Pizza', items: [['Canned Tuna', 0.5], ['Pizza Flour', 300], ['Tomato Sauce', 1], ['Olives', 1]] },
      { dish: 'Fasting Tuna Pizza', items: [['Canned Tuna', 1], ['Pizza Flour', 300], ['Tomato Sauce', 1]] },
      { dish: 'Fasting Vegetable Pizza', items: [['Pizza Flour', 300], ['Tomato Sauce', 1], ['Olive Oil', 1]] },
      // Burgers
      { dish: '5G Chicken Special Burger', items: [['Premium Minced Beef', 200], ['Sliced Cheese', 50], ['Eggs', 1], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Mayonnaise', 1], ['Plum Tomatoes', 1], ['Red Onions', 1], ['Lettuce', 1]] },
      { dish: 'Texas Style BBQ Burger', items: [['Premium Minced Beef', 200], ['Sliced Cheese', 50], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['BBQ Sauce', 1], ['Mayonnaise', 1]] },
      { dish: 'Spicy Burger', items: [['Premium Minced Beef', 200], ['Sliced Cheese', 50], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Chili Sauce', 1], ['Mayonnaise', 1]] },
      { dish: 'Junky Burger', items: [['Premium Minced Beef', 300], ['Sliced Cheese', 75], ['Eggs', 2], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Double Beef Burger', items: [['Premium Minced Beef', 200], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Double Cheese Burger', items: [['Premium Minced Beef', 200], ['Sliced Cheese', 50], ['Brioche Burger Buns', 1], ['Potatoes', 100]] },
      { dish: 'Cheese Burger', items: [['Premium Minced Beef', 100], ['Sliced Cheese', 25], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Beef Burger', items: [['Premium Minced Beef', 100], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Special Chicken Burger', items: [['Chicken Breast', 220], ['Sliced Cheese', 50], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Honey Mustard', 1], ['Mayonnaise', 1]] },
      { dish: 'Chicken Burger', items: [['Chicken Breast', 110], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Honey Mustard', 1], ['Mayonnaise', 1]] },
      { dish: 'Fasting Burger', items: [['Chickpeas', 110], ['Brioche Burger Buns', 1], ['Potatoes', 100], ['Ketchup', 1]] },
      { dish: 'Slider Burger', items: [['Mini Bread', 3], ['Sliced Cheese', 13], ['Premium Minced Beef', 150], ['Ham', 13], ['Potatoes', 100], ['Mayonnaise', 1]] },
      // Club Sandwiches & Sandwiches
      { dish: 'Special Club Sandwich', items: [['Premium Minced Beef', 40], ['Chicken Breast', 30], ['Eggs', 1], ['Slice Bread', 6], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Chicken Club Sandwich', items: [['Chicken Breast', 60], ['Eggs', 1], ['Slice Bread', 6], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Tuna Club Sandwich', items: [['Canned Tuna', 1], ['Eggs', 1], ['Slice Bread', 6], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Beef Club Sandwich', items: [['Premium Minced Beef', 80], ['Eggs', 1], ['Slice Bread', 6], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Fasting Tuna Club Sandwich', items: [['Canned Tuna', 1], ['Slice Bread', 6], ['Potatoes', 100], ['Ketchup', 1]] },
      { dish: 'Chicken Sandwich', items: [['Chicken Breast', 120], ['Sliced Cheese', 50], ['Aja Bread', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Steak Sandwich', items: [['Premium Minced Beef', 80], ['Sliced Cheese', 50], ['Aja Bread', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Tuna Sandwich', items: [['Canned Tuna', 1], ['Sliced Cheese', 50], ['Aja Bread', 1], ['Potatoes', 100], ['Mayonnaise', 1]] },
      { dish: 'Avocado Sandwich', items: [['Aja Bread', 1], ['Potatoes', 100], ['Avocado', 1], ['Ketchup', 1]] },
      // Wraps
      { dish: 'Special Wrap', items: [['Premium Minced Beef', 40], ['Chicken Breast', 40], ['Eggs', 1], ['Sliced Cheese', 50], ['Pizza Flour', 150], ['Potatoes', 100]] },
      { dish: 'Chicken Wrap', items: [['Chicken Breast', 80], ['Sliced Cheese', 50], ['Pizza Flour', 150], ['Potatoes', 100]] },
      { dish: 'Tuna Wrap', items: [['Canned Tuna', 1], ['Sliced Cheese', 50], ['Pizza Flour', 150], ['Potatoes', 100]] },
      { dish: 'Beef Wrap', items: [['Premium Minced Beef', 80], ['Sliced Cheese', 50], ['Pizza Flour', 150], ['Potatoes', 100]] },
      { dish: 'Fasting Tuna Wrap', items: [['Canned Tuna', 1], ['Pizza Flour', 150], ['Potatoes', 100], ['Ketchup', 1]] },
      { dish: 'Fasting Vegetable Wrap', items: [['Pizza Flour', 150], ['Potatoes', 100], ['Ketchup', 1]] },
      // Chicken
      { dish: 'Chicken Nuggets', items: [['Chicken Breast', 200], ['Potatoes', 100], ['Eggs', 1], ['Pizza Flour', 200]] },
      { dish: 'Crispy Chicken Strips', items: [['Chicken Breast', 150], ['Eggs', 1], ['Potatoes', 100]] },
      { dish: 'Crispy Fried Chicken Leg (2 pcs)', items: [['Chicken Leg', 2], ['Eggs', 1], ['Potatoes', 100]] },
      { dish: 'Crispy Fried Chicken Leg (1 pc)', items: [['Chicken Leg', 1], ['Eggs', 1], ['Potatoes', 100]] },
      { dish: 'Chicken Leg with Honey BBQ Sauce', items: [['Chicken Leg', 1], ['Eggs', 1], ['Potatoes', 100], ['BBQ Sauce', 1]] },
      { dish: 'Chicken Wings with Honey BBQ Sauce', items: [['Chicken Wings', 2], ['Eggs', 1], ['Potatoes', 100], ['BBQ Sauce', 1]] },
      { dish: 'Chicken Wings', items: [['Chicken Wings', 2], ['Potatoes', 100]] },
      { dish: 'Chicken Special Combo', items: [['Chicken Leg', 1], ['Chicken Wings', 1], ['Chicken Breast', 75], ['Eggs', 1], ['Potatoes', 100]] },
      // Salads
      { dish: 'Special Salad', items: [['Chicken Breast', 80], ['Canned Tuna', 0.25], ['Kidney Beans', 50], ['Chickpeas', 30], ['Sweet Corn', 30], ['Aja Bread', 2]] },
      { dish: 'Fasting Special Salad', items: [['Kidney Beans', 50], ['Chickpeas', 30], ['Sweet Corn', 30], ['Aja Bread', 2], ['Avocado', 1]] },
      { dish: 'Tuna Salad', items: [['Canned Tuna', 0.5], ['Aja Bread', 2]] },
      { dish: 'Chicken Salad', items: [['Chicken Breast', 80], ['Aja Bread', 2]] },
      { dish: 'Avocado Salad', items: [['Aja Bread', 2], ['Avocado', 1]] },
      { dish: 'Normal Salad', items: [['Aja Bread', 2], ['Kidney Beans', 50]] },
      // Pasta
      { dish: 'Tomato Pasta with Meat', items: [['Pasta', 120], ['Premium Minced Beef', 40], ['Aja Bread', 2], ['Tomato Sauce', 1]] },
      { dish: 'Tomato Pasta', items: [['Pasta', 120], ['Aja Bread', 2], ['Tomato Sauce', 1]] },
      { dish: 'Veggie Pasta', items: [['Pasta', 120], ['Aja Bread', 2]] },
      { dish: 'Tuna Pasta', items: [['Pasta', 120], ['Canned Tuna', 0.5], ['Aja Bread', 2], ['Tomato Sauce', 1]] },
      { dish: 'Arrabbiata Pasta', items: [['Pasta', 120], ['Aja Bread', 2], ['Tomato Sauce', 1], ['Chili Sauce', 1]] },
      { dish: 'Arabiyata Pasta', items: [['Pasta', 120], ['Aja Bread', 2], ['Tomato Sauce', 1], ['Chili Sauce', 1]] },
      { dish: 'Alfredo Pasta with Chicken', items: [['Pasta', 120], ['Chicken Breast', 40], ['Aja Bread', 2], ['Creamy Alfredo', 1]] },
      { dish: 'Alfredo Pasta', items: [['Pasta', 120], ['Pizza Flour', 5], ['Aja Bread', 2], ['Creamy Alfredo', 1]] },
      { dish: 'Pesto Pasta', items: [['Pasta', 120], ['Aja Bread', 2], ['Pesto Sauce', 1]] },
      // Fasting Salads, Juices, Shakes, Mojitos
      { dish: 'Fasting Salad — Avocado Salad', items: [['Aja Bread', 2], ['Avocado', 1], ['Lettuce', 1], ['Plum Tomatoes', 1]] },
      { dish: 'Fasting Salad — Special Salad', items: [['Kidney Beans', 50], ['Chickpeas', 30], ['Sweet Corn', 30], ['Aja Bread', 2], ['Avocado', 1]] },
      { dish: 'Avocado Juice', items: [['Avocado', 1]] },
      { dish: 'Papaya Juice', items: [['Papaya', 1]] },
      { dish: 'Mango Juice', items: [['Mango', 1]] },
      { dish: 'Strawberry Juice', items: [['Strawberry', 1]] },
      { dish: 'Watermelon Juice', items: [['Watermelon', 1]] },
      { dish: 'Orange Juice', items: [['Orange', 1]] },
      { dish: 'Pineapple Juice', items: [['Pineapple', 1]] },
      { dish: 'Lemon Mint Juice', items: [['Lemon', 1], ['Fresh Mint', 1]] },
      { dish: 'Special Juice', items: [['Strawberry', 1], ['Vimto', 1], ['Avocado', 1], ['Papaya', 1], ['Banana', 1]] },
      { dish: 'Fruit Salad Bowl', items: [['Pineapple', 1], ['Strawberry', 1], ['Banana', 1], ['Papaya', 1], ['Avocado', 1], ['Watermelon', 1], ['Vimto', 1]] },
      { dish: 'Banana Shake', items: [['Banana', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Strawberry Shake', items: [['Strawberry', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Avocado Shake', items: [['Avocado', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Mango Shake', items: [['Mango', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Mocha Shake', items: [['Arabica Coffee', 10], ['Whole Fresh Milk', 150]] },
      { dish: 'Flaxseed Shake', items: [['Flaxseed', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Classic Mojito', items: [['Lemon', 1], ['Fresh Mint', 1], ['Pineapple', 1], ['Cinnamon', 1], ['Honey', 1], ['Ice Cubes', 1]] },
      { dish: 'Lemon Mint Mojito', items: [['Lemon', 1], ['Fresh Mint', 1], ['Honey', 1], ['Ice Cubes', 1]] },
      { dish: 'Pineapple Mojito', items: [['Pineapple', 1], ['Lemon', 1], ['Fresh Mint', 1], ['Ice Cubes', 1]] },
      { dish: 'Watermelon Mojito', items: [['Watermelon', 1], ['Honey', 1], ['Lemon', 1], ['Fresh Mint', 1], ['Ice Cubes', 1]] },
      { dish: 'Strawberry Mojito', items: [['Strawberry', 1], ['Honey', 1], ['Lemon', 1], ['Fresh Mint', 1], ['Ice Cubes', 1]] },
      { dish: 'Ginger Mojito', items: [['Ginger', 1], ['Sugar', 1], ['Lemon', 1], ['Fresh Mint', 1], ['Ice Cubes', 1]] },
      { dish: 'Cinnamon Mojito', items: [['Cinnamon', 1], ['Lemon', 1], ['Sugar', 1], ['Fresh Mint', 1], ['Ice Cubes', 1]] },
      // Shakes & Take Away Box
      { dish: 'Protein Shake', items: [['Dates', 3], ['Flaxseed', 1], ['Peanut Butter', 1], ['Whole Fresh Milk', 150]] },
      { dish: 'Aluminum Foil', items: [['Aluminum Foil', 1]] },
      { dish: 'Juice Box', items: [['Takeaway Juice Box', 1]] },
      { dish: 'Burger Box', items: [['Takeaway Burger Box', 1]] },
      { dish: 'Pizza Box', items: [['Takeaway Pizza Box', 1]] },
    ];

    const menuItemsAll = await this.prisma.menuItem.findMany({
      where: { isAvailable: true },
      include: { recipe: true },
    });

    for (const spec of recipeSpecs) {
      try {
        const key = spec.dish.toLowerCase();
        const mItem =
          menuItemsAll.find((m) => m.name.toLowerCase().startsWith(key)) ||
          menuItemsAll.find((m) => m.name.toLowerCase().includes(key));
        if (!mItem || mItem.recipe) continue;

        const resolvedLines: Array<{ ingredientId: string; quantity: number; unitId: string }> = [];
        const seenIngIds = new Set<string>();
        for (const [kw, qty] of spec.items) {
          const ing = findIng(kw);
          if (!ing || seenIngIds.has(ing.id)) continue;
          seenIngIds.add(ing.id);
          resolvedLines.push({ ingredientId: ing.id, quantity: qty, unitId: ing.baseUnitId });
        }
        if (resolvedLines.length === 0) continue;

        await this.prisma.recipe.create({
          data: {
            menuItemId: mItem.id,
            yieldPortions: 1,
            ingredients: { create: resolvedLines },
          },
        });
      } catch (err: any) {
        console.error(`Recipe sync warning for "${spec.dish}":`, err?.message || err);
      }
    }
  }

  // 1. Get Balances for both locations (Main Store & Kitchen Store)
  async getStockBalances(locationType?: LocationType) {
    const locations = await this.prisma.inventoryLocation.findMany({
      where: locationType ? { type: locationType } : {},
      include: {
        balances: {
          where: { ingredient: { isActive: true } },
          include: {
            ingredient: {
              include: { baseUnit: true },
            },
          },
          orderBy: { ingredient: { name: 'asc' } },
        },
      },
    });

    return locations;
  }

  // Helper: emit low-stock notification if updated balance is at or below reorder threshold
  private async checkAndEmitLowStockAlert(ingredientId: string, locationType: LocationType) {
    const balance = await this.prisma.inventoryBalance.findFirst({
      where: {
        ingredientId,
        location: { type: locationType },
      },
      include: {
        location: true,
        ingredient: { include: { baseUnit: true } },
      },
    });
    if (!balance) return;

    const threshold =
      locationType === LocationType.MAIN_STORE
        ? Number(balance.ingredient.reorderThresholdMain)
        : Number(balance.ingredient.reorderThresholdKitchen);
    const currentQty = Number(balance.quantity);

    if (threshold > 0 && currentQty <= threshold) {
      this.eventsGateway.broadcastStockAlert({
        ingredientId: balance.ingredientId,
        itemName: balance.ingredient.name,
        currentStock: currentQty,
        minThreshold: threshold,
        unit: balance.ingredient.baseUnit?.symbol || '',
        locationName: balance.location.name,
      });
      const roles = locationType === LocationType.KITCHEN_STORE
        ? ['OWNER', 'MANAGER', 'HEAD_CHEF']
        : ['OWNER', 'MANAGER'];
      await this.notificationsService.notifyRoles({
        type: 'STOCK_ALERT',
        title: 'Low Stock Warning!',
        message: `${balance.ingredient.name} (${balance.location.name}) has reached low threshold (${currentQty} ${balance.ingredient.baseUnit?.symbol || ''} remaining).`,
        url: '/inventory#low_stock',
        targetRoles: roles,
        dedupKey: `LOW-STOCK-${balance.ingredientId}-${locationType}`,
      });
    }
  }

  // 2. Get low-stock alerts
  async getLowStockAlerts(locationType?: LocationType) {
    const balances = await this.prisma.inventoryBalance.findMany({
      where: {
        ingredient: { isActive: true },
        ...(locationType ? { location: { type: locationType } } : {}),
      },
      include: {
        location: true,
        ingredient: { include: { baseUnit: true } },
      },
    });

    return balances.filter((b) => {
      const currentQty = Number(b.quantity);
      if (b.location.type === LocationType.MAIN_STORE) {
        return currentQty <= Number(b.ingredient.reorderThresholdMain);
      } else {
        return currentQty <= Number(b.ingredient.reorderThresholdKitchen);
      }
    });
  }

  // 14. Stock Category CRUD (Zero-migration via AuditLog + live Ingredient categories)
  async getStockCategories() {
    const [ingredients, categoryLogs] = await Promise.all([
      this.prisma.ingredient.findMany({
        where: { isActive: true },
        select: { category: true },
      }),
      this.prisma.auditLog.findMany({
        where: { entityName: 'STOCK_CATEGORY' },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const counts = new Map<string, number>();
    for (const ing of ingredients) {
      const cat = (ing.category || 'General').trim() || 'General';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }

    const managed = new Map<string, 'ACTIVE' | 'DELETED'>();
    for (const log of categoryLogs) {
      const val = (log.newValue as Record<string, any>) || {};
      const name = String(val.name || log.entityId || '').trim();
      if (!name) continue;
      managed.set(name, log.action === 'DELETED' ? 'DELETED' : 'ACTIVE');
    }

    const allNames = new Set<string>(['General']);
    for (const name of counts.keys()) {
      if (managed.get(name) !== 'DELETED') allNames.add(name);
    }
    for (const [name, state] of managed.entries()) {
      if (state === 'ACTIVE') allNames.add(name);
    }

    return Array.from(allNames)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ name, count: counts.get(name) || 0 }));
  }

  private async resolveSystemUserId(userId?: string): Promise<string> {
    if (userId) {
      const u = await this.prisma.user.findUnique({ where: { id: userId } });
      if (u) return u.id;
    }
    const fallback = await this.prisma.user.findFirst({ where: { isActive: true } });
    return fallback?.id || userId || 'system';
  }

  async createStockCategory(name: string, userId?: string) {
    const trimmed = (name || '').trim();
    if (!trimmed) throw new BadRequestException('Category name is required');
    const resolvedUserId = await this.resolveSystemUserId(userId);
    await this.prisma.auditLog.create({
      data: {
        userId: resolvedUserId,
        action: 'ACTIVE',
        entityName: 'STOCK_CATEGORY',
        entityId: trimmed,
        reason: `Created stock category "${trimmed}"`,
        newValue: { name: trimmed },
      },
    });
    this.eventsGateway.broadcastInventoryUpdated();
    return { name: trimmed };
  }

  async renameStockCategory(oldName: string, newName: string, userId?: string) {
    const from = (oldName || '').trim();
    const to = (newName || '').trim();
    if (!from || !to) throw new BadRequestException('Both old and new category names are required');
    if (from === to) return { oldName: from, newName: to };

    const resolvedUserId = await this.resolveSystemUserId(userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.ingredient.updateMany({
        where: { category: from },
        data: { category: to },
      });
      await tx.auditLog.create({
        data: {
          userId: resolvedUserId,
          action: 'DELETED',
          entityName: 'STOCK_CATEGORY',
          entityId: from,
          reason: `Renamed stock category "${from}" to "${to}"`,
          newValue: { name: from },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: resolvedUserId,
          action: 'ACTIVE',
          entityName: 'STOCK_CATEGORY',
          entityId: to,
          reason: `Renamed stock category "${from}" to "${to}"`,
          newValue: { name: to },
        },
      });
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return { oldName: from, newName: to };
  }

  async deleteStockCategory(name: string, userId?: string) {
    const target = (name || '').trim();
    if (!target) throw new BadRequestException('Category name is required');
    if (target.toLowerCase() === 'general') {
      throw new BadRequestException('The default "General" category cannot be deleted');
    }

    const resolvedUserId = await this.resolveSystemUserId(userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.ingredient.updateMany({
        where: { category: target },
        data: { category: 'General' },
      });
      await tx.auditLog.create({
        data: {
          userId: resolvedUserId,
          action: 'DELETED',
          entityName: 'STOCK_CATEGORY',
          entityId: target,
          reason: `Deleted stock category "${target}" (items moved to General)`,
          newValue: { name: target },
        },
      });
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return { deleted: target };
  }

  // 15. Non-Countable Stock Metadata & Manual Low-Stock Flagging (Zero-migration via AuditLog)
  async getIngredientMetaMap(): Promise<Map<string, { isCountable: boolean; manualLowStockFlag: boolean; lastGivenAt?: string; lastGivenQty?: number }>> {
    const logs = await this.prisma.auditLog.findMany({
      where: { entityName: 'INGREDIENT_META' },
      orderBy: { createdAt: 'asc' },
    });
    const map = new Map<string, { isCountable: boolean; manualLowStockFlag: boolean; lastGivenAt?: string; lastGivenQty?: number }>();
    for (const log of logs) {
      const val = (log.newValue as Record<string, any>) || {};
      map.set(log.entityId, {
        isCountable: val.isCountable !== false,
        manualLowStockFlag: Boolean(val.manualLowStockFlag),
        lastGivenAt: val.lastGivenAt,
        lastGivenQty: val.lastGivenQty !== undefined ? Number(val.lastGivenQty) : undefined,
      });
    }
    return map;
  }

  async setIngredientMeta(
    ingredientId: string,
    patch: { isCountable?: boolean; manualLowStockFlag?: boolean; lastGivenAt?: string; lastGivenQty?: number },
    userId?: string,
  ) {
    const metaMap = await this.getIngredientMetaMap();
    const prev = metaMap.get(ingredientId) || { isCountable: true, manualLowStockFlag: false };
    const next = { ...prev, ...patch };
    const resolvedUserId = await this.resolveSystemUserId(userId);
    await this.prisma.auditLog.create({
      data: {
        userId: resolvedUserId,
        action: 'META_UPDATED',
        entityName: 'INGREDIENT_META',
        entityId: ingredientId,
        reason: 'Updated ingredient tracking metadata',
        newValue: next,
      },
    });
    this.eventsGateway.broadcastInventoryUpdated();
    return next;
  }

  async flagIngredientLowStock(ingredientId: string, userId?: string) {
    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: ingredientId },
      include: { baseUnit: true },
    });
    if (!ingredient) throw new NotFoundException('Ingredient not found');
    const next = await this.setIngredientMeta(ingredientId, { manualLowStockFlag: true }, userId);
    this.eventsGateway.broadcastStockAlert({
      ingredientId: ingredient.id,
      itemName: ingredient.name,
      currentStock: '1 day left',
      minThreshold: 'Manual Kitchen Flag',
      unit: ingredient.baseUnit?.symbol || '',
      locationName: 'Kitchen Store',
    });
    await this.notificationsService.notifyRoles({
      type: 'STOCK_ALERT',
      title: 'Kitchen Low Stock Flag (1 Day Left)',
      message: `${ingredient.name} flagged as 1 Day Left by Kitchen and needs purchase.`,
      url: '/inventory#low_stock',
      targetRoles: ['OWNER', 'MANAGER'],
      excludeUserId: userId,
      dedupKey: `FLAG-1DAY-${ingredient.id}-${Date.now()}`,
    });
    return next;
  }

  async giveNonCountableToKitchen(ingredientId: string, quantity: number, userId?: string, notes?: string) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('Quantity given to kitchen must be greater than zero');
    }
    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: ingredientId },
      include: { baseUnit: true },
    });
    if (!ingredient) throw new NotFoundException('Ingredient not found');

    const resolvedUserId = await this.resolveSystemUserId(userId);
    const nowIso = new Date().toISOString();
    const next = await this.setIngredientMeta(
      ingredientId,
      { isCountable: false, manualLowStockFlag: false, lastGivenAt: nowIso, lastGivenQty: qty },
      resolvedUserId,
    );

    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });
    if (kitchenStore) {
      await this.prisma.inventoryTransaction.create({
        data: {
          transactionType: InventoryTransactionType.TRANSFER_RECEIVE,
          destLocationId: kitchenStore.id,
          ingredientId,
          quantity: qty,
          unitCost: ingredient.currentCostPerBaseUnit,
          totalCost: new Prisma.Decimal(qty).mul(ingredient.currentCostPerBaseUnit),
          reason: notes?.trim()
            ? `Non-countable issued to Kitchen: ${notes.trim()}`
            : `Non-countable issued to Kitchen (${qty} ${ingredient.baseUnit?.symbol || ''})`,
          userId: resolvedUserId,
        },
      });
    }

    this.eventsGateway.broadcastInventoryUpdated();
    return next;
  }

  // 16. Head Chef Chicken Classification / Stock Add Requests
  async createStockAddRequest(
    userId: string,
    items: { ingredientId: string; quantity: number; notes?: string }[],
    notes?: string,
  ) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('At least one stock item is required');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Submitting user not found');

    const ingIds = items.map((i) => i.ingredientId);
    const ings = await this.prisma.ingredient.findMany({
      where: { id: { in: ingIds } },
      include: { baseUnit: true },
    });
    const ingMap = new Map(ings.map((i) => [i.id, i]));

    const enrichedItems = items.map((i) => {
      const ing = ingMap.get(i.ingredientId);
      return {
        ingredientId: i.ingredientId,
        ingredientName: ing?.name || 'Unknown',
        unitSymbol: ing?.baseUnit?.symbol || '',
        quantity: Number(i.quantity),
        notes: i.notes || '',
      };
    });

    const log = await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'PENDING',
        entityName: 'STOCK_ADD_REQUEST',
        entityId: user.id,
        reason: notes || 'Head Chef portioned stock classification',
        newValue: {
          status: 'PENDING',
          requestedById: user.id,
          requestedByName: user.name,
          requestedByRole: user.role,
          notes: notes || '',
          items: enrichedItems,
        },
      },
    });
    this.eventsGateway.broadcastInventoryUpdated();
    const summary = enrichedItems.map((i) => `+${i.quantity} ${i.unitSymbol} ${i.ingredientName}`).join(', ');
    await this.notificationsService.notifyRoles({
      type: 'CHEF_STOCK_REQUEST',
      title: 'Chef Stock Addition Request',
      message: `${user.name} requested ${summary} for confirmation.`,
      url: '/inventory#catalog',
      targetRoles: ['OWNER', 'MANAGER'],
      excludeUserId: user.id,
      dedupKey: `CHEF-REQ-${log.id}`,
    });
    return { id: log.id, status: 'PENDING', items: enrichedItems };
  }

  async getStockAddRequests() {
    const logs = await this.prisma.auditLog.findMany({
      where: { entityName: 'STOCK_ADD_REQUEST' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return logs.map((log) => {
      const val = (log.newValue as Record<string, any>) || {};
      return {
        id: log.id,
        status: val.status || 'PENDING',
        requestedById: val.requestedById || log.userId,
        requestedByName: val.requestedByName || 'Head Chef',
        requestedByRole: val.requestedByRole || 'HEAD_CHEF',
        notes: val.notes || log.reason || '',
        items: Array.isArray(val.items) ? val.items : [],
        reviewedByName: val.reviewedByName || null,
        createdAt: log.createdAt,
      };
    });
  }

  async reviewStockAddRequest(requestId: string, ownerUserId: string, approve: boolean) {
    const log = await this.prisma.auditLog.findUnique({ where: { id: requestId } });
    if (!log || log.entityName !== 'STOCK_ADD_REQUEST') {
      throw new NotFoundException('Stock add request not found');
    }
    const val = (log.newValue as Record<string, any>) || {};
    if (val.status !== 'PENDING') {
      throw new BadRequestException(`Request is already ${val.status}`);
    }
    const owner = await this.prisma.user.findUnique({ where: { id: ownerUserId } });
    if (!owner || (owner.role !== 'OWNER' && owner.role !== 'MANAGER')) {
      throw new BadRequestException('Only Owner or Manager can review stock add requests');
    }

    if (approve) {
      const kitchenStore = await this.prisma.inventoryLocation.findUnique({
        where: { type: LocationType.KITCHEN_STORE },
      });
      if (!kitchenStore) throw new BadRequestException('Kitchen store not found');

      await this.prisma.$transaction(async (tx) => {
        for (const item of val.items || []) {
          const qty = Number(item.quantity || 0);
          if (qty <= 0) continue;
          const existing = await tx.inventoryBalance.findUnique({
            where: { locationId_ingredientId: { locationId: kitchenStore.id, ingredientId: item.ingredientId } },
          });
          if (existing) {
            await tx.inventoryBalance.update({
              where: { id: existing.id },
              data: { quantity: { increment: qty } },
            });
          } else {
            await tx.inventoryBalance.create({
              data: { locationId: kitchenStore.id, ingredientId: item.ingredientId, quantity: qty },
            });
          }
          await tx.inventoryTransaction.create({
            data: {
              transactionType: InventoryTransactionType.ADJUSTMENT,
              destLocationId: kitchenStore.id,
              ingredientId: item.ingredientId,
              quantity: qty,
              unitCost: new Prisma.Decimal(0),
              totalCost: new Prisma.Decimal(0),
              reason: `Chef Chicken/Portion Stock Add Approved by ${owner.name}`,
              userId: owner.id,
            },
          });
        }
      });
    }

    await this.prisma.auditLog.update({
      where: { id: requestId },
      data: {
        action: approve ? 'APPROVED' : 'REJECTED',
        newValue: {
          ...val,
          status: approve ? 'APPROVED' : 'REJECTED',
          reviewedById: owner.id,
          reviewedByName: owner.name,
          reviewedAt: new Date().toISOString(),
        },
      },
    });
    this.eventsGateway.broadcastInventoryUpdated();
    return { status: approve ? 'APPROVED' : 'REJECTED' };
  }

  // 3. Create Stock Transfer Request (Kitchen Store -> Main Store)
  async requestTransfer(
    requestedById: string,
    items: { ingredientId: string; requestedQty: number; unitId: string }[],
    notes?: string,
  ) {
    const mainStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.MAIN_STORE },
    });
    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });

    if (!mainStore || !kitchenStore) {
      throw new BadRequestException('Store locations not configured');
    }

    const transferCount = await this.prisma.stockTransfer.count();
    const transferNumber = `TR-${String(transferCount + 1).padStart(5, '0')}`;

    let user = await this.prisma.user.findUnique({ where: { id: requestedById } });
    if (!user) {
      user = await this.prisma.user.findFirst({ where: { role: 'KITCHEN_STOREKEEPER', isActive: true } });
    }
    const resolvedUserId = user ? user.id : requestedById;

    const transfer = await this.prisma.stockTransfer.create({
      data: {
        transferNumber,
        sourceLocationId: mainStore.id,
        destLocationId: kitchenStore.id,
        status: TransferStatus.REQUESTED,
        requestedById: resolvedUserId,
        notes,
        items: {
          create: items.map((i) => ({
            ingredientId: i.ingredientId,
            requestedQty: i.requestedQty,
            unitId: i.unitId,
          })),
        },
      },
      include: {
        items: { include: { ingredient: true, unit: true } },
        requestedBy: { select: { id: true, name: true } },
      },
    });

    this.eventsGateway.broadcastTransferUpdated(transfer);
    return transfer;
  }

  // 4. Dispatch Stock Transfer (Main Storekeeper sends stock - stock leaves Main Store, enters in-transit)
  async dispatchTransfer(transferId: string, approvedById: string, dispatchedItems: { itemId: string; dispatchedQty: number }[]) {
    let approver = await this.prisma.user.findUnique({ where: { id: approvedById } });
    if (!approver) {
      approver = await this.prisma.user.findFirst({ where: { role: 'MAIN_STOREKEEPER', isActive: true } });
    }
    const resolvedApproverId = approver ? approver.id : approvedById;

    return await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: { items: { include: { ingredient: true } }, sourceLocation: true },
      });

      if (!transfer || transfer.status !== TransferStatus.REQUESTED) {
        throw new BadRequestException('Transfer cannot be dispatched in current state');
      }

      for (const item of transfer.items) {
        const dispatchSpec = dispatchedItems.find((d) => d.itemId === item.id);
        const qtyToDispatch = dispatchSpec ? dispatchSpec.dispatchedQty : Number(item.requestedQty);

        // Check Main Store Balance
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            locationId_ingredientId: {
              locationId: transfer.sourceLocationId,
              ingredientId: item.ingredientId,
            },
          },
        });

        if (!balance || Number(balance.quantity) < qtyToDispatch) {
          throw new BadRequestException(
            `Insufficient Main Store balance for ${item.ingredient.name}. Available: ${balance?.quantity || 0}`,
          );
        }

        // Deduct from Main Store
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { quantity: { decrement: qtyToDispatch } },
        });

        // Update transfer item dispatched quantity
        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { dispatchedQty: qtyToDispatch },
        });

        // Record Transaction Ledger (TRANSFER_DISPATCH)
        const unitCost = item.ingredient.currentCostPerBaseUnit;
        await tx.inventoryTransaction.create({
          data: {
            transactionType: InventoryTransactionType.TRANSFER_DISPATCH,
            sourceLocationId: transfer.sourceLocationId,
            destLocationId: transfer.destLocationId,
            ingredientId: item.ingredientId,
            quantity: qtyToDispatch,
            unitCost,
            totalCost: new Prisma.Decimal(qtyToDispatch).mul(unitCost),
            referenceId: transfer.transferNumber,
            reason: `Transfer to Kitchen Store: ${transfer.transferNumber}`,
            userId: resolvedApproverId,
          },
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: TransferStatus.DISPATCHED,
          approvedById: resolvedApproverId,
          dispatchedAt: new Date(),
        },
        include: {
          items: { include: { ingredient: true, unit: true } },
          approvedBy: { select: { id: true, name: true } },
          requestedBy: { select: { id: true, name: true } },
        },
      });

      this.eventsGateway.broadcastTransferUpdated(updated);
      return updated;
    });
  }

  // 5. Receive Stock Transfer (Kitchen Storekeeper confirms received items into Kitchen Store)
  async receiveTransfer(
    transferId: string,
    receivedById?: string,
    receivedItems?: { itemId?: string; ingredientId?: string; receivedQty: number }[],
  ) {
    let receiver = null;
    if (receivedById) {
      receiver = await this.prisma.user.findUnique({ where: { id: receivedById } });
    }
    if (!receiver) {
      receiver = await this.prisma.user.findFirst({
        where: {
          role: { in: ['HEAD_CHEF', 'KITCHEN_STAFF', 'MAIN_STOREKEEPER'] },
          isActive: true,
        },
      });
    }
    const resolvedReceiverId = receiver ? receiver.id : (receivedById || '');

    const transferResult = await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: { items: { include: { ingredient: true } }, destLocation: true },
      });

      if (!transfer || transfer.status !== TransferStatus.DISPATCHED) {
        throw new BadRequestException('Transfer is not in dispatched state');
      }

      for (const item of transfer.items) {
        const receiveSpec = receivedItems?.find(
          (r) => r.itemId === item.id || r.ingredientId === item.ingredientId,
        );
        const qtyReceived = receiveSpec
          ? Number(receiveSpec.receivedQty)
          : Number(item.dispatchedQty || item.requestedQty);

        // Add to Kitchen Store Balance
        await tx.inventoryBalance.upsert({
          where: {
            locationId_ingredientId: {
              locationId: transfer.destLocationId,
              ingredientId: item.ingredientId,
            },
          },
          update: { quantity: { increment: qtyReceived } },
          create: {
            locationId: transfer.destLocationId,
            ingredientId: item.ingredientId,
            quantity: qtyReceived,
          },
        });

        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { receivedQty: qtyReceived },
        });

        // Record Transaction Ledger (TRANSFER_RECEIVE)
        const unitCost = item.ingredient.currentCostPerBaseUnit;
        await tx.inventoryTransaction.create({
          data: {
            transactionType: InventoryTransactionType.TRANSFER_RECEIVE,
            sourceLocationId: transfer.sourceLocationId,
            destLocationId: transfer.destLocationId,
            ingredientId: item.ingredientId,
            quantity: qtyReceived,
            unitCost,
            totalCost: new Prisma.Decimal(qtyReceived).mul(unitCost),
            referenceId: transfer.transferNumber,
            reason: `Received in Kitchen Store: ${transfer.transferNumber}`,
            userId: resolvedReceiverId,
          },
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: TransferStatus.RECEIVED,
          receivedAt: new Date(),
        },
        include: {
          items: { include: { ingredient: true, unit: true } },
          approvedBy: { select: { id: true, name: true } },
          requestedBy: { select: { id: true, name: true } },
        },
      });

      this.eventsGateway.broadcastTransferUpdated(updated);
      await this.notificationsService.notifyRoles({
        type: 'TRANSFER_ALERT',
        title: 'Inventory Transfer Received',
        message: `Transfer ${updated.transferNumber || ''} was received by Kitchen.`,
        url: '/inventory#transfers',
        targetRoles: ['MANAGER', 'OWNER'],
        excludeUserId: receivedById,
        dedupKey: `TR-RECV-${updated.id}`,
      });
      return updated;
    });

    // Record lastGivenAt + lastGivenQty for non-countable/kitchen tracking
    const nowIso = new Date().toISOString();
    for (const item of receivedItems || []) {
      const qty = Number(item.receivedQty || 0);
      const tItem = (transferResult.items || []).find((ti: any) => ti.id === item.itemId || ti.ingredientId === item.itemId);
      const ingId = tItem?.ingredientId;
      if (ingId && qty > 0) {
        await this.setIngredientMeta(ingId, { lastGivenAt: nowIso, lastGivenQty: qty }, receivedById).catch(() => {});
      }
    }
    return transferResult;
  }

  // 5.5. Reject Stock Transfer (Head Chef rejects incoming transfer)
  async rejectTransfer(transferId: string, rejectedById?: string, reason?: string) {
    let rejector = null;
    if (rejectedById) {
      rejector = await this.prisma.user.findUnique({ where: { id: rejectedById } });
    }
    if (!rejector) {
      rejector = await this.prisma.user.findFirst({
        where: {
          role: { in: ['HEAD_CHEF', 'KITCHEN_STAFF', 'OWNER', 'MANAGER'] },
          isActive: true,
        },
      });
    }
    const resolvedRejectorId = rejector ? rejector.id : (rejectedById || '');

    return await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: transferId },
        include: { items: { include: { ingredient: true } }, sourceLocation: true },
      });

      if (!transfer || (transfer.status !== TransferStatus.DISPATCHED && transfer.status !== TransferStatus.REQUESTED)) {
        throw new BadRequestException('Transfer cannot be rejected in current state');
      }

      // If already dispatched, items had been deducted from Main Store, so return them back!
      if (transfer.status === TransferStatus.DISPATCHED) {
        for (const item of transfer.items) {
          const qtyToRefund = Number(item.dispatchedQty || item.requestedQty);

          await tx.inventoryBalance.upsert({
            where: {
              locationId_ingredientId: {
                locationId: transfer.sourceLocationId,
                ingredientId: item.ingredientId,
              },
            },
            update: { quantity: { increment: qtyToRefund } },
            create: {
              locationId: transfer.sourceLocationId,
              ingredientId: item.ingredientId,
              quantity: qtyToRefund,
            },
          });

          // Record rejection refund ledger
          const unitCost = item.ingredient.currentCostPerBaseUnit;
          await tx.inventoryTransaction.create({
            data: {
              transactionType: InventoryTransactionType.TRANSFER_REJECT,
              sourceLocationId: transfer.destLocationId,
              destLocationId: transfer.sourceLocationId,
              ingredientId: item.ingredientId,
              quantity: qtyToRefund,
              unitCost,
              totalCost: new Prisma.Decimal(qtyToRefund).mul(unitCost),
              referenceId: transfer.transferNumber,
              reason: `Rejected by Kitchen Head: ${reason || 'Quantity or quality mismatch'}`,
              userId: resolvedRejectorId,
            },
          });
        }
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: TransferStatus.REJECTED,
          notes: reason
            ? `${transfer.notes ? transfer.notes + ' | ' : ''}[Rejected by Kitchen: ${reason}]`
            : transfer.notes,
        },
        include: {
          items: { include: { ingredient: true, unit: true } },
          approvedBy: { select: { id: true, name: true } },
          requestedBy: { select: { id: true, name: true } },
        },
      });

      this.eventsGateway.broadcastTransferUpdated(updated);
      await this.notificationsService.notifyRoles({
        type: 'TRANSFER_ALERT',
        title: 'Inventory Transfer Rejected',
        message: `Transfer ${updated.transferNumber || ''} was rejected by Kitchen and returned to Main Store.`,
        url: '/inventory#transfers',
        targetRoles: ['MANAGER', 'OWNER'],
        excludeUserId: rejectedById,
        dedupKey: `TR-REJ-${updated.id}`,
      });
      return updated;
    });
  }

  // 5.6. Direct Batch Dispatch to Kitchen (Main Storekeeper sends multiple items in 1 batch)
  async dispatchDirectBatch(
    senderId: string,
    items: { ingredientId: string; quantity: number }[],
    notes?: string,
  ) {
    if (!items || items.length === 0) {
      throw new BadRequestException('No items provided for dispatch');
    }

    const mainStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.MAIN_STORE },
    });
    const kitchenStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: LocationType.KITCHEN_STORE },
    });

    if (!mainStore || !kitchenStore) {
      throw new BadRequestException('Main or Kitchen store location missing');
    }

    let sender = await this.prisma.user.findUnique({ where: { id: senderId } });
    if (!sender) {
      sender = await this.prisma.user.findFirst({
        where: { role: { in: ['MAIN_STOREKEEPER', 'OWNER', 'MANAGER'] }, isActive: true },
      });
    }
    const resolvedSenderId = sender ? sender.id : senderId;

    return await this.prisma.$transaction(async (tx) => {
      const transferCount = await tx.stockTransfer.count();
      const transferNumber = `TR-${String(transferCount + 1).padStart(5, '0')}`;

      // Create transfer record first
      const transfer = await tx.stockTransfer.create({
        data: {
          transferNumber,
          sourceLocationId: mainStore.id,
          destLocationId: kitchenStore.id,
          status: TransferStatus.DISPATCHED,
          requestedById: resolvedSenderId,
          approvedById: resolvedSenderId,
          dispatchedAt: new Date(),
          notes: notes || 'Direct Batch Delivery from Main Store',
        },
      });

      for (const item of items) {
        if (!item.quantity || item.quantity <= 0) continue;

        const ingredient = await tx.ingredient.findUnique({
          where: { id: item.ingredientId },
          include: { baseUnit: true },
        });

        if (!ingredient) {
          throw new NotFoundException(`Ingredient with ID ${item.ingredientId} not found`);
        }

        // Check and deduct Main Store balance
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            locationId_ingredientId: {
              locationId: mainStore.id,
              ingredientId: item.ingredientId,
            },
          },
        });

        if (!balance || Number(balance.quantity) < item.quantity) {
          throw new BadRequestException(
            `Insufficient Main Store balance for "${ingredient.name}". Requested: ${item.quantity}, Available: ${balance?.quantity || 0} ${ingredient.baseUnit.symbol}`,
          );
        }

        // Deduct from Main Store
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { quantity: { decrement: item.quantity } },
        });

        // Add item to transfer
        await tx.stockTransferItem.create({
          data: {
            transferId: transfer.id,
            ingredientId: item.ingredientId,
            requestedQty: item.quantity,
            dispatchedQty: item.quantity,
            unitId: ingredient.baseUnitId,
          },
        });

        // Record Transaction Ledger
        const unitCost = ingredient.currentCostPerBaseUnit;
        await tx.inventoryTransaction.create({
          data: {
            transactionType: InventoryTransactionType.TRANSFER_DISPATCH,
            sourceLocationId: mainStore.id,
            destLocationId: kitchenStore.id,
            ingredientId: item.ingredientId,
            quantity: item.quantity,
            unitCost,
            totalCost: new Prisma.Decimal(item.quantity).mul(unitCost),
            referenceId: transferNumber,
            reason: `Batch Transfer to Kitchen Store: ${transferNumber}`,
            userId: resolvedSenderId,
          },
        });
      }

      const completeTransfer = await tx.stockTransfer.findUnique({
        where: { id: transfer.id },
        include: {
          items: { include: { ingredient: { include: { baseUnit: true } }, unit: true } },
          approvedBy: { select: { id: true, name: true } },
          requestedBy: { select: { id: true, name: true } },
          sourceLocation: true,
          destLocation: true,
        },
      });

      this.eventsGateway.broadcastTransferUpdated(completeTransfer);
      await this.notificationsService.notifyRoles({
        type: 'TRANSFER_ALERT',
        title: 'Inventory Transfer Dispatched',
        message: `Transfer ${completeTransfer?.transferNumber || ''} (${(completeTransfer?.items || []).length} items) dispatched to Kitchen — awaiting confirmation.`,
        url: '/inventory#transfers',
        targetRoles: ['HEAD_CHEF', 'OWNER', 'MANAGER'],
        excludeUserId: senderId,
        dedupKey: `TR-DISP-${completeTransfer?.id || Date.now()}`,
      });
      return completeTransfer;
    });
  }

  // Update low-stock alert thresholds for an ingredient (Main Store & Kitchen Store)
  async updateIngredientThresholds(
    ingredientId: string,
    thresholds: { reorderThresholdMain?: number; reorderThresholdKitchen?: number },
  ) {
    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: ingredientId },
    });
    if (!ingredient) throw new NotFoundException('Ingredient not found');

    const updated = await this.prisma.ingredient.update({
      where: { id: ingredientId },
      data: {
        ...(thresholds.reorderThresholdMain !== undefined
          ? { reorderThresholdMain: thresholds.reorderThresholdMain }
          : {}),
        ...(thresholds.reorderThresholdKitchen !== undefined
          ? { reorderThresholdKitchen: thresholds.reorderThresholdKitchen }
          : {}),
      },
      include: { baseUnit: true },
    });

    return updated;
  }

  // 6. Record Wastage / Spoilage (Main Store or Kitchen Store, with Higher-Party Confirmation)
  async recordWastage(
    userId: string,
    ingredientId: string,
    quantity: number,
    reason: string,
    requestedLocationType?: LocationType,
  ) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('Wastage quantity must be greater than zero');
    }

    const trimmedReason = (reason || 'Wastage').trim();
    const now = Date.now();
    for (const [k, v] of this.recentWastageSubmissions.entries()) {
      if (now - v.timestamp > 5000) this.recentWastageSubmissions.delete(k);
    }

    const dedupKey = `${userId}:${ingredientId}:${qty}:${trimmedReason}:${requestedLocationType || 'AUTO'}`;
    const existingSubmission = this.recentWastageSubmissions.get(dedupKey);
    if (existingSubmission && now - existingSubmission.timestamp < 5000) {
      return existingSubmission.promise;
    }

    const task = this.submitOrExecuteWastage(userId, ingredientId, qty, trimmedReason, requestedLocationType);
    this.recentWastageSubmissions.set(dedupKey, { timestamp: now, promise: task });
    return task;
  }

  async recordDishWastage(
    userId: string,
    menuItemId: string,
    quantity: number,
    reason: string,
  ) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('Quantity must be greater than zero');
    }

    const menuItem = await this.prisma.menuItem.findUnique({
      where: { id: menuItemId },
      include: {
        recipe: {
          include: {
            ingredients: {
              include: {
                ingredient: { include: { baseUnit: true } },
                unit: true,
              },
            },
          },
        },
      },
    });
    if (!menuItem) throw new NotFoundException('Menu item not found');

    const metaLogs = await this.prisma.auditLog.findMany({
      where: { entityName: 'INGREDIENT_META' },
      orderBy: { createdAt: 'asc' },
    });
    const nonCountableIds = new Set<string>();
    for (const m of metaLogs) {
      const val = (m.newValue as Record<string, any>) || {};
      if (val.isCountable === false) nonCountableIds.add(m.entityId);
      else nonCountableIds.delete(m.entityId);
    }

    const targets: { ingredientId: string; name: string; qty: number }[] = [];
    if (menuItem.recipe && menuItem.recipe.ingredients.length > 0) {
      const yieldPortions = Math.max(1, Number(menuItem.recipe.yieldPortions || 1));
      for (const ri of menuItem.recipe.ingredients) {
        if (nonCountableIds.has(ri.ingredientId)) continue;
        const recipeUnitMult = Number(ri.unit?.baseMultiplier || 1);
        const ingBaseMult = Math.max(0.000001, Number(ri.ingredient?.baseUnit?.baseMultiplier || 1));
        const baseQtyPerYield = Number(ri.quantity || 0) * (recipeUnitMult / ingBaseMult);
        const qtyToDeduct = Number(((baseQtyPerYield / yieldPortions) * qty).toFixed(4));
        if (qtyToDeduct > 0) {
          targets.push({ ingredientId: ri.ingredientId, name: ri.ingredient.name, qty: qtyToDeduct });
        }
      }
    } else if (menuItem.isDirectSale && menuItem.directIngredientId && !nonCountableIds.has(menuItem.directIngredientId)) {
      targets.push({ ingredientId: menuItem.directIngredientId, name: menuItem.name, qty });
    }

    if (targets.length === 0) {
      throw new BadRequestException(`No countable recipe ingredients configured for ${menuItem.name}`);
    }

    const trimmedReason = `[Dish Wastage: ${menuItem.name} x${qty}] ${(reason || 'Overcooked / Removed').trim()}`;
    let submittedCount = 0;
    let pendingApproval = false;
    const skipped: string[] = [];

    for (const t of targets) {
      try {
        const res = await this.submitOrExecuteWastage(
          userId,
          t.ingredientId,
          t.qty,
          trimmedReason,
          LocationType.KITCHEN_STORE,
        );
        submittedCount += 1;
        if (res?.status === 'PENDING_APPROVAL') pendingApproval = true;
      } catch (err: any) {
        skipped.push(`${t.name}: ${err?.message || 'insufficient kitchen stock'}`);
      }
    }

    if (submittedCount === 0) {
      throw new BadRequestException(skipped[0] || 'No kitchen stock could be reduced');
    }

    return {
      dishName: menuItem.name,
      quantity: qty,
      submittedCount,
      pendingApproval,
      skipped,
    };
  }

  private resolveWastageLocationForRole(role: string, requested?: LocationType): LocationType {
    if (role === 'MAIN_STOREKEEPER') return LocationType.MAIN_STORE;
    if (role === 'HEAD_CHEF' || role === 'KITCHEN_STOREKEEPER' || role === 'KITCHEN_STAFF') {
      return LocationType.KITCHEN_STORE;
    }
    return requested === LocationType.MAIN_STORE ? LocationType.MAIN_STORE : LocationType.KITCHEN_STORE;
  }

  private async submitOrExecuteWastage(
    userId: string,
    ingredientId: string,
    quantity: number,
    reason: string,
    requestedLocationType?: LocationType,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Submitting user not found');

    const locationType = this.resolveWastageLocationForRole(user.role, requestedLocationType);
    const store = await this.prisma.inventoryLocation.findUnique({
      where: { type: locationType },
    });
    if (!store) throw new BadRequestException(`${locationType} store not found`);

    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: ingredientId },
      include: { baseUnit: true },
    });
    if (!ingredient) throw new NotFoundException('Ingredient not found');

    const balance = await this.prisma.inventoryBalance.findUnique({
      where: {
        locationId_ingredientId: {
          locationId: store.id,
          ingredientId,
        },
      },
    });
    if (!balance || Number(balance.quantity) < quantity) {
      throw new BadRequestException(
        `Cannot waste more than current ${locationType === LocationType.MAIN_STORE ? 'main' : 'kitchen'} stock (${balance?.quantity || 0})`,
      );
    }

    // Owner submissions are auto-confirmed immediately; Manager requires Owner; Head Chef / Storekeepers require Manager (or Owner)
    if (user.role === 'OWNER') {
      const txn = await this.executeRecordWastage(user.id, ingredientId, quantity, reason, locationType);
      return { status: 'APPROVED', transaction: txn };
    }

    const requiredApproverRole = user.role === 'MANAGER' ? 'OWNER' : 'MANAGER';
    const requestLog = await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'WASTAGE_PENDING',
        entityName: 'WASTAGE_REQUEST',
        entityId: ingredientId,
        reason,
        newValue: {
          status: 'PENDING',
          ingredientId,
          ingredientName: ingredient.name,
          unitSymbol: ingredient.baseUnit?.symbol || '',
          quantity,
          locationType,
          reason,
          requestedById: user.id,
          requestedByName: user.name,
          requestedByRole: user.role,
          requiredApproverRole,
        },
      },
    });

    this.eventsGateway.broadcastInventoryUpdated();
    await this.notificationsService.notifyRoles({
      type: 'WASTAGE_REQUEST',
      title: 'Wastage Approval Needed',
      message: `${user.name} logged ${quantity} ${ingredient.baseUnit?.symbol || ''} ${ingredient.name} wastage (${reason}) — awaiting confirmation.`,
      url: '/inventory#wastage',
      targetRoles: requiredApproverRole === 'OWNER' ? ['OWNER'] : ['OWNER', 'MANAGER'],
      excludeUserId: user.id,
      dedupKey: `WASTE-REQ-${requestLog.id}`,
    });
    return {
      status: 'PENDING',
      requiredApproverRole,
      requestId: requestLog.id,
      locationType,
    };
  }

  async getWastageRequests() {
    const logs = await this.prisma.auditLog.findMany({
      where: { entityName: 'WASTAGE_REQUEST' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return logs.map((log) => {
      const val = (log.newValue as Record<string, any>) || {};
      return {
        id: log.id,
        status: val.status || 'PENDING',
        ingredientId: val.ingredientId || log.entityId,
        ingredientName: val.ingredientName || 'Unknown',
        unitSymbol: val.unitSymbol || '',
        quantity: Number(val.quantity || 0),
        locationType: val.locationType || LocationType.KITCHEN_STORE,
        reason: val.reason || log.reason || '',
        requestedById: val.requestedById || log.userId,
        requestedByName: val.requestedByName || 'Staff',
        requestedByRole: val.requestedByRole || '',
        requiredApproverRole: val.requiredApproverRole || 'MANAGER',
        reviewedByName: val.reviewedByName || null,
        reviewedAt: val.reviewedAt || null,
        createdAt: log.createdAt,
      };
    });
  }

  async confirmWastageRequest(requestId: string, approverUserId: string) {
    const log = await this.prisma.auditLog.findUnique({ where: { id: requestId } });
    if (!log || log.entityName !== 'WASTAGE_REQUEST') {
      throw new NotFoundException('Wastage request not found');
    }
    const val = (log.newValue as Record<string, any>) || {};
    if (val.status !== 'PENDING') {
      throw new BadRequestException(`Wastage request is already ${val.status}`);
    }

    const approver = await this.prisma.user.findUnique({ where: { id: approverUserId } });
    if (!approver || !approver.isActive) {
      throw new NotFoundException('Approver not found or inactive');
    }
    if (approver.id === val.requestedById) {
      throw new BadRequestException('You cannot confirm your own wastage request');
    }
    if (val.requiredApproverRole === 'OWNER' && approver.role !== 'OWNER') {
      throw new BadRequestException('Only the Owner can confirm Manager wastage requests');
    }
    if (val.requiredApproverRole === 'MANAGER' && approver.role !== 'MANAGER' && approver.role !== 'OWNER') {
      throw new BadRequestException('Only a Manager or Owner can confirm this wastage request');
    }

    const txn = await this.executeRecordWastage(
      val.requestedById,
      val.ingredientId,
      Number(val.quantity),
      val.reason || 'Confirmed wastage',
      (val.locationType as LocationType) || LocationType.KITCHEN_STORE,
    );

    await this.prisma.auditLog.update({
      where: { id: requestId },
      data: {
        action: 'WASTAGE_APPROVED',
        newValue: {
          ...val,
          status: 'APPROVED',
          reviewedById: approver.id,
          reviewedByName: approver.name,
          reviewedAt: new Date().toISOString(),
        },
      },
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return { status: 'APPROVED', transaction: txn };
  }

  async rejectWastageRequest(requestId: string, approverUserId: string) {
    const log = await this.prisma.auditLog.findUnique({ where: { id: requestId } });
    if (!log || log.entityName !== 'WASTAGE_REQUEST') {
      throw new NotFoundException('Wastage request not found');
    }
    const val = (log.newValue as Record<string, any>) || {};
    if (val.status !== 'PENDING') {
      throw new BadRequestException(`Wastage request is already ${val.status}`);
    }

    const approver = await this.prisma.user.findUnique({ where: { id: approverUserId } });
    if (!approver || !approver.isActive) {
      throw new NotFoundException('Approver not found or inactive');
    }
    if (val.requiredApproverRole === 'OWNER' && approver.role !== 'OWNER') {
      throw new BadRequestException('Only the Owner can reject Manager wastage requests');
    }
    if (val.requiredApproverRole === 'MANAGER' && approver.role !== 'MANAGER' && approver.role !== 'OWNER') {
      throw new BadRequestException('Only a Manager or Owner can reject this wastage request');
    }

    await this.prisma.auditLog.update({
      where: { id: requestId },
      data: {
        action: 'WASTAGE_REJECTED',
        newValue: {
          ...val,
          status: 'REJECTED',
          reviewedById: approver.id,
          reviewedByName: approver.name,
          reviewedAt: new Date().toISOString(),
        },
      },
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return { status: 'REJECTED' };
  }

  private async executeRecordWastage(
    userId: string,
    ingredientId: string,
    quantity: number,
    reason: string,
    locationType: LocationType = LocationType.KITCHEN_STORE,
  ) {
    const store = await this.prisma.inventoryLocation.findUnique({
      where: { type: locationType },
    });
    if (!store) throw new BadRequestException(`${locationType} store not found`);

    const ingredient = await this.prisma.ingredient.findUnique({
      where: { id: ingredientId },
      include: { baseUnit: true },
    });
    if (!ingredient) throw new NotFoundException('Ingredient not found');

    let user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      user = await this.prisma.user.findFirst({ where: { role: 'KITCHEN_STOREKEEPER', isActive: true } });
    }
    const resolvedUserId = user ? user.id : userId;

    const txn = await this.prisma.$transaction(async (tx) => {
      const balance = await tx.inventoryBalance.findUnique({
        where: {
          locationId_ingredientId: {
            locationId: store.id,
            ingredientId,
          },
        },
      });

      if (!balance || Number(balance.quantity) < quantity) {
        throw new BadRequestException(
          `Cannot waste more than current ${locationType === LocationType.MAIN_STORE ? 'main' : 'kitchen'} stock (${balance?.quantity || 0})`,
        );
      }

      await tx.inventoryBalance.update({
        where: { id: balance.id },
        data: { quantity: { decrement: quantity } },
      });

      const unitCost = ingredient.currentCostPerBaseUnit;
      const totalCost = new Prisma.Decimal(quantity).mul(unitCost);

      return tx.inventoryTransaction.create({
        data: {
          transactionType: InventoryTransactionType.WASTAGE,
          sourceLocationId: store.id,
          ingredientId,
          quantity,
          unitCost,
          totalCost,
          reason,
          userId: resolvedUserId,
        },
      });
    });

    this.eventsGateway.broadcastInventoryUpdated();
    await this.checkAndEmitLowStockAlert(ingredientId, locationType);
    return txn;
  }

  // 7. Get All Transfers
  async getTransfers() {
    return this.prisma.stockTransfer.findMany({
      include: {
        items: { include: { ingredient: { include: { baseUnit: true } }, unit: true } },
        requestedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // 8. Get Immutable Transaction Ledger (with pagination, type filtering, search, date, and total count)
  async getLedger(limit?: number, page = 1, type?: string, search?: string, date?: string) {
    const where: any = {};

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      const start = new Date(`${date.trim()}T00:00:00.000Z`);
      const end = new Date(`${date.trim()}T23:59:59.999Z`);
      where.createdAt = { gte: start, lte: end };
    }

    if (type && type !== 'ALL') {
      if (type === 'TRANSFER') {
        where.transactionType = {
          in: ['TRANSFER_DISPATCH', 'TRANSFER_RECEIVE', 'TRANSFER_REJECT'],
        };
      } else if (type === 'MANUAL_ADJUSTMENT' || type === 'ADJUSTMENT') {
        where.transactionType = 'ADJUSTMENT';
      } else {
        where.transactionType = type;
      }
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { ingredient: { name: { contains: q, mode: 'insensitive' } } },
        { referenceId: { contains: q, mode: 'insensitive' } },
        { reason: { contains: q, mode: 'insensitive' } },
        { user: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const total = await this.prisma.inventoryTransaction.count({ where });
    const computedTotalPages = limit && limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
    const safePage = Math.min(Math.max(1, page), computedTotalPages);

    // If limit is 0 or undefined, return all
    const queryOptions: any = {
      where,
      include: {
        ingredient: { include: { baseUnit: true } },
        sourceLocation: true,
        destLocation: true,
        user: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    };

    if (limit && limit > 0) {
      queryOptions.take = limit;
      queryOptions.skip = (safePage - 1) * limit;
    }

    const data = await this.prisma.inventoryTransaction.findMany(queryOptions);

    return {
      data,
      total,
      page: safePage,
      limit: limit || total,
      totalPages: computedTotalPages,
    };
  }

  // 9. Suppliers Management
  async getSuppliers() {
    return this.prisma.supplier.findMany({
      include: { _count: { select: { purchases: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createSupplier(data: { name: string; contactPerson?: string; phone?: string; email?: string; address?: string }) {
    return this.prisma.supplier.create({ data });
  }

  async updateSupplier(
    id: string,
    data: { name?: string; contactPerson?: string; phone?: string; email?: string; address?: string },
  ) {
    const existing = await this.prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Supplier not found');

    return this.prisma.supplier.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.contactPerson !== undefined ? { contactPerson: data.contactPerson.trim() || null } : {}),
        ...(data.phone !== undefined ? { phone: data.phone.trim() || null } : {}),
        ...(data.email !== undefined ? { email: data.email.trim() || null } : {}),
        ...(data.address !== undefined ? { address: data.address.trim() || null } : {}),
      },
    });
  }

  async deleteSupplier(id: string) {
    const existing = await this.prisma.supplier.findUnique({
      where: { id },
      include: { _count: { select: { purchases: true } } },
    });
    if (!existing) throw new NotFoundException('Supplier not found');
    if (existing._count.purchases > 0) {
      throw new BadRequestException(
        `Cannot delete "${existing.name}" because it has ${existing._count.purchases} recorded delivery(s). Please edit it instead.`,
      );
    }

    await this.prisma.supplier.delete({ where: { id } });
    return { success: true, id };
  }

  // 10. Purchase Order / Goods Receipt (Supplier -> Main Store Bulk Restock)
  async recordPurchaseReceipt(data: {
    supplierId: string;
    invoiceNumber?: string;
    createdById: string;
    notes?: string;
    destinationLocationType?: 'MAIN_STORE' | 'KITCHEN_STORE';
    items: {
      ingredientId: string;
      quantity: number; // in base units (grams/ml/pcs)
      totalCost: number; // total monetary value paid for this line
      unitId: string;
    }[];
  }) {
    const locationType =
      data.destinationLocationType === 'KITCHEN_STORE' ? LocationType.KITCHEN_STORE : LocationType.MAIN_STORE;
    const targetStore = await this.prisma.inventoryLocation.findUnique({
      where: { type: locationType },
    });
    if (!targetStore) {
      throw new BadRequestException(
        locationType === LocationType.KITCHEN_STORE ? 'Kitchen Store not found' : 'Main Store not found',
      );
    }

    let buyer = await this.prisma.user.findUnique({ where: { id: data.createdById } });
    if (!buyer) {
      buyer = await this.prisma.user.findFirst({ where: { role: 'MAIN_STOREKEEPER', isActive: true } });
    }
    const buyerId = buyer ? buyer.id : data.createdById;

    const poCount = await this.prisma.purchaseOrder.count();
    const poNumber = `PO-${new Date().getFullYear()}-${String(poCount + 1).padStart(4, '0')}`;
    const totalOrderCost = data.items.reduce((s, i) => s + i.totalCost, 0);

    return await this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.create({
        data: {
          poNumber,
          invoiceNumber: data.invoiceNumber,
          supplierId: data.supplierId,
          locationId: targetStore.id,
          totalAmount: totalOrderCost,
          status: 'RECEIVED',
          notes: data.notes,
          createdById: buyerId,
          items: {
            create: data.items.map((i) => ({
              ingredientId: i.ingredientId,
              quantity: i.quantity,
              unitCost: i.quantity > 0 ? i.totalCost / i.quantity : 0,
              totalCost: i.totalCost,
              unitId: i.unitId,
            })),
          },
        },
        include: { items: { include: { ingredient: true } }, supplier: true },
      });

      // Update destination store stock balance and Weighted Average Cost for each ingredient
      for (const item of data.items) {
        const unitCostPerGram = item.quantity > 0 ? item.totalCost / item.quantity : 0;

        const currentBalance = await tx.inventoryBalance.findUnique({
          where: {
            locationId_ingredientId: {
              locationId: targetStore.id,
              ingredientId: item.ingredientId,
            },
          },
          include: { ingredient: true },
        });

        // Recalculate Weighted Average Cost (WAC)
        if (currentBalance) {
          const oldQty = Number(currentBalance.quantity);
          const oldValuation = oldQty * Number(currentBalance.ingredient.currentCostPerBaseUnit);
          const newQty = oldQty + item.quantity;
          const newValuation = oldValuation + item.totalCost;
          const weightedCostPerBaseUnit = newQty > 0 ? newValuation / newQty : unitCostPerGram;

          await tx.ingredient.update({
            where: { id: item.ingredientId },
            data: { currentCostPerBaseUnit: weightedCostPerBaseUnit },
          });

          await tx.inventoryBalance.update({
            where: { id: currentBalance.id },
            data: { quantity: { increment: item.quantity } },
          });
        } else {
          await tx.ingredient.update({
            where: { id: item.ingredientId },
            data: { currentCostPerBaseUnit: unitCostPerGram },
          });

          await tx.inventoryBalance.create({
            data: {
              locationId: targetStore.id,
              ingredientId: item.ingredientId,
              quantity: item.quantity,
            },
          });
        }

        // Write immutable ledger entry
        await tx.inventoryTransaction.create({
          data: {
            transactionType: InventoryTransactionType.PURCHASE_RECEIPT,
            destLocationId: targetStore.id,
            ingredientId: item.ingredientId,
            quantity: item.quantity,
            unitCost: unitCostPerGram,
            totalCost: item.totalCost,
            referenceId: po.poNumber,
            reason: `Goods receipt (${locationType === LocationType.KITCHEN_STORE ? 'Kitchen Store' : 'Main Store'}) from ${po.supplier?.name || 'supplier'} (${po.poNumber})`,
            userId: buyerId,
          },
        });
      }

      return po;
    });
  }

  // 11. Recipe Builder / Update Recipe Ingredients
  async updateRecipe(menuItemId: string, yieldPortions: number, ingredientsList: { ingredientId: string; quantity: number; unitId: string }[]) {
    return await this.prisma.$transaction(async (tx) => {
      let recipe = await tx.recipe.findUnique({ where: { menuItemId } });
      if (!recipe) {
        recipe = await tx.recipe.create({
          data: {
            menuItemId,
            yieldPortions,
            prepInstructions: 'Chef standard preparation',
          },
        });
      } else {
        await tx.recipe.update({
          where: { id: recipe.id },
          data: { yieldPortions, version: { increment: 1 } },
        });
        // Clear previous ingredients
        await tx.recipeIngredient.deleteMany({ where: { recipeId: recipe.id } });
      }

      // Add new ingredient requirements
      for (const ing of ingredientsList) {
        await tx.recipeIngredient.create({
          data: {
            recipeId: recipe.id,
            ingredientId: ing.ingredientId,
            quantity: ing.quantity,
            unitId: ing.unitId,
          },
        });
      }

      return tx.recipe.findUnique({
        where: { id: recipe.id },
        include: {
          ingredients: { include: { ingredient: { include: { baseUnit: true } }, unit: true } },
          menuItem: true,
        },
      });
    });
  }

  // 12. Direct Stock Adjustment (Add stock or Edit/Adjust counted balance for Main Store or Kitchen Store)
  async adjustStock(
    userId: string,
    locationType: LocationType,
    ingredientId: string,
    deltaQuantity: number | undefined,
    reason: string,
    options?: { targetQuantity?: number; actorRole?: string },
  ) {
    const trimmedReason = (reason || '').trim();
    if (!trimmedReason) {
      throw new BadRequestException('A reason is required for every stock adjustment.');
    }

    const user = userId ? await this.prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user) {
      throw new ForbiddenException('Authenticated user record not found for stock adjustment.');
    }
    const actorRole = options?.actorRole || user.role;

    if (actorRole === 'HEAD_CHEF' && deltaQuantity !== undefined && Number(deltaQuantity) > 0) {
      return this.createStockAddRequest(
        user.id,
        [{ ingredientId, quantity: Number(deltaQuantity) }],
        trimmedReason,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const location = await tx.inventoryLocation.findFirst({ where: { type: locationType } });
      if (!location) throw new BadRequestException(`Location ${locationType} not found`);

      const ingredient = await tx.ingredient.findUnique({ where: { id: ingredientId }, include: { baseUnit: true } });
      if (!ingredient) throw new BadRequestException(`Ingredient not found`);

      const balance = await tx.inventoryBalance.findUnique({
        where: {
          locationId_ingredientId: {
            locationId: location.id,
            ingredientId,
          },
        },
      });

      const currentQty = balance ? Number(balance.quantity) : 0;

      let computedDelta: number;
      let newQty: number;
      if (options?.targetQuantity !== undefined && options?.targetQuantity !== null) {
        const targetNum = Number(options.targetQuantity);
        if (isNaN(targetNum) || targetNum < 0) {
          throw new BadRequestException('Adjusted stock balance must be 0 or greater.');
        }
        newQty = targetNum;
        computedDelta = Number((newQty - currentQty).toFixed(4));
      } else {
        computedDelta = Number(deltaQuantity);
        if (isNaN(computedDelta)) {
          throw new BadRequestException('Valid adjustment quantity is required.');
        }
        newQty = Number((currentQty + computedDelta).toFixed(4));
      }

      if (computedDelta === 0) {
        throw new BadRequestException('New stock balance matches current balance. No adjustment needed.');
      }

      if (newQty < 0) {
        throw new BadRequestException(
          `Cannot adjust below 0 ${ingredient.baseUnit.symbol}. Current available balance is ${currentQty} ${ingredient.baseUnit.symbol}.`,
        );
      }

      // Restrict downward stock adjustments (reducing stock) strictly to OWNER
      if (computedDelta < 0 && actorRole !== 'OWNER') {
        throw new ForbiddenException(
          'Only the Owner is authorized to reduce stock balances via adjustment. Record spoiled items under Wastage or request Owner approval.',
        );
      }

      const updatedBalance = await tx.inventoryBalance.upsert({
        where: {
          locationId_ingredientId: {
            locationId: location.id,
            ingredientId,
          },
        },
        update: { quantity: newQty },
        create: {
          locationId: location.id,
          ingredientId,
          quantity: newQty,
        },
      });

      const unitCost = ingredient.currentCostPerBaseUnit;
      const absQty = Math.abs(computedDelta);
      const totalCost = new Prisma.Decimal(absQty).mul(unitCost);

      const txn = await tx.inventoryTransaction.create({
        data: {
          transactionType: InventoryTransactionType.ADJUSTMENT,
          sourceLocationId: location.id,
          ingredientId,
          quantity: computedDelta,
          unitCost,
          totalCost,
          reason: trimmedReason,
          userId: user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: 'STOCK_ADJUSTMENT',
          entityName: 'InventoryBalance',
          entityId: updatedBalance.id,
          oldValue: {
            ingredientId,
            ingredientName: ingredient.name,
            locationType,
            quantity: currentQty,
            unit: ingredient.baseUnit.symbol,
          },
          newValue: {
            ingredientId,
            ingredientName: ingredient.name,
            locationType,
            quantity: newQty,
            deltaQuantity: computedDelta,
            unit: ingredient.baseUnit.symbol,
          },
          reason: trimmedReason,
        },
      });

      return { balance: updatedBalance, transaction: txn };
    });

    this.eventsGateway.broadcastInventoryUpdated();
    if (result?.transaction && Number(result.transaction.quantity) > 0) {
      await this.setIngredientMeta(ingredientId, { manualLowStockFlag: false }, userId).catch(() => {});
    }
    await this.checkAndEmitLowStockAlert(ingredientId, locationType);
    return result;
  }

  // 13. Direct Transfer Dispatch (Main Storekeeper sends directly to Kitchen Store)
  async directDispatchTransfer(
    sentById: string,
    items: { ingredientId: string; quantity: number }[],
    notes?: string,
  ) {
    let sender = null;
    if (sentById) {
      sender = await this.prisma.user.findUnique({ where: { id: sentById } });
    }
    if (!sender) {
      sender = await this.prisma.user.findFirst({ where: { role: 'MAIN_STOREKEEPER', isActive: true } });
    }
    const resolvedSenderId = sender ? sender.id : sentById;

    const fullResult = await this.prisma.$transaction(async (tx) => {
      const mainStore = await tx.inventoryLocation.findFirst({ where: { type: LocationType.MAIN_STORE } });
      const kitchenStore = await tx.inventoryLocation.findFirst({ where: { type: LocationType.KITCHEN_STORE } });

      if (!mainStore || !kitchenStore) throw new BadRequestException('Stores not initialized');

      // Verify balances in Main Store
      for (const item of items) {
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            locationId_ingredientId: {
              locationId: mainStore.id,
              ingredientId: item.ingredientId,
            },
          },
          include: { ingredient: { include: { baseUnit: true } } },
        });

        if (!balance || Number(balance.quantity) < item.quantity) {
          throw new BadRequestException(
            `Insufficient Main Store balance for ${balance?.ingredient.name || 'ingredient'}. Available: ${balance?.quantity || 0}`,
          );
        }

        // Deduct from Main Store immediately
        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { quantity: { decrement: item.quantity } },
        });
      }

      // Generate Transfer Number
      const count = await tx.stockTransfer.count();
      const transferNumber = `TRF-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      // Create Stock Transfer directly as DISPATCHED
      const transfer = await tx.stockTransfer.create({
        data: {
          transferNumber,
          sourceLocationId: mainStore.id,
          destLocationId: kitchenStore.id,
          status: TransferStatus.DISPATCHED,
          requestedById: resolvedSenderId,
          approvedById: resolvedSenderId,
          dispatchedAt: new Date(),
          notes: notes || 'Direct Stock Dispatch from Main Storekeeper to Kitchen',
        },
      });

      // Create Transfer Items & Ledger transactions
      for (const item of items) {
        const ing = await tx.ingredient.findUnique({ where: { id: item.ingredientId } });
        if (!ing) continue;

        await tx.stockTransferItem.create({
          data: {
            transferId: transfer.id,
            ingredientId: item.ingredientId,
            requestedQty: item.quantity,
            dispatchedQty: item.quantity,
            unitId: ing.baseUnitId,
          },
        });

        const unitCost = ing.currentCostPerBaseUnit;
        await tx.inventoryTransaction.create({
          data: {
            transactionType: InventoryTransactionType.TRANSFER_DISPATCH,
            sourceLocationId: mainStore.id,
            destLocationId: kitchenStore.id,
            ingredientId: item.ingredientId,
            quantity: item.quantity,
            unitCost,
            totalCost: new Prisma.Decimal(item.quantity).mul(unitCost),
            referenceId: transferNumber,
            reason: `Dispatched to Kitchen: ${transferNumber}`,
            userId: resolvedSenderId,
          },
        });
      }

      const fullTransfer = await tx.stockTransfer.findUnique({
        where: { id: transfer.id },
        include: {
          items: { include: { ingredient: { include: { baseUnit: true } }, unit: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
          requestedBy: { select: { id: true, name: true, role: true } },
        },
      });

      this.eventsGateway.broadcastTransferUpdated(fullTransfer);
      await this.notificationsService.notifyRoles({
        type: 'TRANSFER_ALERT',
        title: 'Inventory Transfer Dispatched',
        message: `Transfer ${fullTransfer?.transferNumber || ''} dispatched to Kitchen — awaiting confirmation.`,
        url: '/inventory#transfers',
        targetRoles: ['HEAD_CHEF', 'OWNER', 'MANAGER'],
        excludeUserId: sentById,
        dedupKey: `TR-SEND-${fullTransfer?.id || Date.now()}`,
      });
      return fullTransfer;
    });

    const nowIso = new Date().toISOString();
    for (const item of items || []) {
      const qty = Number(item.quantity || 0);
      if (item.ingredientId && qty > 0) {
        await this.setIngredientMeta(item.ingredientId, { lastGivenAt: nowIso, lastGivenQty: qty }, sentById).catch(() => {});
      }
    }
    return fullResult;
  }

  async getIngredients() {
    return this.prisma.ingredient.findMany({
      where: { isActive: true },
      include: {
        baseUnit: true,
        balances: {
          include: { location: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async getUnits() {
    return this.prisma.unit.findMany({
      orderBy: { name: 'asc' },
    });
  }

  async createIngredient(data: {
    name: string;
    sku?: string;
    category?: string;
    baseUnitId: string;
    currentCostPerBaseUnit: number;
    reorderThresholdMain?: number;
    reorderThresholdKitchen?: number;
    initialMainStock?: number;
    initialKitchenStock?: number;
  }) {
    let sku = data.sku?.trim();
    if (!sku) {
      const sanitized = data.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      sku = `ING-${sanitized}-${Math.floor(100 + Math.random() * 900)}`;
    }

    return await this.prisma.$transaction(async (tx) => {
      const mainStore = await tx.inventoryLocation.findUnique({
        where: { type: LocationType.MAIN_STORE },
      });
      const kitchenStore = await tx.inventoryLocation.findUnique({
        where: { type: LocationType.KITCHEN_STORE },
      });

      const ingredient = await tx.ingredient.create({
        data: {
          name: data.name.trim(),
          sku,
          category: data.category?.trim() || 'General',
          baseUnitId: data.baseUnitId,
          currentCostPerBaseUnit: new Prisma.Decimal(data.currentCostPerBaseUnit),
          reorderThresholdMain: new Prisma.Decimal(data.reorderThresholdMain ?? 1000),
          reorderThresholdKitchen: new Prisma.Decimal(data.reorderThresholdKitchen ?? 200),
          isActive: true,
        },
        include: { baseUnit: true },
      });

      if (mainStore) {
        const mainQty = data.initialMainStock && data.initialMainStock > 0 ? Number(data.initialMainStock) : 0;
        await tx.inventoryBalance.create({
          data: {
            locationId: mainStore.id,
            ingredientId: ingredient.id,
            quantity: new Prisma.Decimal(mainQty),
            reservedQuantity: new Prisma.Decimal(0),
          },
        });
      }

      if (kitchenStore) {
        const kitchenQty = data.initialKitchenStock && data.initialKitchenStock > 0 ? Number(data.initialKitchenStock) : 0;
        await tx.inventoryBalance.create({
          data: {
            locationId: kitchenStore.id,
            ingredientId: ingredient.id,
            quantity: new Prisma.Decimal(kitchenQty),
            reservedQuantity: new Prisma.Decimal(0),
          },
        });
      }

      this.eventsGateway.broadcastInventoryUpdated();
      return ingredient;
    });
  }

  async updateIngredient(
    id: string,
    data: {
      name?: string;
      sku?: string;
      category?: string;
      baseUnitId?: string;
      currentCostPerBaseUnit?: number;
      reorderThresholdMain?: number;
      reorderThresholdKitchen?: number;
      isActive?: boolean;
    },
  ) {
    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.sku !== undefined) updateData.sku = data.sku.trim();
    if (data.category !== undefined) updateData.category = data.category.trim();
    if (data.baseUnitId !== undefined) updateData.baseUnitId = data.baseUnitId;
    if (data.currentCostPerBaseUnit !== undefined) {
      updateData.currentCostPerBaseUnit = new Prisma.Decimal(data.currentCostPerBaseUnit);
    }
    if (data.reorderThresholdMain !== undefined) {
      updateData.reorderThresholdMain = new Prisma.Decimal(data.reorderThresholdMain);
    }
    if (data.reorderThresholdKitchen !== undefined) {
      updateData.reorderThresholdKitchen = new Prisma.Decimal(data.reorderThresholdKitchen);
    }
    if (data.isActive !== undefined) updateData.isActive = data.isActive;

    const updated = await this.prisma.ingredient.update({
      where: { id },
      data: updateData,
      include: {
        baseUnit: true,
        balances: { include: { location: true } },
      },
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return updated;
  }

  async deleteIngredient(id: string) {
    const existing = await this.prisma.ingredient.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Stock item not found');
    }

    await this.prisma.ingredient.update({
      where: { id },
      data: { isActive: false },
    });

    this.eventsGateway.broadcastInventoryUpdated();
    return { success: true, id };
  }
}
