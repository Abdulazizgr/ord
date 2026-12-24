'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useAppStore } from '@/lib/store';
import { fetchApi, getSocket } from '@/lib/api';
import { compareByOrderNumber } from '@/lib/utils';
import {
  Coffee,
  Flame,
  CheckCircle,
  Clock,
  AlertTriangle,
  X,
  Volume2,
  Undo2,
  Check,
  Loader2,
  RefreshCw,
  Play,
  ShoppingBag,
  Armchair,
} from 'lucide-react';
import { playKitchenChime, playReadyChime } from '@/lib/audio';
import { calculatePrepTime } from '@/lib/timer-utils';
import { KdsBoardSkeleton, TopRefreshBar } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';

const formatOrderNumber = (num: any) => {
  const str = String(num || '').trim().replace(/^#+/, '');
  return `#${str}`;
};

const getTableBadge = (order: any) => {
  if (order.orderType === 'TAKEAWAY' || !order.table?.tableNumber) {
    return { isTakeaway: true, number: 'T/A' };
  }
  const cleaned = String(order.table.tableNumber)
    .trim()
    .replace(/^(table\s*)+/gi, '')
    .replace(/^#+/g, '')
    .trim();
  return { isTakeaway: false, number: cleaned || order.table.tableNumber };
};

const getPrepBadgeClass = (delayStatus: string) => {
  if (delayStatus === 'DELAYED') return 'bg-rose-100 text-rose-800 border-rose-300';
  if (delayStatus === 'WARNING') return 'bg-amber-100 text-amber-800 border-amber-300';
  return 'bg-emerald-100 text-emerald-800 border-emerald-300';
};

function getBaristaStage(order: any): 'NEW' | 'PREPARING' | 'READY' {
  const baristaItems = (order.items || []).filter(
    (itm: any) => itm.status !== 'CANCELLED' && itm.menuItem?.prepSection === 'BAR_COFFEE',
  );
  if (baristaItems.length === 0) return 'READY';
  const allReadyOrServed = baristaItems.every(
    (itm: any) => itm.status === 'READY' || itm.status === 'SERVED',
  );
  if (allReadyOrServed) return 'READY';
  const anyPreparing = baristaItems.some(
    (itm: any) => itm.status === 'PREPARING' || itm.status === 'READY',
  );
  if (anyPreparing) return 'PREPARING';
  return 'NEW';
}

export function BaristaDisplayView() {
  const { currentUser } = useAppStore();
  const { t } = useTranslation();
  const [orders, setOrders] = useState<any[]>([]);
  const [mobileTab, setMobileTab] = useState<'NEW' | 'PREPARING' | 'READY'>('NEW');
  const [toastError, setToastError] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<{
    orderId: string;
    prevStatus: 'PENDING' | 'PREPARING';
    orderNumber: string;
  } | null>(null);
  const [completedItemIds, setCompletedItemIds] = useState<Record<string, boolean>>({});
  const [loadingOrderIds, setLoadingOrderIds] = useState<Record<string, boolean>>({});
  const [audioPrompt, setAudioPrompt] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [, setTick] = useState(0);

  const toggleItemCompleted = (itemId: string) => {
    setCompletedItemIds((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const enableAudio = () => {
    try {
      playKitchenChime();
      setAudioPrompt(false);
    } catch {
      // ignore
    }
  };

  const loadBaristaOrders = (silent = false) => {
    if (!silent) setIsRefreshing(true);
    return fetchApi('/orders?statuses=CONFIRMED,IN_PREPARATION,READY', { cache: 'no-store' })
      .then((data) => {
        if (Array.isArray(data)) {
          const filtered = data.filter((o: any) =>
            (o.items || []).some(
              (itm: any) => itm.status !== 'CANCELLED' && itm.status !== 'SERVED' && itm.menuItem?.prepSection === 'BAR_COFFEE',
            ),
          );
          const unique = Array.from(new Map(filtered.map((o: any) => [o.id, o])).values());
          setOrders(unique);
        }
      })
      .catch((err) => console.error('Failed to load barista orders', err))
      .finally(() => {
        setIsRefreshing(false);
        setInitialLoading(false);
      });
  };

  useEffect(() => {
    loadBaristaOrders();
    const timerInterval = setInterval(() => setTick((v) => v + 1), 1000);
    const autoRefreshInterval = setInterval(() => loadBaristaOrders(true), 20000);

    const socket = getSocket();
    const hasBaristaItems = (order: any) =>
      (order?.items || []).some(
        (itm: any) => itm.status !== 'CANCELLED' && itm.menuItem?.prepSection === 'BAR_COFFEE',
      );

    const handleOrderConfirmed = (newOrder: any) => {
      if (!hasBaristaItems(newOrder)) return;
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
      try {
        playKitchenChime();
      } catch {
        setAudioPrompt(true);
      }
    };

    const handleOrderUpdated = (updatedOrder: any) => {
      if (!hasBaristaItems(updatedOrder) || ['SERVED', 'COMPLETED', 'CANCELLED'].includes(updatedOrder.status)) {
        setOrders((prev) => prev.filter((o) => o.id !== updatedOrder.id));
        return;
      }
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        return exists
          ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
          : [updatedOrder, ...prev];
      });
    };

    const handleOrderStatusChanged = (updatedOrder: any) => {
      if (['SERVED', 'COMPLETED', 'CANCELLED'].includes(updatedOrder.status)) {
        setOrders((prev) => prev.filter((o) => o.id !== updatedOrder.id));
      } else if (hasBaristaItems(updatedOrder)) {
        setOrders((prev) => prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)));
      }
    };

    socket.on('order:confirmed', handleOrderConfirmed);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('order:status_changed', handleOrderStatusChanged);

    return () => {
      clearInterval(timerInterval);
      clearInterval(autoRefreshInterval);
      socket.off('order:confirmed', handleOrderConfirmed);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('order:status_changed', handleOrderStatusChanged);
    };
  }, []);

  const updateBaristaStatus = async (orderId: string, nextStatus: 'PREPARING' | 'READY') => {
    const current = orders.find((o) => o.id === orderId);
    const prevStage = current ? getBaristaStage(current) : 'NEW';
    setLoadingOrderIds((prev) => ({ ...prev, [orderId]: true }));

    try {
      const updated = await fetchApi(`/orders/${orderId}/station-status`, {
        method: 'PATCH',
        body: JSON.stringify({
          station: 'BARISTA',
          status: nextStatus,
          actorUserId: currentUser?.id,
        }),
      });

      if (nextStatus === 'READY') {
        playReadyChime();
      }

      if (current) {
        setUndoToast({
          orderId,
          prevStatus: prevStage === 'PREPARING' ? 'PREPARING' : 'PENDING',
          orderNumber: formatOrderNumber(current.orderNumber),
        });
        setTimeout(() => setUndoToast(null), 6000);
      }

      setOrders((prev) => {
        if (['SERVED', 'COMPLETED', 'CANCELLED'].includes(updated.status)) {
          return prev.filter((o) => o.id !== orderId);
        }
        return prev.map((o) => (o.id === orderId ? updated : o));
      });
      setToastError(null);
    } catch (err: any) {
      setToastError(err?.message || 'Error');
      setTimeout(() => setToastError(null), 4000);
    } finally {
      setLoadingOrderIds((prev) => ({ ...prev, [orderId]: false }));
    }
  };

  const handleUndo = async () => {
    if (!undoToast) return;
    try {
      await fetchApi(`/orders/${undoToast.orderId}/station-status`, {
        method: 'PATCH',
        body: JSON.stringify({
          station: 'BARISTA',
          status: undoToast.prevStatus,
          actorUserId: currentUser?.id,
        }),
      });
      setUndoToast(null);
      loadBaristaOrders();
    } catch {
      setToastError('Error');
    }
  };

  const newOrders = orders.filter((o) => getBaristaStage(o) === 'NEW').sort(compareByOrderNumber);
  const preparingOrders = orders.filter((o) => getBaristaStage(o) === 'PREPARING').sort(compareByOrderNumber);
  const readyOrders = orders.filter((o) => getBaristaStage(o) === 'READY').sort(compareByOrderNumber);

  const initialTabSetRef = useRef(false);
  useEffect(() => {
    if (!initialTabSetRef.current && orders.length > 0) {
      if (newOrders.length > 0) setMobileTab('NEW');
      else if (preparingOrders.length > 0) setMobileTab('PREPARING');
      else if (readyOrders.length > 0) setMobileTab('READY');
      initialTabSetRef.current = true;
    }
  }, [orders.length, newOrders.length, preparingOrders.length, readyOrders.length]);

  const renderOrderCard = (order: any, stage: 'NEW' | 'PREPARING' | 'READY') => {
    const prep = calculatePrepTime(order.firedAt || order.createdAt);
    const tableInfo = getTableBadge(order);
    const baristaItems = (order.items || []).filter(
      (itm: any) => itm.status !== 'CANCELLED' && itm.menuItem?.prepSection === 'BAR_COFFEE',
    );
    const isBusy = !!loadingOrderIds[order.id];

    const borderClass =
      stage === 'NEW'
        ? 'border-amber-300 bg-white'
        : stage === 'PREPARING'
          ? 'border-orange-300 bg-white'
          : 'border-emerald-300 bg-emerald-50/40';

    return (
      <div
        key={order.id}
        className={`rounded-3xl border-2 p-3.5 sm:p-4 shadow-sm flex flex-col gap-3 transition ${borderClass}`}
      >
        {/* Picture & Number Header: Table Number + Order Number + Timer */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-200">
          <div className="flex items-center gap-2.5">
            <div
              className={`h-12 min-w-[3.25rem] px-3 rounded-2xl flex items-center justify-center gap-1.5 font-black text-xl shadow-xs ${
                tableInfo.isTakeaway
                  ? 'bg-purple-600 text-white'
                  : 'bg-stone-900 text-white'
              }`}
            >
              {tableInfo.isTakeaway ? (
                <ShoppingBag className="w-5 h-5" />
              ) : (
                <Armchair className="w-5 h-5" />
              )}
              <span>{tableInfo.number}</span>
            </div>

            <div className="text-base sm:text-lg font-black text-stone-900 tracking-tight">
              {formatOrderNumber(order.orderNumber)}
            </div>
          </div>

          <div
            className={`px-3 py-1.5 rounded-2xl border text-xs font-black flex items-center gap-1.5 ${getPrepBadgeClass(
              prep.delayStatus,
            )}`}
          >
            <Clock className="w-4 h-4" />
            <span>{prep.minutes}m</span>
          </div>
        </div>

        {/* Visual Picture + Quantity Items */}
        <div className="space-y-2.5">
          {baristaItems.map((itm: any) => {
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
                    : 'bg-stone-50 border-stone-200 hover:border-amber-400'
                }`}
              >
                {/* Large Product Picture */}
                <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-white border border-stone-200 flex-shrink-0 flex items-center justify-center">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={itm.menuItem?.name || 'Drink'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Coffee className="w-10 h-10 text-amber-700" />
                  )}
                  {done && (
                    <div className="absolute inset-0 bg-emerald-600/80 flex items-center justify-center text-white">
                      <Check className="w-10 h-10 stroke-[3]" />
                    </div>
                  )}
                </div>

                {/* Huge Quantity Number + Clean Item Label */}
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-extrabold text-stone-900 line-clamp-2">
                      {itm.menuItem?.name || 'Drink'}
                    </div>
                    {itm.specialInstructions && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="truncate">{itm.specialInstructions}</span>
                      </div>
                    )}
                  </div>

                  {/* Giant Quantity Badge */}
                  <div className="h-14 min-w-[3.5rem] px-3 rounded-2xl bg-amber-500 text-white font-black text-2xl sm:text-3xl flex items-center justify-center shadow-xs flex-shrink-0">
                    ×{itm.quantity}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Visual Icon + Color Action Button */}
        {stage === 'NEW' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => updateBaristaStatus(order.id, 'PREPARING')}
            className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            {isBusy ? <Loader2 className="w-6 h-6 animate-spin" /> : <Play className="w-6 h-6 fill-current" />}
            <span>{t('barista_start', 'Start')}</span>
          </button>
        )}

        {stage === 'PREPARING' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => updateBaristaStatus(order.id, 'READY')}
            className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer active:scale-[0.98] disabled:opacity-50"
          >
            {isBusy ? <Loader2 className="w-6 h-6 animate-spin" /> : <CheckCircle className="w-6 h-6 stroke-[2.5]" />}
            <span>{t('barista_ready', 'Ready')}</span>
          </button>
        )}

        {stage === 'READY' && (() => {
          const allStationsReady = (order.items || [])
            .filter((i: any) => i.status !== 'CANCELLED')
            .every((i: any) => i.status === 'READY' || i.status === 'SERVED');

          if (!allStationsReady) {
            return (
              <div className="w-full py-3 rounded-2xl bg-amber-50 text-amber-800 border border-amber-200 font-black text-xs flex items-center justify-center gap-2">
                <Clock className="w-4 h-4" />
                <span>{t('barista_waiting_kitchen', 'Drinks Done • Waiting for Kitchen...')}</span>
              </div>
            );
          }

          return (
            <div className="w-full py-3 rounded-2xl bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-sm flex items-center justify-center gap-2">
              <Check className="w-5 h-5 stroke-[3]" />
              <span>{t('kds_ready_short', 'Ready')}</span>
            </div>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#F8F9FA] text-stone-900 font-sans relative">
      {/* Top Bar with Icon + Number Counters */}
      <div className="bg-white border-b border-stone-200 px-3.5 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 flex-shrink-0 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center flex-shrink-0">
            <Coffee className="w-5 h-5" />
          </div>
          <h2 className="text-sm sm:text-base font-black text-stone-900 truncate">
            {t('nav_barista', 'Barista')}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden lg:flex items-center gap-2 text-sm font-black">
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
              <Play className="w-4 h-4 fill-current" />
              <span>{newOrders.length}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-orange-100 text-orange-900 border border-orange-300">
              <Flame className="w-4 h-4" />
              <span>{preparingOrders.length}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
              <CheckCircle className="w-4 h-4" />
              <span>{readyOrders.length}</span>
            </div>
          </div>

          {audioPrompt && (
            <button
              type="button"
              onClick={enableAudio}
              className="p-2.5 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer"
              aria-label="Enable audio"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => loadBaristaOrders()}
            disabled={isRefreshing}
            className="p-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 cursor-pointer"
            aria-label="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Visual Stage Switcher (Icons + Big Numbers) */}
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

      <TopRefreshBar active={isRefreshing && !initialLoading} />

      {toastError && (
        <div className="mx-4 mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between">
          <span>{toastError}</span>
          <button onClick={() => setToastError(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {undoToast && (
        <div className="fixed bottom-4 right-4 z-50 bg-stone-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3">
          <span className="text-sm font-black">{undoToast.orderNumber}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
            <span>{t('kds_undo', 'Undo')}</span>
          </button>
        </div>
      )}

      {/* Main Board */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-5">
        {initialLoading ? (
          <KdsBoardSkeleton />
        ) : (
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
                  <Coffee className="w-12 h-12" />
                </div>
              ) : (
                newOrders.map((o) => renderOrderCard(o, 'NEW'))
              )}
            </div>

            {/* Column 2: PREPARING */}
            <div className={`${mobileTab === 'PREPARING' ? 'block' : 'hidden'} lg:block space-y-3`}>
              <div className="hidden lg:flex items-center justify-between px-3 py-2 rounded-2xl bg-orange-100/80 border border-orange-200">
                <div className="flex items-center gap-2 font-black text-orange-900 text-sm">
                  <Flame className="w-4 h-4" />
                  <span>{t('barista_making', 'Making')}</span>
                </div>
                <span className="text-base font-black text-orange-900">{preparingOrders.length}</span>
              </div>
              {preparingOrders.length === 0 ? (
                <div className="py-16 rounded-3xl border-2 border-dashed border-stone-200 bg-white flex flex-col items-center justify-center text-stone-300">
                  <Flame className="w-12 h-12" />
                </div>
              ) : (
                preparingOrders.map((o) => renderOrderCard(o, 'PREPARING'))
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
                readyOrders.map((o) => renderOrderCard(o, 'READY'))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
