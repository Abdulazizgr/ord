export interface Category {
  id: string;
  name: string;
  code: string | null;
}

export interface ExpenseRow {
  id: string;
  /** Everything except EXPENSE is recorded automatically by another page */
  type: 'EXPENSE' | 'STOCK' | 'SUPPLIER' | 'SALARY';
  title: string;
  category: string;
  note: string | null;
  date: string;
  amount: number;
  dailyCash: number;
  company: number;
  recordedByName: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Set when the money went to a supplier */
  supplierId: string | null;
  /** Set for salaries, and only for the owner */
  payrollMonth: string | null;
  canChange: boolean;
}

export interface CashDay {
  date: string;
  cashSales: number;
  paidOut: number;
  toCollect: number;
  cashTips: number;
  mobile: number;
  bank: number;
}
