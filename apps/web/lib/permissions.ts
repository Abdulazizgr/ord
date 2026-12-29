export type AppRole =
  | 'OWNER'
  | 'MANAGER'
  | 'CASHIER'
  | 'WAITER'
  | 'HEAD_CHEF'
  | 'KITCHEN_STAFF'
  | 'BARISTA'
  | 'MAIN_STOREKEEPER'
  | 'KITCHEN_STOREKEEPER'
  | string;

export type AppPage =
  | 'profit'
  | 'finance'
  | 'expenses'
  | 'suppliers'
  | 'payroll'
  | 'staff'
  | 'products'
  | 'inventory'
  | 'tables'
  | 'pos'
  | 'kds'
  | 'barista'
  | 'waiter';

export type AppCapability =
  | 'cancel_orders'
  | 'apply_discounts'
  | 'adjust_stock'
  | 'reset_pins';

export interface RoleConfig {
  label: string;
  pages: AppPage[];
  capabilities: AppCapability[];
  description?: string;
  isCustom?: boolean;
}

export const DEFAULT_ROLE_PERMISSIONS: Record<string, RoleConfig> = {
  OWNER: {
    label: 'Owner',
    description: 'Universal administrative authority, financial profit analytics, and system settings',
    pages: ['profit', 'finance', 'expenses', 'suppliers', 'payroll', 'staff', 'products', 'inventory', 'tables', 'pos', 'kds', 'barista', 'waiter'],
    capabilities: ['cancel_orders', 'apply_discounts', 'adjust_stock', 'reset_pins'],
  },
  MANAGER: {
    label: 'Manager (Main Storekeeper)',
    description: 'Operations manager & Main Storekeeper. Floor supervision, bulk warehouse stock, purchasing, and transfer dispatching',
    pages: ['staff', 'products', 'inventory', 'tables', 'pos', 'kds', 'barista', 'waiter'],
    capabilities: ['cancel_orders', 'apply_discounts', 'adjust_stock', 'reset_pins'],
  },
  HEAD_CHEF: {
    label: 'Head Chef (Kitchen Storekeeper)',
    description: 'Head chef & Kitchen Storekeeper. Kitchen display oversight, recipe studio, kitchen store requisitions, and inventory',
    pages: ['kds', 'barista', 'products', 'inventory'],
    capabilities: ['adjust_stock'],
  },
  CASHIER: {
    label: 'Cashier',
    description: 'POS terminal checkout, orders confirmation, payment settlement, and customer billing',
    pages: ['pos'],
    capabilities: ['apply_discounts'],
  },
  WAITER: {
    label: 'Waiter',
    description: 'Floor ordering pad, real-time ticket tracker, and table plate serving',
    pages: ['waiter'],
    capabilities: [],
  },
  MAIN_STOREKEEPER: {
    label: 'Manager (Main Storekeeper)',
    description: 'Main Storekeeper duties (managed by Operations Manager)',
    pages: ['inventory', 'products'],
    capabilities: ['adjust_stock'],
  },
  KITCHEN_STOREKEEPER: {
    label: 'Head Chef (Kitchen Storekeeper)',
    description: 'Kitchen Storekeeper duties (managed by Head Chef)',
    pages: ['inventory', 'kds', 'products'],
    capabilities: ['adjust_stock'],
  },
  KITCHEN_STAFF: {
    label: 'Kitchen Line Cook',
    description: 'Kitchen preparation and live order status updates',
    pages: ['kds'],
    capabilities: [],
  },
  BARISTA: {
    label: 'Barista (Coffee & Drinks)',
    description: 'Visual picture & number display for coffee, tea, juices, and drinks',
    pages: ['barista'],
    capabilities: [],
  },
};

import { fetchApi } from '@/lib/api';

const STORAGE_KEY = 'fiveg_chicken_role_permissions';

let inMemoryPermissions: Record<string, RoleConfig> | null = null;

export function getRolePermissions(): Record<string, RoleConfig> {
  if (inMemoryPermissions) return inMemoryPermissions;
  if (typeof window === 'undefined') return DEFAULT_ROLE_PERMISSIONS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ROLE_PERMISSIONS;
    const parsed = JSON.parse(raw);
    inMemoryPermissions = { ...DEFAULT_ROLE_PERMISSIONS, ...parsed };
    return inMemoryPermissions;
  } catch {
    return DEFAULT_ROLE_PERMISSIONS;
  }
}

export function setLocalRolePermissions(permissions: Record<string, RoleConfig>) {
  inMemoryPermissions = {
    ...permissions,
    OWNER: DEFAULT_ROLE_PERMISSIONS.OWNER,
  };
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inMemoryPermissions));
    window.dispatchEvent(new Event('fiveg_chicken_permissions_updated'));
  }
}

export async function fetchServerRolePermissions(): Promise<Record<string, RoleConfig>> {
  try {
    const data = await fetchApi('/users/permissions');
    if (data && typeof data === 'object') {
      setLocalRolePermissions(data);
      return inMemoryPermissions || DEFAULT_ROLE_PERMISSIONS;
    }
  } catch (e) {
    // Fallback to local
  }
  return getRolePermissions();
}

export async function saveRolePermissions(permissions: Record<string, RoleConfig>) {
  setLocalRolePermissions(permissions);
  try {
    await fetchApi('/users/permissions', {
      method: 'PATCH',
      body: JSON.stringify({ permissions }),
    });
  } catch (e) {
    console.error('Failed to sync permissions to server:', e);
  }
}

export function canRoleAccessPage(role: string | undefined, page: AppPage): boolean {
  if (!role) return false;
  const normRole = role.toUpperCase();
  if (normRole === 'OWNER') return true;
  // Profit, finance and payroll are for the owner only, matching the rule on the server, and cannot be changed in Staff
  if (page === 'profit' || page === 'finance' || page === 'payroll') return false;
  // Expenses and suppliers are for the owner and the manager only, also matching the server
  if (page === 'expenses' || page === 'suppliers') return normRole === 'MANAGER';
  const perms = getRolePermissions();
  const config = perms[normRole];
  if (!config) return false;
  return config.pages.includes(page);
}

export function canRolePerformAction(role: string | undefined, cap: AppCapability): boolean {
  if (!role) return false;
  const normRole = role.toUpperCase();
  if (normRole === 'OWNER') return true;
  const perms = getRolePermissions();
  const config = perms[normRole];
  if (!config) return false;
  return config.capabilities.includes(cap);
}
