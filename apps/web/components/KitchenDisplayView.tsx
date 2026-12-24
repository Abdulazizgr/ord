'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAppStore } from '@/lib/store';
import { fetchApi, getSocket } from '@/lib/api';
import { ChefHat, Flame, CheckCircle, Clock, Utensils, AlertTriangle, X, Volume2, Undo2, Check, Loader2, RefreshCw, Calendar, History, Search, Coffee, Play, ShoppingBag, Armchair } from 'lucide-react';
import { playKitchenChime, playReadyChime } from '@/lib/audio';
import { calculatePrepTime } from '@/lib/timer-utils';
import { Button, Badge, KdsBoardSkeleton, TopRefreshBar } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import { compareByOrderNumber } from '@/lib/utils';

// Clean helpers for formatting and high-contrast badges across themes
const formatOrderNumber = (num: any) => {
  const str = String(num || '').trim().replace(/^#+/, '');
  return `#${str}`;
};

const getPrepBadge = (prep: any) => {
  if (prep.delayStatus === 'DELAYED') {
    return {
      dot: 'bg-rose-500',
      badge: 'bg-rose-50 text-rose-800 border-rose-200 font-bold',
    };
  }
  if (prep.delayStatus === 'WARNING') {
    return {
      dot: 'bg-amber-400',
      badge: 'bg-amber-50 text-amber-800 border-amber-200 font-bold',
    };
  }
  return {
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-bold',
  };
};

const formatTableDisplay = (tableNum?: string | null) => {
  if (!tableNum) return '🍽️ Table Assigned';
  const cleaned = tableNum.trim().replace(/^(table\s*)+/gi, '').replace(/^#+/g, '').trim();
  return `🍽️ Table ${cleaned || tableNum.trim()}`;
};

const isKitchenItem = (item: any) => item?.status !== 'CANCELLED' && item?.menuItem?.prepSection !== 'BAR_COFFEE';

const getKitchenStage = (order: any): 'NEW' | 'PREPARING' | 'READY' => {
  const kitchenItems = (order?.items || []).filter(isKitchenItem);
  if (kitchenItems.length === 0) return 'READY';
  const allReadyOrServed = kitchenItems.every((i: any) => i.status === 'READY' || i.status === 'SERVED');
  if (allReadyOrServed) return 'READY';
  const anyPreparing = kitchenItems.some((i: any) => i.status === 'PREPARING' || i.status === 'READY');
  if (anyPreparing) return 'PREPARING';
  return 'NEW';
};

export function KitchenDisplayView() {
  const { currentUser } = useAppStore();
  const { t } = useTranslation();
  const [viewMode, setViewModeState] = useState<'LIVE' | 'HISTORY'>('LIVE');
  const setViewMode = (mode: 'LIVE' | 'HISTORY') => {
    setViewModeState(mode);
    if (typeof window !== 'undefined') {
      const h = mode === 'HISTORY' ? 'history' : 'live';
      if (window.location.hash !== `#${h}`) {
        window.location.hash = h;
      }
    }
  };
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncHash = () => {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      if (hash === 'history') setViewModeState('HISTORY');
      else if (hash === 'live') setViewModeState('LIVE');
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);
  const viewModeRef = React.useRef<'LIVE' | 'HISTORY'>('LIVE');
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  const [orders, setOrders] = useState<any[]>([]);
  const [historyOrders, setHistoryOrders] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDateFilter, setHistoryDateFilter] = useState<'today' | 'yesterday' | '3_days' | 'all' | 'specific' | 'range'>('today');
  const [historySpecificDate, setHistorySpecificDate] = useState('');
  const [historyStartDate, setHistoryStartDate] = useState('');
  const [historyEndDate, setHistoryEndDate] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DONE' | 'CANCELLED'>('ALL');
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 12;
  const [mobileTab, setMobileTab] = useState<'NEW' | 'PREPARING' | 'READY'>('NEW');
  const [toastError, setToastError] = useState<string | null>(null);
  const [toastSuccess, setToastSuccess] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<{ orderId: string; prevStatus: string; orderNumber: string } | null>(null);
  const [beuModalOpen, setBeuModalOpen] = useState(false);
  const [cookingWasteTarget, setCookingWasteTarget] = useState<{ order: any; items: any[] } | null>(null);
  const [dishWasteItemId, setDishWasteItemId] = useState('');
  const [dishWasteQty, setDishWasteQty] = useState('1');
  const [dishWasteReason, setDishWasteReason] = useState('Overcooked');
  const [dishWasteSubmitting, setDishWasteSubmitting] = useState(false);
  const [beuMenuItems, setBeuMenuItems] = useState<any[]>([]);
  const [beuMenuLoading, setBeuMenuLoading] = useState(false);
  const [beuCart, setBeuCart] = useState<Record<string, number>>({});
  const [beuCustomer, setBeuCustomer] = useState('');
  const [beuRef, setBeuRef] = useState('');
  const [beuNotes, setBeuNotes] = useState('');
  const [beuSearch, setBeuSearch] = useState('');
  const [beuSubmitting, setBeuSubmitting] = useState(false);

  const openBeuModal = async () => {
    setBeuCart({});
    setBeuCustomer('');
    setBeuRef('');
    setBeuNotes('');
    setBeuSearch('');
    setBeuModalOpen(true);
    if (beuMenuItems.length === 0) {
      setBeuMenuLoading(true);
      fetchApi('/menu/items')
        .then((items) => setBeuMenuItems(Array.isArray(items) ? items : []))
        .catch(() => {})
        .finally(() => setBeuMenuLoading(false));
    }
  };
  const [completedItemIds, setCompletedItemIds] = useState<Record<string, boolean>>({});
  const [loadingOrderIds, setLoadingOrderIds] = useState<Record<string, boolean>>({});
  const [audioPrompt, setAudioPrompt] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [, setTick] = useState(0);

  const toggleItemCompleted = (itemId: string) => {
    setCompletedItemIds((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const enableAudio = () => {
    try {
      playKitchenChime();
      setAudioPrompt(false);
    } catch (e) {
      // ignore
    }
  };

  const loadActiveOrders = (silent = false) => {
    if (!silent) setIsRefreshing(true);
    return fetchApi('/orders?statuses=CONFIRMED,IN_PREPARATION,READY', { cache: 'no-store' })
      .then((data) => {
        if (Array.isArray(data)) {
          const kitchenOnly = data.filter((o: any) => (o.items || []).some((i: any) => isKitchenItem(i) && i.status !== 'SERVED'));
          const unique = Array.from(new Map(kitchenOnly.map((o: any) => [o.id, o])).values());
          setOrders(unique);
        }
        setLastRefreshed(new Date());
      })
      .catch((err) => console.error('Failed to load kitchen orders', err))
      .finally(() => {
        setIsRefreshing(false);
        setInitialLoading(false);
      });
  };

  const loadHistoryOrders = (silent = false) => {
    if (!silent && historyOrders.length === 0) setHistoryLoading(true);
    return fetchApi('/orders?statuses=CONFIRMED,IN_PREPARATION,READY,SERVED,COMPLETED,CANCELLED&limit=250', { cache: 'no-store' })
      .then((data) => {
        if (Array.isArray(data)) {
          const unique = Array.from(new Map(data.map((o: any) => [o.id, o])).values());
          setHistoryOrders(unique);
        }
      })
      .catch((err) => console.error('Failed to load kitchen history orders', err))
      .finally(() => setHistoryLoading(false));
  };

  useEffect(() => {
    loadActiveOrders();

    // Live timer tick every 1 second
    const timerInterval = setInterval(() => {
      setTick((t) => t + 1);
    }, 1000);

    // 20-second automatic refresh to support continuous kitchen operations
    const autoRefreshInterval = setInterval(() => {
      if (viewModeRef.current === 'HISTORY') {
        loadHistoryOrders(true);
      } else {
        loadActiveOrders(true);
      }
    }, 20 * 1000);

    const socket = getSocket();

    const handleOrderConfirmed = (newOrder: any) => {
      if (!(newOrder?.items || []).some(isKitchenItem)) return;
      playKitchenChime();
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
    };

    const handleKitchenStatus = (updatedOrder: any) => {
      setOrders((prev) => {
        if (['SERVED', 'COMPLETED', 'CANCELLED'].includes(updatedOrder.status) || !(updatedOrder?.items || []).some(isKitchenItem)) {
          return prev.filter((o) => o.id !== updatedOrder.id);
        }
        const exists = prev.some((o) => o.id === updatedOrder.id);
        return exists ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)) : [updatedOrder, ...prev];
      });
    };

    const handleKitchenReady = (readyOrder: any) => {
      if (!(readyOrder?.items || []).some(isKitchenItem)) return;
      playReadyChime();
      setOrders((prev) =>
        prev.map((o) => (o.id === readyOrder.id ? readyOrder : o))
      );
    };

    socket.on('order:confirmed', handleOrderConfirmed);
    socket.on('kitchen:order_status', handleKitchenStatus);
    socket.on('kitchen:order_ready', handleKitchenReady);
    socket.on('order.confirmed', handleOrderConfirmed);
    socket.on('order.updated', handleKitchenStatus);
    socket.on('order.status_changed', handleKitchenStatus);

    return () => {
      clearInterval(timerInterval);
      clearInterval(autoRefreshInterval);
      socket.off('order:confirmed', handleOrderConfirmed);
      socket.off('kitchen:order_status', handleKitchenStatus);
      socket.off('kitchen:order_ready', handleKitchenReady);
      socket.off('order.confirmed', handleOrderConfirmed);
      socket.off('order.updated', handleKitchenStatus);
      socket.off('order.status_changed', handleKitchenStatus);
    };
  }, []);

  useEffect(() => {
    if (viewMode === 'HISTORY' && historyOrders.length === 0) {
      loadHistoryOrders();
    }
  }, [viewMode]);

  const updateStatus = async (orderId: string, status: string) => {
    if (loadingOrderIds[orderId]) return;
    setLoadingOrderIds((prev) => ({ ...prev, [orderId]: true }));

    try {
      const current = orders.find((o) => o.id === orderId);
      const stationItemStatus =
        status === 'IN_PREPARATION' ? 'PREPARING' : status === 'READY' ? 'READY' : status === 'SERVED' ? 'SERVED' : null;

      const updated =
        stationItemStatus && status !== 'SERVED'
          ? await fetchApi(`/orders/${orderId}/station-status`, {
              method: 'PATCH',
              body: JSON.stringify({
                station: 'KITCHEN',
                status: stationItemStatus,
                actorUserId: currentUser?.id,
              }),
            })
          : await fetchApi(`/orders/${orderId}/status`, {
              method: 'PATCH',
              body: JSON.stringify({
                status,
                actorUserId: currentUser?.id,
              }),
            });

      if (current && ['READY', 'SERVED'].includes(status)) {
        setUndoToast({
          orderId,
          prevStatus: current.status,
          orderNumber: formatOrderNumber(current.orderNumber),
        });
        setTimeout(() => setUndoToast(null), 6000);
      }

      setOrders((prev) => {
        if (['SERVED', 'COMPLETED', 'CANCELLED'].includes(status)) {
          return prev.filter((o) => o.id !== orderId);
        }
        return prev.map((o) => (o.id === orderId ? updated : o));
      });
      setToastError(null);
    } catch (err: any) {
      setToastError(err.message || 'Error updating order status');
      setTimeout(() => setToastError(null), 5000);
    } finally {
      setLoadingOrderIds((prev) => ({ ...prev, [orderId]: false }));
    }
  };

  const handleUndo = async () => {
    if (!undoToast) return;
    try {
      await fetchApi(`/orders/${undoToast.orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: undoToast.prevStatus,
          actorUserId: currentUser?.id,
        }),
      });
      setUndoToast(null);
      loadActiveOrders(true);
    } catch (err: any) {
      setToastError('Failed to undo order status');
    }
  };

  const newOrders = orders.filter((o) => getKitchenStage(o) === 'NEW').sort(compareByOrderNumber);
  const preparingOrders = orders.filter((o) => getKitchenStage(o) === 'PREPARING').sort(compareByOrderNumber);
  const readyOrders = orders.filter((o) => getKitchenStage(o) === 'READY').sort(compareByOrderNumber);

  const dateAndSearchMatchedHistory = useMemo(() => {
    const toYMD = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const todayStr = toYMD(now);
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const yesterdayStr = toYMD(yest);
    const threeDaysAgo = new Date(now);
    threeDaysAgo.setDate(now.getDate() - 2);
    const threeDaysStr = toYMD(threeDaysAgo);

    return historyOrders.filter((o) => {
      const orderYmd = toYMD(new Date(o.createdAt));
      if (historyDateFilter === 'today' && orderYmd !== todayStr) return false;
      if (historyDateFilter === 'yesterday' && orderYmd !== yesterdayStr) return false;
      if (historyDateFilter === '3_days' && orderYmd < threeDaysStr) return false;
      if (historyDateFilter === 'specific' && historySpecificDate && orderYmd !== historySpecificDate) return false;
      if (historyDateFilter === 'range') {
        if (historyStartDate && orderYmd < historyStartDate) return false;
        if (historyEndDate && orderYmd > historyEndDate) return false;
      }

      if (historySearch.trim()) {
        const q = historySearch.toLowerCase();
        const num = String(o.orderNumber || '').toLowerCase();
        const tbl = String(o.table?.tableNumber || '').toLowerCase();
        const hasItem = (o.items || []).some((i: any) => String(i.menuItem?.name || '').toLowerCase().includes(q));
        if (!num.includes(q) && !tbl.includes(q) && !hasItem) return false;
      }
      return true;
    });
  }, [historyOrders, historyDateFilter, historySpecificDate, historyStartDate, historyEndDate, historySearch]);

  const historyCounts = useMemo(() => {
    let active = 0;
    let done = 0;
    let cancelled = 0;
    for (const o of dateAndSearchMatchedHistory) {
      if (['CONFIRMED', 'IN_PREPARATION', 'READY'].includes(o.status)) active += 1;
      else if (['SERVED', 'COMPLETED'].includes(o.status)) done += 1;
      else if (o.status === 'CANCELLED') cancelled += 1;
    }
    return {
      ALL: dateAndSearchMatchedHistory.length,
      ACTIVE: active,
      DONE: done,
      CANCELLED: cancelled,
    };
  }, [dateAndSearchMatchedHistory]);

  const filteredHistoryOrders = useMemo(() => {
    return dateAndSearchMatchedHistory.filter((o) => {
      if (historyStatusFilter === 'ACTIVE' && !['CONFIRMED', 'IN_PREPARATION', 'READY'].includes(o.status)) return false;
      if (historyStatusFilter === 'DONE' && !['SERVED', 'COMPLETED'].includes(o.status)) return false;
      if (historyStatusFilter === 'CANCELLED' && o.status !== 'CANCELLED') return false;
      return true;
    });
  }, [dateAndSearchMatchedHistory, historyStatusFilter]);

  useEffect(() => {
    setHistoryPage(1);
  }, [historyDateFilter, historySpecificDate, historyStartDate, historyEndDate, historySearch, historyStatusFilter]);

  // Set initial mobile tab once on load - NEVER interrupt cooks while viewing tickets (BUG-029)
  const initialTabSetRef = useRef(false);
  useEffect(() => {
    if (!initialTabSetRef.current && orders.length > 0) {
      if (newOrders.length > 0) setMobileTab('NEW');
      else if (preparingOrders.length > 0) setMobileTab('PREPARING');
      else if (readyOrders.length > 0) setMobileTab('READY');
      initialTabSetRef.current = true;
    }
  }, [orders.length, newOrders.length, preparingOrders.length, readyOrders.length]);

  const renderKitchenOrderCard = (order: any, stage: 'NEW' | 'PREPARING' | 'READY') => {
    const prep = calculatePrepTime(order.firedAt || order.createdAt);
    const isTakeaway = order.orderType === 'TAKEAWAY' || !order.table?.tableNumber;
    const cleanedTable = order.table?.tableNumber
      ? String(order.table.tableNumber).trim().replace(/^(table\s*)+/gi, '').replace(/^#+/g, '').trim()
      : 'T/A';
    const kitchenItems = (order.items || []).filter(isKitchenItem);
    const baristaCount = (order.items || []).filter(
      (i: any) => i?.status !== 'CANCELLED' && i?.menuItem?.prepSection === 'BAR_COFFEE',
    ).length;
    const isBusy = !!loadingOrderIds[order.id];

    const borderClass =
      stage === 'NEW'
        ? 'border-amber-300 bg-white'
        : stage === 'PREPARING'
          ? 'border-orange-300 bg-white'
          : 'border-emerald-300 bg-emerald-50/40';

    const timerBadgeClass =
      prep.delayStatus === 'DELAYED'
        ? 'bg-rose-100 text-rose-800 border-rose-300'
        : prep.delayStatus === 'WARNING'
          ? 'bg-amber-100 text-amber-800 border-amber-300'
          : 'bg-emerald-100 text-emerald-800 border-emerald-300';

    return (
      <div
        key={order.id}
        className={`rounded-3xl border-2 p-3.5 sm:p-4 shadow-sm flex flex-col gap-3 transition ${borderClass}`}
      >
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`h-12 min-w-[3.25rem] px-3 rounded-2xl flex items-center justify-center gap-1.5 font-black text-xl shadow-xs flex-shrink-0 ${
                isTakeaway ? 'bg-purple-600 text-white' : 'bg-stone-900 text-white'
              }`}
            >
              {isTakeaway ? <ShoppingBag className="w-5 h-5" /> : <Armchair className="w-5 h-5" />}
              <span>{isTakeaway ? 'T/A' : cleanedTable}</span>
            </div>

            <div className="min-w-0">
              <div className="text-base sm:text-lg font-black text-stone-900 tracking-tight truncate">
                {formatOrderNumber(order.orderNumber)}
              </div>
              {baristaCount > 0 && (
                <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                  <Coffee className="w-3 h-3" />
                  <span>+{baristaCount}</span>
                </div>
              )}
            </div>
          </div>

          <div className={`px-3 py-1.5 rounded-2xl border text-xs font-black flex items-center gap-1.5 flex-shrink-0 ${timerBadgeClass}`}>
            <Clock className="w-4 h-4" />
            <span>{prep.minutes}m</span>
          </div>
        </div>

        {order.notes && (
          <div className="px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-bold flex items-start gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <span className="break-words">{order.notes}</span>
          </div>
        )}

        <div className="space-y-2.5">
          {kitchenItems.map((itm: any) => {
            const done = !!completedItemIds[itm.id];
            const imgUrl = itm.menuItem?.imageUrl;

            return (
              <button
                key={itm.id}
                type="button"
                onClick={() => toggleItemCompleted(itm.id)}
                className={`w-full text-left rounded-2xl border-2 p-2.5 flex items-center gap-3 transition cursor-pointer active:scale-[0.99] ${
                  done
                    ? 'bg-emerald-50 border-emerald-400 opacity-70'
                    : 'bg-stone-50 border-stone-200 hover:border-emerald-400'
                }`}
              >
                <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-white border border-stone-200 flex-shrink-0 flex items-center justify-center">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={itm.menuItem?.name || itm.name || 'Dish'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Utensils className="w-10 h-10 text-emerald-700" />
                  )}
                  {done && (
                    <div className="absolute inset-0 bg-emerald-600/80 flex items-center justify-center text-white">
                      <Check className="w-10 h-10 stroke-[3]" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-extrabold text-stone-900 line-clamp-2">
                      {itm.menuItem?.name || itm.name || 'Dish'}
                    </div>
                    {itm.specialInstructions && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="truncate">{itm.specialInstructions}</span>
                      </div>
                    )}
                  </div>

                  <div className="h-14 min-w-[3.5rem] px-3 rounded-2xl bg-emerald-600 text-white font-black text-2xl sm:text-3xl flex items-center justify-center shadow-xs flex-shrink-0">
                    ×{itm.quantity}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {stage === 'NEW' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => updateStatus(order.id, 'IN_PREPARATION')}
            className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            {isBusy ? <Loader2 className="w-6 h-6 animate-spin" /> : <Play className="w-6 h-6 fill-current" />}
            <span>{t('kds_start_cooking', 'Start')}</span>
          </button>
        )}

        {stage === 'PREPARING' && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => updateStatus(order.id, 'READY')}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {isBusy ? <Loader2 className="w-6 h-6 animate-spin" /> : <CheckCircle className="w-6 h-6 stroke-[2.5]" />}
              <span>{t('kds_mark_ready', 'Ready')}</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setCookingWasteTarget({ order, items: kitchenItems });
                setDishWasteItemId(kitchenItems[0]?.id || '');
                setDishWasteQty('1');
                setDishWasteReason('Overcooked');
              }}
              className="w-full py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t('kds_overcooked_remove', 'Overcooked / Remove')}</span>
            </button>
          </div>
        )}

        {stage === 'READY' && (() => {
          const allStationsReady = (order.items || [])
            .filter((i: any) => i.status !== 'CANCELLED')
            .every((i: any) => i.status === 'READY' || i.status === 'SERVED');

          if (!allStationsReady) {
            return (
              <div className="w-full py-3 rounded-2xl bg-amber-50 text-amber-800 border border-amber-200 font-black text-xs flex items-center justify-center gap-2">
                <Clock className="w-4 h-4" />
                <span>{t('kds_waiting_barista', 'Kitchen Done • Waiting for Barista...')}</span>
              </div>
            );
          }

          return (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => updateStatus(order.id, 'SERVED')}
              className="w-full py-3.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              {isBusy ? <Loader2 className="w-6 h-6 animate-spin" /> : <Utensils className="w-5 h-5" />}
              <span>{t('kds_bump', 'Delivered & Served')}</span>
            </button>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#F8F9FA] text-stone-900 font-sans relative transition-colors">
      {/* Clean Top KDS Bar - Matching Waiter and POS Style */}
      <div className="bg-white border-b border-stone-200/90 px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2 flex-shrink-0 z-10 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/90 flex items-center justify-center flex-shrink-0 shadow-2xs">
            <ChefHat className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-700" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-black tracking-tight text-stone-900 flex items-center gap-2 truncate">
              <span className="hidden sm:inline truncate">{t('kds_title', 'Kitchen Display (KDS)')}</span>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full font-bold flex-shrink-0">
                LIVE
              </span>
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
          {/* Live vs Today & History Switcher */}
          <div className="flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200">
            <button
              type="button"
              onClick={() => setViewMode('LIVE')}
              className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'LIVE' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <ChefHat className="w-3.5 h-3.5 text-emerald-700" />
              <span>{t('kds_live_tab', 'Live')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('HISTORY')}
              className={`px-2 sm:px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                viewMode === 'HISTORY' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <History className="w-3.5 h-3.5 text-emerald-700" />
              <span className="sm:hidden">History</span>
              <span className="hidden sm:inline">{t('kds_history_tab', 'Today & History')}</span>
            </button>
          </div>

          {/* Live Counters (Desktop 3-column view; mobile & tablet use interactive stage bar below) */}
          {viewMode === 'LIVE' && (
          <div className="hidden lg:flex items-center gap-2 lg:gap-3 text-xs font-bold flex-shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/90 shadow-2xs whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              <span>{newOrders.length} {t('kds_new_short', 'New')}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-50 text-orange-800 border border-orange-200/90 shadow-2xs whitespace-nowrap">
              <Flame className="w-3.5 h-3.5 text-orange-600" />
              <span>{preparingOrders.length} {t('kds_cooking_short', 'Cooking')}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/90 shadow-2xs whitespace-nowrap">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>{readyOrders.length} {t('kds_ready_short', 'Ready')}</span>
            </div>
          </div>
          )}

          {/* beU Delivery Direct Order (Skips Cashier -> Straight to Kitchen & Owner) */}
          <button
            type="button"
            onClick={openBeuModal}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition shadow-xs cursor-pointer active:scale-95 whitespace-nowrap"
            title="Record beU Delivery order directly to Kitchen (skips Cashier)"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>+ beU</span>
          </button>

          {/* Manual Refresh + Auto 20s Indicator */}
          <button
            type="button"
            onClick={() => (viewMode === 'HISTORY' ? loadHistoryOrders() : loadActiveOrders())}
            disabled={isRefreshing || historyLoading}
            title={
              lastRefreshed
                ? `${t('kds_refresh', 'Refresh Orders')} • ${t('kds_auto_20s', 'Auto-refresh every 20s')} (${lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })})`
                : `${t('kds_refresh', 'Refresh Orders')} (${t('kds_auto_20s', 'Auto-refresh 20s')})`
            }
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 text-stone-700 hover:text-stone-950 text-xs font-bold transition shadow-2xs cursor-pointer disabled:opacity-60 active:scale-95 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${(isRefreshing || historyLoading) ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('kds_refresh', 'Refresh')}</span>
            <span className="text-[10px] font-semibold text-stone-500 hidden md:inline">• 20s</span>
          </button>
        </div>
      </div>

      <TopRefreshBar active={isRefreshing && !initialLoading} />

      {/* Floating In-App Toast Notification */}
      {toastError && (
        <div className="mx-3 mt-2 p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-800 shadow-md relative z-20 animate-in slide-in-from-top-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span className="font-semibold">{toastError}</span>
          </div>
          <button
            onClick={() => setToastError(null)}
            className="p-1 hover:bg-rose-100 rounded-lg text-rose-600 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {viewMode === 'HISTORY' ? (
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4">
          {/* Date & Search Assessment Controls (Moved from Cashier) */}
          <div className="bg-white border border-stone-200 rounded-3xl p-3.5 sm:p-4 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {([
                  { id: 'today', label: t('pos_today', 'Today') },
                  { id: 'yesterday', label: t('pos_yesterday', 'Yesterday') },
                  { id: '3_days', label: t('pos_past_3_days', 'Past 3 Days') },
                  { id: 'all', label: t('pos_all_days', 'All Days') },
                  { id: 'specific', label: t('pos_specific_date', 'Specific Date') },
                  { id: 'range', label: t('pos_date_range', 'Date Range') },
                ] as const).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setHistoryDateFilter(preset.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                      historyDateFilter === preset.id
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={t('kds_search_orders', 'Search order #, table, item...')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {historyDateFilter === 'specific' && (
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-600" />
                <input
                  type="date"
                  value={historySpecificDate}
                  onChange={(e) => setHistorySpecificDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold bg-stone-50"
                />
              </div>
            )}

            {historyDateFilter === 'range' && (
              <div className="flex items-center gap-2 flex-wrap">
                <Calendar className="w-4 h-4 text-emerald-600" />
                <input
                  type="date"
                  value={historyStartDate}
                  onChange={(e) => setHistoryStartDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold bg-stone-50"
                />
                <span className="text-xs text-stone-400">→</span>
                <input
                  type="date"
                  value={historyEndDate}
                  onChange={(e) => setHistoryEndDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold bg-stone-50"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-stone-100">
              <div className="flex items-center gap-1.5 flex-wrap">
                {([
                  { id: 'ALL', label: `${t('common_all', 'All')} (${historyCounts.ALL})` },
                  { id: 'ACTIVE', label: `${t('kds_status_active', 'In Kitchen')} (${historyCounts.ACTIVE})` },
                  { id: 'DONE', label: `${t('kds_status_done', 'Served / Completed')} (${historyCounts.DONE})` },
                  { id: 'CANCELLED', label: `${t('kds_status_cancelled', 'Cancelled')} (${historyCounts.CANCELLED})` },
                ] as const).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setHistoryStatusFilter(st.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      historyStatusFilter === st.id
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <div className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl tabular-nums">
                Total Orders: {filteredHistoryOrders.length}
              </div>
            </div>
          </div>

          {historyLoading && historyOrders.length === 0 ? (
            <KdsBoardSkeleton />
          ) : filteredHistoryOrders.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-3xl p-12 text-center text-xs text-stone-500">
              {t('kds_no_history_orders', 'No orders found for the selected period.')}
            </div>
          ) : (() => {
            const totalHistoryPages = Math.max(1, Math.ceil(filteredHistoryOrders.length / HISTORY_PAGE_SIZE));
            const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
            const pagedHistoryOrders = filteredHistoryOrders.slice(
              (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
              safeHistoryPage * HISTORY_PAGE_SIZE,
            );
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                  {pagedHistoryOrders.map((order) => (
                <div key={order.id} className="bg-white border border-stone-200 rounded-2xl p-4 shadow-2xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-black text-stone-900">{formatOrderNumber(order.orderNumber)}</span>
                      <span className="text-xs font-bold text-stone-600 truncate">
                        {order.orderType === 'TAKEAWAY' ? t('pos_takeaway', 'Takeaway') : formatTableDisplay(order.table?.tableNumber)}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                        order.status === 'COMPLETED' || order.status === 'SERVED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : order.status === 'CANCELLED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-500 flex items-center justify-between">
                    <span>{new Date(order.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    {order.waiter?.name && <span>{order.waiter.name}</span>}
                  </div>
                  <div className="border-t border-stone-100 pt-2 space-y-1">
                    {(order.items || []).map((itm: any) => (
                      <div key={itm.id} className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-stone-800 truncate">
                          <span className="font-black text-stone-900 mr-1">{itm.quantity}×</span>
                          {itm.menuItem?.name || 'Item'}
                        </span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${itm.menuItem?.prepSection === 'BAR_COFFEE' ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>
                          {itm.menuItem?.prepSection === 'BAR_COFFEE' ? '☕' : '🍳'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                  ))}
                </div>

                {totalHistoryPages > 1 && (
                  <div className="flex items-center justify-between bg-white border border-stone-200 rounded-2xl px-4 py-3 text-xs">
                    <span className="text-stone-500 font-semibold">
                      Showing {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(safeHistoryPage * HISTORY_PAGE_SIZE, filteredHistoryOrders.length)} of {filteredHistoryOrders.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeHistoryPage <= 1}
                        onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <span className="font-black text-stone-900 tabular-nums">
                        {safeHistoryPage} / {totalHistoryPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeHistoryPage >= totalHistoryPages}
                        onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                        className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : initialLoading && orders.length === 0 ? (
        <KdsBoardSkeleton />
      ) : (
        <>
          {/* Mobile & Tablet Visual Stage Switcher (Matching Barista UI) */}
          <div className="lg:hidden grid grid-cols-3 gap-2 p-2.5 bg-white border-b border-stone-200 flex-shrink-0">
            <button
              type="button"
              onClick={() => setMobileTab('NEW')}
              className={`py-2.5 rounded-2xl flex items-center justify-center gap-2 font-black text-base transition cursor-pointer ${
                mobileTab === 'NEW'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              <Play className="w-5 h-5 fill-current" />
              <span>{newOrders.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('PREPARING')}
              className={`py-2.5 rounded-2xl flex items-center justify-center gap-2 font-black text-base transition cursor-pointer ${
                mobileTab === 'PREPARING'
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'bg-orange-50 text-orange-900 border border-orange-200'
              }`}
            >
              <Flame className="w-5 h-5" />
              <span>{preparingOrders.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('READY')}
              className={`py-2.5 rounded-2xl flex items-center justify-center gap-2 font-black text-base transition cursor-pointer ${
                mobileTab === 'READY'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
              }`}
            >
              <CheckCircle className="w-5 h-5" />
              <span>{readyOrders.length}</span>
            </button>
          </div>

          {/* 3-Column Visual Kitchen Board (Matching Barista UI) */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-5">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
              {/* Column 1: NEW */}
              <div className={`${mobileTab === 'NEW' ? 'block' : 'hidden'} lg:block space-y-3`}>
                <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-2xl bg-amber-100/80 border border-amber-200">
                  <div className="flex items-center gap-2 font-black text-amber-900 text-sm">
                    <Play className="w-4 h-4 fill-current" />
                    <span>{t('kds_new_short', 'New')}</span>
                  </div>
                  <span className="text-base font-black text-amber-900">{newOrders.length}</span>
                </div>
                {newOrders.length === 0 ? (
                  <div className="py-16 rounded-3xl border-2 border-dashed border-stone-200 bg-white flex flex-col items-center justify-center text-stone-300">
                    <ChefHat className="w-12 h-12" />
                  </div>
                ) : (
                  newOrders.map((o) => renderKitchenOrderCard(o, 'NEW'))
                )}
              </div>

              {/* Column 2: PREPARING */}
              <div className={`${mobileTab === 'PREPARING' ? 'block' : 'hidden'} lg:block space-y-3`}>
                <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-2xl bg-orange-100/80 border border-orange-200">
                  <div className="flex items-center gap-2 font-black text-orange-900 text-sm">
                    <Flame className="w-4 h-4" />
                    <span>{t('kds_cooking_short', 'Cooking')}</span>
                  </div>
                  <span className="text-base font-black text-orange-900">{preparingOrders.length}</span>
                </div>
                {preparingOrders.length === 0 ? (
                  <div className="py-16 rounded-3xl border-2 border-dashed border-stone-200 bg-white flex flex-col items-center justify-center text-stone-300">
                    <Flame className="w-12 h-12" />
                  </div>
                ) : (
                  preparingOrders.map((o) => renderKitchenOrderCard(o, 'PREPARING'))
                )}
              </div>

              {/* Column 3: READY */}
              <div className={`${mobileTab === 'READY' ? 'block' : 'hidden'} lg:block space-y-3`}>
                <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-2xl bg-emerald-100/80 border border-emerald-200">
                  <div className="flex items-center gap-2 font-black text-emerald-900 text-sm">
                    <CheckCircle className="w-4 h-4" />
                    <span>{t('kds_ready_short', 'Ready')}</span>
                  </div>
                  <span className="text-base font-black text-emerald-900">{readyOrders.length}</span>
                </div>
                {readyOrders.length === 0 ? (
                  <div className="py-16 rounded-3xl border-2 border-dashed border-stone-200 bg-white flex flex-col items-center justify-center text-stone-300">
                    <CheckCircle className="w-12 h-12" />
                  </div>
                ) : (
                  readyOrders.map((o) => renderKitchenOrderCard(o, 'READY'))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Quick 6-Second Undo Toast */}
      {undoToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-stone-900 text-white border border-stone-700/80 px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span className="text-xs font-bold">
            Order <strong className="text-amber-400">{undoToast.orderNumber}</strong> status updated.
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleUndo}
            className="h-7 px-2.5 text-xs font-black bg-amber-500 text-stone-950 hover:bg-amber-400 border-none flex items-center gap-1 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Undo</span>
          </Button>
        </div>
      )}
      {toastSuccess && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white px-4 py-2.5 rounded-2xl shadow-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{toastSuccess}</span>
        </div>
      )}

      {cookingWasteTarget && (
        <div className="fixed inset-0 bg-stone-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 flex-shrink-0">
              <div>
                <h3 className="text-base font-black text-stone-900">
                  Overcooked / Remove (#{cookingWasteTarget.order.orderNumber})
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Removes item from Cooking &amp; reduces countable ingredients from Kitchen Stock
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCookingWasteTarget(null)}
                className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 overflow-y-auto max-h-48 no-scrollbar">
              {cookingWasteTarget.items.map((itm: any) => {
                const selected = dishWasteItemId === itm.id;
                return (
                  <button
                    key={itm.id}
                    type="button"
                    onClick={() => {
                      setDishWasteItemId(itm.id);
                      setDishWasteQty('1');
                    }}
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                      selected
                        ? 'bg-rose-50 border-rose-400 text-rose-900 font-bold'
                        : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                    }`}
                  >
                    <span className="truncate">{itm.menuItem?.name || itm.name || 'Dish'}</span>
                    <span className="text-[11px] font-black text-stone-600 shrink-0">×{itm.quantity}</span>
                  </button>
                );
              })}
            </div>

            {(() => {
              const selectedItm = cookingWasteTarget.items.find((i: any) => i.id === dishWasteItemId);
              const maxQty = Math.max(1, Number(selectedItm?.quantity || 1));
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-shrink-0">
                  <div>
                    <label className="block text-[10px] font-bold text-stone-500 uppercase mb-1">
                      Qty (max {maxQty})
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={maxQty}
                      step="1"
                      value={dishWasteQty}
                      onChange={(e) => {
                        const v = Math.min(maxQty, Math.max(1, parseInt(e.target.value || '1', 10) || 1));
                        setDishWasteQty(String(v));
                      }}
                      className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-stone-500 uppercase mb-1">Reason</label>
                    <input
                      type="text"
                      value={dishWasteReason}
                      onChange={(e) => setDishWasteReason(e.target.value)}
                      placeholder="Overcooked, Removed, Spoiled..."
                      className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center gap-1.5 flex-wrap flex-shrink-0">
              {['Overcooked', 'Removed', 'Dropped / Spilled', 'Spoiled'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDishWasteReason(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    dishWasteReason === preset
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 flex-shrink-0">
              <button
                type="button"
                disabled={dishWasteSubmitting}
                onClick={() => setCookingWasteTarget(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={dishWasteSubmitting || !dishWasteItemId || Number(dishWasteQty) <= 0}
                onClick={async () => {
                  if (!dishWasteItemId || dishWasteSubmitting) return;
                  setDishWasteSubmitting(true);
                  try {
                    const res = await fetchApi(`/orders/${cookingWasteTarget.order.id}/cooking-waste`, {
                      method: 'POST',
                      body: JSON.stringify({
                        userId: currentUser?.id,
                        orderItemId: dishWasteItemId,
                        quantity: Number(dishWasteQty || 1),
                        reason: dishWasteReason.trim() || 'Overcooked / Removed',
                        removeFromCooking: true,
                      }),
                    });
                    setCookingWasteTarget(null);
                    loadActiveOrders(true);
                    setToastSuccess(
                      `Removed ${res.dishName} x${res.quantity} from Cooking & reduced ${res.deductedCount} stock item(s)`,
                    );
                    setTimeout(() => setToastSuccess(null), 5000);
                  } catch (err: any) {
                    setToastError(err?.message || 'Failed to remove cooking item');
                  } finally {
                    setDishWasteSubmitting(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                {dishWasteSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{dishWasteSubmitting ? 'Removing...' : 'Remove & Reduce Stock'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {beuModalOpen && (
        <div className="fixed inset-0 bg-stone-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200 flex-shrink-0">
              <div>
                <h3 className="text-base font-black text-stone-900">Record beU Delivery Order</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Goes directly to Kitchen &amp; Owner report (skips Cashier)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBeuModalOpen(false)}
                className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-shrink-0">
              <input
                type="text"
                value={beuCustomer}
                onChange={(e) => setBeuCustomer(e.target.value)}
                placeholder="Customer / Rider name (optional)"
                className="bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
              />
              <input
                type="text"
                value={beuRef}
                onChange={(e) => setBeuRef(e.target.value)}
                placeholder="beU Order Ref # (optional)"
                className="bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div className="relative flex-shrink-0">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={beuSearch}
                onChange={(e) => setBeuSearch(e.target.value)}
                placeholder="Search menu items..."
                className="w-full bg-stone-50 border border-stone-300 rounded-xl pl-9 pr-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5 no-scrollbar min-h-0">
              {beuMenuLoading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs font-bold text-stone-500">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                  <span>Loading menu items...</span>
                </div>
              ) : beuMenuItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-stone-500">
                  No menu items found.
                </div>
              ) : (
                beuMenuItems
                .filter((m) => !beuSearch.trim() || m.name.toLowerCase().includes(beuSearch.toLowerCase()))
                .map((m) => {
                  const qty = beuCart[m.id] || 0;
                  return (
                    <div key={m.id} className="p-2.5 bg-stone-50 border border-stone-200 rounded-xl flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-stone-900 truncate">{m.name}</div>
                        <div className="text-[10px] text-emerald-700 font-bold">{Number(m.price).toFixed(2)} ETB</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setBeuCart((prev) => ({ ...prev, [m.id]: Math.max(0, (prev[m.id] || 0) - 1) }))
                          }
                          className="w-7 h-7 rounded-lg bg-white border border-stone-300 font-black text-stone-800 cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-black tabular-nums">{qty}</span>
                        <button
                          type="button"
                          onClick={() => setBeuCart((prev) => ({ ...prev, [m.id]: (prev[m.id] || 0) + 1 }))}
                          className="w-7 h-7 rounded-lg bg-emerald-600 text-white font-black cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <input
              type="text"
              value={beuNotes}
              onChange={(e) => setBeuNotes(e.target.value)}
              placeholder="Kitchen notes (optional)..."
              className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:outline-none focus:border-emerald-600 flex-shrink-0"
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 flex-shrink-0">
              <button
                type="button"
                disabled={beuSubmitting}
                onClick={() => setBeuModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={beuSubmitting || Object.values(beuCart).every((q) => q <= 0)}
                onClick={async () => {
                  const items = Object.entries(beuCart)
                    .filter(([_, q]) => q > 0)
                    .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
                  if (items.length === 0) return;
                  setBeuSubmitting(true);
                  try {
                    await fetchApi('/orders/beu', {
                      method: 'POST',
                      body: JSON.stringify({
                        userId: currentUser?.id,
                        customerName: beuCustomer.trim() || 'beU Delivery',
                        externalRef: beuRef.trim() || undefined,
                        notes: beuNotes.trim() || undefined,
                        items,
                      }),
                    });
                    setBeuModalOpen(false);
                    loadActiveOrders(true);
                  } catch (err: any) {
                    setToastError(err?.message || 'Failed to record beU order');
                  } finally {
                    setBeuSubmitting(false);
                  }
                }}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-40"
              >
                {beuSubmitting ? 'Sending...' : 'Send beU Order to Kitchen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
