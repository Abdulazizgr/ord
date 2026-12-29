export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  isActive: boolean;
  bought: number;
  paid: number;
  owed: number;
}

export interface Purchase {
  id: string;
  number: string;
  date: string;
  /** Empty when it was bought without a supplier */
  supplier: { id: string; name: string } | null;
  store: 'MAIN_STORE' | 'KITCHEN_STORE';
  total: number;
  due: number;
  note: string | null;
  recordedByName: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  canChange: boolean;
  items: { id: string; name: string; quantity: number; unit: string; unitPrice: number; total: number }[];
}

export interface Payment {
  id: string;
  date: string;
  amount: number;
  withPurchase: boolean;
  note: string | null;
  recordedByName: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Only the owner sees where the money came from */
  sources: { dailyCash: number; company: number } | null;
  canChange: boolean;
}

export interface SupplierProfile extends Supplier {
  notes: string | null;
  openingBalance: number;
  purchases: Purchase[];
  payments: Payment[];
}
