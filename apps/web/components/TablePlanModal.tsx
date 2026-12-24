'use client';

import React, { useState, useEffect } from 'react';
import { useAppStore } from '@/lib/store';
import { fetchApi, getSocket } from '@/lib/api';
import {
  X,
  Users,
  CheckCircle,
  Plus,
  Trash2,
  Edit3,
  Save,
  Settings2,
  AlertCircle,
  LayoutGrid,
  Check,
  Loader2
} from 'lucide-react';
import { Button, Badge, Input } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import { useModalBackHandler } from '@/lib/useModalBackHandler';
import { useCenterActiveTab } from '@/lib/useCenterActiveTab';

interface TablePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  tables: any[];
  selectedTable?: string;
  onSelectTable?: (tableNumber: string, tableObj?: any) => void;
  onTablesUpdated?: (tables: any[]) => void;
}

export function TablePlanModal({
  isOpen,
  onClose,
  tables: initialTables,
  selectedTable,
  onSelectTable,
  onTablesUpdated,
}: TablePlanModalProps) {
  const { t } = useTranslation();
  useModalBackHandler(isOpen, onClose);
  const { currentUser } = useAppStore();
  const [tablesList, setTablesList] = useState<any[]>(initialTables || []);
  const [activeTab, setActiveTab] = useState<'floor' | 'manage'>('floor');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AVAILABLE' | 'OCCUPIED' | 'RESERVED'>('ALL');
  const filterTabsRef = useCenterActiveTab(statusFilter);

  // Form states for Add / Edit
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [tableNumber, setTableNumber] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [status, setStatus] = useState<'AVAILABLE' | 'RESERVED'>('AVAILABLE');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [tableToDelete, setTableToDelete] = useState<any | null>(null);
  const [deletingTable, setDeletingTable] = useState(false);

  const isOwnerOrManager = currentUser?.role === 'OWNER' || currentUser?.role === 'MANAGER';

  useEffect(() => {
    setTablesList(initialTables || []);
  }, [initialTables]);

  // Real-time table updates via Socket.IO
  useEffect(() => {
    const socket = getSocket();
    const handleTablesUpdate = (updatedTables: any[]) => {
      setTablesList(updatedTables);
      if (onTablesUpdated) onTablesUpdated(updatedTables);
    };

    socket.on('tables:updated', handleTablesUpdate);
    return () => {
      socket.off('tables:updated', handleTablesUpdate);
    };
  }, [onTablesUpdated]);

  if (!isOpen) return null;

  const refreshTables = async () => {
    try {
      const refreshed = await fetchApi('/menu/tables');
      setTablesList(refreshed);
      if (onTablesUpdated) onTablesUpdated(refreshed);
    } catch (e) {}
  };

  const handleStartAdd = () => {
    setEditingTableId(null);
    setTableNumber('');
    setCapacity('4');
    setStatus('AVAILABLE');
    setShowAddForm(true);
    setError(null);
    setSuccessMsg(null);
  };

  const handleStartEdit = (tbl: any) => {
    setShowAddForm(false);
    setEditingTableId(tbl.id);
    setTableNumber(tbl.tableNumber);
    setCapacity(String(tbl.capacity));
    setStatus(tbl.status === 'RESERVED' ? 'RESERVED' : 'AVAILABLE');
    setError(null);
    setSuccessMsg(null);
  };

  const handleCancelForm = () => {
    setEditingTableId(null);
    setShowAddForm(false);
    setError(null);
  };

  const handleSaveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim()) {
      setError('Please provide a table number or name.');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      if (editingTableId) {
        await fetchApi(`/menu/tables/${editingTableId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            tableNumber: tableNumber.trim(),
            capacity: parseInt(capacity, 10) || 4,
            status,
          }),
        });
        setSuccessMsg(`Table ${tableNumber} updated successfully.`);
      } else {
        await fetchApi('/menu/tables', {
          method: 'POST',
          body: JSON.stringify({
            tableNumber: tableNumber.trim(),
            capacity: parseInt(capacity, 10) || 4,
            status,
          }),
        });
        setSuccessMsg(`Table ${tableNumber} created successfully.`);
      }

      handleCancelForm();
      await refreshTables();
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Failed to save table.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTable = (tbl: any) => {
    if (tbl.orders && tbl.orders.length > 0) {
      setError(`Cannot delete Table ${tbl.tableNumber} while it has an active dining bill.`);
      return;
    }
    setTableToDelete(tbl);
  };

  const confirmDeleteTable = async () => {
    if (!tableToDelete || deletingTable) return;
    setDeletingTable(true);
    try {
      await fetchApi(`/menu/tables/${tableToDelete.id}`, { method: 'DELETE' });
      setSuccessMsg(`Table ${tableToDelete.tableNumber} deleted.`);
      setTableToDelete(null);
      await refreshTables();
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setError(err.message || 'Failed to delete table.');
    } finally {
      setDeletingTable(false);
    }
  };

  const filteredTables = tablesList.filter((tbl) => {
    const isOccupied = tbl.status === 'OCCUPIED';
    if (statusFilter === 'AVAILABLE') return tbl.status === 'AVAILABLE';
    if (statusFilter === 'OCCUPIED') return isOccupied;
    if (statusFilter === 'RESERVED') return tbl.status === 'RESERVED';
    return true;
  });

  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white text-stone-900 rounded-[32px] max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-stone-200 my-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-stone-200">
          <div>
            <h3 className="text-base sm:text-lg font-black text-stone-900 flex items-center gap-2">
              <LayoutGrid className="w-5 h-5 text-emerald-600" />
              <span>{t('tables_title')}</span>
            </h3>
            <p className="text-xs text-stone-500 font-medium mt-0.5">
              {t('tables_subtitle')}
            </p>
          </div>
          <Button
            variant="secondary"
            size="icon-sm"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Tab Toggle for Owner/Manager */}
        {isOwnerOrManager && (
          <div className="flex items-center justify-between mb-4 bg-stone-100 p-1.5 rounded-2xl border border-stone-200">
            <div className="flex items-center gap-1">
              <Button
                variant={activeTab === 'floor' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => {
                  setActiveTab('floor');
                  handleCancelForm();
                }}
              >
                {t('tables_floor_view')}
              </Button>
              <Button
                variant={activeTab === 'manage' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setActiveTab('manage')}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{t('tables_manage_tables')} ({tablesList.length})</span>
              </Button>
            </div>

            {activeTab === 'manage' && !showAddForm && (
              <Button
                variant="primary"
                size="sm"
                onClick={handleStartAdd}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('tables_add_table')}</span>
              </Button>
            )}
          </div>
        )}

        {/* Alerts & Feedback */}
        {error && (
          <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-semibold flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="mb-4 p-3 bg-emerald-950/40 border border-emerald-500/40 text-emerald-300 rounded-2xl text-xs font-semibold flex items-center gap-2">
            <CheckCircle className="w-4 h-4 flex-shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* ADD / EDIT FORM (For Owner / Manager) */}
        {(showAddForm || editingTableId) && (
          <form
            onSubmit={handleSaveTable}
            className="mb-5 p-4 bg-stone-50 border border-stone-200 rounded-2xl space-y-3"
          >
            <div className="text-xs font-bold text-stone-900 uppercase tracking-wider flex items-center justify-between">
              <span>{editingTableId ? 'Edit Dining Table' : 'Add New Dining Table'}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={handleCancelForm}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  Table Number / Zone
                </label>
                <Input
                  type="text"
                  placeholder="e.g. T05 - Balcony"
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  Seating Capacity
                </label>
                <Input
                  type="number"
                  min="1"
                  max="50"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-stone-600 uppercase mb-1">
                  Initial Status
                </label>
                <select
                  value={status}
                  onChange={(e: any) => setStatus(e.target.value)}
                  className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-600"
                >
                  <option value="AVAILABLE" className="bg-white text-stone-900">Available</option>
                  <option value="RESERVED" className="bg-white text-stone-900">Reserved</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCancelForm}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={loading}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{loading ? 'Saving...' : editingTableId ? 'Update Table' : 'Create Table'}</span>
              </Button>
            </div>
          </form>
        )}

        {/* Status Filters Bar */}
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3 text-xs font-semibold">
          <div ref={filterTabsRef} className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar">
            {(['ALL', 'AVAILABLE', 'OCCUPIED', 'RESERVED'] as const).map((s) => (
              <Button
                key={s}
                data-active={statusFilter === s ? 'true' : 'false'}
                variant={statusFilter === s ? 'success' : 'secondary'}
                size="sm"
                onClick={() => setStatusFilter(s)}
                className="text-[11px] flex-shrink-0"
              >
                {s === 'ALL'
                  ? `${t('common_all', 'All')} (${tablesList.length})`
                  : s === 'AVAILABLE'
                  ? t('tables_open', 'Open')
                  : s === 'OCCUPIED'
                  ? t('tables_seated', 'Seated')
                  : t('tables_reserved', 'Reserved')}
              </Button>
            ))}
          </div>

          <div className="hidden sm:flex items-center gap-3 text-[11px]">
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <span className="text-stone-600">{t('tables_open', 'Open')}</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              <span className="text-stone-600">{t('tables_seated', 'Occupied')}</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
              <span className="text-stone-600">{t('tables_reserved', 'Reserved')}</span>
            </div>
          </div>
        </div>

        {/* Table Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[58vh] overflow-y-auto pr-1 pt-1">
          {filteredTables.map((tableItem) => {
            const isOccupied = tableItem.status === 'OCCUPIED';
            const hasActiveOrder = isOccupied && tableItem.orders && tableItem.orders.length > 0;
            const isReserved = tableItem.status === 'RESERVED';
            const isAvailable = tableItem.status === 'AVAILABLE';
            // Only genuinely available tables can show as selected for a new order
            const isSelected = selectedTable === tableItem.tableNumber && isAvailable;

            const [code, ...zoneParts] = tableItem.tableNumber.split(' - ');
            const zoneName = zoneParts.join(' - ');

            return (
              <div
                key={tableItem.id}
                onClick={() => {
                  if (activeTab === 'floor' && onSelectTable) {
                    if (isReserved) {
                      setError(`Table "${tableItem.tableNumber}" is currently reserved. Please select an available Open table.`);
                      return;
                    }
                    if (isOccupied) {
                      setError(`Table "${tableItem.tableNumber}" is currently seated with an active bill. Cashier must settle the bill to free this table before a new order can be placed.`);
                      return;
                    }
                    onSelectTable(tableItem.tableNumber, tableItem);
                    onClose();
                  }
                }}
                className={`p-3.5 rounded-2xl border transition relative flex flex-col justify-between ${
                  isSelected
                    ? 'border-emerald-600 ring-2 ring-emerald-500/30 bg-emerald-50/50 cursor-pointer'
                    : isOccupied
                    ? 'bg-amber-50/40 border-amber-300 hover:border-amber-500 cursor-pointer hover:scale-[1.01] active:scale-[0.98]'
                    : isReserved
                    ? 'bg-purple-50/30 border-purple-200 cursor-not-allowed opacity-80'
                    : 'bg-stone-50 border-stone-200 hover:border-emerald-500 cursor-pointer hover:scale-[1.02] active:scale-[0.98]'
                }`}
              >
                {/* Floating Corner Selection Badge (Separated from header content) */}
                {isSelected && (
                  <div className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-emerald-600 text-white shadow-xs flex items-center justify-center ring-2 ring-white z-10">
                    <Check className="w-3 h-3 stroke-[3]" />
                  </div>
                )}

                {/* Header: Table Title & Status Badge cleanly spaced */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-heading font-black text-sm text-stone-900 leading-tight">
                        {code || tableItem.tableNumber}
                      </span>
                      {zoneName && (
                        <span className="text-[11px] font-semibold text-stone-600 bg-stone-100 px-1.5 py-0.5 rounded-md">
                          {zoneName}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Status Badge */}
                  <Badge
                    variant={isOccupied ? 'amber' : isReserved ? 'purple' : 'success'}
                    className="flex-shrink-0"
                  >
                    {isOccupied ? t('tables_seated') : isReserved ? t('tables_reserved') : t('tables_open')}
                  </Badge>
                </div>

                {/* Capacity */}
                <div className="flex items-center gap-1.5 text-xs text-stone-500 mb-2">
                  <Users className="w-3.5 h-3.5 text-stone-500" />
                  <span>{t('tables_capacity')}: {tableItem.capacity} {t('tables_seats')}</span>
                </div>

                {/* Active Order Summary if Seated */}
                {isOccupied && (
                  <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1 text-[11px] font-bold border-t border-amber-500/20 pt-1.5 mb-2 text-amber-800">
                    <span className="truncate">
                      {hasActiveOrder
                        ? `Active: #${String(tableItem.orders[0].orderNumber).replace(/^#+/, '')} • ${Number(tableItem.orders[0].totalAmount).toFixed(2)} ETB`
                        : 'Occupied'}
                    </span>
                    <div className="flex items-center gap-1 shrink-0 self-end xs:self-auto">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-amber-200/90 text-amber-950 whitespace-nowrap shadow-2xs">
                        {hasActiveOrder && tableItem.orders[0].status === 'DRAFT_NOTE'
                          ? t('tables_edit_note', 'Edit Note')
                          : t('tables_add_order', 'Add Order')}
                      </span>
                      {isOwnerOrManager && (
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            try {
                              await fetchApi(`/menu/tables/${tableItem.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'AVAILABLE' }),
                              });
                              setSuccessMsg(`Table ${tableItem.tableNumber} is now Open.`);
                              await refreshTables();
                              setTimeout(() => setSuccessMsg(null), 2500);
                            } catch (err: any) {
                              setError(err.message || 'Failed to release table');
                            }
                          }}
                          className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-100 hover:bg-emerald-600 hover:text-white text-amber-900 transition flex-shrink-0 cursor-pointer"
                          title="Clear table and set to Open"
                        >
                          {t('tables_free', 'Free')}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Owner / Manager Action Bar in Manage Mode */}
                {isOwnerOrManager && activeTab === 'manage' && (
                  <div className="flex items-center justify-end gap-1 pt-2 border-t border-stone-200 mt-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartEdit(tableItem);
                      }}
                      title="Edit Table"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={hasActiveOrder}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteTable(tableItem);
                      }}
                      className="text-stone-500 hover:text-[#C11221]"
                      title={hasActiveOrder ? 'Cannot delete table with active order' : 'Delete Table'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {filteredTables.length === 0 && (
          <div className="py-12 text-center text-xs text-zinc-500">
            No tables match the selected filter.
          </div>
        )}
      </div>

      {/* Confirmation Modal for Table Deletion */}
      {tableToDelete && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white border border-stone-200/90 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <Trash2 className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-base font-black text-stone-900">Delete Table</h3>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                Are you sure you want to delete table <strong className="text-stone-800 font-bold">&quot;{tableToDelete.tableNumber}&quot;</strong>? This action will remove it from the floor plan.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingTable}
                onClick={() => setTableToDelete(null)}
                className="px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingTable}
                onClick={confirmDeleteTable}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-black text-xs transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {deletingTable && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deletingTable ? 'Deleting...' : 'Delete Table'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
