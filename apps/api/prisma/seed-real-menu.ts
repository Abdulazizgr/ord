import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

interface ExtractedItem {
  id: string;
  category_id: string;
  name: string;
  name_am: string | null;
  description: string | null;
  description_am: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  sort_order: number;
}

interface ExtractedCategory {
  id: string;
  name: string;
  name_am: string | null;
  icon: string | null;
  sort_order: number;
}

interface ExtractedMenu {
  categories: ExtractedCategory[];
  items: ExtractedItem[];
}

const categoryMeta: Record<string, { badgeColor: string; iconName: string; prepSection: string; isDirectSale?: boolean }> = {
  cat_breakfast_10: { badgeColor: 'bg-amber-700', iconName: 'utensils', prepSection: 'HOT_KITCHEN' },
  cat_burger_20: { badgeColor: 'bg-red-700', iconName: 'burger', prepSection: 'HOT_KITCHEN' },
  cat_pizza_30: { badgeColor: 'bg-orange-600', iconName: 'pizza', prepSection: 'HOT_KITCHEN' },
  cat_clubsandwich_40: { badgeColor: 'bg-yellow-700', iconName: 'sandwich', prepSection: 'HOT_KITCHEN' },
  cat_wrap_50: { badgeColor: 'bg-lime-700', iconName: 'wrap', prepSection: 'HOT_KITCHEN' },
  cat_chicken_60: { badgeColor: 'bg-amber-600', iconName: 'drumstick', prepSection: 'HOT_KITCHEN' },
  cat_salad_70: { badgeColor: 'bg-emerald-600', iconName: 'salad', prepSection: 'COLD_KITCHEN' },
  cat_pasta_80: { badgeColor: 'bg-yellow-600', iconName: 'pasta', prepSection: 'HOT_KITCHEN' },
  cat_mojito_90: { badgeColor: 'bg-teal-600', iconName: 'glass-water', prepSection: 'BAR_COFFEE' },
  cat_softdrinks_100: { badgeColor: 'bg-blue-600', iconName: 'bottle-water', prepSection: 'BAR_COFFEE', isDirectSale: true },
  cat_juices_110: { badgeColor: 'bg-orange-500', iconName: 'cup-soda', prepSection: 'BAR_COFFEE' },
  cat_shakes_120: { badgeColor: 'bg-purple-600', iconName: 'ice-cream', prepSection: 'BAR_COFFEE' },
  cat_hotdrinks_130: { badgeColor: 'bg-emerald-800', iconName: 'coffee', prepSection: 'BAR_COFFEE' },
  cat_iceddrink_140: { badgeColor: 'bg-cyan-600', iconName: 'snowflake', prepSection: 'BAR_COFFEE' },
  cat_desserts_150: { badgeColor: 'bg-pink-600', iconName: 'cake', prepSection: 'BAKERY' },
  cat_dessertskg_160: { badgeColor: 'bg-rose-600', iconName: 'gift', prepSection: 'BAKERY' },
};

