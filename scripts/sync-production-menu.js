const fs = require('fs');
const path = require('path');

const API_BASE = 'https://nitsuh-ordering-system-orpin.vercel.app';

// Meta info for categories
const categoryMeta = {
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

async function main() {
  console.log('🚀 Logging in to production API...');
  const loginRes = await fetch(`${API_BASE}/auth/login-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: '15be38f9-0208-444b-ad6b-41abddce52a8', pin: '2222' }),
  });

  const loginData = await loginRes.json();
  if (!loginData.accessToken) {
    throw new Error(`Login failed: ${JSON.stringify(loginData)}`);
  }
  const token = loginData.accessToken;
  console.log('✅ Logged in successfully!');

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // 1. Fetch current categories & items on production
  console.log('Fetching existing production categories and items...');
  const existingCatsRes = await fetch(`${API_BASE}/menu/categories`, { headers: authHeaders });
  const existingCats = await existingCatsRes.json();
  console.log(`Found ${existingCats.length} active categories on production.`);

  const existingItemsRes = await fetch(`${API_BASE}/menu/items`, { headers: authHeaders });
  const existingItems = await existingItemsRes.json();
  console.log(`Found ${existingItems.length} active items on production.`);

  // 2. Load extracted authentic menu
  const menuPath = path.resolve(__dirname, '../extracted_menu/menu_data.json');
  const rawMenu = fs.readFileSync(menuPath, 'utf8');
  const menuData = JSON.parse(rawMenu);
  console.log(`Loaded authentic menu: ${menuData.categories.length} categories, ${menuData.items.length} dishes.`);

  // 3. Deactivate old mock categories (except Add-ons)
  for (const cat of existingCats) {
    if (cat.name === 'Add-ons') continue;
    // If it's one of the old categories: "Coffee", "Tea", "Main Dishes", "Snack & Fast Food", "Beverages (Retail)"
    if (['Coffee', 'Tea', 'Main Dishes', 'Snack & Fast Food', 'Beverages (Retail)'].includes(cat.name)) {
      console.log(`Deactivating old category "${cat.name}" (${cat.id})...`);
      await fetch(`${API_BASE}/menu/categories/${cat.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
    }
  }

  // Deactivate or delete old 12 mock items
  for (const item of existingItems) {
    // If it belongs to one of the old categories
    if (['Coffee', 'Tea', 'Main Dishes', 'Snack & Fast Food', 'Beverages (Retail)'].includes(item.category?.name)) {
      console.log(`Deactivating old mock item "${item.name}"...`);
      // Try to delete; if referenced, set isAvailable: false
      const delRes = await fetch(`${API_BASE}/menu/items/${item.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!delRes.ok) {
        await fetch(`${API_BASE}/menu/items/${item.id}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ isAvailable: false }),
        });
      }
    }
  }

  // 4. Create or reuse authentic categories
  // Re-fetch categories to get current state
  const updatedCatsRes = await fetch(`${API_BASE}/menu/categories`, { headers: authHeaders });
  const updatedCats = await updatedCatsRes.json();
  const catNameToId = new Map(updatedCats.map((c) => [c.name.toLowerCase().trim(), c.id]));

  const activeCategoryIds = new Set(menuData.items.map((it) => it.category_id));
  const createdCategoryMap = {}; // extracted_cat_id -> remote_cat_id

  console.log('Ensuring 16 authentic categories exist on production...');
  for (const cat of menuData.categories) {
    if (!activeCategoryIds.has(cat.id)) continue;

    const meta = categoryMeta[cat.id] || {
      badgeColor: 'bg-emerald-700',
      iconName: 'utensils',
      prepSection: 'HOT_KITCHEN',
    };

    const categoryName = cat.name.includes('/')
      ? cat.name
      : cat.name_am
      ? `${cat.name} / ${cat.name_am}`
      : cat.name;

    const existingId = catNameToId.get(categoryName.toLowerCase().trim());
    if (existingId) {
      createdCategoryMap[cat.id] = existingId;
      console.log(`  Existing Category: ${categoryName} -> ${existingId}`);
    } else {
      console.log(`  Creating Category: ${categoryName}...`);
      const createRes = await fetch(`${API_BASE}/menu/categories`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: categoryName,
          displayOrder: cat.sort_order,
          iconName: meta.iconName,
          badgeColor: meta.badgeColor,
        }),
      });
      const newCat = await createRes.json();
      if (!newCat.id) {
        console.error(`  Failed to create category ${categoryName}:`, newCat);
      } else {
        createdCategoryMap[cat.id] = newCat.id;
        catNameToId.set(categoryName.toLowerCase().trim(), newCat.id);
        console.log(`  Created Category: ${categoryName} (${newCat.id})`);
      }
    }
  }

  // 5. Check already created items to avoid duplicate insertion
  const freshItemsRes = await fetch(`${API_BASE}/menu/items`, { headers: authHeaders });
  const freshItems = await freshItemsRes.json();
  const existingItemNames = new Set(freshItems.map((i) => i.name.toLowerCase().trim()));

  console.log(`Inserting dishes (${menuData.items.length} total in extracted dataset)...`);
  let insertedCount = 0;
  let skippedCount = 0;

  for (const item of menuData.items) {
    const targetCatId = createdCategoryMap[item.category_id];
    if (!targetCatId) {
      console.warn(`  Warning: Category ID not found for ${item.category_id} (${item.name})`);
      continue;
    }

    const meta = categoryMeta[item.category_id] || {
      prepSection: 'HOT_KITCHEN',
      isDirectSale: false,
    };

    const fullName =
      item.name_am && !item.name.includes(item.name_am)
        ? `${item.name} / ${item.name_am}`
        : item.name;

    if (existingItemNames.has(fullName.toLowerCase().trim())) {
      skippedCount++;
      continue;
    }

    const description = item.description || item.description_am || null;

    const itemRes = await fetch(`${API_BASE}/menu/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: fullName,
        categoryId: targetCatId,
        price: item.price,
        description: description,
        prepSection: meta.prepSection,
        isDirectSale: meta.isDirectSale ?? false,
        imageUrl: item.image_url,
      }),
    });

    if (!itemRes.ok) {
      const errText = await itemRes.text();
      console.error(`  Failed to insert "${fullName}": ${errText}`);
    } else {
      insertedCount++;
      if (insertedCount % 20 === 0 || insertedCount === menuData.items.length) {
        console.log(`  Progress: ${insertedCount} items inserted...`);
      }
    }
  }

  console.log(`\n🎉 SYNC COMPLETED SUCCESSFULLY!`);
  console.log(`  Inserted: ${insertedCount} dishes`);
  console.log(`  Skipped (already existing): ${skippedCount} dishes`);

  // Final verification
  const verifyRes = await fetch(`${API_BASE}/menu/items`, { headers: authHeaders });
  const verifyItems = await verifyRes.json();
  console.log(`  Total Active Dishes on Production: ${verifyItems.length}`);
}

main().catch((err) => {
  console.error('Fatal error during production sync:', err);
  process.exit(1);
});
