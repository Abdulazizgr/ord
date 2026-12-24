'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { isRouteAllowed, getDefaultRouteForRole } from '@/lib/route-guard';
import { Navbar } from '@/components/Navbar';
import { NotificationProvider } from '@/components/NotificationProvider';
import { fetchApi, getSocket } from '@/lib/api';
import { ShieldAlert, ArrowRight } from 'lucide-react';
import { fetchServerRolePermissions, setLocalRolePermissions } from '@/lib/permissions';
import { AppShellSkeleton } from '@/components/ui/skeleton';

export default function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, login } = useAppStore();
  const [hydrated, setHydrated] = useState(false);
  const [, setPermsTick] = useState(0);

  // Sync role permissions from database & subscribe to real-time live updates
  useEffect(() => {
    fetchServerRolePermissions().then(() => setPermsTick((t) => t + 1));
    const socket = getSocket();
    const handlePerms = (newPerms: any) => {
      if (newPerms) {
        setLocalRolePermissions(newPerms);
      } else {
        fetchServerRolePermissions();
      }
      setPermsTick((t) => t + 1);
    };
    socket.on('permissions:updated', handlePerms);
    return () => {
      socket.off('permissions:updated', handlePerms);
    };
  }, []);

  useEffect(() => {
    // 1. Session Restoration Check
    if (typeof window !== 'undefined') {
      const storedToken = localStorage.getItem('cafe_token');
      const storedUser = localStorage.getItem('cafe_user');

      if (!currentUser && storedToken && storedUser) {
        try {
          const parsed = JSON.parse(storedUser);
          login(storedToken, parsed);
        } catch (e) {
          router.replace('/login');
          return;
        }
      } else if (!currentUser && (!storedToken || !storedUser)) {
        router.replace('/login');
        return;
      }
    }
    setHydrated(true);
  }, [currentUser, router]);

  // 2. Role-based Station Guard: check if current URL is permitted for staff role
  const isAllowed = currentUser ? isRouteAllowed(pathname, currentUser.role) : false;
  const fallbackRoute = currentUser ? getDefaultRouteForRole(currentUser.role) : '/login';

  useEffect(() => {
    if (hydrated && currentUser && !isAllowed) {
      const timer = setTimeout(() => {
        router.replace(fallbackRoute);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [hydrated, currentUser, isAllowed, fallbackRoute, router]);

  // Real-time + per-navigation account status enforcement
  useEffect(() => {
    if (!hydrated || !currentUser) return;

    let cancelled = false;
    fetchApi('/auth/me')
      .then((freshUser) => {
        if (!cancelled && freshUser && !freshUser.isActive) {
          localStorage.removeItem('cafe_token');
          localStorage.removeItem('cafe_user');
          window.location.href = '/login?disabled=true';
        }
      })
      .catch(() => {
        // 401 is already handled in fetchApi (clears storage & redirects to /login)
      });

    const socket = getSocket();
    const handleStatusChanged = (data: { userId: string; isActive: boolean }) => {
      if (data?.userId === currentUser.id && !data.isActive) {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('cafe_token');
          localStorage.removeItem('cafe_user');
          window.location.href = '/login?disabled=true';
        }
      }
    };

    socket.on('user:status_changed', handleStatusChanged);
    return () => {
      cancelled = true;
      socket.off('user:status_changed', handleStatusChanged);
    };
  }, [hydrated, currentUser, pathname]);

  if (!hydrated || !currentUser) {
    return <AppShellSkeleton />;
  }

  // 3. Render Access Denied Guard if user tries to manually browse to unauthorized page
  if (!isAllowed) {
    return (
      <main className="min-h-screen flex flex-col bg-[#F8F9FA] text-stone-900 transition-colors">
        <Navbar />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 mb-4 shadow-lg shadow-rose-950/20">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-extrabold text-stone-900 mb-2 font-heading">Station Access Restricted</h2>
          <p className="text-xs text-stone-600 leading-relaxed mb-4">
            Your assigned role <span className="font-bold text-emerald-600">({currentUser.role})</span> does not have authorization to view <span className="font-mono bg-stone-100 px-2 py-0.5 rounded border border-stone-200 text-stone-900">{pathname}</span>.
          </p>
          <div className="text-[11px] text-stone-500 mb-6 italic">
            Redirecting to your assigned terminal station in a moment...
          </div>
          <button
            onClick={() => router.replace(fallbackRoute)}
            className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-extrabold rounded-2xl text-xs transition shadow-xs cursor-pointer"
          >
            <span>Return to Your Station ({fallbackRoute})</span>
            <ArrowRight className="w-4 h-4 text-white" />
          </button>
        </div>
      </main>
    );
  }

  // 4. Authorized View
  // Only split-pane terminal stations lock to 100dvh; management/analytics pages use natural document scroll so mobile scrolling & pull-to-refresh work everywhere.
  const isFixedTerminalRoute = ['/pos', '/kds', '/barista', '/waiter'].some((route) =>
    pathname.startsWith(route)
  );

  return (
    <NotificationProvider>
      <main
        className={
          isFixedTerminalRoute
            ? 'h-screen h-[100dvh] max-h-screen max-h-[100dvh] w-full flex flex-col bg-[#F8F9FA] text-stone-900 overflow-hidden transition-colors duration-200'
            : 'min-h-screen min-h-[100dvh] w-full flex flex-col bg-[#F8F9FA] text-stone-900 transition-colors duration-200'
        }
      >
        <div className="sticky top-0 z-40 w-full flex-shrink-0">
          <Navbar />
        </div>
        <div className={isFixedTerminalRoute ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : 'flex-1 flex flex-col'}>
          {children}
        </div>
      </main>
    </NotificationProvider>
  );
}