export async function seedRealMenu() {
  console.log('🔄 Loading authentic menu from extracted_menu/menu_data.json...');
  const possiblePaths = [
    path.resolve(process.cwd(), 'extracted_menu/menu_data.json'),
    path.resolve(process.cwd(), '../../extracted_menu/menu_data.json'),
    path.resolve(__dirname, '../../../extracted_menu/menu_data.json'),
    '/home/nebiyu/Desktop/Noorcent/Nitsuh-ordering/extracted_menu/menu_data.json'
  ];
  let menuPath = possiblePaths.find(p => fs.existsSync(p));
  if (!menuPath) {
    throw new Error(`Menu data not found in paths: ${possiblePaths.join(', ')}`);
  }

  const rawData = fs.readFileSync(menuPath, 'utf-8');
  const menuData: ExtractedMenu = JSON.parse(rawData);

  console.log(`Found ${menuData.categories.length} raw categories, ${menuData.items.length} dishes.`);

  // 1. Unlink existing addons from old categories & menuItems so they aren't lost
  await prisma.menuItemAddon.updateMany({
    data: { categoryId: null, menuItemId: null }
  });

  // 2. Clean out old recipes and recipe ingredients
  console.log('Cleaning existing recipes and ingredients...');
  await prisma.recipeIngredient.deleteMany({});
  await prisma.recipe.deleteMany({});

  // 3. Clean out old menu items
  console.log('Removing old mock menu items...');
  await prisma.menuItem.deleteMany({});

  // 4. Clean out old categories except Add-ons
  console.log('Removing old categories...');
  await prisma.category.deleteMany({
    where: { name: { not: 'Add-ons' } }
  });

  // Ensure Add-ons category exists
  let addonsCategory = await prisma.category.findUnique({ where: { name: 'Add-ons' } });
  if (!addonsCategory) {
    addonsCategory = await prisma.category.create({
      data: {
        name: 'Add-ons',
        displayOrder: 999,
        iconName: 'layers',
        badgeColor: 'bg-zinc-700',
        isActive: true,
      }
    });
  }

  // 5. Insert the 16 active categories
  const activeCategoryIds = new Set(menuData.items.map(it => it.category_id));
  const createdCategories: Record<string, string> = {}; // extracted_id -> db_id

  console.log('Creating 16 authentic categories...');
  for (const cat of menuData.categories) {
    if (!activeCategoryIds.has(cat.id)) {
      continue; // Skip categories without dishes (e.g. cat-breakfast)
    }

    const meta = categoryMeta[cat.id] || {
      badgeColor: 'bg-emerald-700',
      iconName: 'utensils',
      prepSection: 'HOT_KITCHEN'
    };

    const categoryName = cat.name.includes('/')
      ? cat.name
      : (cat.name_am ? `${cat.name} / ${cat.name_am}` : cat.name);

    const created = await prisma.category.create({
      data: {
        id: cat.id,
        name: categoryName,
        displayOrder: cat.sort_order,
        iconName: meta.iconName,
        badgeColor: meta.badgeColor,
        isActive: true,
      }
    });

    createdCategories[cat.id] = created.id;
    console.log(`  ✓ Category: ${categoryName} (${created.id})`);
  }

  // 6. Insert all 149 dishes
  console.log(`Inserting ${menuData.items.length} authentic dishes...`);
  let inserted = 0;
  for (const item of menuData.items) {
    const meta = categoryMeta[item.category_id] || {
      prepSection: 'HOT_KITCHEN',
      isDirectSale: false
    };

    const fullName = item.name_am && !item.name.includes(item.name_am)
      ? `${item.name} / ${item.name_am}`
      : item.name;

    const description = item.description || item.description_am || null;

    await prisma.menuItem.create({
      data: {
        id: item.id,
        categoryId: createdCategories[item.category_id] || item.category_id,
        name: fullName,
        description: description,
        price: item.price,
        imageUrl: item.image_url,
        prepSection: meta.prepSection,
        isDirectSale: meta.isDirectSale ?? false,
        isAvailable: item.is_available ?? true,
      }
    });
    inserted++;
  }

  console.log(`✅ Successfully seeded ${inserted} real menu items across ${Object.keys(createdCategories).length} categories!`);

  // Relink addons to burger/pizza/hotdrinks categories if they match
  const burgerCat = createdCategories['cat_burger_20'];
  const pizzaCat = createdCategories['cat_pizza_30'];
  const coffeeCat = createdCategories['cat_hotdrinks_130'];

  if (burgerCat) {
    await prisma.menuItemAddon.updateMany({
      where: { name: { contains: 'Patty' } },
      data: { categoryId: burgerCat }
    });
  }
  if (pizzaCat) {
    await prisma.menuItemAddon.updateMany({
      where: { name: { contains: 'Cheese' } },
      data: { categoryId: pizzaCat }
    });
  }
  if (coffeeCat) {
    await prisma.menuItemAddon.updateMany({
      where: { name: { contains: 'Milk' } },
      data: { categoryId: coffeeCat }
    });
  }
}

if (require.main === module) {
  seedRealMenu()
    .catch((err) => {
      console.error('Error seeding real menu:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
