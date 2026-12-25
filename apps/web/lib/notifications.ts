import { playReadyChime, playSlipChime, playKitchenChime } from './audio';
import { fetchApi } from './api';

export type NotificationType =
  | 'ORDER_CREATED'
  | 'ORDER_READY'
  | 'WAITER_NOTE'
  | 'STATUS_UPDATE'
  | 'STOCK_ALERT'
  | 'TRANSFER_ALERT'
  | 'BEU_ORDER'
  | 'CHEF_STOCK_REQUEST'
  | 'WASTAGE_REQUEST'
  | 'COOKING_WASTE'
  | 'MONEY_OUT';

export interface NotificationItem {
  id: string;
  dedupKey?: string;
  type: NotificationType;
  title: string;
  message: string;
  url?: string;
  orderNumber?: string;
  tableNumber?: string;
  timestamp: number;
  read: boolean;
}

const STORAGE_KEY = 'fiveg_chicken_notifications_history';
const MAX_NOTIFICATIONS = 40;

export function getStoredNotifications(): NotificationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function saveStoredNotifications(list: NotificationItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_NOTIFICATIONS)));
  } catch (e) {}
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeToWebPush(userId?: string, role?: string): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    !userId ||
    !role
  ) {
    return false;
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await fetchApi('/notifications/vapid-public-key');
    if (!publicKey) return false;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
    }

    await fetchApi('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        userId,
        role,
        subscription: sub.toJSON(),
      }),
    });
    return true;
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(userId?: string, role?: string): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted' && userId && role) {
      subscribeToWebPush(userId, role).catch(() => {});
    }
    return permission;
  } catch (e) {
    return 'denied';
  }
}

export function getNotificationPermission(): NotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  return Notification.permission;
}

export function dispatchNotification(
  input: Omit<NotificationItem, 'id' | 'timestamp' | 'read'> & { id?: string; timestamp?: number },
  options?: { suppressOsPush?: boolean },
): NotificationItem | null {
  const current = getStoredNotifications();

  // Deduplicate by dedupKey or id within recent history so Socket.IO + poll never double-fire
  if (input.dedupKey && current.some((n) => n.dedupKey === input.dedupKey)) {
    return null;
  }
  if (input.id && current.some((n) => n.id === input.id)) {
    return null;
  }

  const item: NotificationItem = {
    ...input,
    id: input.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: input.timestamp || Date.now(),
    read: false,
  };

  // 1. Persist to local history
  const updated = [item, ...current.filter((n) => n.id !== item.id)].slice(0, MAX_NOTIFICATIONS);
  saveStoredNotifications(updated);

  // 2. Audible chime based on alert category
  if (item.type === 'ORDER_READY') {
    playReadyChime();
  } else if (item.type === 'WAITER_NOTE' || item.type === 'BEU_ORDER' || item.type === 'CHEF_STOCK_REQUEST') {
    playSlipChime();
  } else if (item.type === 'ORDER_CREATED' || item.type === 'STATUS_UPDATE' || item.type === 'WASTAGE_REQUEST') {
    playKitchenChime();
  }

  // 3. System Web Push / OS Notification if permitted (for PC desktop & open browser tabs)
  if (
    !options?.suppressOsPush &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const notifOpts: NotificationOptions = {
        body: item.message,
        icon: '/5g-chicken-logo-circular.png',
        badge: '/5g-chicken-logo.png',
        tag: item.dedupKey || item.type,
        data: { url: item.url || '/' },
      };
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready
          .then((reg) => reg.showNotification(item.title, notifOpts))
          .catch(() => {
            new Notification(item.title, notifOpts);
          });
      } else {
        new Notification(item.title, notifOpts);
      }
    } catch (e) {}
  }

  // 4. In-App Realtime Toast event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('fiveg_chicken_inapp_notification', {
        detail: item,
      }),
    );
  }

  return item;
}

export function markNotificationRead(id: string): void {
  const current = getStoredNotifications();
  const updated = current.map((n) => (n.id === id ? { ...n, read: true } : n));
  saveStoredNotifications(updated);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fiveg_chicken_notifications_updated'));
  }
}

export function markAllNotificationsRead(): void {
  const current = getStoredNotifications();
  const updated = current.map((n) => ({ ...n, read: true }));
  saveStoredNotifications(updated);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fiveg_chicken_notifications_updated'));
  }
}

export function clearAllNotifications(): void {
  saveStoredNotifications([]);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fiveg_chicken_notifications_updated'));
  }
}
