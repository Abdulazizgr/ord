import { canRoleAccessPage } from '@/lib/permissions';

export type UserRole =
  | 'OWNER'
  | 'MANAGER'
  | 'CASHIER'
  | 'WAITER'
  | 'KITCHEN_STAFF'
  | 'BARISTA'
  | 'MAIN_STOREKEEPER'
  | 'KITCHEN_STOREKEEPER'
  | 'HEAD_CHEF';

export interface RouteConfig {
  path: string;
  label: string;
  allowedRoles: UserRole[];
  icon: string;
  badge?: string;
}

export const STATION_ROUTES: RouteConfig[] = [
  {
    path: '/dashboard',
    label: 'Analytics & Profit',
    allowedRoles: ['OWNER'], // Strictly restricted to OWNER by default; Manager cannot see financial profit
    icon: 'BarChart3',
  },
  {
    path: '/profit',
    label: 'Profit & Margins',
    allowedRoles: ['OWNER'],
    icon: 'BarChart3',
  },
  {
    path: '/finance',
    label: 'Finance',
    allowedRoles: ['OWNER'],
    icon: 'Scale',
  },
  {
    path: '/expenses',
    label: 'Expenses',
    allowedRoles: ['OWNER', 'MANAGER'],
    icon: 'Wallet',
  },
  {
    path: '/suppliers',
    label: 'Suppliers',
    allowedRoles: ['OWNER', 'MANAGER'],
    icon: 'Truck',
  },
  {
    path: '/payroll',
    label: 'Payroll',
    allowedRoles: ['OWNER'],
    icon: 'Banknote',
  },
  {
    path: '/pos',
    label: 'POS Cashier',
    allowedRoles: ['CASHIER', 'OWNER', 'MANAGER'],
    icon: 'MonitorCheck',
  },
  {
    path: '/waiter',
    label: 'Waiter Order Pad',
    allowedRoles: ['WAITER', 'OWNER', 'MANAGER'],
    icon: 'Smartphone',
  },
  {
    path: '/kds',
    label: 'Kitchen Display',
    allowedRoles: ['KITCHEN_STAFF', 'HEAD_CHEF', 'KITCHEN_STOREKEEPER', 'OWNER', 'MANAGER'],
    icon: 'ChefHat',
  },
  {
    path: '/barista',
    label: 'Barista Display',
    allowedRoles: ['BARISTA', 'HEAD_CHEF', 'OWNER', 'MANAGER'],
    icon: 'Coffee',
  },
  {
    path: '/inventory',
    label: 'Dual Inventory & Recipes',
    allowedRoles: ['MAIN_STOREKEEPER', 'KITCHEN_STOREKEEPER', 'HEAD_CHEF', 'OWNER', 'MANAGER'],
    icon: 'Boxes',
  },
  {
    path: '/products',
    label: 'Menu Studio',
    allowedRoles: ['OWNER', 'MANAGER', 'HEAD_CHEF'],
    icon: 'Utensils',
  },
  {
    path: '/tables',
    label: 'Tables Floor Plan',
    allowedRoles: ['OWNER', 'MANAGER'],
    icon: 'LayoutGrid',
  },
  {
    path: '/staff',
    label: 'Staff & Security',
    allowedRoles: ['OWNER', 'MANAGER'],
    icon: 'Users',
  },
];

export function getDefaultRouteForRole(role?: UserRole | null): string {
  if (!role) return '/login';
  switch (role) {
    case 'WAITER':
      return '/waiter';
    case 'CASHIER':
      return '/pos';
    case 'KITCHEN_STAFF':
    case 'HEAD_CHEF':
      return '/kds';
    case 'BARISTA':
      return '/barista';
    case 'MAIN_STOREKEEPER':
    case 'KITCHEN_STOREKEEPER':
      return '/inventory';
    case 'MANAGER':
      return '/waiter';
    case 'OWNER':
    default:
      return '/dashboard';
  }
}

export function isRouteAllowed(path: string, role?: UserRole | null): boolean {
  if (!role) return false;
  // If user is OWNER, allow all station routes
  if (role === 'OWNER') return true;

  // Dynamic role permission check configured by Owner in Staff Management
  if (path === '/dashboard' || path.startsWith('/dashboard/') || path === '/profit' || path.startsWith('/profit/')) {
    return canRoleAccessPage(role, 'profit');
  }
  if (path === '/finance' || path.startsWith('/finance/')) {
    return canRoleAccessPage(role, 'finance');
  }
  if (path === '/expenses' || path.startsWith('/expenses/')) {
    return canRoleAccessPage(role, 'expenses');
  }
  if (path === '/suppliers' || path.startsWith('/suppliers/')) {
    return canRoleAccessPage(role, 'suppliers');
  }
  if (path === '/payroll' || path.startsWith('/payroll/')) {
    return canRoleAccessPage(role, 'payroll');
  }
  if (path === '/staff' || path.startsWith('/staff/')) {
    return canRoleAccessPage(role, 'staff');
  }
  if (path === '/inventory' || path.startsWith('/inventory/')) {
    return canRoleAccessPage(role, 'inventory');
  }
  if (path === '/products' || path.startsWith('/products/')) {
    return canRoleAccessPage(role, 'products');
  }
  if (path === '/tables' || path.startsWith('/tables/')) {
    return canRoleAccessPage(role, 'tables');
  }
  if (path === '/pos' || path.startsWith('/pos/')) {
    return canRoleAccessPage(role, 'pos');
  }
  if (path === '/kds' || path.startsWith('/kds/')) {
    return canRoleAccessPage(role, 'kds');
  }
  if (path === '/barista' || path.startsWith('/barista/')) {
    return canRoleAccessPage(role, 'barista');
  }
  if (path === '/waiter' || path.startsWith('/waiter/')) {
    return canRoleAccessPage(role, 'waiter');
  }

  const matchedRoute = STATION_ROUTES.find(
    (r) => path === r.path || path.startsWith(r.path + '/')
  );

  if (!matchedRoute) return true; // public or unmapped route
  return matchedRoute.allowedRoles.includes(role);
}

export function getAllowedRoutesForRole(role?: UserRole | null): RouteConfig[] {
  if (!role) return [];
  return STATION_ROUTES.filter((route) => isRouteAllowed(route.path, role));
}
