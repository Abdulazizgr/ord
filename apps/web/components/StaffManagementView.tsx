'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAppStore } from '@/lib/store';
import { fetchApi } from '@/lib/api';
import {
  Users,
  UserPlus,
  KeyRound,
  ShieldAlert,
  Search,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Eye,
  EyeOff,
  Copy,
  Check,
  Edit2,
  Lock,
  Power,
  RotateCcw,
  Sparkles,
  Info,
  ShieldCheck,
  Smartphone,
  ChefHat,
  Coffee,
  MonitorCheck,
  Boxes,
  LayoutGrid,
  Utensils,
  X,
  Trash2,
  UserX,
  UserCheck,
  Ban,
  SlidersHorizontal,
  CheckSquare,
  Square,
  Loader2,
  Plus,
  Banknote,
  Phone,
} from 'lucide-react';
import { StaffAvatarUploader, AVATAR_PRESETS } from './StaffAvatarUploader';
import { Button, Badge, Input, Card, CardGridSkeleton, TopRefreshBar } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import { EmployeeForm, LoginForm, NO_LOGIN, SalaryForm } from '@/components/staff/StaffForms';
import { dayKey, fmt, send, toNumber, useDialogBack } from '@/components/finance/shared';
import { useCenterActiveTab } from '@/lib/useCenterActiveTab';
import {
  AppRole,
  AppPage,
  AppCapability,
  RoleConfig,
  getRolePermissions,
  fetchServerRolePermissions,
  saveRolePermissions,
  DEFAULT_ROLE_PERMISSIONS,
} from '@/lib/permissions';

interface StaffMember {
  id: string;
  name: string;
  employeeCode: string;
  email: string;
  role: string;
  pinCode: string;
  isActive: boolean;
  avatarUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: {
    ordersCreated: number;
    ordersWaitered: number;
    shifts: number;
  };
  // From /employees. Salary details are sent to the owner only.
  jobTitle?: string | null;
  phone?: string | null;
  salary?: number | null;
  startedOn?: string;
}

interface ResetRequest {
  id: string;
  userId: string;
  user?: StaffMember;
  status: 'PENDING' | 'RESOLVED' | 'DISMISSED';
  requestedAt: string;
  note?: string;
  role?: string;
  employeeCode?: string;
  employeeName?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  generatedCredential?: string;
  credentialType?: 'PIN' | 'PASSWORD';
}

const BUILTIN_ROLE_ICONS: Record<string, any> = {
  OWNER: ShieldCheck,
  MANAGER: LayoutGrid,
  CASHIER: MonitorCheck,
  WAITER: Smartphone,
  HEAD_CHEF: ChefHat,
  KITCHEN_STAFF: ChefHat,
  BARISTA: Coffee,
  EMPLOYEE: Users,
  MAIN_STOREKEEPER: Boxes,
  KITCHEN_STOREKEEPER: Boxes,
};

const AVAILABLE_PAGES: Array<{ id: AppPage; label: string; icon: any }> = [
  { id: 'staff', label: 'Staff Management', icon: Users },
  { id: 'products', label: 'Menu Studio', icon: Utensils },
  { id: 'inventory', label: 'Stock & Inventory', icon: Boxes },
  { id: 'tables', label: 'Dining Tables', icon: LayoutGrid },
  { id: 'pos', label: 'POS Terminal', icon: MonitorCheck },
  { id: 'kds', label: 'Kitchen Display', icon: ChefHat },
  { id: 'barista', label: 'Barista Display', icon: Coffee },
  { id: 'waiter', label: 'Waiter Order Pad', icon: Smartphone },
];

const AVAILABLE_CAPABILITIES: Array<{ id: AppCapability; label: string; description: string }> = [
  { id: 'cancel_orders', label: 'Cancel Placed Orders', description: 'Permits voiding or cancelling orders from active lists' },
  { id: 'apply_discounts', label: 'Apply Bill Discounts', description: 'Allows cashier discounts and manual bill price modifications' },
  { id: 'adjust_stock', label: 'Adjust / Receive Stock', description: 'Allows recording wastage, purchases and direct stock adjustments' },
  { id: 'reset_pins', label: 'Reset Staff Credentials', description: 'Permits issuing new PIN codes or passwords to staff members' },
];

