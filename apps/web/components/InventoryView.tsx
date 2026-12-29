'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { canRolePerformAction } from '@/lib/permissions';
import { fetchApi } from '@/lib/api';
import { RecipeEditorModal } from '@/components/RecipeEditorModal';
import { useDialogBack } from '@/components/finance/shared';
import { StockItemModal } from '@/components/StockItemModal';
import { PurchaseForm, type PurchaseStart } from '@/components/suppliers/PurchaseForm';
import {
  Boxes,
  ArrowRightLeft,
  ChefHat,
  Trash2,
  AlertTriangle,
  History,
  Send,
  CheckCircle,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  PlusCircle,
  Edit3,
  DollarSign,
  X,
  Plus,
  Check,
  PackageCheck,
  ArrowRight,
  TrendingUp,
  Sliders,
  Search,
  Filter,
  Layers,
  Scale,
  ChevronDown
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import { useCenterActiveTab } from '@/lib/useCenterActiveTab';
import { CardGridSkeleton, InventoryWorkspaceSkeleton, TopRefreshBar } from '@/components/ui/skeleton';

export function InventoryView() {
  const router = useRouter();
  const { currentUser } = useAppStore();
  const { t } = useTranslation();
  const [activeTab, setActiveTabState] = useState<'catalog' | 'low_stock' | 'transfers' | 'recipes' | 'wastage' | 'ledger'>('catalog');

  const setActiveTab = (tab: 'catalog' | 'low_stock' | 'transfers' | 'recipes' | 'wastage' | 'ledger') => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined' && window.location.hash !== `#${tab}`) {
      window.location.hash = tab;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const validTabs = ['catalog', 'low_stock', 'transfers', 'recipes', 'wastage', 'ledger'] as const;
    const syncFromLocation = () => {
      const hashTab = window.location.hash.replace('#', '');
      const queryTab = new URLSearchParams(window.location.search).get('tab');
      const target = (validTabs as readonly string[]).includes(hashTab)
        ? hashTab
        : (validTabs as readonly string[]).includes(queryTab || '')
        ? queryTab
        : null;
      if (target) {
        setActiveTabState(target as (typeof validTabs)[number]);
      }
    };
    syncFromLocation();
    window.addEventListener('hashchange', syncFromLocation);
    return () => window.removeEventListener('hashchange', syncFromLocation);
  }, []);
  const [locations, setLocations] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [selectedRecipeItem, setSelectedRecipeItem] = useState<any | null>(null);
  const [ledgerData, setLedgerData] = useState<{
    data: any[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>({
    data: [],
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 1,
  });
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerLimit, setLedgerLimit] = useState(25);
  const [loadingLedger, setLoadingLedger] = useState(true);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerDateFilter, setLedgerDateFilter] = useState('');
  const [alerts, setAlerts] = useState<any[]>([]);

  // In-App Toast State (Replacing native browser alert)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  };

  // Rejection Modal State (Replacing window.prompt)
  const [rejectModal, setRejectModal] = useState<{ id: string; reason: string } | null>(null);
  const [rejecting, setRejecting] = useState(false);

  // Raw Stock Items Catalog (CRUD) State
  const [rawIngredients, setRawIngredients] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [stockItemModalOpen, setStockItemModalOpen] = useState(false);
  const [editingStockItem, setEditingStockItem] = useState<any | null>(null);
  const [deleteStockTarget, setDeleteStockTarget] = useState<any | null>(null);
  const [deletingStock, setDeletingStock] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('ALL');

  // Modals
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [recipeDishSearch, setRecipeDishSearch] = useState('');
  const [recipeDishFilter, setRecipeDishFilter] = useState<'ALL' | 'MISSING' | 'CONFIGURED'>('ALL');
  const [recipeCategoryFilter, setRecipeCategoryFilter] = useState('ALL');

  const openRecipeEditorPage = (dishId?: string) => {
    const targetId = dishId || selectedRecipeItem?.id || menuItems[0]?.id;
    if (!targetId) return;
    router.push(`/inventory/recipes/${targetId}`);
  };

  // Quick Stock Adjustment Modal State (Add or Adjust/Edit counted balance)
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  // New stock is bought, so it is added through the purchase form
  const [purchaseStart, setPurchaseStart] = useState<PurchaseStart | null>(null);
  useDialogBack(purchaseStart !== null, () => setPurchaseStart(null));
  const [adjustLocationType, setAdjustLocationType] = useState<'MAIN_STORE' | 'KITCHEN_STORE'>('MAIN_STORE');
  const [adjustIngredient, setAdjustIngredient] = useState<any | null>(null);
  const [adjustMode, setAdjustMode] = useState<'ADD' | 'ADJUST'>('ADD');
  const [adjustQuantity, setAdjustQuantity] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  // Direct Send to Kitchen Modal State (Global Batch mode vs Single-Item card mode)
  const [sendDirectModalOpen, setSendDirectModalOpen] = useState(false);
  const [sendDirectTargetItem, setSendDirectTargetItem] = useState<any | null>(null);
  const [singleSendQty, setSingleSendQty] = useState('');
  const [batchQuantities, setBatchQuantities] = useState<Record<string, string>>({});
  const [sendNotes, setSendNotes] = useState('');
  const [sendSearch, setSendSearch] = useState('');
  const [sendSubmitting, setSendSubmitting] = useState(false);

  // Catalog store filter switcher (ALL | MAIN | KITCHEN) & Countable filter
  const [catalogStoreFilter, setCatalogStoreFilter] = useState<'ALL' | 'MAIN' | 'KITCHEN'>('ALL');
  const [countabilityFilter, setCountabilityFilter] = useState<'ALL' | 'COUNTABLE' | 'NON_COUNTABLE'>('ALL');
  const [giveKitchenTarget, setGiveKitchenTarget] = useState<any | null>(null);
  const [giveKitchenQty, setGiveKitchenQty] = useState('');
  const [giveKitchenNotes, setGiveKitchenNotes] = useState('');
  const [giveKitchenSubmitting, setGiveKitchenSubmitting] = useState(false);
  const [stockAddRequests, setStockAddRequests] = useState<any[]>([]);
  const [chefAddModalOpen, setChefAddModalOpen] = useState(false);
  const [chefAddQuantities, setChefAddQuantities] = useState<Record<string, string>>({});
  const [chefAddNotes, setChefAddNotes] = useState('');
  const [chefAddSearch, setChefAddSearch] = useState('');
  const [chefAddSubmitting, setChefAddSubmitting] = useState(false);
  const [reviewingStockAddId, setReviewingStockAddId] = useState<string | null>(null);
  const [stockPage, setStockPage] = useState(1);
  const [lowStockPage, setLowStockPage] = useState(1);
  const [transferPage, setTransferPage] = useState(1);
  const [transferDateFilter, setTransferDateFilter] = useState('');
  const STOCK_PAGE_SIZE = 15;
  const TRANSFER_PAGE_SIZE = 10;

  const [thresholdModalOpen, setThresholdModalOpen] = useState(false);
  const [thresholdSearch, setThresholdSearch] = useState('');
  const [editingThresholds, setEditingThresholds] = useState<Record<string, { main: string; kitchen: string }>>({});
  const [savingThresholdId, setSavingThresholdId] = useState<string | null>(null);

  const role = currentUser?.role;
  const isHeadChefOnly = role === 'HEAD_CHEF' || role === 'KITCHEN_STOREKEEPER' || role === 'KITCHEN_STAFF';
  const isMainStorekeeper = role === 'MAIN_STOREKEEPER' || role === 'OWNER' || role === 'MANAGER';
  const isKitchenChef = role === 'KITCHEN_STOREKEEPER' || role === 'HEAD_CHEF' || role === 'OWNER' || role === 'MANAGER';
  const isKitchenReceiver = role === 'KITCHEN_STOREKEEPER' || role === 'HEAD_CHEF' || role === 'OWNER';
  const isOwnerOrManager = role === 'OWNER' || role === 'MANAGER';
  const isOwner = role === 'OWNER';
  const canAddStock = canRolePerformAction(role, 'adjust_stock');
  const canAdjustStock = isOwner && canRolePerformAction(role, 'adjust_stock');

  const mainTabsRef = useCenterActiveTab(activeTab);
  const recipeFilterRef = useCenterActiveTab(recipeDishFilter);
  const ledgerFilterRef = useCenterActiveTab(ledgerTypeFilter);

  // Wastage form state (Supports multi-item batch selection with synchronous double-submit lock)
  const [wasteQuantities, setWasteQuantities] = useState<Record<string, string>>({});
  const [wasteLocation, setWasteLocation] = useState<'MAIN_STORE' | 'KITCHEN_STORE'>('KITCHEN_STORE');
  const [wastageRequests, setWastageRequests] = useState<any[]>([]);
  const [reviewingWastageId, setReviewingWastageId] = useState<string | null>(null);
  const [ingredientMeta, setIngredientMeta] = useState<Record<string, any>>({});
  const [flaggingLowId, setFlaggingLowId] = useState<string | null>(null);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const autoSyncedRef = useRef(false);

  const handleSyncCatalog = async () => {
    if (syncingCatalog) return;
    setSyncingCatalog(true);
    try {
      await fetchApi('/inventory/sync-catalog', { method: 'POST' });
      showToast('Menu recipes and stock synced successfully!', 'success');
      loadData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to sync recipes', 'error');
    } finally {
      setSyncingCatalog(false);
    }
  };
  const [wasteSearch, setWasteSearch] = useState('');
  const [wasteReason, setWasteReason] = useState('Spoilage / Expired');
  const [customWasteReason, setCustomWasteReason] = useState('');
  const [wasteSubmitting, setWasteSubmitting] = useState(false);
  const [wasteSuccess, setWasteSuccess] = useState(false);
  const wasteSubmitLockRef = useRef(false);

  const loadLedger = (
    page = ledgerPage,
    limit = ledgerLimit,
    type = ledgerTypeFilter,
    search = ledgerSearch,
    date = ledgerDateFilter,
  ) => {
    setLoadingLedger(true);
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (type && type !== 'ALL') params.append('type', type);
    if (search && search.trim()) params.append('search', search.trim());
    if (date && date.trim()) params.append('date', date.trim());

    fetchApi(`/inventory/ledger?${params.toString()}`)
      .then((res) => {
        if (Array.isArray(res)) {
          setLedgerData({
            data: res,
            total: res.length,
            page: 1,
            limit: res.length,
            totalPages: 1,
          });
          setLedgerPage(1);
        } else if (res && Array.isArray(res.data)) {
          setLedgerData(res);
          if (res.page && res.page !== page) {
            setLedgerPage(res.page);
          }
        }
      })
      .catch((err) => console.error('Failed to load ledger:', err))
      .finally(() => setLoadingLedger(false));
  };

  const loadData = () => {
    setIsRefreshingData(true);
    const roleParam = currentUser?.role ? `?role=${currentUser.role}` : '';
    Promise.all([
      fetchApi(`/inventory/balances${roleParam}`).then(setLocations).catch(() => {}),
      fetchApi(`/inventory/transfers${roleParam}`).then(setTransfers).catch(() => {}),
      fetchApi(`/inventory/alerts${roleParam}`).then(setAlerts).catch(() => {}),
      fetchApi('/inventory/ingredients').then((ings) => setRawIngredients(ings || [])).catch(() => {}),
      fetchApi('/inventory/units').then((u) => setUnits(u || [])).catch(() => {}),
      fetchApi('/inventory/wastage/requests').then((reqs) => setWastageRequests(Array.isArray(reqs) ? reqs : [])).catch(() => {}),
      fetchApi('/inventory/ingredients/meta').then((m) => setIngredientMeta(m && typeof m === 'object' ? m : {})).catch(() => {}),
      fetchApi('/inventory/stock-add-requests').then((reqs) => setStockAddRequests(Array.isArray(reqs) ? reqs : [])).catch(() => {}),
      fetchApi('/menu/items')
        .then((items) => {
          setMenuItems(items || []);
          if (items?.length > 0) {
            setSelectedRecipeItem((prev: any) =>
              prev ? items.find((i: any) => i.id === prev.id) || items[0] : items[0],
            );
          }
        })
        .catch(() => {}),
    ]).finally(() => {
      setLoadingInitial(false);
      setIsRefreshingData(false);
    });
    loadLedger(ledgerPage, ledgerLimit, ledgerTypeFilter, ledgerSearch, ledgerDateFilter);
  };

  useEffect(() => {
    loadData();
  }, [currentUser?.role]);

  useEffect(() => {
    loadLedger(ledgerPage, ledgerLimit, ledgerTypeFilter, ledgerSearch, ledgerDateFilter);
  }, [ledgerPage, ledgerLimit, ledgerTypeFilter, ledgerSearch, ledgerDateFilter]);

  const getLocationCurrentQty = (ingredient: any, locationType: 'MAIN_STORE' | 'KITCHEN_STORE') => {
    const currentLoc = locationType === 'MAIN_STORE' ? mainStoreLoc : kitchenStoreLoc;
    const currentBalanceObj = currentLoc?.balances?.find(
      (b: any) => b.ingredientId === ingredient?.id || b.ingredient?.id === ingredient?.id,
    );
    if (currentBalanceObj) return Number(currentBalanceObj.quantity || 0);
    const fallbackBal = ingredient?.balances?.find((b: any) => b.location?.type === locationType);
    return Number(fallbackBal?.quantity || 0);
  };

  // Handle Quick Stock Adjust (Add stock or Edit/Adjust physical counted balance)
  const handleOpenAdjust = (ingredient: any, locationType: 'MAIN_STORE' | 'KITCHEN_STORE', mode: 'ADD' | 'ADJUST') => {
    if (mode === 'ADD' && isOwnerOrManager) {
      setPurchaseStart({ store: locationType, line: { itemId: ingredient.id } });
      return;
    }
    const currentQty = getLocationCurrentQty(ingredient, locationType);
    setAdjustIngredient(ingredient);
    setAdjustLocationType(locationType);
    setAdjustMode(mode);
    setAdjustQuantity(mode === 'ADJUST' ? String(currentQty) : '');
    setAdjustReason(mode === 'ADD' ? 'Manual stock addition' : '');
    setAdjustModalOpen(true);
  };

  const handleCommitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustIngredient || adjustQuantity === '') return;
    const qtyNum = parseFloat(adjustQuantity);
    const trimmedReason = adjustReason.trim();
    if (!trimmedReason) {
      showToast('Please enter a reason for this stock adjustment.', 'error');
      return;
    }

    const currentQty = getLocationCurrentQty(adjustIngredient, adjustLocationType);

    if (adjustMode === 'ADD') {
      if (isNaN(qtyNum) || qtyNum <= 0) {
        showToast('Please enter a valid positive quantity to add.', 'error');
        return;
      }
    } else {
      if (isNaN(qtyNum) || qtyNum < 0) {
        showToast('Adjusted stock balance must be 0 or greater.', 'error');
        return;
      }
      if (qtyNum === currentQty) {
        showToast('New stock balance matches current balance. No change to save.', 'error');
        return;
      }
      if (qtyNum < currentQty && !isOwner) {
        showToast(
          'Only the Owner can reduce stock balances via adjustment. Use Wastage for spoilage or ask the Owner.',
          'error',
        );
        return;
      }
    }

    setAdjustSubmitting(true);
    try {
      if (isHeadChefOnly && adjustMode === 'ADD') {
        await fetchApi('/inventory/stock-add-requests', {
          method: 'POST',
          body: JSON.stringify({
            userId: currentUser?.id,
            notes: trimmedReason,
            items: [{ ingredientId: adjustIngredient.id, quantity: qtyNum }],
          }),
        });
        setAdjustModalOpen(false);
        showToast('Stock addition request sent to Owner for confirmation!', 'success');
        loadData();
        return;
      }

      await fetchApi('/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify(
          adjustMode === 'ADD'
            ? {
                userId: currentUser?.id,
                locationType: adjustLocationType,
                ingredientId: adjustIngredient.id,
                deltaQuantity: qtyNum,
                reason: trimmedReason,
              }
            : {
                userId: currentUser?.id,
                locationType: adjustLocationType,
                ingredientId: adjustIngredient.id,
                targetQuantity: qtyNum,
                reason: trimmedReason,
              },
        ),
      });
      setAdjustModalOpen(false);
      showToast('Stock balance adjusted successfully!', 'success');
      loadData();
    } catch (err: any) {
      showToast(`Error adjusting stock: ${err.message}`, 'error');
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const handleOpenBatchSendModal = () => {
    setSendDirectTargetItem(null);
    setSingleSendQty('');
    setSendSearch('');
    setSendNotes('');
    setSendDirectModalOpen(true);
  };

  const handleOpenSingleSendModal = (item: any) => {
    setSendDirectTargetItem(item);
    setSingleSendQty('');
    setSendSearch('');
    setSendNotes('');
    setSendDirectModalOpen(true);
  };

  // Main Storekeeper dispatches either a single card item or multiple batch items to Kitchen
  const handleSendBatchToKitchen = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeItems = sendDirectTargetItem
      ? [{ ingredientId: sendDirectTargetItem.id, quantity: parseFloat(singleSendQty) }].filter(
          (i) => !isNaN(i.quantity) && i.quantity > 0,
        )
      : Object.entries(batchQuantities)
          .map(([ingredientId, qtyStr]) => ({ ingredientId, quantity: parseFloat(qtyStr) }))
          .filter((i) => !isNaN(i.quantity) && i.quantity > 0);

    if (activeItems.length === 0) {
      showToast('Please enter a valid delivery quantity.', 'error');
      return;
    }

    setSendSubmitting(true);
    try {
      await fetchApi('/inventory/transfers/dispatch-batch', {
        method: 'POST',
        body: JSON.stringify({
          senderId: currentUser?.id,
          items: activeItems,
          notes:
            sendNotes.trim() ||
            (sendDirectTargetItem
              ? `Direct delivery of ${sendDirectTargetItem.name} from Main Store`
              : 'Direct batch delivery from Main Store'),
        }),
      });
      setSendDirectModalOpen(false);
      setSendDirectTargetItem(null);
      setSingleSendQty('');
      setBatchQuantities({});
      setSendNotes('');
      setSendSearch('');
      showToast(
        sendDirectTargetItem
          ? `${sendDirectTargetItem.name} dispatched to kitchen!`
          : 'Batch delivery dispatched to kitchen!',
        'success',
      );
      loadData();
    } catch (err: any) {
      showToast(`Error dispatching to kitchen: ${err.message}`, 'error');
    } finally {
      setSendSubmitting(false);
    }
  };

  // Kitchen Chef confirms received transfer -> adds stock to Kitchen Store
  const handleConfirmKitchenReceipt = async (transferId: string) => {
    try {
      await fetchApi(`/inventory/transfers/${transferId}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          receivedById: currentUser?.id,
          receivedItems: [],
        }),
      });
      showToast('Delivery received and added to Kitchen Store!', 'success');
      loadData();
    } catch (e: any) {
      showToast(`Error confirming receipt: ${e.message}`, 'error');
    }
  };

  // Kitchen Chef rejects incoming transfer -> returns stock back to Main Store
  const handleRejectKitchenReceipt = (transferId: string) => {
    setRejectModal({
      id: transferId,
      reason: 'Quantity mismatch / damaged goods',
    });
  };

  const executeRejectKitchenReceipt = async () => {
    if (!rejectModal) return;
    setRejecting(true);
    try {
      await fetchApi(`/inventory/transfers/${rejectModal.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          rejectedById: currentUser?.id,
          reason: rejectModal.reason.trim() || 'Rejected by Head Chef',
        }),
      });
      showToast('Delivery rejected and returned to Main Store.', 'success');
      setRejectModal(null);
      loadData();
    } catch (e: any) {
      showToast(`Error rejecting delivery: ${e.message}`, 'error');
    } finally {
      setRejecting(false);
    }
  };

  // Open Threshold Cutoffs Configuration Modal
  const handleOpenThresholdModal = () => {
    const initial: Record<string, { main: string; kitchen: string }> = {};
    const seen = new Set<string>();
    locations.forEach((loc) => {
      loc.balances?.forEach((b: any) => {
        if (!seen.has(b.ingredient.id)) {
          seen.add(b.ingredient.id);
          initial[b.ingredient.id] = {
            main: String(b.ingredient.reorderThresholdMain ?? 1000),
            kitchen: String(b.ingredient.reorderThresholdKitchen ?? 200),
          };
        }
      });
    });
    setEditingThresholds(initial);
    setThresholdModalOpen(true);
  };

  // Save new threshold cutoff for an ingredient
  const handleSaveThreshold = async (ingredientId: string) => {
    const data = editingThresholds[ingredientId];
    if (!data) return;
    setSavingThresholdId(ingredientId);
    try {
      await fetchApi(`/inventory/ingredients/${ingredientId}/thresholds`, {
        method: 'PATCH',
        body: JSON.stringify({
          reorderThresholdMain: parseFloat(data.main) || 0,
          reorderThresholdKitchen: parseFloat(data.kitchen) || 0,
        }),
      });
      showToast('Threshold updated successfully!', 'success');
      loadData();
    } catch (e: any) {
      showToast(`Error updating threshold: ${e.message}`, 'error');
    } finally {
      setSavingThresholdId(null);
    }
  };

  const handleDispatch = async (transferId: string) => {
    try {
      await fetchApi(`/inventory/transfers/${transferId}/dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          approvedById: currentUser.id || 'm01-storekeeper',
          dispatchedItems: [],
        }),
      });
      showToast('Transfer dispatched to kitchen!', 'success');
      loadData();
    } catch (e: any) {
      showToast(`Error dispatching transfer: ${e.message}`, 'error');
    }
  };

  const handleRecordWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (wasteSubmitLockRef.current || wasteSubmitting) return;

    const activeEntries = Object.entries(wasteQuantities).filter(([_, q]) => parseFloat(q) > 0);
    if (activeEntries.length === 0) {
      showToast('Please enter quantity for at least one ingredient to record wastage', 'error');
      return;
    }

    wasteSubmitLockRef.current = true;
    setWasteSubmitting(true);
    try {
      const finalReason =
        wasteReason === 'Other'
          ? customWasteReason.trim() || 'Other wastage'
          : wasteReason;

      const targetLocation =
        currentUser?.role === 'MAIN_STOREKEEPER'
          ? 'MAIN_STORE'
          : isHeadChefOnly || currentUser?.role === 'KITCHEN_STOREKEEPER'
            ? 'KITCHEN_STORE'
            : wasteLocation;

      let lastRes: any = null;
      for (const [ingredientId, quantityStr] of activeEntries) {
        lastRes = await fetchApi('/inventory/wastage', {
          method: 'POST',
          body: JSON.stringify({
            userId: currentUser.id || 'k01-storekeeper',
            ingredientId,
            quantity: parseFloat(quantityStr),
            reason: finalReason,
            locationType: targetLocation,
          }),
        });
      }

      setWasteQuantities({});
      if (lastRes?.status === 'PENDING') {
        const approverLabel = lastRes.requiredApproverRole === 'OWNER' ? 'Owner' : 'Manager';
        showToast(`Wastage submitted (${activeEntries.length} item(s)) — awaiting ${approverLabel} confirmation.`, 'success');
      } else {
        showToast(`Successfully recorded wastage for ${activeEntries.length} item(s)!`, 'success');
      }
      setWasteSuccess(true);
      setTimeout(() => setWasteSuccess(false), 3000);
      loadData();
    } catch (err: any) {
      showToast(`Error recording wastage: ${err.message}`, 'error');
    } finally {
      wasteSubmitLockRef.current = false;
      setWasteSubmitting(false);
    }
  };

  // Stock Item CRUD Handlers
  const handleOpenCreateStockItem = () => {
    setEditingStockItem(null);
    setStockItemModalOpen(true);
  };

  const handleOpenEditStockItem = (item: any) => {
    setEditingStockItem(item);
    setStockItemModalOpen(true);
  };

  const executeDeleteStockItem = async () => {
    if (!deleteStockTarget || deletingStock) return;
    setDeletingStock(true);
    try {
      await fetchApi(`/inventory/ingredients/${deleteStockTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteStockTarget(null);
      showToast(t('stock_deleted_toast', 'Stock item removed.'), 'success');
      loadData();
    } catch (err: any) {
      showToast(err?.message || t('common_error', 'Failed to delete stock item'), 'error');
    } finally {
      setDeletingStock(false);
    }
  };

  const mainStoreLoc = locations.find((l) => l.type === 'MAIN_STORE');
  const kitchenStoreLoc = locations.find((l) => l.type === 'KITCHEN_STORE');

  // Transfers dispatched by Main Storekeeper awaiting Kitchen Chef confirmation
  const pendingKitchenReceipts = transfers.filter((tr) => tr.status === 'DISPATCHED');

  // Kitchen-specific low stock alerts (current kitchen balance <= reorderThresholdKitchen)
  const kitchenLowStockItems = kitchenStoreLoc?.balances?.filter(
    (b: any) => Number(b.quantity) <= Number(b.ingredient?.reorderThresholdKitchen ?? 200),
  ) || [];

  // Main Store low stock alerts (current main store balance <= reorderThresholdMain)
  const mainLowStockItems = mainStoreLoc?.balances?.filter(
    (b: any) => Number(b.quantity) <= Number(b.ingredient?.reorderThresholdMain ?? 1000),
  ) || [];

  // Role-aware low-stock ingredient list across catalog
  const isItemLowForStore = (item: any, storeFilter: 'ALL' | 'MAIN' | 'KITCHEN') => {
    const meta = ingredientMeta[item.id];
    if (meta?.isCountable === false) {
      return Boolean(meta?.manualLowStockFlag);
    }
    const mainBal = Number(item.balances?.find((b: any) => b.location?.type === 'MAIN_STORE')?.quantity ?? 0);
    const kitBal = Number(item.balances?.find((b: any) => b.location?.type === 'KITCHEN_STORE')?.quantity ?? 0);
    const isMainLow = mainBal <= Number(item.reorderThresholdMain ?? 0);
    const isKitLow = kitBal <= Number(item.reorderThresholdKitchen ?? 0);
    if (storeFilter === 'MAIN') return isMainLow;
    if (storeFilter === 'KITCHEN') return isKitLow;
    return isMainLow || isKitLow;
  };

  const roleDefaultStoreScope: 'ALL' | 'MAIN' | 'KITCHEN' = isHeadChefOnly
    ? 'KITCHEN'
    : isMainStorekeeper && !isOwnerOrManager
    ? 'MAIN'
    : 'ALL';

  const roleLowStockItems = rawIngredients.filter((item) => isItemLowForStore(item, roleDefaultStoreScope));

  const renderStockCard = (item: any, effectiveStoreFilter: 'ALL' | 'MAIN' | 'KITCHEN') => {
    const unitSym = item.baseUnit?.symbol || 'units';
    const unitCost = Number(item.currentCostPerBaseUnit || 0);

    const mainBalance = Number(item.balances?.find((b: any) => b.location?.type === 'MAIN_STORE')?.quantity ?? 0);
    const kitchenBalance = Number(item.balances?.find((b: any) => b.location?.type === 'KITCHEN_STORE')?.quantity ?? 0);
    const displayedQty =
      effectiveStoreFilter === 'MAIN'
        ? mainBalance
        : effectiveStoreFilter === 'KITCHEN'
        ? kitchenBalance
        : mainBalance + kitchenBalance;
    const displayedWorth = displayedQty * unitCost;

    const meta = ingredientMeta[item.id];
    const isNonCountable = meta?.isCountable === false;
    const isMainLow = !isNonCountable && mainBalance <= Number(item.reorderThresholdMain);
    const isKitchenLow = isNonCountable ? Boolean(meta?.manualLowStockFlag) : kitchenBalance <= Number(item.reorderThresholdKitchen);
    const isCardLow = isItemLowForStore(item, effectiveStoreFilter);

    const handleClearLowStock = async () => {
      setFlaggingLowId(item.id);
      try {
        await fetchApi(`/inventory/ingredients/${item.id}/meta`, {
          method: 'PATCH',
          body: JSON.stringify({ manualLowStockFlag: false, userId: currentUser?.id }),
        });
        showToast(`Low-stock alert cleared for ${item.name}`, 'success');
        loadData();
      } catch (err: any) {
        showToast(err?.message || 'Failed to clear alert', 'error');
      } finally {
        setFlaggingLowId(null);
      }
    };

    const handleFlagLowStock = async () => {
      setFlaggingLowId(item.id);
      try {
        await fetchApi(`/inventory/ingredients/${item.id}/flag-low-stock`, {
          method: 'POST',
          body: JSON.stringify({ userId: currentUser?.id }),
        });
        showToast(`Low-stock alert sent to Owner for ${item.name}`, 'success');
        loadData();
      } catch (err: any) {
        showToast(err?.message || 'Failed to flag low stock', 'error');
      } finally {
        setFlaggingLowId(null);
      }
    };

    const showMainPanel = !isHeadChefOnly && (effectiveStoreFilter === 'ALL' || effectiveStoreFilter === 'MAIN');
    const showKitchenPanel = effectiveStoreFilter === 'ALL' || effectiveStoreFilter === 'KITCHEN';

    return (
      <div
        key={item.id}
        className={`rounded-3xl p-5 flex flex-col justify-between gap-4 transition ${
          isCardLow
            ? 'bg-gradient-to-br from-rose-50/90 via-white to-amber-50/60 border-2 border-rose-400 shadow-sm ring-1 ring-rose-300/60'
            : 'bg-white border border-stone-200 hover:border-emerald-300 shadow-xs'
        }`}
      >
        <div>
          {/* Card Top: Title, SKU, Category & Low-Stock Distinction Badge */}
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-base sm:text-lg font-black text-stone-900 truncate" title={item.name}>
                  {item.name}
                </h4>
                {isCardLow && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-600 text-white shadow-2xs flex-shrink-0">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{t('inv_low_badge', 'LOW STOCK')}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-stone-100 text-stone-700 font-mono">
                  {item.sku || 'NO-SKU'}
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                  {item.category || 'General'}
                </span>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  isNonCountable
                    ? 'bg-stone-100 text-stone-700 border-stone-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {isNonCountable ? 'Non-Countable' : 'Countable'}
                </span>
              </div>
            </div>

            {/* Actions Menu (Edit & Delete Item — Hidden if unauthorized) */}
            {isOwnerOrManager && canAddStock && (
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => handleOpenEditStockItem(item)}
                  className="p-2 bg-stone-100 hover:bg-stone-200 text-stone-700 hover:text-stone-950 rounded-xl transition cursor-pointer"
                  title={t('menu_edit', 'Edit')}
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDeleteStockTarget(item)}
                  className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 rounded-xl transition cursor-pointer"
                  title={t('common_delete', 'Delete')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Base Unit & Unit Cost Badge (Cost per unit hidden for Head Chef) */}
          <div className="flex items-center justify-between p-3 bg-stone-50 rounded-2xl border border-stone-200 my-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm text-stone-700">
              <Scale className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>
                {t('inv_base_unit', 'Base Unit:')}{' '}
                <strong className="text-stone-900 font-black">
                  {item.baseUnit?.name || unitSym} ({unitSym})
                </strong>
              </span>
            </div>
            {!isHeadChefOnly && (
              <div className="text-right">
                <div className="text-xs sm:text-sm font-black text-amber-800">
                  {unitCost.toFixed(4)} ETB
                </div>
                <div className="text-[11px] font-semibold text-stone-500">per {unitSym}</div>
              </div>
            )}
          </div>

          {/* Store Balance Split (Countable) vs Last-Given & Flag-Low (Non-Countable) */}
          {isNonCountable ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl border bg-stone-50 border-stone-200 flex flex-col justify-between gap-2.5">
                <div>
                  <div className="text-xs text-stone-600 uppercase font-extrabold">
                    {t('inv_main_store', 'Main Store')}
                  </div>
                  <div className="text-sm font-black text-stone-800 mt-1">
                    Unmeasured (No Qty Count)
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    Send to kitchen to log date given
                  </div>
                </div>
                {isMainStorekeeper && (
                  <div className="pt-2 border-t border-stone-200/80">
                    <button
                      onClick={() => {
                        setGiveKitchenTarget(item);
                        setGiveKitchenQty('');
                        setGiveKitchenNotes('');
                      }}
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5"
                      title={`Record ${item.name} given to Kitchen`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Give to Kitchen</span>
                    </button>
                  </div>
                )}
              </div>

              <div className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                isKitchenLow ? 'bg-rose-50/90 border-rose-300' : 'bg-stone-50 border-stone-200'
              }`}>
                <div>
                  <div className="text-xs text-stone-600 uppercase font-extrabold flex items-center justify-between gap-1">
                    <span>{t('inv_kitchen_store', 'Kitchen Store')}</span>
                    {isKitchenLow && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-600 text-white font-black">
                        1 Day Left
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-stone-800 mt-1">
                    {meta?.lastGivenAt
                      ? `Last given: ${new Date(meta.lastGivenAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${meta?.lastGivenQty ? ` (${meta.lastGivenQty} ${unitSym})` : ''}`
                      : 'No kitchen issue logged yet'}
                  </div>
                </div>
                <div className="pt-2 border-t border-stone-200/80 flex items-center gap-1.5">
                  {!meta?.manualLowStockFlag ? (
                    <button
                      type="button"
                      disabled={flaggingLowId === item.id}
                      onClick={handleFlagLowStock}
                      className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      {flaggingLowId === item.id ? 'Notifying...' : '1 Day Left (Flag Low)'}
                    </button>
                  ) : isOwnerOrManager ? (
                    <button
                      type="button"
                      disabled={flaggingLowId === item.id}
                      onClick={handleClearLowStock}
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      {flaggingLowId === item.id ? 'Updating...' : 'Mark Restocked (Clear Alert)'}
                    </button>
                  ) : (
                    <span className="w-full text-center text-[11px] font-bold text-rose-700 py-1">
                      Owner notified — awaiting purchase
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
          <div className={`grid gap-3 text-xs ${showMainPanel && showKitchenPanel ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            {showMainPanel && (
              <div
                className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                  isMainLow ? 'bg-rose-50/90 border-rose-300' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div>
                  <div className="text-xs text-stone-600 uppercase font-extrabold flex items-center justify-between gap-1">
                    <span>{t('inv_main_store', 'Main Store')}</span>
                    {isMainLow && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-rose-600 text-white font-black">
                        Low
                      </span>
                    )}
                  </div>
                  <div className={`text-lg sm:text-xl font-black mt-1 ${isMainLow ? 'text-rose-700' : 'text-stone-900'}`}>
                    {mainBalance.toLocaleString()}{' '}
                    <span className="text-xs sm:text-sm font-bold text-stone-600">{unitSym}</span>
                  </div>
                  <div className="text-xs text-stone-600 font-medium mt-0.5">
                    {t('inv_alert_cutoff', 'Alert cutoff:')} &le;{item.reorderThresholdMain}
                  </div>
                </div>

                {isMainStorekeeper && (canAddStock || canAdjustStock || isMainStorekeeper) && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-stone-200/80">
                    {canAddStock && isOwnerOrManager && (
                      <button
                        onClick={() => handleOpenAdjust(item, 'MAIN_STORE', 'ADD')}
                        className="flex-1 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 border border-emerald-500/30 rounded-xl transition cursor-pointer flex items-center justify-center"
                        title="Add stock to Main Store"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    )}
                    {canAdjustStock && (
                      <button
                        onClick={() => handleOpenAdjust(item, 'MAIN_STORE', 'ADJUST')}
                        className="flex-1 py-2 bg-stone-200/80 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-xl transition cursor-pointer flex items-center justify-center"
                        title="Adjust / Edit Main Store stock count"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => handleOpenSingleSendModal(item)}
                      className="flex-1 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 border border-amber-500/30 rounded-xl transition cursor-pointer flex items-center justify-center"
                      title={`Send ${item.name} to Kitchen Store`}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {showKitchenPanel && (
              <div
                className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                  isKitchenLow ? 'bg-rose-50/90 border-rose-300' : 'bg-stone-50 border-stone-200'
                }`}
              >
                <div>
                  <div className="text-xs text-stone-600 uppercase font-extrabold flex items-center justify-between gap-1">
                    <span>{t('inv_kitchen_store', 'Kitchen Store')}</span>
                    {isKitchenLow && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-rose-600 text-white font-black">
                        Low
                      </span>
                    )}
                  </div>
                  <div className={`text-lg sm:text-xl font-black mt-1 ${isKitchenLow ? 'text-rose-700' : 'text-stone-900'}`}>
                    {kitchenBalance.toLocaleString()}{' '}
                    <span className="text-xs sm:text-sm font-bold text-stone-600">{unitSym}</span>
                  </div>
                  <div className="text-xs text-stone-600 font-medium mt-0.5">
                    {t('inv_alert_cutoff', 'Alert cutoff:')} &le;{item.reorderThresholdKitchen}
                  </div>
                </div>

                {isKitchenChef && (canAddStock || canAdjustStock) && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-stone-200/80">
                    {canAddStock && (
                      <button
                        onClick={() => handleOpenAdjust(item, 'KITCHEN_STORE', 'ADD')}
                        className="flex-1 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 border border-emerald-500/30 rounded-xl transition cursor-pointer flex items-center justify-center"
                        title="Add stock to Kitchen Store"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                      </button>
                    )}
                    {canAdjustStock && (
                      <button
                        onClick={() => handleOpenAdjust(item, 'KITCHEN_STORE', 'ADJUST')}
                        className="flex-1 py-2 bg-stone-200/80 hover:bg-stone-200 text-stone-800 border border-stone-300 rounded-xl transition cursor-pointer flex items-center justify-center"
                        title="Adjust / Edit Kitchen Store stock count"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          )}
        </div>

        {/* Card Bottom: Total Valued Assets (hidden for Head Chef & Non-Countable) */}
        {!isHeadChefOnly && !isNonCountable && (
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between">
            <div className="text-xs text-stone-600 uppercase font-bold">
              {effectiveStoreFilter === 'MAIN'
                ? 'Main Store Value'
                : effectiveStoreFilter === 'KITCHEN'
                ? 'Kitchen Store Value'
                : t('inv_total_value', 'Total Valued Assets')}
            </div>
            <div className="text-sm font-black text-emerald-700">
              {displayedWorth.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 w-full overflow-x-hidden bg-[#F8F9FA] text-stone-900 font-sans transition-colors">
      {/* Top Inventory Header */}
      <div className="bg-white border-b border-stone-200/90 px-3 sm:px-6 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 flex-shrink-0 shadow-2xs min-w-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-black flex items-center justify-center shadow-xs flex-shrink-0">
            <Boxes className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-black text-stone-900 tracking-tight">
              {isHeadChefOnly ? t('inv_kitchen_store', 'Kitchen Pantry Stock') : t('inv_title', 'Inventory & Stock')}
            </h2>
          </div>
        </div>

        {/* Tab Controls (Auto-centered on selection) */}
        <div
          ref={mainTabsRef}
          className="flex items-center gap-1.5 bg-stone-100 border border-stone-200 p-1.5 rounded-2xl overflow-x-auto no-scrollbar max-w-full min-w-0"
        >
          <button
            data-active={activeTab === 'catalog'}
            onClick={() => setActiveTab('catalog')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
              activeTab === 'catalog'
                ? 'bg-emerald-600 text-white font-black shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/50'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" />
            <span>{t('inv_catalog', 'Catalog')}</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
              activeTab === 'catalog'
                ? 'bg-white/20 text-white'
                : 'bg-stone-200 text-stone-700'
            }`}>
              {rawIngredients.length}
            </span>
            {isOwnerOrManager && stockAddRequests.filter((r: any) => r.status === 'PENDING').length > 0 && (
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                activeTab === 'catalog'
                  ? 'bg-amber-300 text-stone-900'
                  : 'bg-amber-100 text-amber-800'
              }`}>
                +{stockAddRequests.filter((r: any) => r.status === 'PENDING').length}
              </span>
            )}
          </button>

          <button
            data-active={activeTab === 'low_stock'}
            onClick={() => setActiveTab('low_stock')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
              activeTab === 'low_stock'
                ? 'bg-rose-600 text-white font-black shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{t('inv_low_stock_tab', 'Low Stock')}</span>
            {roleLowStockItems.length > 0 && (
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                activeTab === 'low_stock'
                  ? 'bg-white/20 text-white'
                  : 'bg-rose-600 text-white'
              }`}>
                {roleLowStockItems.length}
              </span>
            )}
          </button>

          <button
            data-active={activeTab === 'transfers'}
            onClick={() => setActiveTab('transfers')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
              activeTab === 'transfers'
                ? 'bg-emerald-600 text-white font-black shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/50'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>{t('inv_transfers', 'Transfers')}</span>
            {pendingKitchenReceipts.length > 0 && (
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                activeTab === 'transfers'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-100 text-amber-800'
              }`}>
                {pendingKitchenReceipts.length}
              </span>
            )}
          </button>

          {isOwnerOrManager && (
            <button
              data-active={activeTab === 'recipes'}
              onClick={() => setActiveTab('recipes')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
                activeTab === 'recipes'
                  ? 'bg-emerald-600 text-white font-black shadow-xs'
                  : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/50'
              }`}
            >
              <ChefHat className="w-3.5 h-3.5" />
              <span>{t('inv_recipes', 'Recipes')}</span>
            </button>
          )}

          {isKitchenChef && (
            <button
              data-active={activeTab === 'wastage'}
              onClick={() => setActiveTab('wastage')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
                activeTab === 'wastage'
                  ? 'bg-emerald-600 text-white font-black shadow-xs'
                  : 'text-stone-700 hover:text-stone-950 hover:bg-stone-200/50'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('inv_wastage', 'Wastage')}</span>
              {isOwnerOrManager && wastageRequests.filter((w: any) => w.status === 'PENDING').length > 0 && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                  activeTab === 'wastage'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {wastageRequests.filter((w: any) => w.status === 'PENDING').length}
                </span>
              )}
            </button>
          )}

          <button
            data-active={activeTab === 'ledger'}
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer flex-shrink-0 ${
              activeTab === 'ledger'
                ? 'bg-emerald-600 text-white font-black shadow-xs'
                : 'text-stone-700 hover:text-stone-950 hover:bg-stone-200/50'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{t('inv_ledger', 'Ledger')}</span>
          </button>
        </div>
      </div>

      <TopRefreshBar active={isRefreshingData || loadingLedger} />

      {/* Main Tab Contents */}
      {loadingInitial && rawIngredients.length === 0 && locations.length === 0 && activeTab !== 'ledger' ? (
        <InventoryWorkspaceSkeleton />
      ) : (
      <div className="flex-1 p-3 sm:p-6 min-w-0">
        {/* TAB 1: STOCK ITEMS CATALOG (UNIFIED BALANCES & CRUD) */}
        {activeTab === 'catalog' && (() => {
          const effectiveStoreFilter = isHeadChefOnly ? 'KITCHEN' : catalogStoreFilter;
          const categories = ['ALL', ...Array.from(new Set(rawIngredients.map((i) => i.category || 'General')))];
          const filtered = rawIngredients.filter((item) => {
            const matchesSearch =
              !catalogSearch ||
              item.name.toLowerCase().includes(catalogSearch.toLowerCase()) ||
              item.sku?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
              item.category?.toLowerCase().includes(catalogSearch.toLowerCase());
            const matchesCategory = catalogCategory === 'ALL' || item.category === catalogCategory;
            const isNonCountable = ingredientMeta[item.id]?.isCountable === false;
            const matchesCountability =
              countabilityFilter === 'ALL' ||
              (countabilityFilter === 'NON_COUNTABLE' && isNonCountable) ||
              (countabilityFilter === 'COUNTABLE' && !isNonCountable);
            return matchesSearch && matchesCategory && matchesCountability;
          });

          // Compute store-aware KPI totals
          const totalValuation = rawIngredients.reduce((sum, item) => {
            const cost = Number(item.currentCostPerBaseUnit || 0);
            const mainQty = Number(item.balances?.find((b: any) => b.location?.type === 'MAIN_STORE')?.quantity || 0);
            const kitQty = Number(item.balances?.find((b: any) => b.location?.type === 'KITCHEN_STORE')?.quantity || 0);
            const qty = effectiveStoreFilter === 'MAIN' ? mainQty : effectiveStoreFilter === 'KITCHEN' ? kitQty : mainQty + kitQty;
            return sum + (cost * qty);
          }, 0);

          const lowStockCount = rawIngredients.filter((item) => {
            const mainBal = Number(item.balances?.find((b: any) => b.location?.type === 'MAIN_STORE')?.quantity || 0);
            const kitBal = Number(item.balances?.find((b: any) => b.location?.type === 'KITCHEN_STORE')?.quantity || 0);
            const isMainLow = mainBal <= Number(item.reorderThresholdMain);
            const isKitLow = kitBal <= Number(item.reorderThresholdKitchen);
            if (effectiveStoreFilter === 'MAIN') return isMainLow;
            if (effectiveStoreFilter === 'KITCHEN') return isKitLow;
            return isMainLow || isKitLow;
          }).length;

          return (
            <div className="space-y-6">
              {/* PENDING KITCHEN CONFIRMATION BANNER (For Head Chef) */}
              {isKitchenChef && pendingKitchenReceipts.length > 0 && (
                <div className="bg-white border-2 border-emerald-300 p-4 sm:p-5 rounded-3xl shadow-sm animate-in fade-in">
                  <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-stone-200 flex-wrap gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center justify-center shrink-0">
                        <PackageCheck className="w-5 h-5 text-emerald-700" />
                      </div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-base sm:text-lg font-black text-stone-900">
                          Incoming Deliveries from Main Storekeeper
                        </h3>
                        <span className="bg-rose-600 text-white text-xs px-3 py-1 rounded-full font-black whitespace-nowrap inline-flex items-center shrink-0 shadow-2xs">
                          {pendingKitchenReceipts.length} Pending Confirmation
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {pendingKitchenReceipts.map((tItem) => (
                      <div
                        key={tItem.id}
                        className="p-4 sm:p-5 bg-stone-50/80 border border-stone-300 rounded-2xl flex flex-col justify-between gap-4 shadow-xs hover:border-emerald-400 transition"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base sm:text-lg font-black text-stone-900 tracking-tight">
                              {tItem.transferNumber}
                            </span>
                            <span className="text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300 px-3 py-1 rounded-full">
                              In-Transit
                            </span>
                          </div>

                          <div className="p-3 bg-white border border-stone-200 rounded-xl space-y-1.5">
                            {tItem.items.map((i: any) => (
                              <div key={i.id || i.ingredientId} className="flex items-center justify-between gap-2 text-sm sm:text-base font-black text-stone-900">
                                <span className="truncate">{i.ingredient?.name}</span>
                                <span className="text-emerald-800 whitespace-nowrap shrink-0">
                                  {i.dispatchedQty || i.requestedQty} {i.unit?.symbol || i.ingredient?.baseUnit?.symbol}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="text-xs sm:text-sm text-stone-800 font-medium leading-relaxed bg-stone-100/90 border border-stone-200 rounded-xl px-3 py-2.5 space-y-1">
                            <div>
                              <span className="text-stone-600 font-semibold">{t('inv_dispatched_by', 'Dispatched by:')} </span>
                              <strong className="text-stone-950 font-black">{tItem.approvedBy?.name || 'Main Storekeeper'}</strong>
                            </div>
                            <div>
                              <span className="text-stone-600 font-semibold">{t('inv_notes', 'Notes:')} </span>
                              <span className="text-stone-900 font-semibold">{tItem.notes || 'Direct dispatch'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 pt-1">
                          <button
                            onClick={() => handleConfirmKitchenReceipt(tItem.id)}
                            className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-xs flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
                          >
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>Accept & Add to Kitchen</span>
                          </button>
                          <button
                            onClick={() => handleRejectKitchenReceipt(tItem.id)}
                            className="py-2.5 px-4 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 font-black text-xs sm:text-sm rounded-xl transition active:scale-95 cursor-pointer flex items-center gap-1.5"
                            title="Reject delivery and return to Main Store"
                          >
                            <X className="w-4 h-4" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Simplified Low-stock Warning Banner (Total Count Only + View Redirection Button) */}
              {roleLowStockItems.length > 0 && (
                <div className="bg-amber-50/95 border border-amber-300 p-4 rounded-3xl shadow-xs">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-stone-900">
                          {isHeadChefOnly
                            ? 'Kitchen Low-Stock Alert'
                            : isMainStorekeeper && !isOwnerOrManager
                            ? 'Main Warehouse Low-Stock Alert'
                            : t('inv_low_stock', 'Low-Stock Alerts')}
                        </h4>
                        <div className="text-xs sm:text-sm text-stone-700 font-medium mt-0.5">
                          <strong className="text-rose-700 font-black">{roleLowStockItems.length}</strong>{' '}
                          <span>{t('inv_low_stock_count_msg', 'item(s) currently below alert threshold')}</span>
                          {isOwnerOrManager && (
                            <span className="text-stone-500 ml-1.5">
                              ({t('inv_kitchen_store', 'Kitchen')}: <strong className="text-stone-800">{kitchenLowStockItems.length}</strong> • {t('inv_main_store', 'Main')}: <strong className="text-stone-800">{mainLowStockItems.length}</strong>)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setActiveTab('low_stock')}
                        className="h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs shrink-0"
                      >
                        <span>{t('inv_view_low_stock', 'View')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      {isOwnerOrManager && (
                        <button
                          onClick={handleOpenThresholdModal}
                          className="h-9 px-3.5 bg-white hover:bg-stone-100 text-amber-900 border border-amber-300 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs shrink-0"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>{t('inv_set_cutoffs', 'Set Alert Cutoffs')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Header & Controls */}
              <div className="bg-white border border-stone-200 rounded-3xl p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-200">
                  <div>
                    <h3 className="text-base font-black text-stone-900 flex items-center gap-2 font-heading">
                      <Boxes className="w-4 h-4 text-emerald-600" />
                      <span>{isHeadChefOnly ? 'Kitchen Stock Catalog' : 'Stock Items Catalog'}</span>
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {(isHeadChefOnly || isOwnerOrManager) && (
                      <button
                        type="button"
                        onClick={() => {
                          setChefAddQuantities({});
                          setChefAddNotes('');
                          setChefAddSearch('');
                          setChefAddModalOpen(true);
                        }}
                        className="h-9 px-3 text-xs font-bold text-stone-900 bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        title="Head Chef: classify chicken/portions and request stock addition"
                      >
                        <ChefHat className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Chef Stock Request</span>
                      </button>
                    )}
                    {isMainStorekeeper && (
                      <button
                        onClick={handleOpenBatchSendModal}
                        className="h-9 px-3 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        title="Send items directly to kitchen floor"
                      >
                        <Send className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{t('inv_send_to_kitchen', 'Send to Kitchen')}</span>
                      </button>
                    )}
                    {isOwnerOrManager && (
                      <button
                        onClick={handleOpenCreateStockItem}
                        className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Plus className="w-4 h-4 stroke-[3]" />
                        <span>{t('inv_new_stock_item', 'New Stock Item')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* KPI Overview Strip */}
                <div className={`grid gap-3 ${isHeadChefOnly ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
                  <div className="p-3.5 bg-stone-50 border border-stone-200/80 rounded-2xl">
                    <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">Total Stock Items</div>
                    <div className="text-xl font-black text-stone-900 mt-1">{rawIngredients.length}</div>
                  </div>
                  <div className="p-3.5 bg-stone-50 border border-stone-200/80 rounded-2xl">
                    <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">Categories</div>
                    <div className="text-xl font-black text-amber-800 mt-1">{categories.length - 1}</div>
                  </div>
                  {!isHeadChefOnly && (
                    <div className="p-3.5 bg-stone-50 border border-stone-200/80 rounded-2xl">
                      <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                        {effectiveStoreFilter === 'MAIN'
                          ? 'Main Store Worth'
                          : effectiveStoreFilter === 'KITCHEN'
                          ? 'Kitchen Store Worth'
                          : 'Total Asset Worth'}
                      </div>
                      <div className="text-xl font-black text-emerald-700 mt-1">
                        {totalValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                        <span className="text-xs">ETB</span>
                      </div>
                    </div>
                  )}
                  <div
                    onClick={() => setActiveTab('low_stock')}
                    className="p-3.5 bg-rose-50/70 hover:bg-rose-50 border border-rose-200 rounded-2xl cursor-pointer transition"
                  >
                    <div className="text-xs font-bold text-rose-700 uppercase tracking-wider">Low-Stock Warnings</div>
                    <div className={`text-xl font-black mt-1 ${lowStockCount > 0 ? 'text-rose-700' : 'text-stone-700'}`}>
                      {lowStockCount}
                    </div>
                  </div>
                </div>

                {/* Full-Width Search Bar + Store Filter & Category Dropdown */}
                <div className="space-y-3">
                  {/* Full-width Search Bar */}
                  <div className="relative w-full">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder={t('inv_search_placeholder', 'Search stock items by name, SKU, or category...')}
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-300 rounded-2xl pl-10 pr-10 py-2.5 text-sm font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        className="p-1 text-stone-400 hover:text-stone-800 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Store Filter Pills + Category Dropdown */}
                  <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2.5 sm:gap-3">
                    {!isHeadChefOnly ? (
                      <div className="flex items-center gap-1.5 p-1 bg-stone-100 rounded-2xl border border-stone-200 w-full sm:w-fit">
                        <button
                          onClick={() => setCatalogStoreFilter('ALL')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'ALL'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_all_stores', 'All Stores')}
                        </button>
                        <button
                          onClick={() => setCatalogStoreFilter('MAIN')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'MAIN'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_main_store', 'Main Store')}
                        </button>
                        <button
                          onClick={() => setCatalogStoreFilter('KITCHEN')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'KITCHEN'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_kitchen_store', 'Kitchen Store')}
                        </button>
                      </div>
                    ) : (
                      <div />
                    )}

                    {/* Countable vs Non-Countable Filter */}
                    <div className="flex items-center gap-1 bg-stone-100 border border-stone-200 p-1 rounded-2xl w-full sm:w-auto">
                      {(['ALL', 'COUNTABLE', 'NON_COUNTABLE'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setCountabilityFilter(mode)}
                          className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            countabilityFilter === mode
                              ? 'bg-stone-900 text-white shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {mode === 'ALL' ? 'All Types' : mode === 'COUNTABLE' ? 'Countable' : 'Non-Countable'}
                        </button>
                      ))}
                    </div>

                    {/* Category Dropdown Menu (replaces overflowing horizontal category tabs) */}
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <Filter className="w-4 h-4 text-stone-500 flex-shrink-0" />
                      <select
                        value={catalogCategory}
                        onChange={(e) => setCatalogCategory(e.target.value)}
                        aria-label="Filter by stock category"
                        className="w-full sm:w-64 bg-stone-50 border border-stone-300 rounded-2xl px-3.5 py-2 text-xs sm:text-sm font-bold text-stone-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                      >
                        <option value="ALL">
                          {t('inv_all_categories', 'All Categories')} ({rawIngredients.length})
                        </option>
                        {categories
                          .filter((c) => c !== 'ALL')
                          .map((cat) => {
                            const count = rawIngredients.filter((i) => (i.category || 'General') === cat).length;
                            return (
                              <option key={cat} value={cat}>
                                {cat} ({count})
                              </option>
                            );
                          })}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Pending Chef Chicken / Portion Stock-Add Requests */}
              {stockAddRequests.filter((r) => r.status === 'PENDING').length > 0 && (
                <div className="bg-white border border-stone-200 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-black text-stone-900 font-heading flex items-center gap-2">
                      <ChefHat className="w-4 h-4 text-emerald-700" />
                      <span>
                        Pending Chef Stock-Add Requests (
                        {stockAddRequests.filter((r) => r.status === 'PENDING').length})
                      </span>
                    </h4>
                  </div>
                  <div className="space-y-2.5">
                    {stockAddRequests
                      .filter((r) => r.status === 'PENDING')
                      .map((req) => {
                        const isBusy = reviewingStockAddId === req.id;
                        return (
                          <div
                            key={req.id}
                            className="p-3.5 bg-stone-50 border border-stone-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="text-xs font-black text-stone-900">
                                {(req.items || [])
                                  .map((i: any) => `${i.ingredientName}: +${i.quantity} ${i.unitSymbol}`)
                                  .join(', ')}
                              </div>
                              <div className="text-[11px] text-stone-500">
                                By <strong className="text-stone-700">{req.requestedByName}</strong> •{' '}
                                {new Date(req.createdAt).toLocaleString([], {
                                  weekday: 'short',
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                                {req.notes ? ` • ${req.notes}` : ''}
                              </div>
                            </div>
                            {isOwnerOrManager && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setReviewingStockAddId(req.id);
                                    try {
                                      await fetchApi(`/inventory/stock-add-requests/${req.id}/reject`, {
                                        method: 'POST',
                                        body: JSON.stringify({ userId: currentUser?.id }),
                                      });
                                      showToast('Stock-add request rejected', 'success');
                                      loadData();
                                    } catch (err: any) {
                                      showToast(err?.message || 'Failed to reject request', 'error');
                                    } finally {
                                      setReviewingStockAddId(null);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setReviewingStockAddId(req.id);
                                    try {
                                      await fetchApi(`/inventory/stock-add-requests/${req.id}/approve`, {
                                        method: 'POST',
                                        body: JSON.stringify({ userId: currentUser?.id }),
                                      });
                                      showToast('Approved & added to Kitchen Stock!', 'success');
                                      loadData();
                                    } catch (err: any) {
                                      showToast(err?.message || 'Failed to approve request', 'error');
                                    } finally {
                                      setReviewingStockAddId(null);
                                    }
                                  }}
                                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? 'Processing...' : 'Approve & Add'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Stock Items Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filtered.length === 0 ? (
                  <div className="col-span-full py-12 px-6 text-center bg-white border border-stone-200 rounded-3xl">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center mb-3">
                      <Boxes className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm font-bold text-stone-900 mb-1">No stock items match your criteria</h4>
                    {isOwnerOrManager && (
                      <button
                        onClick={handleOpenCreateStockItem}
                        className="mt-3 px-4 py-2 bg-emerald-600 text-white font-bold rounded-xl text-xs transition cursor-pointer"
                      >
                        + Create Stock Item
                      </button>
                    )}
                  </div>
                ) : (() => {
                  const totalPages = Math.max(1, Math.ceil(filtered.length / STOCK_PAGE_SIZE));
                  const safePage = Math.min(stockPage, totalPages);
                  const paged = filtered.slice((safePage - 1) * STOCK_PAGE_SIZE, safePage * STOCK_PAGE_SIZE);
                  return (
                    <>
                      {paged.map((item) => renderStockCard(item, effectiveStoreFilter))}
                      {totalPages > 1 && (
                        <div className="col-span-full flex items-center justify-between bg-white border border-stone-200 rounded-2xl px-4 py-3 text-xs">
                          <span className="text-stone-500 font-semibold">
                            Showing {(safePage - 1) * STOCK_PAGE_SIZE + 1}–{Math.min(safePage * STOCK_PAGE_SIZE, filtered.length)} of {filtered.length}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={safePage <= 1}
                              onClick={() => setStockPage((p) => Math.max(1, p - 1))}
                              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                            >
                              Prev
                            </button>
                            <span className="font-black text-stone-900 tabular-nums">
                              {safePage} / {totalPages}
                            </span>
                            <button
                              type="button"
                              disabled={safePage >= totalPages}
                              onClick={() => setStockPage((p) => Math.min(totalPages, p + 1))}
                              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          );
        })()}

        {/* DEDICATED LOW STOCK TAB */}
        {activeTab === 'low_stock' && (() => {
          const effectiveStoreFilter = isHeadChefOnly ? 'KITCHEN' : catalogStoreFilter;
          const categories = ['ALL', ...Array.from(new Set(rawIngredients.map((i) => i.category || 'General')))];
          const lowItemsForStore = rawIngredients.filter((item) => {
            if (!isItemLowForStore(item, effectiveStoreFilter)) return false;
            const isNonCountable = ingredientMeta[item.id]?.isCountable === false;
            const matchesCountability =
              countabilityFilter === 'ALL' ||
              (countabilityFilter === 'NON_COUNTABLE' && isNonCountable) ||
              (countabilityFilter === 'COUNTABLE' && !isNonCountable);
            if (!matchesCountability) return false;
            const matchesSearch =
              !catalogSearch ||
              item.name.toLowerCase().includes(catalogSearch.toLowerCase()) ||
              item.sku?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
              item.category?.toLowerCase().includes(catalogSearch.toLowerCase());
            const matchesCategory = catalogCategory === 'ALL' || (item.category || 'General') === catalogCategory;
            return matchesSearch && matchesCategory;
          });

          return (
            <div className="space-y-6">
              <div className="bg-white border-2 border-rose-300 rounded-3xl p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-rose-200/80">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-stone-900 flex items-center gap-2 font-heading">
                        <span>{t('inv_low_stock_tab', 'Low Stock')}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-xs font-black">
                          {lowItemsForStore.length}
                        </span>
                      </h3>
                      <p className="text-xs text-stone-600 font-medium mt-0.5">
                        {t('inv_low_stock_count_msg', 'item(s) currently below alert threshold')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {(isHeadChefOnly || isOwnerOrManager) && (
                      <button
                        type="button"
                        onClick={() => {
                          setChefAddQuantities({});
                          setChefAddNotes('');
                          setChefAddSearch('');
                          setChefAddModalOpen(true);
                        }}
                        className="h-9 px-3 text-xs font-bold text-stone-900 bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shrink-0"
                        title="Head Chef: classify chicken/portions and request stock addition"
                      >
                        <ChefHat className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Chef Stock Request</span>
                      </button>
                    )}
                    {isMainStorekeeper && (
                      <button
                        onClick={handleOpenBatchSendModal}
                        className="h-9 px-3 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{t('inv_send_to_kitchen', 'Send to Kitchen')}</span>
                      </button>
                    )}
                    {isOwnerOrManager && (
                      <button
                        onClick={handleOpenThresholdModal}
                        className="h-9 px-3.5 bg-white hover:bg-stone-100 text-amber-900 border border-amber-300 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs shrink-0"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>{t('inv_set_cutoffs', 'Set Alert Cutoffs')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Full-width Search Bar + Store Filter & Category Dropdown */}
                <div className="space-y-3">
                  <div className="relative w-full">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder={t('inv_search_placeholder', 'Search stock items by name, SKU, or category...')}
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-300 rounded-2xl pl-10 pr-10 py-2.5 text-sm font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        className="p-1 text-stone-400 hover:text-stone-800 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2.5 sm:gap-3">
                    {!isHeadChefOnly ? (
                      <div className="flex items-center gap-1.5 p-1 bg-stone-100 rounded-2xl border border-stone-200 w-full sm:w-fit">
                        <button
                          onClick={() => setCatalogStoreFilter('ALL')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'ALL'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_all_stores', 'All Stores')}
                        </button>
                        <button
                          onClick={() => setCatalogStoreFilter('MAIN')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'MAIN'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_main_store', 'Main Store')}
                        </button>
                        <button
                          onClick={() => setCatalogStoreFilter('KITCHEN')}
                          className={`flex-1 sm:flex-initial px-4 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            catalogStoreFilter === 'KITCHEN'
                              ? 'bg-emerald-600 text-white font-black shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {t('inv_kitchen_store', 'Kitchen Store')}
                        </button>
                      </div>
                    ) : (
                      <div />
                    )}

                    <div className="flex items-center gap-1 bg-stone-100 border border-stone-200 p-1 rounded-2xl w-full sm:w-auto">
                      {(['ALL', 'COUNTABLE', 'NON_COUNTABLE'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setCountabilityFilter(mode)}
                          className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                            countabilityFilter === mode
                              ? 'bg-stone-900 text-white shadow-xs'
                              : 'text-stone-600 hover:text-stone-900'
                          }`}
                        >
                          {mode === 'ALL' ? 'All Types' : mode === 'COUNTABLE' ? 'Countable' : 'Non-Countable'}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <Filter className="w-4 h-4 text-stone-500 flex-shrink-0" />
                      <select
                        value={catalogCategory}
                        onChange={(e) => setCatalogCategory(e.target.value)}
                        aria-label="Filter low stock by category"
                        className="w-full sm:w-64 bg-stone-50 border border-stone-300 rounded-2xl px-3.5 py-2 text-xs sm:text-sm font-bold text-stone-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                      >
                        <option value="ALL">
                          {t('inv_all_categories', 'All Categories')} ({rawIngredients.length})
                        </option>
                        {categories
                          .filter((c) => c !== 'ALL')
                          .map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {lowItemsForStore.length === 0 ? (
                  <div className="col-span-full py-12 px-6 text-center bg-white border border-stone-200 rounded-3xl">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center mb-3">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm font-bold text-stone-900 mb-1">
                      {t('inv_low_stock_empty', 'All stock items are above alert thresholds!')}
                    </h4>
                  </div>
                ) : (() => {
                  const totalPages = Math.max(1, Math.ceil(lowItemsForStore.length / STOCK_PAGE_SIZE));
                  const safePage = Math.min(lowStockPage, totalPages);
                  const paged = lowItemsForStore.slice((safePage - 1) * STOCK_PAGE_SIZE, safePage * STOCK_PAGE_SIZE);
                  return (
                    <>
                      {paged.map((item) => renderStockCard(item, effectiveStoreFilter))}
                      {totalPages > 1 && (
                        <div className="col-span-full flex items-center justify-between bg-white border border-stone-200 rounded-2xl px-4 py-3 text-xs">
                          <span className="text-stone-500 font-semibold">
                            Showing {(safePage - 1) * STOCK_PAGE_SIZE + 1}–{Math.min(safePage * STOCK_PAGE_SIZE, lowItemsForStore.length)} of {lowItemsForStore.length}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={safePage <= 1}
                              onClick={() => setLowStockPage((p) => Math.max(1, p - 1))}
                              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                            >
                              Prev
                            </button>
                            <span className="font-black text-stone-900 tabular-nums">
                              {safePage} / {totalPages}
                            </span>
                            <button
                              type="button"
                              disabled={safePage >= totalPages}
                              onClick={() => setLowStockPage((p) => Math.min(totalPages, p + 1))}
                              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          );
        })()}

        {/* TAB 3: STOCK TRANSFERS */}
        {activeTab === 'transfers' && (() => {
          const filteredTransfers = transfers.filter((tr) => {
            if (!transferDateFilter) return true;
            const d = new Date(tr.createdAt || tr.dispatchedAt || tr.receivedAt);
            const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return ymd === transferDateFilter;
          });
          const totalTransferPages = Math.max(1, Math.ceil(filteredTransfers.length / TRANSFER_PAGE_SIZE));
          const safeTransferPage = Math.min(transferPage, totalTransferPages);
          const pagedTransfers = filteredTransfers.slice(
            (safeTransferPage - 1) * TRANSFER_PAGE_SIZE,
            safeTransferPage * TRANSFER_PAGE_SIZE,
          );
          const todayYmd = (() => {
            const now = new Date();
            return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          })();

          return (
          <div className="bg-white border border-stone-200 rounded-3xl p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-stone-200 gap-3">
              <div>
                <h3 className="text-base font-black text-stone-900 font-heading">
                  {t('inv_transfers_title', 'Stock Transfers Between Stores')}
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setTransferDateFilter('');
                    setTransferPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    !transferDateFilter
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                  }`}
                >
                  All Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransferDateFilter(todayYmd);
                    setTransferPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    transferDateFilter === todayYmd
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                  }`}
                >
                  Today
                </button>
                <input
                  type="date"
                  value={transferDateFilter}
                  onChange={(e) => {
                    setTransferDateFilter(e.target.value);
                    setTransferPage(1);
                  }}
                  className="bg-stone-50 border border-stone-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-stone-800 focus:outline-none focus:border-emerald-600"
                />
                {isMainStorekeeper && (
                  <button
                    onClick={handleOpenBatchSendModal}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-white" />
                    <span>Direct Send to Kitchen</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {loadingInitial && transfers.length === 0 ? (
                <CardGridSkeleton variant="transfer" count={4} />
              ) : pagedTransfers.length === 0 ? (
                <div className="text-center py-12 text-stone-500 text-sm">No transfer records found</div>
              ) : (
                pagedTransfers.map((tr) => (
                  <div
                    key={tr.id}
                    className="p-4 sm:p-5 bg-white border border-stone-300 hover:border-emerald-400 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition shadow-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-base sm:text-lg font-black text-stone-900">{tr.transferNumber}</span>
                        <span
                          className={`text-xs font-extrabold px-3 py-1 rounded-full border ${
                            tr.status === 'RECEIVED'
                              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                              : tr.status === 'DISPATCHED'
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-blue-100 text-blue-900 border-blue-300'
                          }`}
                        >
                          {tr.status.replace('_', ' ')}
                        </span>
                        <span className="text-xs font-bold text-stone-500">
                          {new Date(tr.createdAt || tr.dispatchedAt || tr.receivedAt).toLocaleString([], {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="text-sm sm:text-base text-stone-900 font-black leading-snug bg-stone-50 border border-stone-200 rounded-xl px-3 py-2">
                        {tr.items.map((i: any) => `${i.ingredient?.name}: ${i.dispatchedQty || i.requestedQty} ${i.unit?.symbol || i.ingredient?.baseUnit?.symbol}`).join(', ')}
                      </div>
                      <div className="text-xs sm:text-sm text-stone-800 font-medium leading-relaxed">
                        <span>{t('inv_dispatched_by', 'Dispatched by:')} <strong className="text-stone-950 font-black">{tr.approvedBy?.name || tr.requestedBy?.name}</strong></span>
                        <span className="mx-2 text-stone-400">•</span>
                        <span>{t('inv_notes', 'Notes:')} <strong className="text-stone-900">{tr.notes || 'None'}</strong></span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {tr.status === 'REQUESTED' && isMainStorekeeper && (
                        <button
                          onClick={() => handleDispatch(tr.id)}
                          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs sm:text-sm transition shadow-xs cursor-pointer"
                        >
                          Approve & Dispatch
                        </button>
                      )}
                      {tr.status === 'DISPATCHED' && isKitchenReceiver && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleConfirmKitchenReceipt(tr.id)}
                            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs sm:text-sm transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle className="w-4 h-4" />
                            <span>Accept</span>
                          </button>
                          <button
                            onClick={() => handleRejectKitchenReceipt(tr.id)}
                            className="px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 font-black rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1"
                            title="Reject delivery"
                          >
                            <X className="w-4 h-4" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {totalTransferPages > 1 && (
              <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-2xl px-4 py-3 text-xs">
                <span className="text-stone-500 font-semibold">
                  Showing {(safeTransferPage - 1) * TRANSFER_PAGE_SIZE + 1}–{Math.min(safeTransferPage * TRANSFER_PAGE_SIZE, filteredTransfers.length)} of {filteredTransfers.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeTransferPage <= 1}
                    onClick={() => setTransferPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-black text-stone-900 tabular-nums">
                    {safeTransferPage} / {totalTransferPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeTransferPage >= totalTransferPages}
                    onClick={() => setTransferPage((p) => Math.min(totalTransferPages, p + 1))}
                    className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-100 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {/* TAB 3: RECIPE STUDIO (CARD FORMAT) */}
        {activeTab === 'recipes' && (() => {
          const noRecipeCats = new Set([
            'soft drinks & water',
            'soft drinks / ለስላሳ መጠጦች',
            'desserts',
            'desserts / ጣፋጮች',
            'desserts (per kg)',
            'desserts / kg',
            'take away box',
            'pizza extras',
            'burger extras',
          ]);
          const recipeEligibleItems = menuItems.filter(
            (i) => !i.isDirectSale && !noRecipeCats.has((i.category?.name || '').toLowerCase()),
          );
          const itemsWithRecipe = recipeEligibleItems.filter((i) => i.recipe?.ingredients?.length > 0);
          const itemsWithoutRecipe = recipeEligibleItems.filter((i) => !i.recipe?.ingredients?.length);

          if (!autoSyncedRef.current && recipeEligibleItems.length > 0 && itemsWithRecipe.length <= 5 && !syncingCatalog) {
            autoSyncedRef.current = true;
            setTimeout(() => {
              handleSyncCatalog();
            }, 50);
          }

          const recipeCategories = Array.from(
            new Set(recipeEligibleItems.map((i) => i.category?.name || 'Uncategorized'))
          ).sort((a, b) => a.localeCompare(b));

          const filteredDishes = recipeEligibleItems.filter((item) => {
            if (recipeCategoryFilter !== 'ALL' && (item.category?.name || 'Uncategorized') !== recipeCategoryFilter) return false;
            if (recipeDishFilter === 'MISSING' && item.recipe?.ingredients?.length > 0) return false;
            if (recipeDishFilter === 'CONFIGURED' && !item.recipe?.ingredients?.length) return false;
            if (recipeDishSearch.trim()) {
              const q = recipeDishSearch.toLowerCase();
              const nameMatch = item.name.toLowerCase().includes(q);
              const catMatch = item.category?.name?.toLowerCase().includes(q);
              return nameMatch || catMatch;
            }
            return true;
          });

          return (
            <div className="space-y-5 font-sans">
              {/* Recipe Studio Top Header Card */}
              <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <ChefHat className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm sm:text-base font-heading font-extrabold text-stone-900 tracking-tight truncate">
                      Recipe Studio &amp; Portion Costing
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5 truncate">
                      Manage dish ingredients, batch yields, and real-time margin targets
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                  {isOwnerOrManager && (
                    <button
                      type="button"
                      disabled={syncingCatalog}
                      onClick={handleSyncCatalog}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-xs transition cursor-pointer disabled:opacity-50"
                    >
                      {syncingCatalog ? 'Syncing Recipes...' : 'Sync Recipes'}
                    </button>
                  )}
                  <div className="flex items-center gap-2.5 bg-stone-50 border border-stone-200 px-3.5 py-2 rounded-2xl text-xs tabular-nums">
                    <span className="text-stone-500 font-medium">Configured:</span>
                    <strong className="text-emerald-700 font-black">{itemsWithRecipe.length}</strong>
                    <span className="text-stone-300">|</span>
                    <span className="text-stone-500 font-medium">Needs Recipe:</span>
                    <strong className="text-stone-900 font-black">{itemsWithoutRecipe.length}</strong>
                  </div>
                </div>
              </div>

              {/* Main Grid: Left Dish Picker & Right Recipe Canvas */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
                {/* Left: Dish Selector with Search & Filter Tabs */}
                <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider font-heading">
                      Menu Dishes ({filteredDishes.length})
                    </h3>
                  </div>

                  {/* Search Input */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                    <input
                      type="text"
                      placeholder="Search dishes to configure..."
                      value={recipeDishSearch}
                      onChange={(e) => setRecipeDishSearch(e.target.value)}
                      className="w-full bg-stone-50 focus:bg-white border border-stone-200 rounded-2xl pl-9 pr-3.5 py-2 text-xs text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition"
                    />
                  </div>

                  {/* Category Filter Dropdown */}
                  <div className="flex items-center gap-2">
                    <Filter className="w-3.5 h-3.5 text-stone-500 flex-shrink-0" />
                    <select
                      value={recipeCategoryFilter}
                      onChange={(e) => setRecipeCategoryFilter(e.target.value)}
                      aria-label="Filter recipes by menu category"
                      className="w-full bg-stone-50 border border-stone-200 rounded-2xl px-3 py-2 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                    >
                      <option value="ALL">All Categories ({recipeEligibleItems.length})</option>
                      {recipeCategories.map((cat) => {
                        const count = recipeEligibleItems.filter(
                          (i) => (i.category?.name || 'Uncategorized') === cat
                        ).length;
                        return (
                          <option key={cat} value={cat}>
                            {cat} ({count})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* Filter Chips */}
                  <div ref={recipeFilterRef} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <button
                      data-active={recipeDishFilter === 'ALL'}
                      onClick={() => setRecipeDishFilter('ALL')}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer flex-shrink-0 ${
                        recipeDishFilter === 'ALL'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-stone-100 text-stone-600 hover:text-stone-900 hover:bg-stone-200/70'
                      }`}
                    >
                      All ({recipeEligibleItems.length})
                    </button>
                    <button
                      data-active={recipeDishFilter === 'MISSING'}
                      onClick={() => setRecipeDishFilter('MISSING')}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer flex-shrink-0 ${
                        recipeDishFilter === 'MISSING'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-stone-100 text-stone-600 hover:text-stone-900 hover:bg-stone-200/70'
                      }`}
                    >
                      Needs Recipe ({itemsWithoutRecipe.length})
                    </button>
                    <button
                      data-active={recipeDishFilter === 'CONFIGURED'}
                      onClick={() => setRecipeDishFilter('CONFIGURED')}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer flex-shrink-0 ${
                        recipeDishFilter === 'CONFIGURED'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-stone-100 text-stone-600 hover:text-stone-900 hover:bg-stone-200/70'
                      }`}
                    >
                      Configured ({itemsWithRecipe.length})
                    </button>
                  </div>

                  {/* Dish Buttons List */}
                  <div className="space-y-2 lg:max-h-[540px] lg:overflow-y-auto pr-0.5 no-scrollbar">
                    {filteredDishes.length === 0 ? (
                      <div className="text-center py-10 text-xs text-stone-500">
                        No dishes match your filter
                      </div>
                    ) : (
                      filteredDishes.map((item) => {
                        const hasRecipe = (item.recipe?.ingredients?.length || 0) > 0;
                        const isSelected = selectedRecipeItem?.id === item.id;
                        const toggleSelect = () =>
                          setSelectedRecipeItem((prev: any) => (prev?.id === item.id ? null : item));

                        return (
                          <div key={item.id} className="space-y-1.5">
                            <div
                              onClick={toggleSelect}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  toggleSelect();
                                }
                              }}
                              className={`w-full p-3 rounded-2xl text-left flex items-center justify-between gap-2.5 transition cursor-pointer border ${
                                isSelected
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                  : 'bg-stone-50/80 hover:bg-stone-100 text-stone-900 border-stone-200/80'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold truncate">{item.name}</div>
                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                  <span className={`text-[11px] font-medium ${isSelected ? 'text-emerald-100' : 'text-stone-500'}`}>
                                    {item.category?.name || 'Dish'}
                                  </span>
                                  {hasRecipe && (
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                      isSelected
                                        ? 'bg-white/20 text-white'
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    }`}>
                                      ✓ {item.recipe.ingredients.length} items
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="text-xs font-black tabular-nums">{Number(item.price).toFixed(2)} ETB</span>
                                {isOwnerOrManager && !item.isDirectSale && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openRecipeEditorPage(item.id);
                                    }}
                                    className={`hidden lg:inline-flex px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer active:scale-95 whitespace-nowrap ${
                                      isSelected
                                        ? 'bg-white text-emerald-700 hover:bg-emerald-50'
                                        : hasRecipe
                                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                          : 'bg-stone-900 hover:bg-stone-800 text-white'
                                    }`}
                                  >
                                    {hasRecipe ? 'Edit' : '+ Add'}
                                  </button>
                                )}
                                <ChevronDown
                                  className={`lg:hidden w-4 h-4 transition-transform duration-200 ${
                                    isSelected ? 'rotate-180 text-white' : 'text-stone-400'
                                  }`}
                                />
                              </div>
                            </div>

                            {/* Mobile Inline Accordion Dropdown (One Active At A Time) */}
                            {isSelected && (
                              <div className="lg:hidden bg-stone-50 border border-stone-200 rounded-2xl p-3.5 space-y-3.5 animate-in fade-in slide-in-from-top-1 duration-150">
                                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-200">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {hasRecipe ? (
                                      <span className="text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                        Recipe Configured
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-bold bg-white text-stone-600 border border-stone-200 px-2.5 py-0.5 rounded-full">
                                        No Recipe Set
                                      </span>
                                    )}
                                  </div>
                                  {isOwnerOrManager && !item.isDirectSale && (
                                    <button
                                      type="button"
                                      onClick={() => openRecipeEditorPage(item.id)}
                                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      <span>{hasRecipe ? 'Edit Recipe' : '+ Add Recipe'}</span>
                                    </button>
                                  )}
                                </div>

                                {isOwner ? (
                                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                                    <div className="bg-white border border-stone-200 p-2.5 rounded-xl">
                                      <div className="text-[10px] text-stone-500 font-bold uppercase">Cost</div>
                                      <div className="text-xs font-black text-rose-600 mt-0.5">
                                        {item.costPerPortion?.toFixed(2) || '0.00'} ETB
                                      </div>
                                    </div>
                                    <div className="bg-white border border-stone-200 p-2.5 rounded-xl">
                                      <div className="text-[10px] text-stone-500 font-bold uppercase">Profit</div>
                                      <div className="text-xs font-black text-stone-900 mt-0.5">
                                        {item.grossProfitEstimate?.toFixed(2) || '0.00'} ETB
                                      </div>
                                    </div>
                                    <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl">
                                      <div className="text-[10px] text-emerald-800 font-bold uppercase">Margin</div>
                                      <div className="text-xs font-black text-emerald-800 mt-0.5">
                                        {item.marginPercent?.toFixed(1) || 0}%
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="bg-white border border-stone-200 p-2.5 rounded-xl flex items-center justify-between text-xs">
                                    <span className="text-stone-500 font-semibold">Yield: <strong className="text-stone-900">{item.recipe?.yieldPortions || 1} portion(s)</strong></span>
                                    <span className="font-bold text-emerald-700 uppercase">{item.prepSection?.replace('_', ' ') || 'HOT KITCHEN'}</span>
                                  </div>
                                )}

                                {item.isDirectSale ? (
                                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs text-emerald-900">
                                    Direct retail sale item — deducts directly from stock upon sale.
                                  </div>
                                ) : hasRecipe ? (
                                  <div className="space-y-2">
                                    <div className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                                      Ingredients ({item.recipe.ingredients.length})
                                    </div>
                                    {item.recipe.ingredients.map((ri: any) => {
                                      const ingId = ri.ingredientId || ri.ingredient?.id;
                                      const isNonCount = ingredientMeta[ingId]?.isCountable === false;
                                      const unitCost = Number(ri.ingredient?.currentCostPerBaseUnit || 0);
                                      const lineCost = unitCost * Number(ri.quantity || 0);
                                      return (
                                        <div
                                          key={ri.id}
                                          className="p-2.5 bg-white border border-stone-200 rounded-xl flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="font-bold text-stone-900 truncate">{ri.ingredient?.name}</div>
                                            {!isNonCount && (
                                              <div className="text-[10px] text-stone-500 tabular-nums">
                                                {unitCost.toFixed(4)} ETB / {ri.unit?.symbol || ri.ingredient?.baseUnit?.symbol}
                                              </div>
                                            )}
                                          </div>
                                          {isNonCount ? (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200 shrink-0">
                                              Non-Countable
                                            </span>
                                          ) : (
                                            <div className="text-right tabular-nums shrink-0">
                                              <div className="font-black text-emerald-700">
                                                {Number(ri.quantity)} {ri.unit?.symbol || ri.ingredient?.baseUnit?.symbol}
                                              </div>
                                              <div className="text-[10px] font-semibold text-stone-600">
                                                {lineCost.toFixed(2)} ETB
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div className="p-4 bg-white border border-dashed border-stone-200 rounded-xl text-center text-xs text-stone-500">
                                    No ingredients configured yet for {item.name}.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right 2 cols: Exact Recipe Breakdown (Desktop) */}
                <div className="hidden lg:flex lg:col-span-2 bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-6 shadow-xs flex-col justify-between">
                  {selectedRecipeItem ? (
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 mb-5 border-b border-stone-200 gap-3">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h3 className="text-base sm:text-xl font-heading font-extrabold text-stone-900 tracking-tight break-words">
                            {selectedRecipeItem.name}
                          </h3>
                          {selectedRecipeItem.recipe?.ingredients?.length > 0 ? (
                            <span className="text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                              Recipe Configured
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold bg-stone-100 text-stone-600 border border-stone-200 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                              No Recipe Set
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
                          <div className="text-left sm:text-right">
                            <div className="text-[11px] text-stone-500 uppercase tracking-wider font-bold">Selling Price</div>
                            <div className="text-lg sm:text-xl font-black text-stone-900 tabular-nums">
                              {Number(selectedRecipeItem.price).toFixed(2)} <span className="text-xs font-bold text-stone-500">ETB</span>
                            </div>
                          </div>

                          {isOwnerOrManager && !selectedRecipeItem.isDirectSale && (
                            <button
                              onClick={() => openRecipeEditorPage(selectedRecipeItem.id)}
                              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0"
                            >
                              <Edit3 className="w-3.5 h-3.5 stroke-[2.5]" />
                              <span>{selectedRecipeItem.recipe?.ingredients?.length > 0 ? 'Edit Recipe' : '+ Add Recipe'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Margin Banner - Only Owner sees Gross Profit and Margin % Analysis */}
                      {isOwner ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
                          <div className="bg-stone-50 border border-stone-200/90 p-3.5 sm:p-4 rounded-2xl">
                            <div className="text-[11px] text-stone-500 font-bold uppercase tracking-wider">Portion Food Cost</div>
                            <div className="text-sm sm:text-base font-black text-rose-600 mt-1 tabular-nums break-words">
                              {selectedRecipeItem.costPerPortion?.toFixed(4) || '0.0000'} <span className="text-xs font-bold text-stone-500">ETB</span>
                            </div>
                          </div>
                          <div className="bg-stone-50 border border-stone-200/90 p-3.5 sm:p-4 rounded-2xl">
                            <div className="text-[11px] text-stone-500 font-bold uppercase tracking-wider">Gross Margin</div>
                            <div className="text-sm sm:text-base font-black text-stone-900 mt-1 tabular-nums break-words">
                              {selectedRecipeItem.grossProfitEstimate?.toFixed(2) || '0.00'} <span className="text-xs font-bold text-stone-500">ETB</span>
                            </div>
                          </div>
                          <div className="col-span-2 sm:col-span-1 bg-emerald-50/70 border border-emerald-200 p-3.5 sm:p-4 rounded-2xl">
                            <div className="text-[11px] text-emerald-800 font-bold uppercase tracking-wider">Target Margin %</div>
                            <div className="text-sm sm:text-base font-black text-emerald-800 mt-1 tabular-nums">
                              {selectedRecipeItem.marginPercent?.toFixed(1) || 0}%
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mb-6 bg-stone-50 border border-stone-200/90 p-3.5 sm:p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="text-[11px] text-stone-500 font-bold uppercase tracking-wider">Standard Production Yield</div>
                            <div className="text-xs sm:text-sm font-black text-stone-900 mt-0.5 tabular-nums">
                              {selectedRecipeItem.recipe?.yieldPortions || 1} Portion(s) per recipe batch
                            </div>
                          </div>
                          <div className="text-left sm:text-right">
                            <div className="text-[11px] text-stone-500 font-bold uppercase tracking-wider">Kitchen Section</div>
                            <div className="text-xs font-bold text-emerald-700 uppercase mt-0.5">
                              {selectedRecipeItem.prepSection?.replace('_', ' ') || 'HOT KITCHEN'}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Ingredients Requirements (Card Format) */}
                      <div className="space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                          <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider font-heading">
                            Ingredient Requirements ({selectedRecipeItem.recipe?.ingredients?.length || 0} items)
                          </h4>
                          {isOwnerOrManager && selectedRecipeItem.recipe?.ingredients?.length > 0 && (
                            <button
                              onClick={() => openRecipeEditorPage(selectedRecipeItem.id)}
                              className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add More Ingredients</span>
                            </button>
                          )}
                        </div>

                        {selectedRecipeItem.isDirectSale ? (
                          <div className="p-4 sm:p-5 bg-emerald-50/60 border border-emerald-200 rounded-2xl text-xs text-emerald-900">
                            This item is a <strong>direct retail sale</strong> (bottled drink). Deducts directly from stock upon sale.
                          </div>
                        ) : selectedRecipeItem.recipe?.ingredients?.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-0.5 no-scrollbar">
                            {selectedRecipeItem.recipe.ingredients.map((ri: any) => {
                              const ingId = ri.ingredientId || ri.ingredient?.id;
                              const isNonCount = ingredientMeta[ingId]?.isCountable === false;
                              const unitCost = Number(ri.ingredient?.currentCostPerBaseUnit || 0);
                              const lineCost = unitCost * Number(ri.quantity || 0);
                              return (
                                <div
                                  key={ri.id}
                                  className="p-3.5 bg-stone-50/80 border border-stone-200/90 hover:border-emerald-300 rounded-2xl flex items-center justify-between gap-3 transition"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-bold text-xs sm:text-sm text-stone-900 truncate">{ri.ingredient?.name}</div>
                                    {!isNonCount && (
                                      <div className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                                        {unitCost.toFixed(4)} ETB / {ri.unit?.symbol || ri.ingredient?.baseUnit?.symbol}
                                      </div>
                                    )}
                                  </div>

                                  {isNonCount ? (
                                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white text-stone-600 border border-stone-200 shrink-0">
                                      Non-Countable
                                    </span>
                                  ) : (
                                    <div className="text-right tabular-nums shrink-0">
                                      <div className="text-xs font-black text-emerald-700">
                                        {Number(ri.quantity)} {ri.unit?.symbol || ri.ingredient?.baseUnit?.symbol}
                                      </div>
                                      <div className="text-[11px] font-semibold text-stone-600 mt-0.5">
                                        {lineCost.toFixed(4)} ETB
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-8 bg-stone-50/80 rounded-3xl text-center space-y-3 border border-dashed border-stone-200">
                            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
                              <ChefHat className="w-6 h-6" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold text-stone-900">No recipe configured yet for {selectedRecipeItem.name}</h4>
                              <p className="text-xs text-stone-500 mt-1">Add ingredients to automatically calculate portion cost and deduct stock.</p>
                            </div>
                            {isOwnerOrManager && (
                              <button
                                onClick={() => openRecipeEditorPage(selectedRecipeItem.id)}
                                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 active:scale-95"
                              >
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                                <span>Add Recipe for {selectedRecipeItem.name}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="py-20 text-center text-xs text-stone-500">
                      Select a dish from the left list to view or add its recipe.
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 5: WASTAGE LOGGER (MAIN & KITCHEN, ROLE-BASED + HIGHER-PARTY CONFIRMATION) */}
        {activeTab === 'wastage' && (() => {
          const isMainOnlyRole = currentUser?.role === 'MAIN_STOREKEEPER';
          const isKitchenOnlyRole =
            isHeadChefOnly ||
            currentUser?.role === 'KITCHEN_STOREKEEPER' ||
            currentUser?.role === 'KITCHEN_STAFF';
          const effectiveWasteLocation: 'MAIN_STORE' | 'KITCHEN_STORE' = isMainOnlyRole
            ? 'MAIN_STORE'
            : isKitchenOnlyRole
              ? 'KITCHEN_STORE'
              : wasteLocation;

          const activeLocationObj = locations.find((l) => l.type === effectiveWasteLocation);
          const activeBalances = activeLocationObj?.balances || [];
          const pendingRequests = wastageRequests.filter((r) => r.status === 'PENDING');

          const handleReviewWastage = async (requestId: string, action: 'confirm' | 'reject') => {
            setReviewingWastageId(requestId);
            try {
              await fetchApi(`/inventory/wastage/${requestId}/${action}`, {
                method: 'POST',
                body: JSON.stringify({ userId: currentUser?.id }),
              });
              showToast(
                action === 'confirm' ? 'Wastage confirmed and stock updated.' : 'Wastage request rejected.',
                'success',
              );
              loadData();
            } catch (err: any) {
              showToast(err?.message || `Failed to ${action} wastage`, 'error');
            } finally {
              setReviewingWastageId(null);
            }
          };

          return (
          <div className="max-w-3xl mx-auto space-y-5">
            {pendingRequests.length > 0 && (
              <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-stone-900 font-heading flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>Pending Wastage Confirmations ({pendingRequests.length})</span>
                  </h3>
                </div>
                <div className="space-y-2.5">
                  {pendingRequests.map((req) => {
                    const canApprove =
                      req.requestedById !== currentUser?.id &&
                      ((req.requiredApproverRole === 'OWNER' && currentUser?.role === 'OWNER') ||
                        (req.requiredApproverRole === 'MANAGER' &&
                          (currentUser?.role === 'MANAGER' || currentUser?.role === 'OWNER')));
                    const isReviewing = reviewingWastageId === req.id;

                    return (
                      <div
                        key={req.id}
                        className="p-3.5 bg-stone-50 border border-stone-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-xs sm:text-sm text-stone-900">{req.ingredientName}</span>
                            <span className="text-xs font-black text-rose-600 tabular-nums">
                              -{req.quantity} {req.unitSymbol}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-stone-200 text-stone-700">
                              {req.locationType === 'MAIN_STORE' ? 'Main Store' : 'Kitchen Store'}
                            </span>
                          </div>
                          <div className="text-[11px] text-stone-500">
                            By <strong className="text-stone-700">{req.requestedByName}</strong> ({req.requestedByRole?.replace(/_/g, ' ')}) • {new Date(req.createdAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} • Reason: {req.reason}
                          </div>
                          <div className="text-[10px] font-bold text-emerald-700">
                            Requires {req.requiredApproverRole === 'OWNER' ? 'Owner' : 'Manager'} confirmation
                          </div>
                        </div>

                        {canApprove && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isReviewing}
                              onClick={() => handleReviewWastage(req.id, 'reject')}
                              className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-200 text-rose-600 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={isReviewing}
                              onClick={() => handleReviewWastage(req.id, 'confirm')}
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
                            >
                              {isReviewing ? 'Processing...' : 'Confirm'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-stone-200 gap-3">
              <div>
                <h3 className="text-base font-bold text-stone-900 font-heading">
                  Record Wastage &amp; Spoilage
                </h3>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  {currentUser?.role === 'OWNER'
                    ? 'Owner submissions update stock immediately.'
                    : currentUser?.role === 'MANAGER'
                      ? 'Manager submissions require Owner confirmation.'
                      : 'Submissions require Manager confirmation before stock is deducted.'}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {!isMainOnlyRole && !isKitchenOnlyRole ? (
                  <div className="flex items-center bg-stone-100 border border-stone-200 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setWasteLocation('KITCHEN_STORE');
                        setWasteQuantities({});
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        effectiveWasteLocation === 'KITCHEN_STORE'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Kitchen Store
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWasteLocation('MAIN_STORE');
                        setWasteQuantities({});
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        effectiveWasteLocation === 'MAIN_STORE'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Main Store
                    </button>
                  </div>
                ) : (
                  <span className="px-3 py-1 rounded-xl bg-stone-100 border border-stone-200 text-xs font-bold text-stone-700">
                    {effectiveWasteLocation === 'MAIN_STORE' ? 'Main Store' : 'Kitchen Store'}
                  </span>
                )}
                <div className="text-xs text-stone-500">
                  {Object.entries(wasteQuantities).filter(([_, q]) => parseFloat(q) > 0).length} selected
                </div>
              </div>
            </div>

            {wasteSuccess && (
              <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 p-3 rounded-2xl text-xs font-bold text-emerald-800 dark:text-emerald-400">
                Wastage recorded successfully in the audit ledger!
              </div>
            )}

            <form onSubmit={handleRecordWastage} className="space-y-4">
              {/* Search Kitchen Ingredients */}
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-400" />
                <input
                  type="text"
                  placeholder="Filter kitchen ingredients..."
                  value={wasteSearch}
                  onChange={(e) => setWasteSearch(e.target.value)}
                  className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl pl-10 pr-4 py-2 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              {/* Ingredients List with Number Inputs */}
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1 no-scrollbar border border-stone-200 dark:border-white/10 rounded-2xl p-2 bg-stone-50/50 dark:bg-black/20">
                {activeBalances.filter((b: any) =>
                  !wasteSearch ||
                  b.ingredient.name.toLowerCase().includes(wasteSearch.toLowerCase()) ||
                  (b.ingredient.category && b.ingredient.category.toLowerCase().includes(wasteSearch.toLowerCase()))
                ).map((b: any) => {
                  const qtyVal = wasteQuantities[b.ingredient.id] || '';
                  const hasQty = parseFloat(qtyVal) > 0;
                  const unitSymbol = b.ingredient.baseUnit?.symbol || 'units';

                  return (
                    <div
                      key={b.ingredient.id}
                      className={`p-3 rounded-2xl border transition-all ${
                        hasQty
                          ? 'bg-rose-50/70 dark:bg-rose-500/10 border-rose-300 dark:border-rose-500/40 shadow-xs'
                          : 'bg-white dark:bg-white/[0.02] border-stone-200 dark:border-white/10 hover:bg-stone-50 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-stone-900 dark:text-white truncate" title={b.ingredient.name}>
                              {b.ingredient.name}
                            </span>
                            <span className="text-[10px] bg-stone-100 dark:bg-white/10 text-stone-600 dark:text-zinc-400 px-2 py-0.5 rounded-md font-semibold whitespace-nowrap">
                              {b.ingredient.category || 'General'}
                            </span>
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                            Kitchen Stock:{' '}
                            <span className="font-bold text-stone-800 dark:text-zinc-200">
                              {Number(b.quantity).toLocaleString()} {unitSymbol}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max={b.quantity}
                              placeholder="Qty wasted"
                              value={qtyVal}
                              onChange={(e) =>
                                setWasteQuantities((prev) => ({
                                  ...prev,
                                  [b.ingredient.id]: e.target.value,
                                }))
                              }
                              className={`w-28 sm:w-32 bg-white dark:bg-black/30 border rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold text-right focus:outline-none transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                hasQty
                                  ? 'border-rose-500 text-rose-800 dark:text-rose-300 ring-1 ring-rose-500/30'
                                  : 'border-stone-300 dark:border-white/10 text-stone-900 dark:text-white placeholder-stone-400 focus:border-rose-600 focus:ring-1 focus:ring-rose-600'
                              }`}
                            />
                            <span className="absolute right-2.5 text-[10px] font-semibold text-stone-400 dark:text-zinc-400 pointer-events-none select-none">
                              {unitSymbol}
                            </span>
                          </div>
                          {hasQty && (
                            <button
                              type="button"
                              onClick={() =>
                                setWasteQuantities((prev) => {
                                  const next = { ...prev };
                                  delete next[b.ingredient.id];
                                  return next;
                                })
                              }
                              className="w-7 h-7 flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-400 text-sm font-bold transition cursor-pointer shrink-0"
                              title="Clear quantity"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Shared Reason Setting for the batch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-200 dark:border-white/10">
                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-zinc-400 uppercase tracking-wider mb-1">
                    Reason for Wastage
                  </label>
                  <select
                    value={wasteReason}
                    onChange={(e) => setWasteReason(e.target.value)}
                    className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl px-4 py-2 text-xs font-semibold text-stone-900 dark:text-white focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                  >
                    <option value="Overcooked / Burnt dish" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Overcooked / Burnt dish</option>
                    <option value="Accidental Spillage" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Accidental Spillage</option>
                    <option value="Expired / Past fresh date" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Expired / Past fresh date</option>
                    <option value="Quality check failure" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Quality check failure</option>
                    <option value="Customer Return" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Customer Return</option>
                    <option value="Other" className="bg-white dark:bg-[#1C1815] text-stone-900 dark:text-white">Other (Specify below)</option>
                  </select>
                </div>

                {wasteReason === 'Other' ? (
                  <div>
                    <label className="block text-xs font-bold text-stone-600 dark:text-zinc-400 uppercase tracking-wider mb-1">
                      Specify Reason
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Broken storage jar, power outage thawing..."
                      value={customWasteReason}
                      onChange={(e) => setCustomWasteReason(e.target.value)}
                      required
                      className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl px-4 py-2 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>
                ) : (
                  <div className="flex items-end">
                    <span className="text-[11px] text-stone-400 dark:text-zinc-500 pb-2">
                      Selected items will be deducted from kitchen inventory with audit logs.
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                {Object.entries(wasteQuantities).filter(([_, q]) => parseFloat(q) > 0).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setWasteQuantities({})}
                    className="text-xs font-bold text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-white cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    wasteSubmitting ||
                    Object.entries(wasteQuantities).filter(([_, q]) => parseFloat(q) > 0).length === 0
                  }
                  className="ml-auto px-6 py-2.5 bg-[#C11221] hover:bg-[#A30F1C] text-white font-extrabold text-xs rounded-2xl shadow-xs transition cursor-pointer disabled:opacity-40"
                >
                  {wasteSubmitting
                    ? 'Recording...'
                    : `Commit Wastage to Ledger (${
                        Object.entries(wasteQuantities).filter(([_, q]) => parseFloat(q) > 0).length
                      } items)`}
                </button>
              </div>
            </form>
          </div>
          </div>
          );
        })()}

        {/* TAB 6: IMMUTABLE AUDIT LEDGER (CARD FORMAT) */}
        {activeTab === 'ledger' && (() => {
          const list = ledgerData?.data || [];
          const startIdx = ledgerData.total > 0 ? (ledgerData.page - 1) * ledgerData.limit + 1 : 0;
          const endIdx = Math.min(ledgerData.page * ledgerData.limit, ledgerData.total);

          return (
            <div className="bg-white dark:bg-[#161311] border border-stone-200 dark:border-white/10 rounded-3xl p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-stone-200 dark:border-white/10">
                <div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-white font-heading">Inventory Transaction Ledger</h3>
                  <p className="text-[11px] text-stone-500 font-medium">Audit history of stock movements and adjustments</p>
                </div>
                <div className="text-right">
                  {loadingLedger ? (
                    <div className="h-6 w-36 rounded-full skeleton-shimmer inline-block align-middle" />
                  ) : (
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40 px-3 py-1 rounded-full">
                      {ledgerData.total > 0 ? `Showing ${startIdx}–${endIdx} of ${ledgerData.total} entries` : '0 entries'}
                    </span>
                  )}
                </div>
              </div>

              {/* Full-Width Search Input & Filter Strip */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search ingredient, #order..."
                      value={ledgerSearch}
                      onChange={(e) => {
                        setLedgerSearch(e.target.value);
                        setLedgerPage(1);
                      }}
                      className="w-full bg-stone-50 border border-stone-300 rounded-xl pl-10 pr-3 py-2 text-xs font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerDateFilter('');
                        setLedgerPage(1);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        !ledgerDateFilter
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                      }`}
                    >
                      All Days
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                        setLedgerDateFilter(todayStr);
                        setLedgerPage(1);
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        ledgerDateFilter === `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                      }`}
                    >
                      Today
                    </button>
                    <input
                      type="date"
                      value={ledgerDateFilter}
                      onChange={(e) => {
                        setLedgerDateFilter(e.target.value);
                        setLedgerPage(1);
                      }}
                      className="bg-stone-50 border border-stone-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-stone-800 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div ref={ledgerFilterRef} className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
                  {[
                    { id: 'ALL', label: 'All Events' },
                    { id: 'PRODUCTION_CONSUMPTION', label: '🍳 Kitchen Production' },
                    { id: 'TRANSFER', label: '📦 Transfers' },
                    { id: 'PURCHASE_RECEIPT', label: '🛒 Purchases' },
                    { id: 'WASTAGE', label: '🗑️ Wastage' },
                    { id: 'MANUAL_ADJUSTMENT', label: '⚙️ Adjustments' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      data-active={ledgerTypeFilter === f.id}
                      onClick={() => {
                        setLedgerTypeFilter(f.id);
                        setLedgerPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition cursor-pointer text-xs flex-shrink-0 ${
                        ledgerTypeFilter === f.id
                          ? 'bg-emerald-600 text-white font-black shadow-xs'
                          : 'bg-stone-100 border border-stone-200 text-stone-700 hover:text-stone-950'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Transaction Cards Grid (Card Format) */}
              {loadingLedger ? (
                <CardGridSkeleton
                  variant="ledger"
                  count={6}
                  gridClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                />
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {list.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-xs text-stone-500 bg-stone-50 rounded-2xl border border-stone-200">
                    No ledger transactions found matching filters.
                  </div>
                ) : (
                  list.map((row: any) => (
                    <div
                      key={row.id}
                      className="p-4 sm:p-5 bg-white border border-stone-300/90 hover:border-emerald-400 rounded-2xl flex flex-col justify-between gap-3 transition shadow-xs"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-extrabold px-2.5 py-1 rounded-full border ${
                              row.transactionType === 'PRODUCTION_CONSUMPTION'
                                ? 'bg-purple-100 text-purple-900 border-purple-300'
                                : row.transactionType === 'WASTAGE'
                                ? 'bg-rose-100 text-rose-900 border-rose-300'
                                : row.transactionType === 'TRANSFER_RECEIVE'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : row.transactionType === 'TRANSFER_DISPATCH'
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : row.transactionType === 'PURCHASE_RECEIPT'
                                ? 'bg-blue-100 text-blue-900 border-blue-300'
                                : 'bg-stone-100 text-stone-800 border-stone-300'
                            }`}
                          >
                            {row.transactionType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-xs font-bold text-stone-600 whitespace-nowrap">
                            {new Date(row.createdAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        <div className="font-black text-base text-stone-900 leading-snug">
                          {row.ingredient?.name}
                        </div>

                        <div className="bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-bold text-stone-700">Quantity</span>
                          <span className="text-sm font-black text-emerald-800">
                            {Number(row.quantity).toLocaleString()} {row.ingredient?.baseUnit?.symbol}
                          </span>
                        </div>

                        <div className="text-xs sm:text-sm text-stone-700 leading-relaxed line-clamp-2">
                          <span className="font-semibold text-stone-600">Reason: </span>
                          <span className="font-bold text-stone-900">
                            {(() => {
                              let text = row.reason || row.referenceId || 'N/A';
                              if (text.includes('Goods receipt from supplier:')) {
                                text = text.replace(/Goods receipt from supplier:\s*PO-\d{4}-\d+/i, 'Goods Receipt (Purchase Order)');
                              }
                              return text;
                            })()}
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-stone-200 flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="text-stone-700 font-medium truncate">
                          By <strong className="font-black text-stone-950">{row.user?.name || 'Staff'}</strong>
                        </span>
                        <span className="font-black text-sm text-stone-950 whitespace-nowrap">
                          {Number(row.totalCost).toFixed(2)} ETB
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
              )}

              {/* Pagination Controls */}
              <div className="pt-4 border-t border-stone-200 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-stone-600 dark:text-stone-400 font-medium">
                  <span>Show per page:</span>
                  <div className="flex items-center gap-1">
                    {[25, 50, 100].map((size) => (
                      <button
                        key={size}
                        onClick={() => {
                          setLedgerLimit(size);
                          setLedgerPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                          ledgerLimit === size
                            ? 'bg-emerald-600 text-white font-black shadow-xs'
                            : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                        }`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                    disabled={ledgerPage <= 1 || loadingLedger}
                    className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-stone-700 transition cursor-pointer flex items-center gap-1"
                  >
                    <span>← Previous</span>
                  </button>

                  <span className="font-bold text-stone-800 dark:text-stone-200 px-2">
                    Page <strong className="text-emerald-700">{ledgerPage}</strong> of{' '}
                    <strong>{ledgerData.totalPages || 1}</strong>
                  </span>

                  <button
                    onClick={() => setLedgerPage((p) => Math.min(ledgerData.totalPages || 1, p + 1))}
                    disabled={ledgerPage >= (ledgerData.totalPages || 1) || loadingLedger}
                    className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-stone-700 transition cursor-pointer flex items-center gap-1"
                  >
                    <span>Next →</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
      )}

      {/* QUICK STOCK ADJUSTMENT MODAL (Add stock or Edit counted stock balance) */}
      {adjustModalOpen && adjustIngredient && (() => {
        const currentQty = getLocationCurrentQty(adjustIngredient, adjustLocationType);
        const unitSym = adjustIngredient.baseUnit?.symbol || 'units';
        const parsedQty = parseFloat(adjustQuantity);
        const hasValidNumber = !isNaN(parsedQty);
        const computedDelta =
          adjustMode === 'ADD'
            ? (hasValidNumber ? parsedQty : 0)
            : (hasValidNumber ? Number((parsedQty - currentQty).toFixed(4)) : 0);
        const projectedQty =
          adjustMode === 'ADD'
            ? Number((currentQty + computedDelta).toFixed(4))
            : (hasValidNumber ? parsedQty : currentQty);
        const isReduction = adjustMode === 'ADJUST' && hasValidNumber && computedDelta < 0;
        const blockedByRole = isReduction && !isOwner;
        const isNoChange = adjustMode === 'ADJUST' && hasValidNumber && computedDelta === 0;

        return (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-[#161311] border border-stone-200 dark:border-white/15 rounded-3xl p-6 w-full max-w-md shadow-2xl text-stone-900 dark:text-white space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <div className={`p-2 rounded-xl ${adjustMode === 'ADD' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/20 text-amber-700 dark:text-amber-400'}`}>
                    {adjustMode === 'ADD' ? <TrendingUp className="w-5 h-5" /> : <Edit3 className="w-5 h-5" />}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-stone-900 dark:text-white font-heading">
                      {adjustMode === 'ADD' ? t('inv_add_stock_title', 'Add Stock Amount') : t('inv_adjust_balance_title', 'Adjust Stock Balance')}
                    </h3>
                    <div className="text-xs text-stone-500 dark:text-zinc-400">
                      {adjustLocationType === 'MAIN_STORE' ? t('inv_main_store_bulk', 'Main Store (Bulk)') : t('inv_kitchen_store_floor', 'Kitchen Store (Production floor)')}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setAdjustModalOpen(false)}
                  className="p-1.5 bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-xl text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCommitAdjust} className="space-y-4">
                <div className="p-3 bg-stone-50 dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-2xl flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-stone-900 dark:text-white">{adjustIngredient.name}</div>
                    <div className="text-[10px] text-stone-500 dark:text-zinc-400">
                      {t('inv_current_balance', 'Current Balance')}: <strong className="text-stone-800 dark:text-white">{currentQty.toLocaleString()} {unitSym}</strong>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${adjustMode === 'ADD' ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'}`}>
                      {adjustMode === 'ADD' ? 'ADD STOCK' : 'ADJUSTMENT'}
                    </span>
                  </div>
                </div>

                {adjustMode === 'ADJUST' && !isOwner && (
                  <div className="p-2.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl text-[11px] text-amber-900 dark:text-amber-300 font-medium leading-snug">
                    Only the <strong>Owner</strong> can reduce stock balances via adjustment. You can reconcile upward or log spoilage in Wastage.
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-zinc-400 uppercase tracking-wider mb-1">
                    {adjustMode === 'ADD'
                      ? `${t('inv_qty_to_add', 'Quantity to Add')} (${unitSym})`
                      : `${t('inv_new_counted_bal', 'New Counted Stock Balance')} (${unitSym})`}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={adjustMode === 'ADD' ? '0.0001' : '0'}
                    placeholder={adjustMode === 'ADD' ? 'e.g. 5000' : String(currentQty)}
                    value={adjustQuantity}
                    onChange={(e) => setAdjustQuantity(e.target.value)}
                    required
                    autoFocus
                    className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl px-4 py-2.5 text-xs font-bold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                  />
                  {hasValidNumber && (
                    <div className="mt-1.5 flex items-center justify-between text-[11px] px-1">
                      <span className="text-stone-500 dark:text-zinc-400">
                        {t('inv_new_balance', 'New Balance')}: <strong className="text-stone-900 dark:text-white">{projectedQty.toLocaleString()} {unitSym}</strong>
                      </span>
                      <span
                        className={`font-black ${
                          computedDelta > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : computedDelta < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-stone-400'
                        }`}
                      >
                        {t('inv_variance', 'Variance')}: {computedDelta > 0 ? `+${computedDelta.toLocaleString()}` : computedDelta.toLocaleString()} {unitSym}
                      </span>
                    </div>
                  )}
                </div>

                {blockedByRole && (
                  <div className="p-2.5 bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/30 rounded-xl flex items-center gap-2 text-rose-800 dark:text-rose-300 text-[11px] font-bold">
                    <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                    <span>
                      Reducing stock below {currentQty.toLocaleString()} {unitSym} requires Owner authorization.
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-zinc-400 uppercase tracking-wider mb-1">
                    Reason for Adjustment <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Physical inventory count reconciliation"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl px-4 py-2.5 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setAdjustModalOpen(false)}
                    className="px-4 py-2 text-xs font-bold text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={adjustSubmitting || blockedByRole || isNoChange || !adjustReason.trim()}
                    className={`px-5 py-2.5 font-black rounded-2xl text-xs transition shadow-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      adjustMode === 'ADD'
                        ? 'bg-gradient-to-r from-emerald-600 to-emerald-500 hover:brightness-110 text-white'
                        : 'bg-gradient-to-r from-amber-600 to-amber-500 hover:brightness-110 text-white'
                    }`}
                  >
                    <span>
                      {adjustSubmitting
                        ? 'Saving...'
                        : adjustMode === 'ADD'
                        ? 'Commit Addition'
                        : 'Save Stock Adjustment'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* DIRECT SEND TO KITCHEN MODAL (Single-Item mode from card button OR Global Batch mode) */}
      {sendDirectModalOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in">
          {sendDirectTargetItem ? (() => {
            const unitSymbol = sendDirectTargetItem.baseUnit?.symbol || 'units';
            const mainAvail = getLocationCurrentQty(sendDirectTargetItem, 'MAIN_STORE');
            const kitCurrent = getLocationCurrentQty(sendDirectTargetItem, 'KITCHEN_STORE');
            const parsedQty = parseFloat(singleSendQty);
            const hasQty = !isNaN(parsedQty) && parsedQty > 0;
            const isExceeded = hasQty && parsedQty > mainAvail;

            return (
              <div className="bg-white border border-stone-200 rounded-3xl p-6 w-full max-w-md shadow-2xl text-stone-900 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-stone-200">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2.5 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200">
                      <Send className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-stone-900 font-heading">{t('inv_send_kitchen_title', 'Send to Kitchen')}</h3>
                      <p className="text-xs text-stone-500 font-medium">{t('inv_send_single_sub', 'Dispatch single item from Main Store')}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSendDirectModalOpen(false);
                      setSendDirectTargetItem(null);
                    }}
                    className="p-1.5 bg-stone-100 hover:bg-stone-200 rounded-xl text-stone-500 hover:text-stone-900 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSendBatchToKitchen} className="space-y-4">
                  <div className="p-4 bg-stone-50 border border-stone-200 rounded-2xl space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm sm:text-base font-black text-stone-900 truncate">
                        {sendDirectTargetItem.name}
                      </div>
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                        {sendDirectTargetItem.category || 'General'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-white border border-stone-200 rounded-xl p-2.5">
                        <div className="text-stone-500 font-bold uppercase text-[10px]">{t('inv_main_avail', 'Main Store Available')}</div>
                        <div className="text-sm font-black text-stone-900 mt-0.5">
                          {mainAvail.toLocaleString()} {unitSymbol}
                        </div>
                      </div>
                      <div className="bg-white border border-stone-200 rounded-xl p-2.5">
                        <div className="text-stone-500 font-bold uppercase text-[10px]">{t('inv_kit_current', 'Kitchen Current')}</div>
                        <div className="text-sm font-black text-emerald-800 mt-0.5">
                          {kitCurrent.toLocaleString()} {unitSymbol}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1.5">
                      {t('inv_qty_to_send', 'Quantity to Send')} ({unitSymbol}) *
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="any"
                        min="0.0001"
                        max={mainAvail}
                        required
                        autoFocus
                        placeholder={`Enter quantity (${unitSymbol})`}
                        value={singleSendQty}
                        onChange={(e) => setSingleSendQty(e.target.value)}
                        className={`w-full bg-stone-50 border rounded-2xl pl-4 pr-14 py-2.5 text-sm font-bold text-stone-900 focus:outline-none transition ${
                          isExceeded
                            ? 'border-rose-500 text-rose-800 ring-1 ring-rose-500/30'
                            : 'border-stone-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600'
                        }`}
                      />
                      <span className="absolute right-4 text-xs font-bold text-stone-500 pointer-events-none select-none">
                        {unitSymbol}
                      </span>
                    </div>
                    {isExceeded && (
                      <p className="text-xs font-bold text-rose-600 mt-1.5">
                        Requested amount exceeds available Main Store balance ({mainAvail.toLocaleString()} {unitSymbol}).
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1.5">
                      {t('inv_deliv_notes_opt', 'Delivery Notes (Optional)')}
                    </label>
                    <input
                      type="text"
                      placeholder={`Notes for ${sendDirectTargetItem.name}...`}
                      value={sendNotes}
                      onChange={(e) => setSendNotes(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-300 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-medium text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                    <button
                      type="button"
                      onClick={() => {
                        setSendDirectModalOpen(false);
                        setSendDirectTargetItem(null);
                      }}
                      className="px-4 py-2 text-xs font-bold text-stone-600 hover:text-stone-900 cursor-pointer"
                    >
                      {t('common_cancel', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={sendSubmitting || !hasQty || isExceeded}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl text-xs sm:text-sm shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-4 h-4" />
                      <span>{sendSubmitting ? t('inv_sending', 'Sending...') : t('inv_send_to_kitchen', 'Send to Kitchen')}</span>
                    </button>
                  </div>
                </form>
              </div>
            );
          })() : (
          <div className="bg-white dark:bg-[#161311] border border-stone-200 dark:border-white/15 rounded-3xl p-6 w-full max-w-2xl shadow-2xl text-stone-900 dark:text-white space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-white/10 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Send className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">{t('inv_deliver_batch_title', 'Deliver Batch to Kitchen')}</h3>
                </div>
              </div>
              <button
                onClick={() => setSendDirectModalOpen(false)}
                className="p-1.5 bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-xl text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Search & Filter */}
            <div className="relative flex-shrink-0">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-400" />
              <input
                type="text"
                placeholder="Search main store stock (e.g. Flour, Milk, Beef, Sugar)..."
                value={sendSearch}
                onChange={(e) => setSendSearch(e.target.value)}
                className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl pl-10 pr-4 py-2 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            {/* Main Store Stock List with Live Quantity Inputs */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 no-scrollbar min-h-0">
              {mainStoreLoc?.balances
                ?.filter((b: any) =>
                  !sendSearch ||
                  b.ingredient.name.toLowerCase().includes(sendSearch.toLowerCase()) ||
                  b.ingredient.category.toLowerCase().includes(sendSearch.toLowerCase()),
                )
                .map((b: any) => {
                  const qtyVal = batchQuantities[b.ingredient.id] || '';
                  const hasQty = parseFloat(qtyVal) > 0;
                  const isExceeded = hasQty && parseFloat(qtyVal) > b.quantity;
                  const unitSymbol = b.ingredient.baseUnit?.symbol || 'units';

                  return (
                    <div
                      key={b.ingredient.id}
                      className={`p-3 rounded-2xl border transition-all ${
                        isExceeded
                          ? 'bg-rose-50/90 dark:bg-rose-950/20 border-rose-400 dark:border-rose-600/40 shadow-xs'
                          : hasQty
                          ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/40 shadow-xs'
                          : 'bg-stone-50 dark:bg-white/[0.03] border-stone-200 dark:border-white/10 hover:bg-stone-100/70 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-stone-900 dark:text-white truncate" title={b.ingredient.name}>
                              {b.ingredient.name}
                            </span>
                            <span className="text-[10px] bg-stone-200/80 dark:bg-white/10 text-stone-600 dark:text-zinc-400 px-2 py-0.5 rounded-md font-semibold whitespace-nowrap">
                              {b.ingredient.category}
                            </span>
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                            Available in Main:{' '}
                            <span className="font-bold text-stone-800 dark:text-zinc-200">
                              {b.quantity} {unitSymbol}
                            </span>
                          </div>
                          {isExceeded && (
                            <div className="text-[10px] font-black text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1">
                              <span>⚠️ Requested amount exceeds available store balance ({b.quantity} {unitSymbol})</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max={b.quantity}
                              placeholder="Qty to send"
                              value={qtyVal}
                              onChange={(e) =>
                                setBatchQuantities((prev) => ({
                                  ...prev,
                                  [b.ingredient.id]: e.target.value,
                                }))
                              }
                              className={`w-28 sm:w-32 bg-white dark:bg-black/30 border rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold text-right focus:outline-none transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                isExceeded
                                  ? 'border-rose-500 text-rose-800 dark:text-rose-300 ring-1 ring-rose-500/30'
                                  : hasQty
                                  ? 'border-emerald-500 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30'
                                  : 'border-stone-300 dark:border-white/10 text-stone-900 dark:text-white placeholder-stone-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600'
                              }`}
                            />
                            <span className="absolute right-2.5 text-[10px] font-semibold text-stone-400 dark:text-zinc-400 pointer-events-none select-none">
                              {unitSymbol}
                            </span>
                          </div>
                          {hasQty && (
                            <button
                              type="button"
                              onClick={() =>
                                setBatchQuantities((prev) => {
                                  const next = { ...prev };
                                  delete next[b.ingredient.id];
                                  return next;
                                })
                              }
                              className="w-7 h-7 flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-400 text-sm font-bold transition cursor-pointer shrink-0"
                              title="Clear quantity"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Bottom Form Actions */}
            <form onSubmit={handleSendBatchToKitchen} className="space-y-3 pt-3 border-t border-stone-200 dark:border-white/10 flex-shrink-0">
              <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                <div className="text-stone-600 flex items-center gap-1.5">
                  <span className="font-bold text-stone-900">
                    {
                      Object.entries(batchQuantities).filter(([_, q]) => parseFloat(q) > 0).length
                    }{' '}
                    items
                  </span>{' '}
                  queued for delivery
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const allFilled: Record<string, string> = {};
                      for (const b of mainStoreLoc?.balances || []) {
                        if (Number(b.quantity) > 0) {
                          allFilled[b.ingredient.id] = String(Number(b.quantity));
                        }
                      }
                      setBatchQuantities(allFilled);
                    }}
                    className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Fill All Available
                  </button>
                  {Object.entries(batchQuantities).filter(([_, q]) => parseFloat(q) > 0).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBatchQuantities({})}
                      className="text-xs text-rose-600 hover:underline cursor-pointer font-bold"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              </div>

              <input
                type="text"
                placeholder="Delivery Notes / Instructions (e.g. Morning kitchen prep batch)..."
                value={sendNotes}
                onChange={(e) => setSendNotes(e.target.value)}
                className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl px-4 py-2 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSendDirectModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                {(() => {
                  const hasAnyBatchExceeded = Object.entries(batchQuantities).some(([ingId, q]) => {
                    const num = parseFloat(q);
                    if (!num || num <= 0) return false;
                    const balance = mainStoreLoc?.balances?.find((bal: any) => bal.ingredient.id === ingId);
                    return balance ? num > balance.quantity : false;
                  });
                  const validCount = Object.entries(batchQuantities).filter(([_, q]) => parseFloat(q) > 0).length;

                  return (
                    <button
                      type="submit"
                      disabled={sendSubmitting || hasAnyBatchExceeded || validCount === 0}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3.5 h-3.5 stroke-[3]" />
                      <span>
                        {sendSubmitting
                          ? 'Dispatching Batch...'
                          : hasAnyBatchExceeded
                          ? 'Exceeds Stock Balance'
                          : `Deliver Batch to Kitchen (${validCount} items)`}
                      </span>
                    </button>
                  );
                })()}
              </div>
            </form>
          </div>
          )}
        </div>
      )}

      {/* THRESHOLD CUTOFF SETTINGS MODAL (Owner sets alert levels for Kitchen & Main Store) */}
      {thresholdModalOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-[#161311] border border-stone-200 dark:border-white/15 rounded-3xl p-6 w-full max-w-2xl shadow-2xl text-stone-900 dark:text-white space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-white/10 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 font-heading">{t('inv_cutoffs_title', 'Low-Stock Alert Cutoffs')}</h3>
                </div>
              </div>
              <button
                onClick={() => setThresholdModalOpen(false)}
                className="p-1.5 bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-xl text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative flex-shrink-0">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-zinc-400" />
              <input
                type="text"
                placeholder="Search ingredients to set alert cutoffs..."
                value={thresholdSearch}
                onChange={(e) => setThresholdSearch(e.target.value)}
                className="w-full bg-stone-50 dark:bg-white/[0.05] border border-stone-300 dark:border-white/10 rounded-2xl pl-10 pr-4 py-2 text-xs font-semibold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-zinc-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1 no-scrollbar min-h-0">
              {Array.from(
                new Map(
                  locations
                    .flatMap((l) => l.balances || [])
                    .map((b: any) => [b.ingredient.id, b.ingredient]),
                ).values(),
              )
                .filter(
                  (ing: any) =>
                    !thresholdSearch ||
                    ing.name.toLowerCase().includes(thresholdSearch.toLowerCase()) ||
                    ing.category.toLowerCase().includes(thresholdSearch.toLowerCase()),
                )
                .map((ing: any) => {
                  const state = editingThresholds[ing.id] || {
                    main: String(ing.reorderThresholdMain ?? 1000),
                    kitchen: String(ing.reorderThresholdKitchen ?? 200),
                  };
                  const unitSymbol = ing.baseUnit?.symbol || 'units';
                  const isSaving = savingThresholdId === ing.id;

                  return (
                    <div
                      key={ing.id}
                      className="p-3 bg-stone-50 dark:bg-white/[0.03] border border-stone-200 dark:border-white/10 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-stone-100 dark:hover:bg-white/[0.05] transition shadow-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-stone-900 dark:text-white">{ing.name}</div>
                        <div className="text-[10px] text-stone-500 dark:text-zinc-400">{ing.category} • Base Unit: {unitSymbol}</div>
                      </div>

                      <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                        <div className="flex flex-col">
                          <label className="text-[9px] text-stone-600 dark:text-zinc-400 uppercase font-bold">Kitchen Alert (&le;)</label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              value={state.kitchen}
                              onChange={(e) =>
                                setEditingThresholds((prev) => ({
                                  ...prev,
                                  [ing.id]: { ...state, kitchen: e.target.value },
                                }))
                              }
                              className="w-20 bg-white dark:bg-black/40 border border-stone-300 dark:border-white/10 rounded-xl px-2 py-1 text-xs font-bold text-amber-800 dark:text-amber-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                            />
                            <span className="text-[10px] text-stone-500 dark:text-zinc-500">{unitSymbol}</span>
                          </div>
                        </div>

                        <div className="flex flex-col">
                          <label className="text-[9px] text-stone-600 dark:text-zinc-400 uppercase font-bold">Main Alert (&le;)</label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              value={state.main}
                              onChange={(e) =>
                                setEditingThresholds((prev) => ({
                                  ...prev,
                                  [ing.id]: { ...state, main: e.target.value },
                                }))
                              }
                              className="w-20 bg-white dark:bg-black/40 border border-stone-300 dark:border-white/10 rounded-xl px-2 py-1 text-xs font-bold text-amber-800 dark:text-amber-400 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                            />
                            <span className="text-[10px] text-stone-500 dark:text-zinc-500">{unitSymbol}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveThreshold(ing.id)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition self-end sm:self-center cursor-pointer disabled:opacity-50"
                        >
                          {isSaving ? '...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-stone-200 dark:border-white/10 flex-shrink-0">
              <button
                type="button"
                onClick={() => setThresholdModalOpen(false)}
                className="px-5 py-2 bg-stone-100 hover:bg-stone-200 dark:bg-white/10 dark:hover:bg-white/15 text-stone-800 dark:text-white font-bold rounded-2xl text-xs transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <RecipeEditorModal
        isOpen={recipeModalOpen}
        onClose={() => setRecipeModalOpen(false)}
        menuItem={selectedRecipeItem}
        allMenuItems={menuItems}
        onRecipeSaved={loadData}
        onOpenCreateStockItem={handleOpenCreateStockItem}
      />

      {/* STOCK ITEM CREATE & EDIT MODAL */}
      <StockItemModal
        isOpen={stockItemModalOpen}
        onClose={() => setStockItemModalOpen(false)}
        item={editingStockItem}
        units={units}
        onSaved={loadData}
        canStartWithStock={isOwnerOrManager}
        onBought={setPurchaseStart}
      />
      {purchaseStart && (
        <PurchaseForm
          start={purchaseStart}
          onClose={() => setPurchaseStart(null)}
          onSaved={() => {
            showToast(t('sup_purchase_saved'), 'success');
            loadData();
          }}
        />
      )}

      {/* REJECT KITCHEN RECEIPT MODAL */}
      {rejectModal && (
        <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white border border-stone-200 rounded-3xl p-6 w-full max-w-sm shadow-2xl text-stone-900 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-base font-black text-stone-900">{t('inv_reject_delivery_title', 'Reject Delivery')}</h3>
              <p className="text-xs text-stone-500 mt-1">
                {t('inv_reject_reason_prompt', 'Enter the reason for rejecting this delivery (damaged, quantity mismatch):')}
              </p>
            </div>

            <input
              type="text"
              value={rejectModal.reason}
              onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
              className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3.5 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-emerald-600"
              placeholder="e.g. Quantity mismatch, damaged packages..."
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                disabled={rejecting}
                className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                {t('common_cancel', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={executeRejectKitchenReceipt}
                disabled={rejecting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <span>{rejecting ? t('inv_rejecting', 'Rejecting...') : t('inv_reject_confirm_btn', 'Confirm Rejection')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating In-App Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[120] flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold border transition-all animate-in slide-in-from-bottom duration-200 ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-900 border-rose-200'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* DELETE STOCK ITEM CONFIRMATION MODAL */}
      {deleteStockTarget && (
        <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white border border-stone-200 rounded-3xl p-6 w-full max-w-sm shadow-2xl text-stone-900 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-stone-900">{t('stock_delete_title', 'Delete Stock Item?')}</h3>
              <p className="text-xs font-bold text-stone-800 mt-1">{deleteStockTarget.name}</p>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                {t('stock_delete_desc', 'This will remove the item from your active stock catalog while keeping past ledger history.')}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
              <button
                type="button"
                disabled={deletingStock}
                onClick={() => setDeleteStockTarget(null)}
                className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-50"
              >
                {t('common_cancel', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={deletingStock}
                onClick={executeDeleteStockItem}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs shadow-xs transition cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {deletingStock && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deletingStock ? t('common_loading', 'Deleting...') : t('stock_delete_btn', 'Delete Stock')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {chefAddModalOpen && (
        <div className="fixed inset-0 bg-stone-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 flex-shrink-0">
              <div>
                <h3 className="text-base font-black text-stone-900">Chef Portion / Chicken Stock Request</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Classify chicken parts (wings, legs, breast) or kitchen portions to request Owner approval
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChefAddModalOpen(false)}
                className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative flex-shrink-0">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={chefAddSearch}
                onChange={(e) => setChefAddSearch(e.target.value)}
                placeholder="Search chicken, wings, legs, or stock items..."
                className="w-full bg-stone-50 border border-stone-300 rounded-xl pl-9 pr-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 no-scrollbar min-h-0">
              {rawIngredients
                .filter((ing) => {
                  if (!chefAddSearch.trim()) return true;
                  return ing.name.toLowerCase().includes(chefAddSearch.toLowerCase());
                })
                .sort((a, b) => {
                  const aChick = a.name.toLowerCase().includes('chicken') ? 0 : 1;
                  const bChick = b.name.toLowerCase().includes('chicken') ? 0 : 1;
                  return aChick - bChick || a.name.localeCompare(b.name);
                })
                .map((ing) => (
                  <div key={ing.id} className="p-2.5 bg-stone-50 border border-stone-200 rounded-xl flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-stone-900 truncate">{ing.name}</div>
                      <div className="text-[10px] text-stone-500">{ing.baseUnit?.symbol || 'unit'}</div>
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={chefAddQuantities[ing.id] || ''}
                      onChange={(e) => setChefAddQuantities((prev) => ({ ...prev, [ing.id]: e.target.value }))}
                      className="w-24 bg-white border border-stone-300 rounded-xl px-2.5 py-1.5 text-xs font-black text-right text-stone-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                ))}
            </div>

            <input
              type="text"
              value={chefAddNotes}
              onChange={(e) => setChefAddNotes(e.target.value)}
              placeholder="Notes (e.g. Classified from 10 whole chickens)..."
              className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600 flex-shrink-0"
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 flex-shrink-0">
              <button
                type="button"
                disabled={chefAddSubmitting}
                onClick={() => setChefAddModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  chefAddSubmitting ||
                  Object.values(chefAddQuantities).every((v) => !(parseFloat(v) > 0))
                }
                onClick={async () => {
                  const entries = Object.entries(chefAddQuantities)
                    .filter(([_, v]) => parseFloat(v) > 0)
                    .map(([ingredientId, v]) => ({ ingredientId, quantity: parseFloat(v) }));
                  if (entries.length === 0) return;
                  setChefAddSubmitting(true);
                  try {
                    await fetchApi('/inventory/stock-add-requests', {
                      method: 'POST',
                      body: JSON.stringify({
                        userId: currentUser?.id,
                        items: entries,
                        notes: chefAddNotes,
                      }),
                    });
                    showToast(`Sent stock-add request (${entries.length} item(s)) to Owner!`, 'success');
                    setChefAddModalOpen(false);
                    loadData();
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to send stock-add request', 'error');
                  } finally {
                    setChefAddSubmitting(false);
                  }
                }}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-40"
              >
                {chefAddSubmitting ? 'Sending...' : 'Send Request to Owner'}
              </button>
            </div>
          </div>
        </div>
      )}

      {giveKitchenTarget && (
        <div className="fixed inset-0 bg-stone-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-black text-stone-900">Give to Kitchen</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Log quantity &amp; date given for non-countable stock
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGiveKitchenTarget(null)}
                className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-stone-50 border border-stone-200 rounded-2xl">
              <div className="text-sm font-black text-stone-900">{giveKitchenTarget.name}</div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                Unit: {giveKitchenTarget.baseUnit?.name || giveKitchenTarget.baseUnit?.symbol || 'unit'}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Quantity Given ({giveKitchenTarget.baseUnit?.symbol || 'unit'}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={giveKitchenQty}
                  onChange={(e) => setGiveKitchenQty(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-sm font-bold text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={giveKitchenNotes}
                  onChange={(e) => setGiveKitchenNotes(e.target.value)}
                  placeholder="e.g. Fresh bag given to morning shift"
                  className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
              <button
                type="button"
                disabled={giveKitchenSubmitting}
                onClick={() => setGiveKitchenTarget(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={giveKitchenSubmitting || !(parseFloat(giveKitchenQty) > 0)}
                onClick={async () => {
                  setGiveKitchenSubmitting(true);
                  try {
                    await fetchApi(`/inventory/ingredients/${giveKitchenTarget.id}/give-kitchen`, {
                      method: 'POST',
                      body: JSON.stringify({
                        quantity: parseFloat(giveKitchenQty),
                        notes: giveKitchenNotes,
                        userId: currentUser?.id,
                      }),
                    });
                    showToast(`Recorded ${giveKitchenQty} ${giveKitchenTarget.baseUnit?.symbol || ''} given to Kitchen`, 'success');
                    setGiveKitchenTarget(null);
                    loadData();
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to log kitchen issue', 'error');
                  } finally {
                    setGiveKitchenSubmitting(false);
                  }
                }}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-40"
              >
                {giveKitchenSubmitting ? 'Saving...' : 'Save & Log Date'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
