'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { FiveGChickenLogo } from '@/components/FiveGChickenLogo';
import {
  LogOut,
  Smartphone,
  ChefHat,
  Coffee,
  Boxes,
  BarChart3,
  MonitorCheck,
  LayoutGrid,
  ChevronDown,
  Users,
  KeyRound,
  Utensils,
  Wallet,
  Truck,
  Banknote,
  Scale,
} from 'lucide-react';
import { fetchApi, getSocket } from '@/lib/api';
import { TablePlanModal } from '@/components/TablePlanModal';
import { ChangeCredentialsModal } from '@/components/ChangeCredentialsModal';
import { NotificationCenter } from '@/components/NotificationCenter';
import { canRoleAccessPage } from '@/lib/permissions';
import { useTranslation } from '@/lib/i18n';
import { Globe } from 'lucide-react';

export function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const { lang, toggleLanguage, t } = useTranslation();
  const [, setPermissionsVer] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setPermissionsVer((v) => v + 1);
    window.addEventListener('fiveg_chicken_permissions_updated', handleUpdate);
    return () => window.removeEventListener('fiveg_chicken_permissions_updated', handleUpdate);
  }, []);
  const {
    currentUser,
    logout,
    waiterSlipsCount,
    setWaiterSlipsCount,
    tableManagerOpen,
    setTableManagerOpen,
  } = useAppStore();

  const [tables, setTables] = useState<any[]>([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isChangeCredsOpen, setIsChangeCredsOpen] = useState(false);
  const [tabCounts, setTabCounts] = useState<{
    inventory: number;
    kds: number;
    barista: number;
    waiter: number;
  }>({ inventory: 0, kds: 0, barista: 0, waiter: 0 });

  const loadTables = () => {
    fetchApi('/menu/tables')
      .then(setTables)
      .catch(() => {});
  };

  useEffect(() => {
    loadTables();

    const socket = getSocket();
    const handleTablesUpdated = (updated: any[]) => {
      setTables(updated);
    };
    socket.on('tables:updated', handleTablesUpdated);

    const refreshSlipsCount = () => {
      fetchApi('/orders/waiter-slips')
        .then((slips) => {
          const unique = Array.isArray(slips)
            ? Array.from(new Set(slips.map((s: any) => s.id)))
            : [];
          setWaiterSlipsCount(unique.length);
        })
        .catch(() => {});
    };

    const canSeeSlips =
      currentUser?.role === 'CASHIER' || currentUser?.role === 'OWNER' || currentUser?.role === 'MANAGER';

    const refreshTabCounts = async () => {
      if (!currentUser) return;
      const r = String(currentUser.role || '').toUpperCase();
      const normRole = r === 'MAIN_STOREKEEPER' ? 'MANAGER' : r === 'KITCHEN_STOREKEEPER' ? 'HEAD_CHEF' : r;
      const isMgrOrOwner = normRole === 'OWNER' || normRole === 'MANAGER';
      const canKds = canRoleAccessPage(currentUser.role, 'kds');
      const canBarista = canRoleAccessPage(currentUser.role, 'barista');
      const canWaiter = canRoleAccessPage(currentUser.role, 'waiter');
      const canInv = canRoleAccessPage(currentUser.role, 'inventory');

      let invCount = 0;
      let kdsCount = 0;
      let baristaCount = 0;
      let waiterCount = 0;

      const jobs: Promise<void>[] = [];

      if (canInv) {
        jobs.push(
          Promise.all([
            fetchApi(`/inventory/alerts?role=${normRole}`).catch(() => []),
            isMgrOrOwner ? fetchApi('/inventory/stock-add-requests').catch(() => []) : Promise.resolve([]),
            isMgrOrOwner ? fetchApi('/inventory/wastage/requests').catch(() => []) : Promise.resolve([]),
            fetchApi(`/inventory/transfers?role=${normRole}`).catch(() => []),
          ]).then(([alerts, stockReqs, wasteReqs, transfers]) => {
            const alertCnt = Array.isArray(alerts) ? alerts.length : 0;
            const stockReqCnt = Array.isArray(stockReqs)
              ? stockReqs.filter((x: any) => x.status === 'PENDING').length
              : 0;
            const wasteReqCnt = Array.isArray(wasteReqs)
              ? wasteReqs.filter((x: any) => x.status === 'PENDING').length
              : 0;
            const transferCnt = Array.isArray(transfers)
              ? transfers.filter((t: any) => t.status === 'DISPATCHED').length
              : 0;
            invCount = alertCnt + stockReqCnt + wasteReqCnt + (normRole === 'HEAD_CHEF' ? transferCnt : 0);
          }),
        );
      }

      if (canKds || canBarista || canWaiter) {
        jobs.push(
          fetchApi('/orders?statuses=CONFIRMED,IN_PREPARATION,READY&limit=100')
            .then((orders) => {
              if (!Array.isArray(orders)) return;
              for (const o of orders) {
                const items = (o.items || []).filter((i: any) => i.status !== 'CANCELLED');
                if (canKds) {
                  const kItems = items.filter((i: any) => i.menuItem?.prepSection !== 'BAR_COFFEE');
                  if (kItems.some((i: any) => i.status === 'PENDING' || i.status === 'PREPARING')) {
                    kdsCount += 1;
                  }
                }
                if (canBarista) {
                  const bItems = items.filter((i: any) => i.menuItem?.prepSection === 'BAR_COFFEE');
                  if (bItems.some((i: any) => i.status === 'PENDING' || i.status === 'PREPARING')) {
                    baristaCount += 1;
                  }
                }
                if (canWaiter && o.status === 'READY') {
                  waiterCount += 1;
                }
              }
            })
            .catch(() => {}),
        );
      }

      await Promise.all(jobs);
      setTabCounts({ inventory: invCount, kds: kdsCount, barista: baristaCount, waiter: waiterCount });
    };

    if (canSeeSlips) {
      refreshSlipsCount();
      socket.on('waiter:new_order_note', refreshSlipsCount);
      socket.on('order:confirmed', refreshSlipsCount);
    }

    refreshTabCounts();
    const countsInterval = setInterval(() => {
      refreshTabCounts();
      if (canSeeSlips) refreshSlipsCount();
    }, 20000);
    window.addEventListener('fiveg_chicken_inapp_notification', refreshTabCounts);
    socket.on('order:updated', refreshTabCounts);
    socket.on('inventory:updated', refreshTabCounts);

    return () => {
      clearInterval(countsInterval);
      window.removeEventListener('fiveg_chicken_inapp_notification', refreshTabCounts);
      socket.off('order:updated', refreshTabCounts);
      socket.off('inventory:updated', refreshTabCounts);
      socket.off('tables:updated', handleTablesUpdated);
      if (canSeeSlips) {
        socket.off('waiter:new_order_note', refreshSlipsCount);
        socket.off('order:confirmed', refreshSlipsCount);
      }
    };
  }, [currentUser]);

  if (!currentUser) return null;

  const role = currentUser.role;
  const isOwnerOrManager = role === 'OWNER' || role === 'MANAGER';

  const handleLogout = () => {
    setProfileOpen(false);
    logout();
    router.replace('/login');
  };

  const navLinkClass = (path: string) => `
    flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer font-sans whitespace-nowrap ${
      pathname === path || pathname.startsWith(`${path}/`) || (path === '/dashboard' && pathname === '/profit')
        ? 'bg-emerald-600 text-white font-black shadow-xs'
        : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 font-semibold'
    }
  `;

  const allNavItems: Array<{ page: 'profit' | 'finance' | 'expenses' | 'suppliers' | 'payroll' | 'staff' | 'products' | 'inventory' | 'tables' | 'pos' | 'kds' | 'barista' | 'waiter'; path: string; label: string; icon: any }> = [
    { page: 'profit', path: '/dashboard', label: t('nav_profit'), icon: BarChart3 },
    { page: 'finance', path: '/finance', label: t('nav_finance'), icon: Scale },
    { page: 'expenses', path: '/expenses', label: t('nav_expenses'), icon: Wallet },
    { page: 'suppliers', path: '/suppliers', label: t('nav_suppliers'), icon: Truck },
    { page: 'payroll', path: '/payroll', label: t('nav_payroll'), icon: Banknote },
    { page: 'staff', path: '/staff', label: t('nav_staff'), icon: Users },
    { page: 'inventory', path: '/inventory', label: t('nav_stock'), icon: Boxes },
    { page: 'products', path: '/products', label: t('nav_menu'), icon: Utensils },
    { page: 'tables', path: '/tables', label: t('nav_tables'), icon: LayoutGrid },
    { page: 'pos', path: '/pos', label: t('nav_pos'), icon: MonitorCheck },
    { page: 'kds', path: '/kds', label: t('nav_kds'), icon: ChefHat },
    { page: 'barista', path: '/barista', label: t('nav_barista', 'Barista'), icon: Coffee },
    { page: 'waiter', path: '/waiter', label: t('nav_waiter'), icon: Smartphone },
  ];

  const allowedNavItems = allNavItems.filter((item) => canRoleAccessPage(role, item.page));
  // Use xl breakpoint for 5+ tabs so tablet viewports (md/lg) never overflow horizontally
  const useXlDesktopNav = allowedNavItems.length > 4;
  // The owner's 13 tabs need a little more room than xl
  const wideNav = allowedNavItems.length > 9;
  const inlineNavClass = wideNav ? 'hidden min-[1680px]:flex' : useXlDesktopNav ? 'hidden xl:flex' : 'hidden md:flex';
  const subNavClass = wideNav ? 'min-[1680px]:hidden' : useXlDesktopNav ? 'xl:hidden' : 'md:hidden';

  return (
    <>
      <header className="bg-white border-b border-stone-200/90 px-3 sm:px-6 py-2 sm:py-2.5 sticky top-0 z-40 text-stone-900 shadow-2xs font-sans w-full flex-shrink-0">
        <div className="flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          {/* Left: Brand Identity */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-shrink">
            <FiveGChickenLogo variant="navbar" />
          </div>

          {/* Center: ROLE STATION OR OWNER/MANAGER TABS (xl+ when >4 items, md+ when <=4 items) */}
          <div className={`${inlineNavClass} items-center min-w-0`}>
            {allowedNavItems.length > 0 && (
              <nav className="flex items-center gap-1 bg-stone-100 border border-stone-200 p-1 rounded-full">
                {allowedNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.path || pathname.startsWith(`${item.path}/`) || (item.path === '/dashboard' && pathname === '/profit');
                  const badgeCount =
                    item.page === 'inventory'
                      ? tabCounts.inventory
                      : item.page === 'pos'
                      ? waiterSlipsCount
                      : item.page === 'kds'
                      ? tabCounts.kds
                      : item.page === 'barista'
                      ? tabCounts.barista
                      : item.page === 'waiter'
                      ? tabCounts.waiter
                      : 0;
                  return (
                    <Link key={item.path} href={item.path} className={navLinkClass(item.path)}>
                      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{item.label}</span>
                      {badgeCount > 0 && (
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.2 rounded-full tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : item.page === 'inventory'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {badgeCount > 99 ? '99+' : badgeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            )}
          </div>

          {/* Right: Notification Center, Language Switcher & Profile Pill */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
            {/* Realtime Notification Center */}
            <NotificationCenter />

            {/* Language Switcher Pill (Amharic / English) */}
            <button
              type="button"
              onClick={toggleLanguage}
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-full text-xs font-black text-stone-800 transition shadow-2xs cursor-pointer active:scale-95 whitespace-nowrap"
              title={lang === 'en' ? 'ወደ አማርኛ ቀይር (Switch to Amharic)' : 'Switch to English'}
            >
              <Globe className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
              <span className="sm:hidden">{lang === 'en' ? 'አማ' : 'EN'}</span>
              <span className="hidden sm:inline">{lang === 'en' ? '🇪🇹 አማ' : '🇬🇧 EN'}</span>
            </button>

            {/* User Profile Pill matching reference */}
            <div className="relative">
              <button
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-full shadow-xs transition cursor-pointer text-stone-900 font-sans"
                title="View active session"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.name}
                    className="w-6 h-6 rounded-full object-cover ring-1 ring-emerald-500/40 flex-shrink-0"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-800 font-bold flex items-center justify-center text-[10px] ring-1 ring-emerald-500/40 flex-shrink-0">
                    {currentUser.name?.slice(0, 2).toUpperCase() || 'ST'}
                  </div>
                )}
                <span className="text-xs font-bold text-stone-900 truncate max-w-[56px] sm:max-w-[90px]">
                  {currentUser.name.split(' ')[0]}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-stone-400 transition-transform duration-200 flex-shrink-0 ${profileOpen ? 'rotate-180' : ''}`} />
              </button>

              {profileOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-transparent"
                    onClick={() => setProfileOpen(false)}
                  />

                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-stone-200 p-3.5 z-50 text-stone-900 animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center gap-3 pb-3 border-b border-stone-200">
                      {currentUser.avatarUrl ? (
                        <img
                          src={currentUser.avatarUrl}
                          alt={currentUser.name}
                          className="w-10 h-10 rounded-full object-cover ring-2 ring-emerald-500/30"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-800 font-bold flex items-center justify-center text-sm ring-2 ring-emerald-500/30">
                          {currentUser.name?.slice(0, 2).toUpperCase() || 'ST'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-stone-900 truncate">
                          {currentUser.name}
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                          {currentUser.role.replace(/_/g, ' ')}
                        </div>
                        {currentUser.employeeCode && (
                          <div className="text-[10px] font-mono text-stone-500">
                            ID: {currentUser.employeeCode}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 space-y-1">
                      {/* Change PIN / Password button */}
                      <button
                        onClick={() => {
                          setProfileOpen(false);
                          setIsChangeCredsOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-stone-700 hover:text-stone-900 hover:bg-stone-50 rounded-xl transition cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{t('nav_change_creds')}</span>
                      </button>

                      {/* Sign Out Button */}
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-black text-white bg-[#C11221] hover:bg-[#A30F1C] rounded-xl transition cursor-pointer shadow-xs"
                      >
                        <LogOut className="w-3.5 h-3.5 text-white stroke-[2.5]" />
                        <span>{t('nav_logout')}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* DYNAMIC ROLE STATION RESPONSIVE SUB-NAVBAR (Mobile + Tablet when inline nav is collapsed) */}
        {allowedNavItems.length > 1 && (
          <div className={`${subNavClass} flex flex-wrap items-center gap-1.5 pt-2 pb-0.5 border-t border-stone-200 mt-2`}>
            {allowedNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.path || pathname.startsWith(`${item.path}/`) || (item.path === '/dashboard' && pathname === '/profit');
              const badgeCount =
                item.page === 'inventory'
                  ? tabCounts.inventory
                  : item.page === 'pos'
                  ? waiterSlipsCount
                  : item.page === 'kds'
                  ? tabCounts.kds
                  : item.page === 'barista'
                  ? tabCounts.barista
                  : item.page === 'waiter'
                  ? tabCounts.waiter
                  : 0;
              return (
                <Link
                  key={item.path}
                  href={item.path}
                  className={`flex-shrink-0 flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-xs font-black'
                      : 'bg-stone-100 border border-stone-200 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 flex-shrink-0" />
                  <span>{item.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className={`text-[10px] font-black px-1.5 py-0.2 rounded-full tabular-nums ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : item.page === 'inventory'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </header>

      {/* Tables Floor Plan Modal */}
      <TablePlanModal
        isOpen={tableManagerOpen}
        onClose={() => setTableManagerOpen(false)}
        tables={tables}
        onTablesUpdated={setTables}
      />

      {/* Employee Self-Service Change PIN / Password Modal */}
      <ChangeCredentialsModal
        isOpen={isChangeCredsOpen}
        onClose={() => setIsChangeCredsOpen(false)}
      />
    </>
  );
}