export function StaffManagementView() {
  const { currentUser } = useAppStore();
  const { t } = useTranslation();
  const isOwner = currentUser?.role === 'OWNER';
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    description: string;
    confirmText: string;
    isDanger?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const handleConfirmAction = async () => {
    if (!confirmModal || confirmLoading) return;
    setConfirmLoading(true);
    try {
      await confirmModal.onConfirm();
    } catch (e: any) {
      console.error('Confirmation action error:', e);
    } finally {
      setConfirmLoading(false);
      setConfirmModal(null);
    }
  };

  // Reset Requests state
  const [resetRequests, setResetRequests] = useState<ResetRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [resolvingRequestId, setResolvingRequestId] = useState<string | null>(null);
  const [generatedCredentialAlert, setGeneratedCredentialAlert] = useState<{
    userName: string;
    type: 'PIN' | 'PASSWORD';
    value: string;
  } | null>(null);
  const [copiedAlertCredential, setCopiedAlertCredential] = useState(false);

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const roleTabsRef = useCenterActiveTab(roleFilter);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISABLED'>('ALL');

  // View Tab: Staff Directory vs Role Permissions Matrix
  const [viewTab, setViewTab] = useState<'staff' | 'permissions'>('staff');
  const [rolePermissions, setRolePermissions] = useState<Record<string, RoleConfig>>(() => getRolePermissions());
  const [isSavingPerms, setIsSavingPerms] = useState(false);

  // Add Custom Role State
  const [isAddRoleOpen, setIsAddRoleOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRolePages, setNewRolePages] = useState<AppPage[]>(['pos']);
  const [newRoleCaps, setNewRoleCaps] = useState<AppCapability[]>([]);
  const [isCreatingRole, setIsCreatingRole] = useState(false);
  const [addRoleError, setAddRoleError] = useState<string | null>(null);

  useEffect(() => {
    fetchServerRolePermissions().then((perms) => {
      if (perms) setRolePermissions(perms);
    });
  }, []);

  const allRoles = useMemo(() => {
    return Object.entries(rolePermissions).map(([roleKey, cfg]) => ({
      role: roleKey,
      label: cfg.label || roleKey,
      description: cfg.description || (roleKey === 'OWNER' ? 'Complete system authority and full financial profit analytics' : 'Custom restaurant role'),
      icon: BUILTIN_ROLE_ICONS[roleKey] || UserCheck,
      isCustom: cfg.isCustom ?? !Object.keys(DEFAULT_ROLE_PERMISSIONS).includes(roleKey),
      pages: cfg.pages || [],
      capabilities: cfg.capabilities || [],
    }));
  }, [rolePermissions]);

  const availableRoleOptions = useMemo(() => {
    return allRoles.filter(
      (r) =>
        r.role !== 'OWNER' &&
        r.role !== 'MAIN_STOREKEEPER' &&
        r.role !== 'KITCHEN_STOREKEEPER' &&
        r.role !== 'KITCHEN_STAFF'
    );
  }, [allRoles]);

  const toggleRolePage = (r: string, page: AppPage) => {
    if (r === 'OWNER') return; // Owner always has all pages
    setRolePermissions((prev) => {
      const currentPages = prev[r]?.pages || [];
      const updatedPages = currentPages.includes(page)
        ? currentPages.filter((p) => p !== page)
        : [...currentPages, page];
      return {
        ...prev,
        [r]: {
          ...prev[r],
          pages: updatedPages,
        },
      };
    });
  };

  const toggleRoleCapability = (r: string, cap: AppCapability) => {
    if (r === 'OWNER') return; // Owner always has all capabilities
    setRolePermissions((prev) => {
      const currentCaps = prev[r]?.capabilities || [];
      const updatedCaps = currentCaps.includes(cap)
        ? currentCaps.filter((c) => c !== cap)
        : [...currentCaps, cap];
      return {
        ...prev,
        [r]: {
          ...prev[r],
          capabilities: updatedCaps,
        },
      };
    });
  };

  const handleSaveRolePermissions = async () => {
    setIsSavingPerms(true);
    await saveRolePermissions(rolePermissions);
    setIsSavingPerms(false);
    triggerToast('Role permissions saved to server & active on all terminals!', 'success');
  };

  const handleDeleteRole = (roleKey: string, roleLabel: string) => {
    if (roleKey === 'OWNER') {
      triggerToast('Owner role is permanent and cannot be removed.', 'error');
      return;
    }

    const assignedStaff = staffList.filter(
      (s) => s.role.toUpperCase() === roleKey.toUpperCase()
    );

    if (assignedStaff.length > 0) {
      triggerToast(
        `Cannot delete role "${roleLabel}" because ${assignedStaff.length} staff member(s) (${assignedStaff.map((s) => s.name).join(', ')}) are assigned to it. Please reassign them first.`,
        'error'
      );
      return;
    }

    setConfirmModal({
      title: 'Delete Role',
      description: `Are you sure you want to delete role "${roleLabel}"? This role will be removed from permissions and station accesses.`,
      confirmText: 'Delete Role',
      isDanger: true,
      onConfirm: async () => {
        const next = { ...rolePermissions };
        delete next[roleKey];
        setRolePermissions(next);
        await saveRolePermissions(next);
        triggerToast(`Role "${roleLabel}" deleted successfully.`, 'success');
      },
    });
  };

  const handleAddRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRoleName.trim();
    if (!trimmed) {
      setAddRoleError('Role name is required');
      return;
    }

    const key = trimmed
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');

    if (!key) {
      setAddRoleError('Please provide a valid alphanumeric role name');
      return;
    }

    if (key === 'OWNER' || key === NO_LOGIN) {
      setAddRoleError(`The role "${trimmed}" is reserved by the system`);
      return;
    }

    if (rolePermissions[key]) {
      setAddRoleError(`Role "${trimmed}" (${key}) already exists`);
      return;
    }

    setIsCreatingRole(true);
    setAddRoleError(null);

    try {
      const next: Record<string, RoleConfig> = {
        ...rolePermissions,
        [key]: {
          label: trimmed,
          description: newRoleDesc.trim() || `${trimmed} station role`,
          pages: newRolePages,
          capabilities: newRoleCaps,
          isCustom: true,
        },
      };

      setRolePermissions(next);
      await saveRolePermissions(next);
      triggerToast(`Custom role "${trimmed}" created successfully!`, 'success');
      setIsAddRoleOpen(false);
      setNewRoleName('');
      setNewRoleDesc('');
      setNewRolePages(['pos']);
      setNewRoleCaps([]);
    } catch (err: any) {
      setAddRoleError(err.message || 'Failed to create role');
    } finally {
      setIsCreatingRole(false);
    }
  };

  const handleResetRolePermissions = () => {
    setConfirmModal({
      title: 'Reset Role Permissions',
      description: 'Are you sure you want to revert all role permissions and page accesses to system defaults?',
      confirmText: 'Reset to Defaults',
      isDanger: true,
      onConfirm: async () => {
        setRolePermissions(DEFAULT_ROLE_PERMISSIONS);
        await saveRolePermissions(DEFAULT_ROLE_PERMISSIONS);
        triggerToast('Role permissions reset to default configuration.', 'success');
      },
    });
  };

  // Revealed PIN codes
  const [revealedPins, setRevealedPins] = useState<Record<string, boolean>>({});
  const [copiedPinId, setCopiedPinId] = useState<string | null>(null);

  // Modals state
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isResetPinOpen, setIsResetPinOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);

  // Form states: Register
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState('WAITER');
  const [formEmployeeCode, setFormEmployeeCode] = useState('');
  const [formPin, setFormPin] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formAvatar, setFormAvatar] = useState(AVATAR_PRESETS[0]);
  const [formJob, setFormJob] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formSalary, setFormSalary] = useState('');
  const [formStarted, setFormStarted] = useState(dayKey());
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [payDialog, setPayDialog] = useState<{ kind: 'salary' | 'employee' | 'login'; staff: StaffMember } | null>(null);
  useDialogBack(payDialog !== null, () => setPayDialog(null));
  const [modalError, setModalError] = useState<string | null>(null);

  // Form states: Reset PIN
  const [newPin, setNewPin] = useState('');

  // Form states: Edit
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editAvatar, setEditAvatar] = useState('');

  // Form states: Password
  const [newPassword, setNewPassword] = useState('');

  const loadStaff = async () => {
    try {
      setLoading(true);
      setError(null);
      const [users, employees] = await Promise.all([fetchApi('/users'), fetchApi('/employees')]);
      if (Array.isArray(users) && Array.isArray(employees)) {
        const withLogin = users.map((u: StaffMember) => {
          const pay = employees.find((e: any) => e.userId === u.id);
          return { ...u, salary: pay?.salary ?? null, startedOn: pay?.startedOn ?? dayKey(u.createdAt) };
        });
        const withoutLogin = employees.filter((e: any) => !e.userId).map((e: any) => ({ ...e, role: NO_LOGIN, employeeCode: '', pinCode: '' }));
        setStaffList([...withLogin, ...withoutLogin]);
      }
    } catch (err: any) {
      console.error('Failed to load users:', err);
      setError(err.message || 'Failed to load staff list. Owner or Manager authentication required.');
    } finally {
      setLoading(false);
    }
  };

  const loadResetRequests = async () => {
    try {
      setLoadingRequests(true);
      const data = await fetchApi('/users/reset-requests');
      if (Array.isArray(data)) {
        setResetRequests(data);
      }
    } catch (err) {
      console.error('Failed to load reset requests:', err);
    } finally {
      setLoadingRequests(false);
    }
  };

  useEffect(() => {
    loadStaff();
    loadResetRequests();
  }, []);

  const handleResolveRequest = async (
    request: ResetRequest,
    action: 'GENERATE_PIN' | 'GENERATE_PASSWORD' | 'DISMISS',
  ) => {
    setResolvingRequestId(request.id);
    try {
      const res = await fetchApi(`/users/resolve-reset-request/${request.id}`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });

      if (res.credential) {
        setGeneratedCredentialAlert({
          userName: request.employeeName || request.user?.name || 'Staff Member',
          type: res.type || (action === 'GENERATE_PASSWORD' ? 'PASSWORD' : 'PIN'),
          value: res.credential,
        });
      }

      triggerToast(res.message || 'Reset request resolved successfully!');
      loadResetRequests();
      loadStaff();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to resolve request', 'error');
    } finally {
      setResolvingRequestId(null);
    }
  };

  const handleInstantGeneratePin = async (staff: StaffMember) => {
    if (!isOwner && staff.role === 'OWNER') {
      triggerToast('Managers cannot alter Owner credentials.', 'error');
      return;
    }
    try {
      const res = await fetchApi(`/users/${staff.id}/generate-pin`, {
        method: 'POST',
      });
      setGeneratedCredentialAlert({
        userName: staff.name,
        type: 'PIN',
        value: res.pinCode,
      });
      triggerToast(`Generated new PIN ${res.pinCode} for ${staff.name}!`, 'success');
      loadStaff();
    } catch (err: any) {
      triggerToast(err.message || 'Failed to generate PIN', 'error');
    }
  };

  const triggerToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ message: msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.message === msg ? null : curr));
    }, 4500);
  };

  const generateRandomPin = () => {
    const pin = Math.floor(1000 + Math.random() * 9000).toString();
    return pin;
  };

  const handleOpenRegister = () => {
    setFormName('');
    setFormRole('WAITER');
    setFormEmployeeCode('');
    setFormPin(generateRandomPin());
    setFormPassword('');
    setFormJob('');
    setFormPhone('');
    setFormSalary('');
    setFormStarted(dayKey());
    setFormAvatar(AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)]);
    setModalError(null);
    setIsRegisterOpen(true);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setModalError('Employee full name is required');
      return;
    }
    const pay = isOwner && toNumber(formSalary) > 0 ? { salary: toNumber(formSalary), startedOn: formStarted } : isOwner && formRole === NO_LOGIN ? { startedOn: formStarted } : {};
    if (formRole === NO_LOGIN) {
      setFormSubmitting(true);
      setModalError(null);
      try {
        await send('/employees', 'POST', { name: formName, jobTitle: formJob, phone: formPhone, ...pay });
        triggerToast(t('stf_added'));
        setIsRegisterOpen(false);
        loadStaff();
      } catch (err: any) {
        setModalError(err.message);
      } finally {
        setFormSubmitting(false);
      }
      return;
    }
    const isPasswordRole = formRole === 'MANAGER' || formRole === 'OWNER';
    if (isPasswordRole) {
      if (!formPassword.trim() || formPassword.trim().length < 6) {
        setModalError('Management password must be at least 6 characters');
        return;
      }
    } else if (!formPin.trim() || !/^\d{4,6}$/.test(formPin.trim())) {
      setModalError('PIN must be 4 to 6 numeric digits');
      return;
    }

    setFormSubmitting(true);
    setModalError(null);

    try {
      const res = await fetchApi('/users', {
        method: 'POST',
        body: JSON.stringify({
          name: formName.trim(),
          role: formRole,
          employeeCode: formEmployeeCode.trim() || undefined,
          pinCode: isPasswordRole ? undefined : formPin.trim(),
          password: formPassword.trim() || undefined,
          avatarUrl: formAvatar || undefined,
          ...pay,
        }),
      });

      triggerToast(
        isPasswordRole
          ? `Manager "${res.name}" registered with Code ${res.employeeCode} (Password auth)!`
          : `Staff member "${res.name}" registered with Code ${res.employeeCode} and PIN ${res.pinCode}!`,
      );
      setIsRegisterOpen(false);
      loadStaff();
    } catch (err: any) {
      setModalError(err.message || 'Failed to register employee');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleOpenResetPin = (staff: StaffMember) => {
    if (!isOwner && staff.role === 'OWNER') {
      triggerToast('Managers cannot alter Owner credentials.', 'error');
      return;
    }
    setSelectedStaff(staff);
    setNewPin(generateRandomPin());
    setModalError(null);
    setIsResetPinOpen(true);
  };

  const handleResetPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    if (!newPin.trim() || !/^\d{4,6}$/.test(newPin.trim())) {
      setModalError('PIN must be 4 to 6 numeric digits');
      return;
    }

    setFormSubmitting(true);
    setModalError(null);

    try {
      await fetchApi(`/users/${selectedStaff.id}/pin`, {
        method: 'PATCH',
        body: JSON.stringify({ pinCode: newPin.trim() }),
      });

      triggerToast(`PIN for ${selectedStaff.name} updated to ${newPin.trim()}`, 'success');
      setIsResetPinOpen(false);
      loadStaff();
    } catch (err: any) {
      setModalError(err.message || 'Failed to reset PIN');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleOpenEdit = (staff: StaffMember) => {
    if (staff.role === NO_LOGIN) {
      setPayDialog({ kind: 'employee', staff });
      return;
    }
    if (!isOwner && staff.role === 'OWNER') {
      triggerToast('Managers cannot edit Owner profiles.', 'error');
      return;
    }
    setSelectedStaff(staff);
    setEditName(staff.name);
    setEditRole(staff.role);
    setEditCode(staff.employeeCode);
    setEditAvatar(staff.avatarUrl || AVATAR_PRESETS[0]);
    setModalError(null);
    setIsEditOpen(true);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;

    setFormSubmitting(true);
    setModalError(null);

    try {
      await fetchApi(`/users/${selectedStaff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          role: editRole,
          employeeCode: editCode.trim(),
          avatarUrl: editAvatar || null,
        }),
      });

      triggerToast(`Profile for ${editName} updated successfully`, 'success');
      setIsEditOpen(false);
      loadStaff();
    } catch (err: any) {
      setModalError(err.message || 'Failed to update staff profile');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleToggleStatus = (staff: StaffMember) => {
    if (!isOwner && staff.role === 'OWNER') {
      triggerToast('Managers cannot alter Owner status.', 'error');
      return;
    }
    if (!isOwner && staff.role === 'MANAGER' && staff.id !== currentUser?.id) {
      triggerToast('Only the Owner can disable or enable Manager accounts.', 'error');
      return;
    }
    if (staff.id === currentUser?.id) {
      triggerToast('You cannot disable your own active account!', 'error');
      return;
    }

    const willDisable = staff.isActive;
    if (staff.role === NO_LOGIN) {
      setConfirmModal({
        title: `${t(willDisable ? 'stf_disable' : 'stf_enable')}: ${staff.name}`,
        description: t(willDisable ? 'stf_disable_hint' : 'stf_enable_hint'),
        confirmText: t(willDisable ? 'stf_disable' : 'stf_enable'),
        isDanger: willDisable,
        onConfirm: async () => {
          try {
            await send(`/employees/${staff.id}/toggle-status`, 'PATCH');
            triggerToast(t('stf_saved'));
            loadStaff();
          } catch (err: any) {
            triggerToast(err.message, 'error');
          }
        },
      });
      return;
    }
    setConfirmModal({
      title: willDisable ? 'Disable Staff Member' : 'Enable Staff Member',
      description: willDisable
        ? `Are you sure you want to disable ${staff.name}? They will immediately be locked out of the website and cannot log into any station. All profile information, PIN code, and past history are preserved.`
        : `Enable website access for ${staff.name}? Their existing PIN and credentials will immediately work again.`,
      confirmText: willDisable ? 'Disable Access' : 'Enable Access',
      isDanger: willDisable,
      onConfirm: async () => {
        try {
          await fetchApi(`/users/${staff.id}/toggle-status`, { method: 'PATCH' });
          triggerToast(
            willDisable
              ? `${staff.name} is now disabled (locked out of website). Profile information is preserved.`
              : `${staff.name} is now active and can access the website.`,
            'success',
          );
          loadStaff();
        } catch (err: any) {
          triggerToast(err.message || 'Failed to update staff status', 'error');
        }
      },
    });
  };

  const handleArchiveStaff = (staff: StaffMember) => {
    if (staff.role === 'OWNER') {
      triggerToast('The Owner account cannot be deleted or archived.', 'error');
      return;
    }
    if (staff.role === NO_LOGIN) {
      setConfirmModal({
        title: `${t('stf_remove')}: ${staff.name}`,
        description: t('stf_remove_hint'),
        confirmText: t('stf_remove'),
        isDanger: true,
        onConfirm: async () => {
          try {
            const res = await send(`/employees/${staff.id}`, 'DELETE');
            triggerToast(t(res.removed ? 'stf_removed' : 'stf_kept'));
            loadStaff();
          } catch (err: any) {
            triggerToast(err.message, 'error');
          }
        },
      });
      return;
    }

    setConfirmModal({
      title: 'Archive Staff Member',
      description: `Are you sure you want to archive staff member "${staff.name}"? This removes them from active terminals while safely preserving past audit logs.`,
      confirmText: 'Archive Staff',
      isDanger: true,
      onConfirm: async () => {
        try {
          const res = await fetchApi(`/users/${staff.id}`, { method: 'DELETE' });
          triggerToast(res?.message || `Staff member "${staff.name}" archived.`, 'success');
          loadStaff();
        } catch (err: any) {
          triggerToast(err.message || 'Failed to archive staff', 'error');
        }
      },
    });
  };

  const handleOpenPasswordModal = (staff: StaffMember) => {
    if (!isOwner && staff.role === 'OWNER') {
      triggerToast('Managers cannot reset Owner password.', 'error');
      return;
    }
    setSelectedStaff(staff);
    setNewPassword('');
    setModalError(null);
    setIsPasswordModalOpen(true);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    if (newPassword.length < 6) {
      setModalError('Password must be at least 6 characters');
      return;
    }

    setFormSubmitting(true);
    try {
      await fetchApi(`/users/${selectedStaff.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ password: newPassword }),
      });
      triggerToast(`Manager password updated for ${selectedStaff.name}`);
      setIsPasswordModalOpen(false);
    } catch (err: any) {
      setModalError(err.message || 'Failed to update password');
    } finally {
      setFormSubmitting(false);
    }
  };

  const togglePinVisibility = (id: string) => {
    setRevealedPins((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyToClipboard = (pin: string, id: string) => {
    navigator.clipboard.writeText(pin);
    setCopiedPinId(id);
    setTimeout(() => setCopiedPinId(null), 2000);
  };

  const getRoleBadge = (role: string) => {
    const norm = role.toUpperCase();
    const cfg = rolePermissions[norm];
    if (cfg?.label) {
      return {
        label: cfg.label,
        color: norm === 'OWNER' ? 'bg-stone-100 text-stone-800 border-stone-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200',
        icon: BUILTIN_ROLE_ICONS[norm] || UserCheck,
      };
    }
    switch (norm) {
      case NO_LOGIN:
        return { label: t('stf_role'), color: 'bg-stone-100 text-stone-800 border-stone-200', icon: Users };
      case 'OWNER':
        return { label: 'Owner', color: 'bg-stone-100 text-stone-800 border-stone-200', icon: ShieldCheck };
      case 'MANAGER':
      case 'MAIN_STOREKEEPER':
        return { label: 'Manager (Main Store)', color: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: LayoutGrid };
      case 'HEAD_CHEF':
      case 'KITCHEN_STOREKEEPER':
        return { label: 'Head Chef (Kitchen Store)', color: 'bg-amber-50 text-amber-800 border-amber-200', icon: ChefHat };
      case 'CASHIER':
        return { label: 'Cashier', color: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: MonitorCheck };
      case 'WAITER':
        return { label: 'Waiter', color: 'bg-blue-50 text-blue-800 border-blue-200', icon: Smartphone };
      case 'KITCHEN_STAFF':
        return { label: 'Head Chef / Cook', color: 'bg-stone-100 text-stone-800 border-stone-200', icon: ChefHat };
      case 'BARISTA':
        return { label: 'Barista', color: 'bg-amber-50 text-amber-800 border-amber-200', icon: Coffee };
      default:
        return { label: role, color: 'bg-stone-100 text-stone-800 border-stone-200', icon: Users };
    }
  };

  // Visible staff (Managers must NEVER see Owner information or accounts)
  const visibleStaffList = useMemo(() => {
    return staffList.filter((s) => isOwner || s.role !== 'OWNER');
  }, [staffList, isOwner]);

  // Filtered staff
  const filteredStaff = useMemo(() => {
    return visibleStaffList.filter((s) => {
      if (statusFilter === 'ACTIVE' && !s.isActive) return false;
      if (statusFilter === 'DISABLED' && s.isActive) return false;
      if (roleFilter !== 'ALL' && s.role !== roleFilter) return false;
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchName = s.name.toLowerCase().includes(q);
        const matchCode = s.employeeCode?.toLowerCase().includes(q);
        const matchRole = s.role.toLowerCase().includes(q) || s.jobTitle?.toLowerCase().includes(q);
        return matchName || matchCode || matchRole;
      }
      return true;
    });
  }, [visibleStaffList, statusFilter, roleFilter, searchTerm]);

  const totalStaff = visibleStaffList.length;
  const activeStaff = visibleStaffList.filter((s) => s.isActive).length;
  const disabledStaff = visibleStaffList.filter((s) => !s.isActive).length;
  const frontOfHouse = visibleStaffList.filter((s) => s.role === 'CASHIER' || s.role === 'WAITER').length;
  const kitchenStaff = visibleStaffList.filter((s) => s.role === 'KITCHEN_STAFF' || s.role === 'HEAD_CHEF').length;
  const storeStaff = visibleStaffList.filter((s) => s.role === 'MAIN_STOREKEEPER' || s.role === 'KITCHEN_STOREKEEPER').length;

  const visibleResetRequests = useMemo(() => {
    return resetRequests.filter((r) => isOwner || r.role !== 'OWNER');
  }, [resetRequests, isOwner]);

  return (
    <div className="flex-1 p-4 sm:p-6 lg:p-8 bg-[#F8F9FA] text-stone-900 font-sans">
      <div className="max-w-7xl mx-auto space-y-5 pb-16">
        {/* Toast Notification */}
        {toast && (
          <div className="fixed top-20 right-5 z-50 max-w-sm w-full sm:w-auto animate-in fade-in slide-in-from-top-3 duration-200">
            <div
              className={`px-4 py-3 rounded-2xl shadow-2xl border flex items-center justify-between gap-3 text-xs font-black ${
                toast.type === 'error'
                  ? 'bg-rose-600 text-white border-rose-700 shadow-rose-900/20'
                  : 'bg-emerald-600 text-white border-emerald-700 shadow-emerald-900/20'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 text-white" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
                )}
                <span>{toast.message}</span>
              </div>
              <button
                onClick={() => setToast(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg transition cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        )}

      {/* Main Header Card */}
      <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0 shadow-2xs">
              <Users className="w-5 h-5" />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-black text-stone-900 tracking-tight leading-tight">
                {t('staff_title', 'Staff Management')}
              </h1>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
                {isOwner ? t('role_owner', 'Owner') : t('role_manager', 'Manager')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
            <button
              onClick={handleOpenRegister}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-xs shadow-xs transition cursor-pointer select-none"
            >
              <UserPlus className="w-4 h-4" />
              <span className="whitespace-nowrap">{t('staff_add_staff', 'Register Staff')}</span>
            </button>
            <button
              onClick={loadStaff}
              title="Refresh Staff List"
              className="inline-flex items-center justify-center p-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 transition cursor-pointer shrink-0"
            >
              <RotateCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 mt-4 pt-4 border-t border-stone-200/80">
          <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-3">
            <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">{t('common_all', 'Total')} {t('nav_staff', 'Staff')}</div>
            <div className="text-xl font-black text-stone-900 mt-0.5">{totalStaff}</div>
          </div>

          <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-3">
            <div className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">{t('common_active', 'Active')} {t('nav_staff', 'Staff')}</div>
            <div className="text-xl font-black text-emerald-800 mt-0.5">{activeStaff}</div>
          </div>

          <div className="bg-rose-50/60 border border-rose-200/80 rounded-2xl p-3">
            <div className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">{t('common_inactive', 'Disabled')} {t('nav_staff', 'Staff')}</div>
            <div className="text-xl font-black text-rose-800 mt-0.5">{disabledStaff}</div>
          </div>

          <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-3">
            <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">{t('nav_kds', 'Kitchen')} & {t('nav_stock', 'Store')}</div>
            <div className="text-xl font-black text-stone-900 mt-0.5">{kitchenStaff + storeStaff}</div>
          </div>
        </div>

        {/* Tab Selector for Owner */}
        {isOwner && (
          <div className="flex items-center gap-2 mt-4 pt-3 border-t border-stone-200/80">
            <button
              type="button"
              onClick={() => setViewTab('staff')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                viewTab === 'staff'
                  ? 'bg-emerald-600 text-white shadow-xs font-black'
                  : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>{t('staff_tab_directory', 'Staff Directory')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('permissions')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                viewTab === 'permissions'
                  ? 'bg-emerald-600 text-white shadow-xs font-black'
                  : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>{t('staff_tab_permissions', 'Roles & Station Permissions')}</span>
            </button>
          </div>
        )}
      </div>

      {/* VIEW TAB 1: STAFF DIRECTORY */}
      {viewTab === 'staff' && (
        <>
          {/* Generated Credential Banner Alert */}
      {generatedCredentialAlert && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-black uppercase text-emerald-900">
                New {generatedCredentialAlert.type} for {generatedCredentialAlert.userName}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono text-lg font-black bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200 text-stone-900 select-all">
                  {generatedCredentialAlert.value}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                navigator.clipboard.writeText(generatedCredentialAlert.value);
                setCopiedAlertCredential(true);
                setTimeout(() => setCopiedAlertCredential(false), 2000);
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              {copiedAlertCredential ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedAlertCredential ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              onClick={() => setGeneratedCredentialAlert(null)}
              className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold transition cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Pending Reset Requests Section */}
      {visibleResetRequests.filter((r) => r.status === 'PENDING').length > 0 && (
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-3xl p-4 sm:p-5 shadow-xs space-y-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-100 text-emerald-800">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-black text-stone-900 flex items-center gap-2">
                  PIN & Password Reset Requests
                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {visibleResetRequests.filter((r) => r.status === 'PENDING').length} Pending
                  </span>
                </h2>
              </div>
            </div>
            <button
              onClick={loadResetRequests}
              className="p-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {visibleResetRequests
              .filter((r) => r.status === 'PENDING')
              .map((req) => {
                const isManagementRole = req.role === 'OWNER' || req.role === 'MANAGER';
                return (
                  <div
                    key={req.id}
                    className="bg-white border border-stone-200 rounded-2xl p-3.5 shadow-xs space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-black text-stone-900">
                          {req.employeeName || req.user?.name || 'Staff Member'}
                        </div>
                        <div className="text-[10px] text-stone-500 font-mono">
                          {req.employeeCode || req.user?.employeeCode || 'STAFF'} • {req.role || req.user?.role}
                        </div>
                      </div>
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                        {req.role}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-stone-100">
                      {isManagementRole ? (
                        <button
                          disabled={resolvingRequestId === req.id}
                          onClick={() => handleResolveRequest(req, 'GENERATE_PASSWORD')}
                          className="flex-1 py-1 px-2 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Password</span>
                        </button>
                      ) : (
                        <button
                          disabled={resolvingRequestId === req.id}
                          onClick={() => handleResolveRequest(req, 'GENERATE_PIN')}
                          className="flex-1 py-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Gen PIN</span>
                        </button>
                      )}

                      <button
                        disabled={resolvingRequestId === req.id}
                        onClick={() => handleResolveRequest(req, 'DISMISS')}
                        className="py-1 px-2 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded-lg text-xs font-bold transition cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Search & Status/Role Filters Bar */}
      <div className="flex flex-col gap-3">
        <div className="relative w-full">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            placeholder={t('common_search', 'Search staff...')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-2xl pl-10 pr-4 py-2.5 text-xs font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-600 shadow-xs"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Status Filter: All / Active / Disabled */}
          <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-2xl border border-stone-200 w-fit shrink-0">
            {[
              { id: 'ALL', label: `${t('common_all', 'All')} (${totalStaff})` },
              { id: 'ACTIVE', label: `${t('common_active', 'Active')} (${activeStaff})` },
              { id: 'DISABLED', label: `${t('common_inactive', 'Disabled')} (${disabledStaff})` },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setStatusFilter(s.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  statusFilter === s.id
                    ? 'bg-white text-stone-950 font-black shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div ref={roleTabsRef} className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            {[
              { id: 'ALL', label: 'All Roles' },
              ...allRoles
                .filter((r) => isOwner || r.role !== 'OWNER')
                .filter((r) => r.role !== 'MAIN_STOREKEEPER' && r.role !== 'KITCHEN_STOREKEEPER' && r.role !== 'KITCHEN_STAFF')
                .map((r) => ({ id: r.role, label: r.label.split(' / ')[0] })),
              { id: NO_LOGIN, label: t('stf_role') },
            ].map((tab) => (
              <button
                key={tab.id}
                data-active={roleFilter === tab.id ? 'true' : 'false'}
                onClick={() => setRoleFilter(tab.id)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  roleFilter === tab.id
                    ? 'bg-emerald-600 text-white font-black shadow-xs'
                    : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Staff Grid */}
      <TopRefreshBar active={loading && staffList.length > 0} />
      {loading && staffList.length === 0 ? (
        <CardGridSkeleton variant="staff" count={6} />
      ) : filteredStaff.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-3xl p-8 text-center text-stone-500">
          <p className="font-bold text-sm">No staff members found matching your search.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredStaff.map((staff) => {
            const roleInfo = getRoleBadge(staff.role);
            const RoleIcon = roleInfo.icon;
            const isPinRevealed = revealedPins[staff.id];
            const isCopied = copiedPinId === staff.id;

            return (
              <div
                key={staff.id}
                className={`bg-white border rounded-3xl p-4 sm:p-5 shadow-xs transition hover:shadow-md relative overflow-hidden flex flex-col justify-between ${
                  staff.role === 'OWNER'
                    ? 'border-emerald-300 ring-2 ring-emerald-300/20 bg-emerald-50/20'
                    : staff.isActive
                    ? 'border-stone-200/90'
                    : 'border-rose-200 bg-rose-50/30'
                }`}
              >
                <div>
                  {/* Top: Avatar, Name, Code, and Status Badge */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {staff.avatarUrl ? (
                        <img
                          src={staff.avatarUrl}
                          alt={staff.name}
                          className="w-11 h-11 rounded-2xl object-cover ring-1 ring-stone-200 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center justify-center font-black text-base shrink-0">
                          {staff.name.charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="text-sm font-black text-stone-900 truncate">
                          {staff.name}
                        </h2>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {staff.role !== NO_LOGIN && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200">
                              {staff.employeeCode || 'EMP-???'}
                            </span>
                          )}
                          <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase px-2 py-0.5 rounded-md border ${roleInfo.color}`}>
                            <RoleIcon className="w-2.5 h-2.5" />
                            <span>{roleInfo.label}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Status Badge */}
                    {staff.pinCode?.startsWith('ARC-') ? (
                      <span className="text-[10px] font-black px-2.5 py-1 rounded-xl bg-stone-100 text-stone-600 border border-stone-200 flex items-center gap-1.5 shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-stone-400" />
                        <span>Archived</span>
                      </span>
                    ) : (
                      <button
                        onClick={() => handleToggleStatus(staff)}
                        title={
                          staff.id === currentUser?.id
                            ? 'Your active account'
                            : staff.isActive
                            ? 'Click to Disable Access'
                            : 'Click to Enable Access'
                        }
                        className={`text-[10px] font-black px-2.5 py-1 rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-xs ${
                          staff.isActive
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-rose-50 text-rose-700 border border-rose-300 hover:bg-rose-100'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${staff.isActive ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'}`} />
                        <span>{staff.isActive ? 'Active' : 'Disabled'}</span>
                      </button>
                    )}
                  </div>

                  {/* Auth Credential Box (Password-only for Manager/Owner, PIN for terminal staff) */}
                  {staff.role === NO_LOGIN ? (
                    <div className="mt-3.5 min-h-[62px] p-3 bg-stone-50 rounded-2xl border border-stone-200/80 text-xs">
                      <p className="font-bold text-stone-900">{staff.jobTitle || t('stf_no_login')}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-stone-600">
                        {staff.phone ? (
                          <>
                            <Phone aria-hidden className="w-3 h-3" />
                            {staff.phone}
                          </>
                        ) : (
                          staff.jobTitle && t('stf_no_login')
                        )}
                      </p>
                    </div>
                  ) : staff.role === 'OWNER' || staff.role === 'MANAGER' || staff.role === 'MAIN_STOREKEEPER' ? (
                    <div className="mt-3.5 p-3 bg-stone-50 rounded-2xl border border-stone-200/80 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1">
                          <Lock className="w-3 h-3 text-emerald-600" />
                          <span>Password Auth</span>
                        </div>
                        <div className="text-xs font-bold text-stone-700 mt-1">
                          Password login only
                        </div>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                        Secure
                      </span>
                    </div>
                  ) : (
                    <div className="mt-3.5 p-3 bg-stone-50 rounded-2xl border border-stone-200/80 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider flex items-center gap-1">
                          <KeyRound className="w-3 h-3 text-emerald-600" />
                          <span>Terminal PIN</span>
                        </div>
                        <div className="font-mono text-base font-black text-stone-900 mt-0.5 tracking-widest">
                          {isPinRevealed ? staff.pinCode : '••••'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => togglePinVisibility(staff.id)}
                          className="p-1.5 rounded-xl hover:bg-stone-200 text-stone-600 transition cursor-pointer"
                          title={isPinRevealed ? 'Hide PIN' : 'Reveal PIN'}
                        >
                          {isPinRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>

                        <button
                          onClick={() => copyToClipboard(staff.pinCode, staff.id)}
                          className="p-1.5 rounded-xl hover:bg-stone-200 text-stone-600 transition cursor-pointer"
                          title="Copy PIN Code"
                        >
                          {isCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Salary: the server sends it to the owner only */}
                {isOwner && staff.role !== 'OWNER' && (
                  <div className="mt-3 flex min-h-[36px] items-center justify-between gap-2 px-1 text-xs">
                    <span className="min-w-0 text-stone-600">
                      {staff.salary ? t('stf_salary') : t('stf_not_set')}
                      {!!staff.salary && <span className="block text-sm font-bold tabular-nums text-stone-900">{fmt(staff.salary)} {t('fin_etb')}</span>}
                    </span>
                    <button
                      onClick={() => setPayDialog({ kind: 'salary', staff })}
                      aria-label={`${t(staff.salary ? 'stf_change_salary' : 'stf_set_salary')}: ${staff.name}`}
                      className="shrink-0 min-h-[44px] sm:min-h-[36px] px-2.5 rounded-xl text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      <Banknote aria-hidden className="w-3.5 h-3.5" />
                      {t(staff.salary ? 'stf_change_salary' : 'stf_set_salary')}
                    </button>
                  </div>
                )}

                {/* Bottom Card Actions */}
                <div className="mt-3 pt-3 border-t border-stone-200/80 flex items-center justify-between gap-1.5">
                  {staff.role === NO_LOGIN && staff.isActive && (
                    <button
                      onClick={() => setPayDialog({ kind: 'login', staff })}
                      className="flex-1 py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3 text-emerald-700" />
                      <span>{t('stf_give_login')}</span>
                    </button>
                  )}
                  {!['OWNER', 'MANAGER', 'MAIN_STOREKEEPER', NO_LOGIN].includes(staff.role) && (
                    <button
                      onClick={() => handleOpenResetPin(staff)}
                      className="flex-1 py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3 text-emerald-700" />
                      <span>PIN</span>
                    </button>
                  )}

                  <button
                    onClick={() => handleOpenEdit(staff)}
                    className="py-1.5 px-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{t('menu_edit', 'Edit')}</span>
                  </button>

                  {(staff.role === 'OWNER' || staff.role === 'MANAGER') && (
                    <button
                      onClick={() => handleOpenPasswordModal(staff)}
                      className="flex-1 py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Password</span>
                    </button>
                  )}

                  {/* Dedicated Enable/Disable Access Button */}
                  {staff.id !== currentUser?.id && (isOwner || (staff.role !== 'OWNER' && staff.role !== 'MANAGER')) && (
                    <button
                      onClick={() => handleToggleStatus(staff)}
                      className={`py-1.5 px-2 rounded-xl text-[11px] font-black transition flex items-center justify-center gap-1 cursor-pointer border ${
                        staff.isActive
                          ? 'bg-stone-100 hover:bg-rose-50 text-stone-700 hover:text-rose-700 border-stone-200 hover:border-rose-300'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600 shadow-xs'
                      }`}
                      title={staff.isActive ? 'Disable user from using the website' : 'Enable website access'}
                    >
                      {staff.isActive ? (
                        <>
                          <UserX className="w-3 h-3" />
                          <span>Disable</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3 h-3" />
                          <span>Enable</span>
                        </>
                      )}
                    </button>
                  )}

                  {/* Archive Button */}
                  {staff.role !== 'OWNER' && (
                    <button
                      onClick={() => handleArchiveStaff(staff)}
                      className="py-1.5 px-2 bg-stone-100 hover:bg-rose-50 text-stone-600 hover:text-rose-700 border border-stone-200 hover:border-rose-200 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                      title="Archive Staff Member"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* VIEW TAB 2: ROLE PERMISSIONS & ACCESS MATRIX */}
      {viewTab === 'permissions' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header Card for Permissions Matrix */}
          <div className="bg-white border border-stone-200/90 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <SlidersHorizontal className="w-4 h-4" />
                </span>
                <h2 className="text-base sm:text-lg font-black text-stone-900 font-heading">
                  Role Permissions & Station Page Access Matrix
                </h2>
              </div>
              <p className="text-xs text-stone-500 mt-1 max-w-2xl leading-relaxed">
                Choose which station pages and operational functions each role is authorized to access. Changes update immediately across all terminal stations, navigation tabs, and route guards.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setNewRoleName('');
                  setNewRoleDesc('');
                  setNewRolePages(['pos']);
                  setNewRoleCaps([]);
                  setAddRoleError(null);
                  setIsAddRoleOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>+ Add Role</span>
              </button>
              <button
                type="button"
                onClick={handleResetRolePermissions}
                className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs transition cursor-pointer"
              >
                Reset to Defaults
              </button>
              <button
                type="button"
                onClick={handleSaveRolePermissions}
                disabled={isSavingPerms}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-black text-white font-black text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{isSavingPerms ? 'Saving Changes...' : 'Save Permissions'}</span>
              </button>
            </div>
          </div>

          {/* Matrix Cards for Roles */}
          <div className="space-y-4">
            {allRoles.map(({ role, label, description, icon: RoleIcon, isCustom }) => {
              const isOwnerRole = role === 'OWNER';
              const cfg = rolePermissions[role] || (DEFAULT_ROLE_PERMISSIONS as any)[role] || { pages: [], capabilities: [] };
              const activePages = cfg.pages || [];
              const activeCaps = cfg.capabilities || [];
              const assignedCount = staffList.filter((s) => s.role.toUpperCase() === role.toUpperCase()).length;

              return (
                <div
                  key={role}
                  className={`bg-white border rounded-3xl p-5 shadow-xs transition ${
                    isOwnerRole ? 'border-emerald-300 bg-emerald-50/20' : 'border-stone-200/90'
                  }`}
                >
                  {/* Role Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-stone-100 gap-2">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                          isOwnerRole
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-stone-100 text-stone-700 border-stone-200'
                        }`}
                      >
                        <RoleIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-black text-stone-900">{label}</h3>
                          <span className="font-mono text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 border border-stone-200">
                            {role}
                          </span>
                          {isCustom && (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Custom Role
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5">{description}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <span className="text-[10px] font-bold text-stone-500 bg-stone-100 border border-stone-200 px-2.5 py-1 rounded-lg">
                        {assignedCount} {assignedCount === 1 ? 'staff' : 'staff'}
                      </span>
                      {isOwnerRole ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap">
                          <Check className="w-3 h-3 stroke-[3]" />
                          Full Authority
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeleteRole(role, label)}
                          className="px-2.5 py-1 rounded-xl text-rose-600 hover:text-white hover:bg-rose-600 border border-rose-200 text-xs font-bold transition cursor-pointer flex items-center gap-1 active:scale-95"
                          title={`Delete role ${label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Accessible Pages Checkbox Strip */}
                  <div className="mt-3.5">
                    <div className="text-[11px] font-black uppercase tracking-wider text-stone-500 mb-2 flex items-center justify-between">
                      <span>Accessible Station Pages</span>
                      <span className="text-[10px] font-bold text-stone-400">
                        {isOwnerRole ? 'All Pages' : `${AVAILABLE_PAGES.filter((p) => activePages.includes(p.id)).length} of ${AVAILABLE_PAGES.length} Enabled`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                      {AVAILABLE_PAGES.map((page) => {
                        const PageIcon = page.icon;
                        const isChecked = isOwnerRole || activePages.includes(page.id);

                        return (
                          <button
                            key={page.id}
                            type="button"
                            disabled={isOwnerRole}
                            onClick={() => toggleRolePage(role, page.id)}
                            className={`p-2.5 rounded-2xl border text-left flex flex-col justify-between transition cursor-pointer select-none ${
                              isChecked
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-950 shadow-2xs'
                                : 'bg-stone-50 border-stone-200 text-stone-400 hover:border-stone-300'
                            } ${isOwnerRole ? 'cursor-default opacity-90' : ''}`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <PageIcon
                                className={`w-3.5 h-3.5 ${
                                  isChecked ? 'text-emerald-700' : 'text-stone-400'
                                }`}
                              />
                              {isChecked ? (
                                <CheckSquare className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Square className="w-3.5 h-3.5 text-stone-300" />
                              )}
                            </div>
                            <span
                              className={`text-[11px] font-extrabold truncate ${
                                isChecked ? 'text-stone-900' : 'text-stone-400'
                              }`}
                            >
                              {page.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Operational Capabilities Checkbox Strip */}
                  <div className="mt-4 pt-3 border-t border-stone-100">
                    <div className="text-[11px] font-black uppercase tracking-wider text-stone-500 mb-2">
                      Operational Capabilities & Actions
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {AVAILABLE_CAPABILITIES.map((cap) => {
                        const isChecked = isOwnerRole || activeCaps.includes(cap.id);

                        return (
                          <button
                            key={cap.id}
                            type="button"
                            disabled={isOwnerRole}
                            onClick={() => toggleRoleCapability(role, cap.id)}
                            className={`p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition cursor-pointer select-none ${
                              isChecked
                                ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 shadow-2xs'
                                : 'bg-stone-50 border-stone-200 text-stone-400 hover:border-stone-300'
                            } ${isOwnerRole ? 'cursor-default opacity-90' : ''}`}
                          >
                            <div className="mt-0.5 shrink-0">
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Square className="w-4 h-4 text-stone-300" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-xs font-bold ${
                                  isChecked ? 'text-stone-900' : 'text-stone-500'
                                }`}
                              >
                                {cap.label}
                              </div>
                              <div className="text-[10px] text-stone-400 mt-0.5 leading-tight">
                                {cap.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Save Bar */}
          <div className="bg-white border border-stone-200/90 rounded-3xl p-4 shadow-xs flex items-center justify-between">
            <span className="text-xs font-bold text-stone-600">
              💡 Changes apply immediately for all current & future sessions upon saving.
            </span>
            <button
              type="button"
              onClick={handleSaveRolePermissions}
              disabled={isSavingPerms}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{isSavingPerms ? 'Saving Changes...' : 'Save All Changes'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= MODAL: REGISTER NEW STAFF ================= */}
      {isRegisterOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-stone-200/90 rounded-3xl max-w-lg w-full p-4 sm:p-6 shadow-2xl relative my-8 text-stone-900">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <UserPlus className="w-5 h-5" />
                </div>
                <h3 className="text-base font-black text-stone-900">{t('staff_register_title', 'Register Staff Member')}</h3>
              </div>
              <button
                onClick={() => setIsRegisterOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="mt-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl">
                {modalError}
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('staff_emp_full_name', 'Employee Full Name')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dawit Bekele"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  required
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="flex items-center min-h-[20px] text-xs font-bold text-stone-700 mb-1">
                    {t('staff_role_station', 'Role & Station')} <span className="text-rose-500 ml-0.5">*</span>
                  </label>
                  <select
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value)}
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2.5 text-base sm:text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-600 cursor-pointer"
                  >
                    {availableRoleOptions.map((r) => (
                      <option key={r.role} value={r.role}>
                        {r.label}
                      </option>
                    ))}
                    <option value={NO_LOGIN}>{t('stf_role')}</option>
                  </select>
                </div>

                {formRole === NO_LOGIN ? (
                  <div>
                    <label htmlFor="staff-job" className="flex items-center min-h-[20px] text-xs font-bold text-stone-700 mb-1">
                      {t('stf_job')}
                    </label>
                    <input id="staff-job" type="text" maxLength={80} placeholder={t('stf_job_ph')} value={formJob} onChange={(e) => setFormJob(e.target.value)} className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600" />
                  </div>
                ) : (
                  <div>
                    <label className="flex items-center min-h-[20px] text-xs font-bold text-stone-700 mb-1">
                      {t('staff_emp_code_opt', 'Employee Code (Optional)')}
                    </label>
                    <input
                      type="text"
                      placeholder="Auto (e.g. EMP-010)"
                      value={formEmployeeCode}
                      onChange={(e) => setFormEmployeeCode(e.target.value)}
                      className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600 uppercase"
                    />
                  </div>
                )}
              </div>

              {isOwner && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label htmlFor="staff-salary" className="block text-xs font-bold text-stone-700 mb-1">{t('stf_salary_opt')}</label>
                    <input id="staff-salary" type="number" inputMode="decimal" min="0" step="0.01" value={formSalary} onChange={(e) => setFormSalary(e.target.value)} className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600" />
                  </div>
                  <div>
                    <label htmlFor="staff-started" className="block text-xs font-bold text-stone-700 mb-1">{t('stf_started')}</label>
                    <input id="staff-started" type="date" required value={formStarted} onChange={(e) => setFormStarted(e.target.value)} className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600" />
                  </div>
                </div>
              )}

              {formRole === NO_LOGIN ? (
                <div>
                  <label htmlFor="staff-phone" className="block text-xs font-bold text-stone-700 mb-1">{t('stf_phone')}</label>
                  <input id="staff-phone" type="tel" maxLength={40} value={formPhone} onChange={(e) => setFormPhone(e.target.value)} className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600" />
                  <p className="mt-2 text-xs text-stone-600">{t('stf_no_login_hint')}</p>
                </div>
              ) : formRole === 'MANAGER' || formRole === 'OWNER' ? (
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    {t('login_password', 'Management Password')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    placeholder="Enter password (min 6 characters)"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    required
                    minLength={6}
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-base sm:text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-stone-700">
                      {t('staff_pin_4digit', '4-Digit Quick Touch PIN')} <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setFormPin(generateRandomPin())}
                      className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('staff_gen_pin', 'Generate Random PIN')}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="4 to 6 numeric digits"
                    maxLength={6}
                    value={formPin}
                    onChange={(e) => setFormPin(e.target.value.replace(/\D/g, ''))}
                    required
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-sm font-mono font-black text-stone-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 tracking-widest text-center"
                  />
                </div>
              )}

              {/* Custom Staff Photo & Avatar Uploader */}
              {formRole !== NO_LOGIN && (
                <StaffAvatarUploader
                  value={formAvatar}
                  onChange={setFormAvatar}
                  staffName={formName}
                  label="Staff Profile Photo / Avatar"
                />
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setIsRegisterOpen(false)}
                  className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? 'Registering...' : 'Register Staff Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payDialog?.kind === 'salary' && (
        <SalaryForm
          person={payDialog.staff.role === NO_LOGIN ? { ...payDialog.staff, employeeId: payDialog.staff.id } : { ...payDialog.staff, userId: payDialog.staff.id }}
          onClose={() => setPayDialog(null)}
          onSaved={() => {
            triggerToast(t('stf_salary_saved'));
            loadStaff();
          }}
        />
      )}
      {payDialog?.kind === 'employee' && (
        <EmployeeForm
          person={payDialog.staff}
          onClose={() => setPayDialog(null)}
          onSaved={() => {
            triggerToast(t('stf_saved'));
            loadStaff();
          }}
        />
      )}
      {payDialog?.kind === 'login' && (
        <LoginForm
          person={payDialog.staff}
          roles={availableRoleOptions}
          newPin={generateRandomPin}
          onClose={() => setPayDialog(null)}
          onSaved={() => {
            triggerToast(t('stf_login_given'));
            loadStaff();
          }}
        />
      )}

      {/* ================= MODAL: RESET PIN ================= */}
      {isResetPinOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-stone-200/90 rounded-3xl max-w-sm w-full p-6 shadow-2xl relative text-stone-900">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-stone-900">{t('staff_reset_pin_title', 'Reset Staff PIN')}</h3>
                </div>
              </div>
              <button
                onClick={() => setIsResetPinOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="mt-3 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl">
                {modalError}
              </div>
            )}

            <form onSubmit={handleResetPinSubmit} className="space-y-4 mt-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-stone-700">
                    {t('staff_new_pin', 'New 4-Digit PIN')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewPin(generateRandomPin())}
                    className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{t('staff_random', 'Random')}</span>
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                  required
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-3 text-lg font-mono font-black text-stone-900 tracking-widest text-center focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setIsResetPinOpen(false)}
                  className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {t('common_cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? t('common_loading', 'Saving...') : t('staff_update_pin', 'Update PIN')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT PROFILE ================= */}
      {isEditOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-stone-200/90 rounded-3xl max-w-md w-full p-4 sm:p-6 shadow-2xl relative my-8 text-stone-900">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <h3 className="text-sm font-black text-stone-900">{t('staff_edit_profile_title', 'Edit Staff Profile')}</h3>
              <button
                onClick={() => setIsEditOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="mt-3 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl">
                {modalError}
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-3.5 mt-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('staff_full_name', 'Full Name')}
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    {t('staff_employee_code', 'Employee Code')}
                  </label>
                  <input
                    type="text"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    required
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600 uppercase font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    {t('staff_role_label', 'Role')}
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-600 cursor-pointer"
                  >
                    {availableRoleOptions.map((r) => (
                      <option key={r.role} value={r.role}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Custom Staff Photo & Avatar Uploader */}
              <StaffAvatarUploader
                value={editAvatar}
                onChange={setEditAvatar}
                staffName={editName}
                label="Update Staff Photo / Avatar"
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: RESET PASSWORD ================= */}
      {isPasswordModalOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-stone-200/90 rounded-3xl max-w-sm w-full p-6 shadow-2xl relative text-stone-900">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <h3 className="text-sm font-black text-stone-900">{t('staff_reset_pw_title', 'Reset Manager Password')}</h3>
              <button
                onClick={() => setIsPasswordModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="mt-3 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl">
                {modalError}
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  New Password (min 6 chars)
                </label>
                <input
                  type="password"
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? 'Updating...' : 'Set Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ================= MODAL: ADD CUSTOM ROLE ================= */}
      {isAddRoleOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-stone-200/90 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl relative my-8 text-stone-900 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <SlidersHorizontal className="w-4 h-4" />
                </span>
                <h3 className="text-sm font-black text-stone-900">{t('staff_add_role_title', 'Add Custom Staff Role')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddRoleOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 hover:text-stone-900 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addRoleError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-2xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{addRoleError}</span>
              </div>
            )}

            <form onSubmit={handleAddRoleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Role Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Bartender, Shift Supervisor, Barista..."
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  required
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  placeholder="e.g. Takes bar counter orders and mixes drinks"
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                  className="w-full bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              {/* Station Pages Checkbox Strip */}
              <div>
                <div className="text-xs font-bold text-stone-700 mb-2">
                  Accessible Station Pages <span className="text-rose-500">*</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {AVAILABLE_PAGES.map((page) => {
                    const PageIcon = page.icon;
                    const isChecked = newRolePages.includes(page.id);
                    return (
                      <button
                        key={page.id}
                        type="button"
                        onClick={() => {
                          setNewRolePages((prev) =>
                            prev.includes(page.id)
                              ? prev.filter((p) => p !== page.id)
                              : [...prev, page.id]
                          );
                        }}
                        className={`p-2 rounded-xl border text-left flex items-center gap-2 transition cursor-pointer text-xs font-bold ${
                          isChecked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950 shadow-2xs'
                            : 'bg-stone-50 border-stone-200 text-stone-400 hover:border-stone-300'
                        }`}
                      >
                        <PageIcon className={`w-3.5 h-3.5 ${isChecked ? 'text-emerald-700' : 'text-stone-400'}`} />
                        <span className="truncate text-[11px]">{page.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Capabilities Checkbox Strip */}
              <div>
                <div className="text-xs font-bold text-stone-700 mb-2">
                  Operational Capabilities
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {AVAILABLE_CAPABILITIES.map((cap) => {
                    const isChecked = newRoleCaps.includes(cap.id);
                    return (
                      <button
                        key={cap.id}
                        type="button"
                        onClick={() => {
                          setNewRoleCaps((prev) =>
                            prev.includes(cap.id)
                              ? prev.filter((c) => c !== cap.id)
                              : [...prev, cap.id]
                          );
                        }}
                        className={`p-2.5 rounded-xl border text-left flex items-start gap-2 transition cursor-pointer text-xs ${
                          isChecked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950 shadow-2xs'
                            : 'bg-stone-50 border-stone-200 text-stone-400 hover:border-stone-300'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {isChecked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-stone-300" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-[11px]">{cap.label}</div>
                          <div className="text-[10px] text-stone-400 leading-tight">{cap.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-stone-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddRoleOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingRole}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95"
                >
                  {isCreatingRole && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isCreatingRole ? 'Creating Role...' : 'Create Role'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white border border-stone-200/90 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                confirmModal.isDanger
                  ? 'bg-rose-50 border border-rose-200 text-rose-600'
                  : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
              }`}
            >
              {confirmModal.isDanger ? (
                <AlertCircle className="w-6 h-6" />
              ) : (
                <CheckCircle2 className="w-6 h-6" />
              )}
            </div>

            <div>
              <h3 className="text-base font-black text-stone-900">{confirmModal.title}</h3>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                {confirmModal.description}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmLoading}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                {t('common_cancel', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={confirmLoading}
                onClick={handleConfirmAction}
                className={`px-4 py-2.5 rounded-xl text-white font-black text-xs transition shadow-xs cursor-pointer active:scale-95 disabled:opacity-60 inline-flex items-center gap-1.5 ${
                  confirmModal.isDanger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {confirmLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{confirmLoading ? t('common_loading', 'Processing...') : confirmModal.confirmText}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
