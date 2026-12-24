'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ChefHat } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { RecipeEditorWorkspace } from '@/components/RecipeEditorModal';
import { StockItemModal } from '@/components/StockItemModal';
import { CardGridSkeleton } from '@/components/ui/skeleton';

export default function RecipeEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const dishId = params?.id;

  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stockItemModalOpen, setStockItemModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [itemsData, unitsData] = await Promise.all([
        fetchApi('/menu/items'),
        fetchApi('/inventory/units').catch(() => []),
      ]);
      if (Array.isArray(itemsData)) {
        setMenuItems(itemsData);
      }
      if (Array.isArray(unitsData)) {
        setUnits(unitsData);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load recipe data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeItem = menuItems.find((item) => item.id === dishId) || null;
  const goBackToRecipes = () => router.push('/inventory?tab=recipes');

  if (loading) {
    return (
      <div className="flex-1 bg-[#F8F9FA] text-stone-900 font-sans p-4 sm:p-6 lg:p-8">
        <div className="max-w-5xl mx-auto space-y-5">
          <div className="h-16 w-full rounded-3xl bg-white border border-stone-200/90 animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-3xl bg-white border border-stone-200/90 animate-pulse" />
            <div className="h-24 rounded-3xl bg-white border border-stone-200/90 animate-pulse" />
            <div className="h-24 rounded-3xl bg-white border border-stone-200/90 animate-pulse" />
          </div>
          <CardGridSkeleton variant="list" count={4} gridClassName="grid-cols-1 gap-3" />
        </div>
      </div>
    );
  }

  if (error || !activeItem) {
    return (
      <div className="flex-1 bg-[#F8F9FA] text-stone-900 font-sans flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-stone-200/90 rounded-3xl p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <ChefHat className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-heading font-extrabold text-stone-900">
              {error ? 'Could not load recipe' : 'Dish not found'}
            </h1>
            <p className="text-xs text-stone-500 leading-relaxed">
              {error || 'The selected menu item could not be found.'}
            </p>
          </div>
          <button
            type="button"
            onClick={goBackToRecipes}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs cursor-pointer active:scale-95"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Recipes</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <RecipeEditorWorkspace
        mode="page"
        menuItem={activeItem}
        allMenuItems={menuItems}
        onClose={goBackToRecipes}
        onRecipeSaved={goBackToRecipes}
        onDishChange={(nextId) => router.replace(`/inventory/recipes/${nextId}`)}
        onOpenCreateStockItem={() => setStockItemModalOpen(true)}
      />
      <StockItemModal
        isOpen={stockItemModalOpen}
        onClose={() => setStockItemModalOpen(false)}
        item={null}
        units={units}
        onSaved={loadData}
      />
    </>
  );
}
