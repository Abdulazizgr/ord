'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_STORAGE_KEY = 'fiveg_chicken_pwa_install_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PTR_THRESHOLD = 72;
const PTR_MAX_PULL = 112;

/** Returns true when every scrollable ancestor under target and the window are at scrollTop === 0. */
function isAtTopOfScroll(target: EventTarget | null): boolean {
  if (typeof window === 'undefined') return false;
  if (window.scrollY > 2 || document.documentElement.scrollTop > 2) {
    return false;
  }

  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      el.scrollHeight > el.clientHeight &&
      el.scrollTop > 2
    ) {
      return false;
    }
    el = el.parentElement;
  }
  return true;
}

export function PwaManager() {
  const { t } = useTranslation();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  // Global Pull-to-Refresh state (works on all pages and standalone phone PWAs)
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const pullDistanceRef = useRef(0);
  const isRefreshingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => {
          console.warn('[PWA] Service Worker registration failed:', err);
        });
    }

    const syncOnlineStatus = () => setIsOffline(!navigator.onLine);
    syncOnlineStatus();
    window.addEventListener('online', syncOnlineStatus);
    window.addEventListener('offline', syncOnlineStatus);

    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    const dismissedAt = Number(localStorage.getItem(DISMISS_STORAGE_KEY) || 0);
    const recentlyDismissed = dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_TTL_MS;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (isStandalone || recentlyDismissed) return;
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setShowInstallBanner(true);
    };

    const handleAppInstalled = () => {
      setShowInstallBanner(false);
      setInstallPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('online', syncOnlineStatus);
      window.removeEventListener('offline', syncOnlineStatus);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleTouchStart = (e: TouchEvent) => {
      if (isRefreshingRef.current || e.touches.length !== 1) {
        touchStartRef.current = null;
        return;
      }

      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [data-no-ptr="true"]')) {
        touchStartRef.current = null;
        return;
      }

      if (!isAtTopOfScroll(e.target)) {
        touchStartRef.current = null;
        return;
      }

      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        active: true,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const start = touchStartRef.current;
      if (!start || !start.active || isRefreshingRef.current || e.touches.length !== 1) return;

      const deltaY = e.touches[0].clientY - start.y;
      const deltaX = Math.abs(e.touches[0].clientX - start.x);

      // Cancel if user scrolls upward or swipes horizontally
      if (deltaY <= 0 || (pullDistanceRef.current === 0 && deltaX > deltaY)) {
        if (pullDistanceRef.current > 0) {
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
        if (deltaY < -6 || deltaX > 18) {
          start.active = false;
        }
        return;
      }

      if (deltaY > 10) {
        const damped = Math.min(PTR_MAX_PULL, (deltaY - 10) * 0.48);
        pullDistanceRef.current = damped;
        setPullDistance(damped);
      }
    };

    const handleTouchEnd = () => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || isRefreshingRef.current) return;

      if (pullDistanceRef.current >= PTR_THRESHOLD) {
        isRefreshingRef.current = true;
        setIsRefreshing(true);
        pullDistanceRef.current = PTR_THRESHOLD;
        setPullDistance(PTR_THRESHOLD);
        setTimeout(() => {
          window.location.reload();
        }, 120);
      } else {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setShowInstallBanner(false);
    }
    setInstallPrompt(null);
  };

  const handleDismiss = () => {
    setShowInstallBanner(false);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures
    }
  };

  const ptrReady = pullDistance >= PTR_THRESHOLD;
  const ptrVisible = isRefreshing || pullDistance > 8;
  const ptrProgress = Math.min(1, pullDistance / PTR_THRESHOLD);

  return (
    <>
      {ptrVisible && (
        <div
          aria-live="polite"
          className="fixed left-1/2 z-[100] -translate-x-1/2 pointer-events-none transition-opacity duration-150"
          style={{
            top: `${Math.max(10, Math.min(64, pullDistance * 0.55))}px`,
            opacity: isRefreshing ? 1 : Math.min(1, ptrProgress * 1.15),
          }}
        >
          <div
            className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold shadow-lg border backdrop-blur-md transition-colors ${
              isRefreshing || ptrReady
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-white/95 text-stone-800 border-stone-200'
            }`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              style={
                isRefreshing
                  ? undefined
                  : { transform: `rotate(${Math.round(ptrProgress * 240)}deg)` }
              }
            />
            <span>
              {isRefreshing
                ? t('pwa_refreshing', 'Refreshing...')
                : ptrReady
                  ? t('pwa_release_refresh', 'Release to refresh')
                  : t('pwa_pull_refresh', 'Pull to refresh')}
            </span>
          </div>
        </div>
      )}

      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-2xl bg-amber-950/95 px-3.5 py-2 text-xs font-bold text-amber-100 shadow-lg border border-amber-500/30 backdrop-blur-md"
        >
          <WifiOff className="h-3.5 w-3.5 text-amber-400" />
          <span>{t('pwa_offline', 'Offline — waiting for connection')}</span>
        </div>
      )}

      {showInstallBanner && installPrompt && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-2xl bg-white/95 px-3.5 py-2.5 text-stone-900 shadow-xl border border-stone-200 backdrop-blur-md max-w-[calc(100vw-2rem)]">
          <img
            src="/icons/icon-192x192.png"
            alt="5G Chicken"
            className="h-9 w-9 rounded-xl flex-shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-stone-900 truncate">{t('pwa_install_title', 'Install 5G Chicken App')}</div>
            <div className="text-[11px] text-stone-500 truncate">{t('pwa_install_sub', 'Fast full-screen terminal access')}</div>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer flex-shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('pwa_install_btn', 'Install')}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install prompt"
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}
