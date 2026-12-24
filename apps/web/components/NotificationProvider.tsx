'use client';

import React, { useEffect, useRef } from 'react';
import { fetchApi, getSocket } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import {
  dispatchNotification,
  subscribeToWebPush,
  getStoredNotifications,
  saveStoredNotifications,
} from '@/lib/notifications';
import { NotificationToastContainer } from '@/components/NotificationToastContainer';

function normalizeRole(role?: string | null): string {
  const r = String(role || '').toUpperCase();
  if (r === 'MAIN_STOREKEEPER') return 'MANAGER';
  if (r === 'KITCHEN_STOREKEEPER') return 'HEAD_CHEF';
  return r;
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAppStore();
  const lastPollTsRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!currentUser) return;
    const role = normalizeRole(currentUser.role);
    const isKitchen = role === 'KITCHEN_STAFF' || role === 'HEAD_CHEF';
    const isBarista = role === 'BARISTA';
    const isWaiter = role === 'WAITER';
    const isCashier = role === 'CASHIER';
    const isManager = role === 'MANAGER';
    const isOwner = role === 'OWNER';
    const isOwnerOrManager = isOwner || isManager;

    // 1. Register/refresh Web Push subscription when granted so background phone PWA receives push alerts
    subscribeToWebPush(currentUser.id, role).catch(() => {});

    // 2. Sync server notification feed on mount & poll every 10s (works reliably on Vercel serverless!)
    const syncNotifications = async (initial = false) => {
      try {
        const since = initial ? 0 : lastPollTsRef.current;
        const rows = await fetchApi(
          `/notifications?role=${encodeURIComponent(role)}&userId=${encodeURIComponent(currentUser.id)}${since > 0 ? `&since=${since}` : ''}`,
          { cache: 'no-store' },
        );
        if (!Array.isArray(rows) || rows.length === 0) return;

        if (initial) {
          // Seed Notification Center history cleanly without spamming toasts for old events
          const existing = getStoredNotifications();
          const existingIds = new Set(existing.map((e) => e.id));
          const merged = [...existing];
          for (const r of rows) {
            if (!existingIds.has(r.id) && !merged.some((m) => r.dedupKey && m.dedupKey === r.dedupKey)) {
              merged.push({
                id: r.id,
                dedupKey: r.dedupKey,
                type: r.type,
                title: r.title,
                message: r.message,
                url: r.url,
                orderNumber: r.orderNumber,
                tableNumber: r.tableNumber,
                timestamp: r.timestamp,
                read: true,
              });
            }
          }
          merged.sort((a, b) => b.timestamp - a.timestamp);
          saveStoredNotifications(merged.slice(0, 40));
          window.dispatchEvent(new CustomEvent('fiveg_chicken_notifications_updated'));
          lastPollTsRef.current = Math.max(Date.now(), rows[0]?.timestamp || Date.now());
          return;
        }

        const newestTs = rows.reduce((max: number, r: any) => Math.max(max, Number(r.timestamp || 0)), lastPollTsRef.current);
        lastPollTsRef.current = newestTs;

        // Dispatch newest notifications (oldest-first so newest ends on top)
        for (const r of [...rows].reverse()) {
          dispatchNotification({
            id: r.id,
            dedupKey: r.dedupKey,
            type: r.type,
            title: r.title,
            message: r.message,
            url: r.url,
            orderNumber: r.orderNumber,
            tableNumber: r.tableNumber,
            timestamp: r.timestamp,
          });
        }
      } catch {
        // Ignore transient network errors
      }
    };

    syncNotifications(true);
    const pollInterval = setInterval(() => {
      syncNotifications(false);
    }, 5000);

    const handleForceSync = () => syncNotifications(false);
    window.addEventListener('fiveg_chicken_notifications_force_sync', handleForceSync);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNotifications(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // 3. Real-time Socket.IO listeners (instant when WS is connected)
    const socket = getSocket();

    const hasBaristaItems = (order: any) =>
      !Array.isArray(order?.items) ||
      order.items.length === 0 ||
      order.items.some((itm: any) => itm.status !== 'CANCELLED' && itm.menuItem?.prepSection === 'BAR_COFFEE');

    const hasKitchenItems = (order: any) =>
      !Array.isArray(order?.items) ||
      order.items.length === 0 ||
      order.items.some((itm: any) => itm.status !== 'CANCELLED' && itm.menuItem?.prepSection !== 'BAR_COFFEE');

    const handleOrderReady = (order: any) => {
      if (!(isWaiter || isCashier || isOwnerOrManager)) return;
      const orderNum = order?.orderNumber ? `#${String(order.orderNumber).replace(/^#+/, '')}` : 'Order';
      const tbl = order?.tableNumber ? `Table ${order.tableNumber}` : 'Takeaway';

      dispatchNotification({
        dedupKey: `READY-${order?.id}`,
        type: 'ORDER_READY',
        title: `Order Ready for Pickup!`,
        message: `${orderNum} (${tbl}) is marked READY.`,
        url: isWaiter ? '/waiter#tracker' : '/pos',
        orderNumber: orderNum,
        tableNumber: tbl,
      });
    };

    const handleNewOrderNote = (orderNote: any) => {
      if (!(isCashier || isManager)) return;
      const orderNum = orderNote?.orderNumber ? `#${String(orderNote.orderNumber).replace(/^#+/, '')}` : 'Draft Note';
      const tbl = orderNote?.tableNumber ? `Table ${orderNote.tableNumber}` : 'Dining';

      dispatchNotification({
        dedupKey: `WAITER_NOTE-${orderNote?.id}`,
        type: 'WAITER_NOTE',
        title: `New Waiter Slip Submitted`,
        message: `${orderNum} (${tbl}) received from Waiter. Ready for cashier review.`,
        url: '/pos',
        orderNumber: orderNum,
        tableNumber: tbl,
      });
    };

    const handleOrderConfirmed = (order: any) => {
      const shouldNotifyKitchen = isKitchen && hasKitchenItems(order);
      const shouldNotifyBarista = isBarista && hasBaristaItems(order);
      const shouldNotifyWaiter = isWaiter && order?.orderType !== 'DELIVERY';
      if (!(shouldNotifyKitchen || shouldNotifyBarista || shouldNotifyWaiter)) return;

      const orderNum = order?.orderNumber ? `#${String(order.orderNumber).replace(/^#+/, '')}` : 'Order';
      const tbl = order?.tableNumber ? `Table ${order.tableNumber}` : 'Takeaway';
      const stationSuffix = isBarista ? 'BAR' : isKitchen ? 'KDS' : 'WAITER';

      dispatchNotification({
        dedupKey: `CONFIRMED-${stationSuffix}-${order?.id}`,
        type: 'ORDER_CREATED',
        title: isBarista ? 'New Barista Order!' : isKitchen ? 'New Kitchen Order!' : 'Order Confirmed & Sent to Kitchen',
        message: `${orderNum} (${tbl}) is now queued for preparation.`,
        url: isBarista ? '/barista' : isKitchen ? '/kds' : '/waiter#tracker',
        orderNumber: orderNum,
        tableNumber: tbl,
      });
    };

    const handleStatusChanged = (order: any) => {
      if (!order?.status) return;
      const orderNum = order?.orderNumber ? `#${String(order.orderNumber).replace(/^#+/, '')}` : 'Order';
      const tbl = order?.tableNumber ? `Table ${order.tableNumber}` : 'Takeaway';

      if (order.status === 'IN_PREPARATION' && isWaiter) {
        dispatchNotification({
          dedupKey: `PREP-${order.id}`,
          type: 'STATUS_UPDATE',
          title: `Order Now Preparing`,
          message: `${orderNum} (${tbl}) is now being prepared.`,
          url: '/waiter#tracker',
          orderNumber: orderNum,
          tableNumber: tbl,
        });
      } else if (order.status === 'SERVED' && (isCashier || isManager)) {
        dispatchNotification({
          dedupKey: `SERVED-${order.id}`,
          type: 'STATUS_UPDATE',
          title: `Order Served`,
          message: `${orderNum} (${tbl}) has been served to the customer.`,
          url: '/pos',
          orderNumber: orderNum,
          tableNumber: tbl,
        });
      } else if (order.status === 'CANCELLED') {
        const shouldNotifyKitchen = isKitchen && hasKitchenItems(order);
        const shouldNotifyBarista = isBarista && hasBaristaItems(order);
        if (shouldNotifyKitchen || shouldNotifyBarista || isWaiter || isCashier || isOwnerOrManager) {
          dispatchNotification({
            dedupKey: `CANCELLED-${order.id}`,
            type: 'STATUS_UPDATE',
            title: `Order Cancelled`,
            message: `${orderNum} (${tbl}) was cancelled.`,
            url: isBarista ? '/barista' : isKitchen ? '/kds' : isWaiter ? '/waiter#tracker' : '/pos',
            orderNumber: orderNum,
            tableNumber: tbl,
          });
        }
      }
    };

    const handleStockLowAlert = (alert: any) => {
      const isKitchenAlert = String(alert?.locationName || '').toLowerCase().includes('kitchen');
      const allowed = isOwnerOrManager || (role === 'HEAD_CHEF' && isKitchenAlert);
      if (!allowed) return;
      const itemName = alert?.itemName || alert?.name || 'Stock item';
      const currentQty = alert?.currentStock ?? alert?.quantity ?? 'Low';
      const unit = alert?.unit || '';
      const loc = alert?.locationName ? ` (${alert.locationName})` : '';

      dispatchNotification({
        type: 'STOCK_ALERT',
        title: `Low Stock Warning!`,
        message: `${itemName}${loc} has reached low threshold (${currentQty} ${unit} remaining).`,
        url: '/inventory#low_stock',
      });
    };

    const handleTransferUpdated = (transfer: any) => {
      const status = String(transfer?.status || 'UPDATED').toUpperCase();
      const allowed =
        isOwnerOrManager ||
        (role === 'HEAD_CHEF' && status === 'DISPATCHED');
      if (!allowed) return;
      const statusLabel =
        status === 'PENDING'
          ? 'Requested'
          : status === 'DISPATCHED'
            ? 'Dispatched'
            : status === 'RECEIVED'
              ? 'Received'
              : status;
      dispatchNotification({
        type: 'TRANSFER_ALERT',
        title: `Inventory Transfer ${statusLabel}`,
        message: `Stock transfer ${transfer?.transferNumber || `#${transfer?.id?.slice(0, 6) || ''}`} is now marked ${status}.`,
        url: '/inventory#transfers',
      });
    };

    socket.on('kitchen:order_ready', handleOrderReady);
    socket.on('waiter:new_order_note', handleNewOrderNote);
    socket.on('order:confirmed', handleOrderConfirmed);
    socket.on('order:status_changed', handleStatusChanged);
    socket.on('stock:low_alert', handleStockLowAlert);
    socket.on('stock:transfer_updated', handleTransferUpdated);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('fiveg_chicken_notifications_force_sync', handleForceSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      socket.off('kitchen:order_ready', handleOrderReady);
      socket.off('waiter:new_order_note', handleNewOrderNote);
      socket.off('order:confirmed', handleOrderConfirmed);
      socket.off('order:status_changed', handleStatusChanged);
      socket.off('stock:low_alert', handleStockLowAlert);
      socket.off('stock:transfer_updated', handleTransferUpdated);
    };
  }, [currentUser]);

  return (
    <>
      <NotificationToastContainer />
      {children}
    </>
  );
}
