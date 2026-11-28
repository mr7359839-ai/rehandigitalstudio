import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  FileArchive,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  QrCode,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  apiFetchBlob,
  ApiError,
  formatDate,
  formatInr,
  setAdminAuthToken,
} from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { Link } from '../lib/router.tsx';
import { applyRouteSeo } from '../lib/seo.ts';
import type { AdminSetupState, Order, PaymentConfig, User } from '../types.ts';
import {
  AdminCategoriesAndFreePanel,
  AdminProductsPanel,
  uploadProductBundleZip,
} from '../components/admin/AdminCatalogPanels.tsx';
import {
  AdminBlogPanel,
  AdminCustomersPanel,
  AdminSiteSettingsPanel,
} from '../components/admin/AdminContentSettingsPanels.tsx';
import { MediaImage } from '../components/MediaImage.tsx';

type AdminTab =
  | 'overview'
  | 'setup'
  | 'payments'
  | 'upi'
  | 'products'
  | 'categories'
  | 'blog'
  | 'customers'
  | 'settings'
  | 'audit';

interface AuditRow {
  id: number;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  created_at: string;
}

function ProtectedScreenshotViewer({ filename }: { filename: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setBlobUrl(null);
    setErr('');

    apiFetchBlob(`/api/admin/uploads/screenshots/${encodeURIComponent(filename)}`, {
      isAdmin: true,
    })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (active) setErr('Screenshot could not be loaded.');
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filename]);

  if (err) return <p className="text-xs text-rose-400">{err}</p>;
  if (!blobUrl) return <div className="h-48 animate-pulse rounded-lg bg-[#07090F]" />;
  return (
    <img
      src={blobUrl}
      alt="Customer submitted UPI payment proof"
      className="max-h-72 w-full rounded-lg border border-white/10 bg-[#07090F] object-contain"
    />
  );
}

export function AdminPage() {
  const { user: customerUser, loadingAuth: loadingCustomerAuth, bootstrap, refreshBootstrap } =
    useAuth();

  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [loadingAdminAuth, setLoadingAdminAuth] = useState(true);
  const [customerDeniedMessage, setCustomerDeniedMessage] = useState('');

  const [authStatus, setAuthStatus] = useState<{
    needsSetup: boolean;
    passcodeConfigured: boolean;
    singleAdminLocked: boolean;
    passwordResetArmed?: boolean;
  } | null>(null);
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authVerificationCode, setAuthVerificationCode] = useState('');
  const [authPasscode, setAuthPasscode] = useState('');
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetCodeNotice, setResetCodeNotice] = useState('');
  const [sendingResetCode, setSendingResetCode] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Change Password modal state inside authenticated Admin Console
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [changePasswordError, setChangePasswordError] = useState('');
  const [changePasswordSaving, setChangePasswordSaving] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState('');

  // Overview state
  const [overview, setOverview] = useState<{
    stats: {
      totalOrders: number;
      pendingOrders: number;
      approvedOrders: number;
      rejectedOrders: number;
      approvedRevenueInr: number;
    };
    counts: {
      products: number;
      freeResources: number;
      blogPosts: number;
      customers: number;
    };
    setupSummary: {
      productId: number | null;
      productName: string;
      productPriceInr: number;
      productActive: boolean;
      upiId: string;
      hasQrCode: boolean;
      qrUrl: string | null;
      paymentProcessingActive: boolean;
    };
    recentLogs: AuditRow[];
  } | null>(null);

  // Dedicated Admin Setup state
  const [setupData, setSetupData] = useState<AdminSetupState | null>(null);
  const [setupTitle, setSetupTitle] = useState('');
  const [setupPriceInr, setSetupPriceInr] = useState('149');
  const [setupDescription, setSetupDescription] = useState('');
  const [setupImageUrl, setSetupImageUrl] = useState('');
  const [setupProductActive, setSetupProductActive] = useState(true);
  const [setupUpiId, setSetupUpiId] = useState('');
  const [setupInstructions, setSetupInstructions] = useState('');
  const [setupPaymentActive, setSetupPaymentActive] = useState(true);
  const [setupDownloadUrl, setSetupDownloadUrl] = useState('');
  const [setupDeliveryNotes, setSetupDeliveryNotes] = useState('');
  const [setupSaving, setSetupSaving] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [setupZipUploading, setSetupZipUploading] = useState(false);
  const [setupCoverUploading, setSetupCoverUploading] = useState(false);

  // Payment Verification state
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderFilter, setOrderFilter] = useState('PENDING');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedOrderWhatsappUrl, setSelectedOrderWhatsappUrl] = useState<string | null>(null);
  const [bankVerifiedConfirm, setBankVerifiedConfirm] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [verifyingOrder, setVerifyingOrder] = useState(false);

  // UPI & QR Settings state
  const [paymentSettings, setPaymentSettings] = useState<PaymentConfig | null>(null);
  const [upiId, setUpiId] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [paymentProcessingActive, setPaymentProcessingActive] = useState(true);
  const [qrUploading, setQrUploading] = useState(false);

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    applyRouteSeo({
      title: 'Private Admin Console | REHAN DIGITAL',
      description: 'Protected administration portal for REHAN DIGITAL.',
      path: '/admin',
    });

    let active = true;
    setLoadingAdminAuth(true);

    Promise.allSettled([
      apiFetch<{
        needsSetup: boolean;
        passcodeConfigured: boolean;
        singleAdminLocked: boolean;
        passwordResetArmed?: boolean;
      }>('/api/admin/auth/status'),
      apiFetch<{ user: User }>('/api/admin/auth/me'),
    ]).then(([statusRes, meRes]) => {
      if (!active) return;

      if (statusRes.status === 'fulfilled') {
        setAuthStatus(statusRes.value);
      } else {
        const reason = statusRes.reason;
        if (reason instanceof ApiError && reason.status === 403) {
          setCustomerDeniedMessage(reason.message);
        }
        setAuthStatus({
          needsSetup: false,
          passcodeConfigured: false,
          singleAdminLocked: true,
        });
      }

      if (meRes.status === 'fulfilled' && meRes.value.user.role === 'admin') {
        setAdminUser(meRes.value.user);
        setCustomerDeniedMessage('');
      } else {
        setAdminUser(null);
      }

      setLoadingAdminAuth(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const loadOverview = useCallback(async () => {
    const data = await apiFetch<NonNullable<typeof overview>>('/api/admin/overview');
    setOverview(data);
  }, []);

  const loadSetup = useCallback(async () => {
    const data = await apiFetch<AdminSetupState>('/api/admin/setup');
    setSetupData(data);
    if (data.product) {
      setSetupTitle(data.product.title);
      setSetupPriceInr(String(data.product.price_inr));
      setSetupDescription(data.product.description);
      setSetupImageUrl(data.product.image_url);
      setSetupProductActive(data.product.is_active);
      setSetupDownloadUrl(data.product.download_url || '');
      setSetupDeliveryNotes(data.product.delivery_notes || '');
    }
    setSetupUpiId(data.payment.upiId || '');
    setSetupInstructions(data.payment.paymentInstructions || '');
    setSetupPaymentActive(data.payment.paymentProcessingActive);
  }, []);

  const loadOrders = useCallback(async (statusFilter: string) => {
    const query = statusFilter === 'ALL' ? '' : `?status=${encodeURIComponent(statusFilter)}`;
    const res = await apiFetch<{ orders: Order[] }>(`/api/admin/orders${query}`);
    setOrders(res.orders);
  }, []);

  const loadPaymentSettings = useCallback(async () => {
    const res = await apiFetch<PaymentConfig>('/api/admin/payment-settings');
    setPaymentSettings(res);
    setUpiId(res.upiId || '');
    setPaymentInstructions(res.paymentInstructions || '');
    setPaymentProcessingActive(res.paymentProcessingActive);
  }, []);

  const loadAuditLogs = useCallback(async () => {
    const res = await apiFetch<{ logs: AuditRow[] }>('/api/admin/audit-logs');
    setAuditLogs(res.logs);
  }, []);

  useEffect(() => {
    if (!adminUser || adminUser.role !== 'admin') return;
    if (tab === 'overview') loadOverview();
    if (tab === 'setup') loadSetup();
    if (tab === 'payments') loadOrders(orderFilter);
    if (tab === 'upi') loadPaymentSettings();
    if (tab === 'audit') loadAuditLogs();
  }, [
    adminUser,
    tab,
    orderFilter,
    loadOverview,
    loadSetup,
    loadOrders,
    loadPaymentSettings,
    loadAuditLogs,
  ]);

  useEffect(() => {
    if (!selectedOrder || !adminUser || adminUser.role !== 'admin') {
      setSelectedOrderWhatsappUrl(null);
      return;
    }
    let active = true;
    apiFetch<{ whatsappUrl: string }>(`/api/admin/orders/${selectedOrder.id}/whatsapp-link`)
      .then((res) => {
        if (active) setSelectedOrderWhatsappUrl(res.whatsappUrl);
      })
      .catch(() => {
        if (active) setSelectedOrderWhatsappUrl(null);
      });
    return () => {
      active = false;
    };
  }, [selectedOrder, adminUser]);

  const handleRequestResetCode = async () => {
    setAuthError('');
    setResetCodeNotice('');
    if (!authEmail.trim()) {
      setAuthError('Enter your Administrator Email first.');
      return;
    }
    setSendingResetCode(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/admin/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email: authEmail.trim() }),
        }
      );
      setResetCodeNotice(res.message);
    } catch (err) {
      setAuthError(
        err instanceof ApiError ? err.message : 'Failed to request password reset token.'
      );
    } finally {
      setSendingResetCode(false);
    }
  };

  const handleAdminAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setResetCodeNotice('');

    if (authStatus?.needsSetup || isResetMode) {
      if (authPassword.length < 8) {
        setAuthError('Admin password must be at least 8 characters.');
        return;
      }
      if (authPassword !== authConfirmPassword) {
        setAuthError('Password and confirm password do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const endpoint = authStatus?.needsSetup
        ? '/api/admin/auth/claim'
        : isResetMode
          ? '/api/admin/auth/reset-password'
          : '/api/admin/auth/login';
      const body = authStatus?.needsSetup
        ? {
            name: authName.trim() || 'REHAN DIGITAL Admin',
            email: authEmail.trim(),
            password: authPassword,
            confirmPassword: authConfirmPassword,
            passcode: authPasscode,
          }
        : isResetMode
          ? {
              email: authEmail.trim(),
              newPassword: authPassword,
              confirmPassword: authConfirmPassword,
              resetToken: authVerificationCode.trim(),
            }
          : { email: authEmail.trim(), password: authPassword };

      const res = await apiFetch<{ token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAdminAuthToken(res.token);
      setAdminUser(res.user);
      setAuthStatus({
        needsSetup: false,
        passcodeConfigured: Boolean(authStatus?.passcodeConfigured),
        singleAdminLocked: true,
        passwordResetArmed: false,
      });
      setIsResetMode(false);
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthVerificationCode('');
      setAuthPasscode('');
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : 'Admin authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await apiFetch('/api/admin/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout network error
    } finally {
      setAdminAuthToken(null);
      setAdminUser(null);
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthVerificationCode('');
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError('');
    if (newPasswordInput.length < 8) {
      setChangePasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      setChangePasswordError('New password and confirm password do not match.');
      return;
    }
    setChangePasswordSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; token: string; user: User }>(
        '/api/admin/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: currentPasswordInput,
            newPassword: newPasswordInput,
            confirmPassword: confirmNewPasswordInput,
          }),
        }
      );
      setAdminAuthToken(res.token);
      setAdminUser(res.user);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setShowChangePasswordModal(false);
      flashNotice('Admin password permanently updated.');
    } catch (err) {
      setChangePasswordError(
        err instanceof ApiError ? err.message : 'Failed to update admin password.'
      );
    } finally {
      setChangePasswordSaving(false);
    }
  };

  const handleRevokeSessions = async () => {
    try {
      const res = await apiFetch<{ ok: boolean; token: string; user: User }>(
        '/api/admin/auth/revoke-sessions',
        { method: 'POST' }
      );
      setAdminAuthToken(res.token);
      setAdminUser(res.user);
      flashNotice('All prior admin sessions invalidated; fresh session issued.');
      await loadOverview();
    } catch (err) {
      flashNotice(err instanceof ApiError ? err.message : 'Failed to revoke sessions.');
    }
  };

  const handleDatabaseBackup = async () => {
    try {
      const res = await apiFetch<{ ok: boolean; filename: string }>('/api/admin/system/backup', {
        method: 'POST',
      });
      flashNotice(`Database snapshot created: ${res.filename}`);
      await loadOverview();
    } catch (err) {
      flashNotice(err instanceof ApiError ? err.message : 'Backup failed.');
    }
  };

  const handleVerifyOrder = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!selectedOrder) return;
    if (decision === 'APPROVED' && !bankVerifiedConfirm) {
      flashNotice('Please confirm you checked your actual bank/UPI statement first.');
      return;
    }
    setVerifyingOrder(true);
    try {
      await apiFetch(`/api/admin/orders/${selectedOrder.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          adminNote,
          bankVerifiedConfirm: decision === 'APPROVED' ? bankVerifiedConfirm : false,
        }),
      });
      flashNotice(`Order ${selectedOrder.order_code} marked ${decision}.`);
      setSelectedOrder(null);
      setBankVerifiedConfirm(false);
      setAdminNote('');
      await Promise.all([loadOrders(orderFilter), loadOverview()]);
    } catch (err) {
      flashNotice(err instanceof ApiError ? err.message : 'Verification failed.');
    } finally {
      setVerifyingOrder(false);
    }
  };

  const handleQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setQrUploading(true);
    try {
      const formData = new FormData();
      formData.append('qr', file);
      await apiFetch('/api/admin/payment-settings/qr', {
        method: 'POST',
        body: formData,
      });
      flashNotice('Personal UPI QR code uploaded.');
      await Promise.all([loadPaymentSettings(), loadSetup(), loadOverview()]);
    } catch (err) {
      flashNotice(err instanceof ApiError ? err.message : 'QR upload failed.');
    } finally {
      setQrUploading(false);
    }
  };

  const handleRemoveQr = async () => {
    await apiFetch('/api/admin/payment-settings/qr', { method: 'DELETE' });
    flashNotice('UPI QR code removed.');
    await Promise.all([loadPaymentSettings(), loadSetup(), loadOverview()]);
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/payment-settings', {
        method: 'PUT',
        body: JSON.stringify({ upiId, paymentInstructions, paymentProcessingActive }),
      });
      flashNotice('UPI ID and payment settings saved.');
      await Promise.all([loadPaymentSettings(), loadSetup(), loadOverview()]);
    } catch (err) {
      flashNotice(err instanceof ApiError ? err.message : 'Failed to save UPI settings.');
    }
  };

  const handleSetupCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSetupError('');
    setSetupCoverUploading(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const data = await apiFetch<{ url: string }>('/api/admin/media/upload', {
        method: 'POST',
        body: formData,
      });
      setSetupImageUrl(data.url);
      flashNotice('Product cover image uploaded.');
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'Cover image upload failed.');
    } finally {
      setSetupCoverUploading(false);
    }
  };

  const handleSetupZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !setupData?.product) return;
    setSetupError('');
    setSetupZipUploading(true);
    try {
      await uploadProductBundleZip(setupData.product.id, file);
      flashNotice('Product ZIP file uploaded to private backend storage.');
      await loadSetup();
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'ZIP upload failed.');
    } finally {
      setSetupZipUploading(false);
    }
  };

  const handleSetupZipRemove = async () => {
    if (!setupData?.product) return;
    setSetupError('');
    try {
      await apiFetch(`/api/admin/products/${setupData.product.id}/bundle-zip`, {
        method: 'DELETE',
      });
      flashNotice('Private ZIP file removed.');
      await loadSetup();
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'Failed to remove ZIP file.');
    }
  };

  const handleSaveSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupData?.product) return;
    setSetupError('');
    setSetupSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; setup: AdminSetupState }>('/api/admin/setup', {
        method: 'PUT',
        body: JSON.stringify({
          productId: setupData.product.id,
          title: setupTitle,
          priceInr: Number(setupPriceInr),
          description: setupDescription,
          imageUrl: setupImageUrl,
          isActive: setupProductActive,
          downloadUrl: setupDownloadUrl.trim(),
          deliveryNotes: setupDeliveryNotes,
          upiId: setupUpiId,
          paymentInstructions: setupInstructions,
          paymentProcessingActive: setupPaymentActive,
        }),
      });
      setSetupData(res.setup);
      flashNotice('Admin Setup product and payment configuration saved.');
      await loadOverview();
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'Failed to save Admin Setup.');
    } finally {
      setSetupSaving(false);
    }
  };

  if (loadingAdminAuth || loadingCustomerAuth || !authStatus) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16">
        <div className="h-64 animate-pulse rounded-2xl bg-[#0E131F]" />
      </div>
    );
  }

  // Strict RBAC Gate: Logged-in customer accounts are denied access to the private Admin route
  if (!adminUser && (customerDeniedMessage || (customerUser && customerUser.role === 'customer'))) {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <div className="rounded-2xl border border-rose-500/30 bg-[#0E131F] p-7 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-4 font-display text-2xl font-bold text-white">403 — Access Denied</h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {customerDeniedMessage ||
              'Customer accounts do not have permission to view or access the private Admin Console.'}
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              to="/"
              className="rounded-lg bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#3B82F6]"
            >
              Return to Storefront
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Gate: Unauthenticated Private Admin Route
  if (!adminUser || adminUser.role !== 'admin') {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-2xl border border-white/[0.08] bg-[#0E131F] p-7">
          <div className="flex items-center gap-2.5 text-[#3B82F6]">
            <Lock className="h-5 w-5" />
            <span className="text-xs font-semibold">Private Administration Portal</span>
          </div>

          <h1 className="mt-3 font-display text-2xl font-bold text-white">
            {authStatus.needsSetup
              ? 'Configure Permanent Admin Password'
              : isResetMode
                ? 'Reset Admin Password'
                : 'Administrator Sign In'}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {authStatus.needsSetup
              ? 'Privately enter and confirm your permanent Administrator Password below. Your password is stored exclusively as a salted scrypt hash in the database.'
              : isResetMode
                ? 'Request a single-use, 15-minute password reset token sent to the registered administrator email address.'
                : 'Sign in with your administrator email and password to access the REHAN DIGITAL Admin Console.'}
          </p>

          <form onSubmit={handleAdminAuthSubmit} className="mt-5 space-y-4">
            {authStatus.needsSetup && (
              <>
                {authStatus.passcodeConfigured && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Server ADMIN_PASSCODE
                    </label>
                    <input
                      type="password"
                      required
                      minLength={12}
                      value={authPasscode}
                      onChange={(e) => setAuthPasscode(e.target.value)}
                      placeholder="Configured server setup passcode"
                      className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Administrator Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Administrator Name"
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Administrator Email
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Enter administrator email"
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            {isResetMode && !authStatus.needsSetup && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-300">
                    Single-Use Reset Token (15-min expiry)
                  </label>
                  <button
                    type="button"
                    disabled={sendingResetCode}
                    onClick={handleRequestResetCode}
                    className="text-[11px] font-medium text-[#60A5FA] hover:underline disabled:opacity-50"
                  >
                    {sendingResetCode ? 'Sending Token...' : 'Send Reset Token to Email'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={authVerificationCode}
                  onChange={(e) => setAuthVerificationCode(e.target.value)}
                  placeholder="Enter single-use reset token from email"
                  className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-sm text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {authStatus.needsSetup || isResetMode ? 'New Admin Password' : 'Admin Password'}
                {(authStatus.needsSetup || isResetMode) && (
                  <span className="text-slate-500"> (min 8 chars)</span>
                )}
              </label>
              <input
                type="password"
                required
                minLength={authStatus.needsSetup || isResetMode ? 8 : 1}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            {(authStatus.needsSetup || isResetMode) && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Confirm New Admin Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
            )}

            {resetCodeNotice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                {resetCodeNotice}
              </div>
            )}

            {authError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-lg bg-[#2563EB] py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
            >
              {authSubmitting
                ? 'Verifying...'
                : authStatus.needsSetup
                  ? 'Save Permanent Admin Password & Sign In'
                  : isResetMode
                    ? 'Reset Admin Password & Sign In'
                    : 'Sign In to Admin Console'}
            </button>

            {!authStatus.needsSetup && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setIsResetMode((prev) => !prev);
                    setAuthError('');
                    setResetCodeNotice('');
                    setAuthPassword('');
                    setAuthConfirmPassword('');
                    setAuthVerificationCode('');
                  }}
                  className="text-xs font-medium text-[#60A5FA] hover:text-blue-300"
                >
                  {isResetMode ? '← Back to Administrator Sign In' : 'Forgot Admin Password?'}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'setup', label: 'Admin Setup', icon: <SlidersHorizontal className="h-4 w-4" /> },
    { id: 'payments', label: 'Payment Verification', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'upi', label: 'UPI & QR Settings', icon: <QrCode className="h-4 w-4" /> },
    { id: 'products', label: 'Products & ZIPs', icon: <Package className="h-4 w-4" /> },
    { id: 'categories', label: 'Categories & Free', icon: <FolderOpen className="h-4 w-4" /> },
    { id: 'blog', label: 'Blog', icon: <FileText className="h-4 w-4" /> },
    { id: 'customers', label: 'Customers & Inbox', icon: <Users className="h-4 w-4" /> },
    { id: 'settings', label: 'Site, AdSense & Legal', icon: <Settings className="h-4 w-4" /> },
    { id: 'audit', label: 'Audit Logs', icon: <ShieldAlert className="h-4 w-4" /> },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            REHAN DIGITAL Admin Console
          </h1>
          <p className="text-xs text-slate-400">Signed in as {adminUser.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {notice && (
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">
              {notice}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setChangePasswordError('');
              setShowChangePasswordModal((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Change Password</span>
          </button>
          <button
            type="button"
            onClick={handleDatabaseBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white"
          >
            <Database className="h-3.5 w-3.5" />
            <span>Backup DB</span>
          </button>
          <button
            type="button"
            onClick={handleRevokeSessions}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Revoke Sessions</span>
          </button>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E131F] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {showChangePasswordModal && (
        <form
          onSubmit={handleChangeAdminPassword}
          className="mt-5 rounded-xl border border-[#3B82F6]/30 bg-[#0E131F] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Change Administrator Password
            </h2>
            <button
              type="button"
              onClick={() => setShowChangePasswordModal(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPasswordInput}
                onChange={(e) => setCurrentPasswordInput(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                New Password (min 8 chars)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmNewPasswordInput}
                onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
          {changePasswordError && (
            <p className="text-xs text-rose-400">{changePasswordError}</p>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={changePasswordSaving}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
            >
              {changePasswordSaving ? 'Updating Password...' : 'Save New Admin Password'}
            </button>
          </div>
        </form>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Sidebar */}
        <aside className="lg:col-span-3">
          <nav className="flex flex-row gap-1 overflow-x-auto pb-2 lg:flex-col lg:pb-0">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-300 hover:bg-[#0E131F] hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Main Panel */}
        <div className="lg:col-span-9">
          {tab === 'overview' && overview && (
            <div className="space-y-8">
              {/* Primary Product & UPI Setup Snapshot */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Active Store Product & UPI Configuration
                    </h2>
                    <p className="text-xs text-slate-400">
                      Live details shown on your storefront and UPI QR checkout page.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('setup')}
                    className="rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]"
                  >
                    Edit in Admin Setup
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-12 md:items-center">
                  <div className="md:col-span-3">
                    {overview.setupSummary.hasQrCode && overview.setupSummary.qrUrl ? (
                      <div className="rounded-xl border border-white/10 bg-white p-3 text-center">
                        <img
                          src={overview.setupSummary.qrUrl}
                          alt="Active Personal UPI QR Code"
                          className="mx-auto max-h-36 w-auto object-contain"
                        />
                        <div className="mt-1.5 text-[11px] font-medium text-slate-700">
                          UPI QR Code
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-5 text-center">
                        <QrCode className="mx-auto h-7 w-7 text-amber-400" />
                        <div className="mt-2 text-xs font-medium text-amber-200">
                          No QR Uploaded
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-9 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
                      <div className="text-xs text-slate-400">Product Name</div>
                      <div className="mt-1 font-display text-sm font-semibold text-white">
                        {overview.setupSummary.productName || 'Not configured'}
                      </div>
                      <div className="mt-2 text-xs">
                        <span
                          className={
                            overview.setupSummary.productActive
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                          }
                        >
                          {overview.setupSummary.productActive ? 'Product Active' : 'Product Inactive'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
                      <div className="text-xs text-slate-400">Product Price</div>
                      <div className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                        {formatInr(overview.setupSummary.productPriceInr || 0)}
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
                      <div className="text-xs text-slate-400">Personal UPI ID</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-[#60A5FA] break-all">
                        {overview.setupSummary.upiId || 'Not configured'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
                      <div className="text-xs text-slate-400">Payment Processing</div>
                      <div
                        className={`mt-1 text-sm font-semibold ${
                          overview.setupSummary.paymentProcessingActive
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }`}
                      >
                        {overview.setupSummary.paymentProcessingActive
                          ? 'Active (Manual UPI Verification)'
                          : 'Paused by Admin'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                  <div className="text-xs text-slate-400">Total Orders</div>
                  <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                    {overview.stats.totalOrders || 0}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                  <div className="text-xs text-amber-300">Pending Payments</div>
                  <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                    {overview.stats.pendingOrders || 0}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                  <div className="text-xs text-emerald-300">Approved Payments</div>
                  <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                    {overview.stats.approvedOrders || 0}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                  <div className="text-xs text-rose-300">Rejected Payments</div>
                  <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                    {overview.stats.rejectedOrders || 0}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4">
                  <div className="text-slate-400">Verified Revenue</div>
                  <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {formatInr(overview.stats.approvedRevenueInr || 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4">
                  <div className="text-slate-400">Store Products</div>
                  <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {overview.counts.products}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4">
                  <div className="text-slate-400">Blog Articles</div>
                  <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {overview.counts.blogPosts}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4">
                  <div className="text-slate-400">Customers</div>
                  <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                    {overview.counts.customers}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                <h2 className="font-display text-base font-semibold text-white mb-4">
                  Recent Security & Verification Events
                </h2>
                <div className="space-y-2.5 text-xs">
                  {overview.recentLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] pb-2 last:border-b-0"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#60A5FA]">{log.action}</span>{' '}
                        <span className="text-slate-300">· {log.details}</span>
                      </div>
                      <span className="text-slate-500 tabular-nums">{log.created_at}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'setup' && setupData && (
            <form onSubmit={handleSaveSetup} className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Admin Setup — Product, UPI Payment & Private Delivery
                </h2>
                <p className="text-xs text-slate-400">
                  Manage your main digital bundle, personal UPI QR & ID, and private delivery file
                  or link. Private download credentials stay strictly server-side until manual
                  payment approval.
                </p>
              </div>

              {/* 1. Product Details */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4">
                <h3 className="font-display text-base font-semibold text-white">
                  1. Product Details
                </h3>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Product Name
                    </label>
                    <input
                      type="text"
                      required
                      value={setupTitle}
                      onChange={(e) => setSetupTitle(e.target.value)}
                      placeholder="5000+ Car Crash Reels Bundle"
                      className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Product Price (INR ₹)
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={setupPriceInr}
                      onChange={(e) => setSetupPriceInr(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-sm text-white tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Product Description
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={setupDescription}
                    onChange={(e) => setSetupDescription(e.target.value)}
                    placeholder="5000+ Car Crash Reels Videos Bundle."
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-12 sm:items-center">
                  <div className="sm:col-span-4">
                    <div className="aspect-video overflow-hidden rounded-lg border border-white/10 bg-[#07090F]">
                      {setupImageUrl && (
                        <MediaImage
                          src={setupImageUrl}
                          alt={setupTitle || 'Product Cover'}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-8 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Product Cover Image
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={setupImageUrl}
                          onChange={(e) => setSetupImageUrl(e.target.value)}
                          className="flex-1 min-w-[200px] rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
                        />
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#07090F] px-3.5 py-2 text-xs font-medium text-white hover:border-[#3B82F6]">
                          <Upload className="h-3.5 w-3.5" />
                          <span>{setupCoverUploading ? 'Uploading...' : 'Upload Cover'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleSetupCoverUpload}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Product Status
                      </label>
                      <div className="inline-flex rounded-lg border border-white/10 bg-[#07090F] p-1">
                        <button
                          type="button"
                          onClick={() => setSetupProductActive(true)}
                          className={`rounded-md px-4 py-1.5 text-xs font-semibold ${
                            setupProductActive
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Active
                        </button>
                        <button
                          type="button"
                          onClick={() => setSetupProductActive(false)}
                          className={`rounded-md px-4 py-1.5 text-xs font-semibold ${
                            !setupProductActive
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Inactive
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Personal UPI Payment Details */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display text-base font-semibold text-white">
                    2. Personal UPI Payment Details
                  </h3>
                  <div className="inline-flex rounded-lg border border-white/10 bg-[#07090F] p-1">
                    <button
                      type="button"
                      onClick={() => setSetupPaymentActive(true)}
                      className={`rounded-md px-3.5 py-1 text-xs font-semibold ${
                        setupPaymentActive
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Payments Active
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupPaymentActive(false)}
                      className={`rounded-md px-3.5 py-1 text-xs font-semibold ${
                        !setupPaymentActive
                          ? 'bg-amber-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Payments Paused
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {/* QR Preview with Exact Price Right Next to QR */}
                  <div className="lg:col-span-6 space-y-3">
                    {setupData.payment.hasQrCode && setupData.payment.qrUrl ? (
                      <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-white p-4 sm:grid-cols-12 sm:items-center">
                        <div className="sm:col-span-7 text-center">
                          <img
                            src={setupData.payment.qrUrl}
                            alt="Uploaded Personal UPI QR Code"
                            className="mx-auto max-h-52 w-auto object-contain"
                          />
                        </div>
                        <div className="sm:col-span-5 border-t border-slate-200 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            Checkout Price
                          </div>
                          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                            {formatInr(Number(setupPriceInr) || 0)}
                          </div>
                          <div className="mt-1 text-xs text-slate-600 line-clamp-2">
                            {setupTitle}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-6 text-center">
                        <QrCode className="mx-auto h-9 w-9 text-amber-400" />
                        <p className="mt-2 text-xs font-semibold text-amber-200">
                          No Personal UPI QR Code Uploaded
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>
                          {qrUploading
                            ? 'Uploading...'
                            : setupData.payment.hasQrCode
                              ? 'Replace QR Code'
                              : 'Upload QR Code'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleQrUpload}
                          className="sr-only"
                        />
                      </label>

                      {setupData.payment.hasQrCode && (
                        <button
                          type="button"
                          onClick={handleRemoveQr}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove QR</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-6 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Personal UPI ID
                      </label>
                      <input
                        type="text"
                        value={setupUpiId}
                        onChange={(e) => setSetupUpiId(e.target.value)}
                        placeholder="8431680850@ptyes"
                        className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-sm text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Customer Payment Instructions
                      </label>
                      <textarea
                        rows={5}
                        value={setupInstructions}
                        onChange={(e) => setSetupInstructions(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-xs text-white leading-relaxed"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Secure Private Download Delivery */}
              <div className="rounded-xl border border-[#3B82F6]/30 bg-[#0E131F] p-6 space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    3. Secure Private Product Delivery (Product Download Link)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Stored privately in the backend database and streamed through single-use server
                    download tickets only after manual payment approval. Never exposed in public APIs
                    or page source.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1.5">
                    Product Download Link
                  </label>
                  <input
                    type="url"
                    value={setupDownloadUrl}
                    onChange={(e) => setSetupDownloadUrl(e.target.value)}
                    placeholder="https://drive.google.com/file/d/YOUR_FILE_ID/view?usp=sharing"
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-xs text-white"
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                    Paste your Google Drive single-file share link (such as a <code className="text-slate-300">.zip</code> bundle) or direct HTTPS file link. Customers never see the raw URL before or during checkout, and downloads are proxied through your server after you approve their UPI payment.
                  </p>
                </div>

                {setupData.product && (
                  <div className="rounded-lg border border-white/10 bg-[#07090F] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-xs text-slate-300">
                        <FileArchive className="h-4 w-4 text-slate-400" />
                        <span>
                          {setupData.product.has_bundle_zip
                            ? `Legacy Server ZIP Stored: ${setupData.product.bundle_filename}`
                            : 'Optional Legacy Server ZIP Upload (Not required when Product Download Link is set)'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0E131F] px-3.5 py-1.5 text-xs font-medium text-white hover:border-[#3B82F6]">
                          <Upload className="h-3.5 w-3.5" />
                          <span>
                            {setupZipUploading
                              ? 'Uploading ZIP...'
                              : setupData.product.has_bundle_zip
                                ? 'Replace Legacy ZIP'
                                : 'Upload Legacy ZIP'}
                          </span>
                          <input
                            type="file"
                            accept=".zip,application/zip"
                            onChange={handleSetupZipUpload}
                            className="sr-only"
                          />
                        </label>
                        {setupData.product.has_bundle_zip && (
                          <button
                            type="button"
                            onClick={handleSetupZipRemove}
                            className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
                          >
                            Remove ZIP
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Post-Approval Delivery Notes (Shown only after payment approval)
                  </label>
                  <input
                    type="text"
                    value={setupDeliveryNotes}
                    onChange={(e) => setSetupDeliveryNotes(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
              </div>

              {setupError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                  {setupError}
                </div>
              )}

              <button
                type="submit"
                disabled={setupSaving}
                className="rounded-lg bg-[#2563EB] px-6 py-3 text-sm font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
              >
                {setupSaving ? 'Saving Setup...' : 'Save Admin Setup Details'}
              </button>
            </form>
          )}

          {tab === 'payments' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    Manual UPI Payment Verification
                  </h2>
                  <p className="text-xs text-slate-400">
                    Always confirm the UTR against your actual bank or UPI app statement before
                    approving.
                  </p>
                </div>
                <div className="flex gap-1.5 rounded-lg border border-white/[0.08] bg-[#0E131F] p-1">
                  {['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setOrderFilter(st);
                        setSelectedOrder(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                        orderFilter === st
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0E131F]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.08] text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-medium">Order</th>
                        <th className="px-4 py-3 font-medium">Customer</th>
                        <th className="px-4 py-3 font-medium">UTR</th>
                        <th className="px-4 py-3 font-medium text-right">Amount</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {orders.map((o) => (
                        <tr
                          key={o.id}
                          onClick={() => {
                            setSelectedOrder(o);
                            setBankVerifiedConfirm(false);
                            setAdminNote(o.admin_note || '');
                          }}
                          className={`cursor-pointer transition-colors hover:bg-white/[0.03] ${
                            selectedOrder?.id === o.id ? 'bg-[#2563EB]/10' : ''
                          }`}
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-white">
                            {o.order_code}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            <div>{o.customer_name}</div>
                            <div className="text-[11px] text-slate-500">{o.customer_email}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-300">{o.utr_number}</td>
                          <td className="px-4 py-3 font-mono text-right text-white tabular-nums">
                            {formatInr(o.amount_inr)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {o.status === 'PENDING' && (
                              <span className="inline-flex items-center gap-1 text-amber-400">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Pending</span>
                              </span>
                            )}
                            {o.status === 'APPROVED' && (
                              <span className="inline-flex items-center gap-1 text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Approved</span>
                              </span>
                            )}
                            {o.status === 'REJECTED' && (
                              <span className="inline-flex items-center gap-1 text-rose-400">
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Rejected</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {orders.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                            No orders in {orderFilter} state.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
                  {!selectedOrder ? (
                    <div className="py-12 text-center text-xs text-slate-400">
                      Select an order from the table to inspect the payment screenshot and UTR.
                    </div>
                  ) : (
                    <div className="space-y-4 text-xs">
                      <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                        <span className="font-mono font-bold text-white">
                          {selectedOrder.order_code}
                        </span>
                        <span className="text-slate-400">
                          {formatDate(selectedOrder.created_at)}
                        </span>
                      </div>

                      <div className="space-y-1 text-slate-300">
                        <div>
                          Product:{' '}
                          <strong className="text-white">
                            {selectedOrder.product_title_snapshot}
                          </strong>
                        </div>
                        <div>
                          Expected Amount:{' '}
                          <strong className="font-mono text-white">
                            {formatInr(selectedOrder.amount_inr)}
                          </strong>
                        </div>
                        <div>
                          Submitted UTR:{' '}
                          <strong className="font-mono text-[#60A5FA]">
                            {selectedOrder.utr_number}
                          </strong>
                        </div>
                        <div>
                          Customer: {selectedOrder.customer_name} ({selectedOrder.customer_email})
                        </div>
                      </div>

                      {selectedOrderWhatsappUrl && (
                        <div>
                          <a
                            href={selectedOrderWhatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <span>Send Order Alert to Admin WhatsApp</span>
                          </a>
                        </div>
                      )}

                      {selectedOrder.screenshot_filename && (
                        <div>
                          <div className="mb-1.5 font-medium text-slate-300">
                            Payment Screenshot
                          </div>
                          <ProtectedScreenshotViewer
                            filename={selectedOrder.screenshot_filename}
                          />
                        </div>
                      )}

                      {selectedOrder.status === 'PENDING' ? (
                        <div className="space-y-3 pt-2 border-t border-white/[0.08]">
                          <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={bankVerifiedConfirm}
                              onChange={(e) => setBankVerifiedConfirm(e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>
                              I verified UTR <span className="font-mono">{selectedOrder.utr_number}</span>{' '}
                              for {formatInr(selectedOrder.amount_inr)} in my actual bank/UPI
                              statement.
                            </span>
                          </label>

                          <div>
                            <label className="block text-slate-400 mb-1">
                              Verification / Rejection Note (required if rejecting)
                            </label>
                            <input
                              type="text"
                              value={adminNote}
                              onChange={(e) => setAdminNote(e.target.value)}
                              placeholder="e.g. Verified in SBI UPI statement / UTR not found"
                              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              disabled={verifyingOrder}
                              onClick={() => handleVerifyOrder('APPROVED')}
                              className="rounded-lg bg-emerald-600 py-2.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              Approve Payment
                            </button>
                            <button
                              type="button"
                              disabled={verifyingOrder}
                              onClick={() => handleVerifyOrder('REJECTED')}
                              className="rounded-lg bg-rose-600 py-2.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                              Reject Payment
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg bg-[#07090F] p-3 text-slate-400">
                          Status: <strong className="text-white">{selectedOrder.status}</strong>
                          {selectedOrder.admin_note && (
                            <div className="mt-1">Note: {selectedOrder.admin_note}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'upi' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Personal UPI QR & Payment Settings
                </h2>
                <p className="text-xs text-slate-400">
                  Upload your real personal UPI QR code image. It appears automatically on the
                  customer checkout page.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Personal UPI QR Image
                  </h3>

                  {paymentSettings?.hasQrCode && paymentSettings.qrUrl ? (
                    <div className="rounded-xl bg-white p-4 text-center">
                      <img
                        src={paymentSettings.qrUrl}
                        alt="Uploaded Personal UPI QR Code"
                        className="mx-auto max-h-60 object-contain"
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-8 text-center">
                      <QrCode className="mx-auto h-10 w-10 text-amber-400" />
                      <p className="mt-3 text-xs font-semibold text-amber-200">
                        No QR Code Uploaded Yet
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Checkout currently displays a placeholder notice until you upload your real
                        QR image.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {qrUploading
                          ? 'Uploading...'
                          : paymentSettings?.hasQrCode
                            ? 'Replace QR Code'
                            : 'Upload QR Code'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleQrUpload}
                        className="sr-only"
                      />
                    </label>

                    {paymentSettings?.hasQrCode && (
                      <button
                        type="button"
                        onClick={handleRemoveQr}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove QR</span>
                      </button>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={handleSavePaymentSettings}
                  className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Personal UPI ID
                    </label>
                    <input
                      type="text"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourname@okaxis"
                      className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-sm text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Customer Payment Instructions
                    </label>
                    <textarea
                      rows={6}
                      value={paymentInstructions}
                      onChange={(e) => setPaymentInstructions(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-xs text-white leading-relaxed"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentProcessingActive}
                      onChange={(e) => setPaymentProcessingActive(e.target.checked)}
                    />
                    <span>Enable manual UPI payment submissions on checkout</span>
                  </label>

                  <button
                    type="submit"
                    className="rounded-lg bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#3B82F6]"
                  >
                    Save UPI Settings
                  </button>
                </form>
              </div>
            </div>
          )}

          {tab === 'products' && (
            <AdminProductsPanel
              categories={bootstrap?.categories || []}
              onNotice={flashNotice}
            />
          )}

          {tab === 'categories' && (
            <AdminCategoriesAndFreePanel
              categories={bootstrap?.categories || []}
              onCategoriesChanged={refreshBootstrap}
              onNotice={flashNotice}
            />
          )}

          {tab === 'blog' && <AdminBlogPanel onNotice={flashNotice} />}

          {tab === 'customers' && <AdminCustomersPanel onNotice={flashNotice} />}

          {tab === 'settings' && (
            <AdminSiteSettingsPanel onSaved={refreshBootstrap} onNotice={flashNotice} />
          )}

          {tab === 'audit' && (
            <div className="space-y-4">
              <h2 className="font-display text-xl font-bold text-white">Security Audit Logs</h2>
              <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0E131F]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.08] text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Actor</th>
                      <th className="px-4 py-3 font-medium">Target</th>
                      <th className="px-4 py-3 font-medium">Details</th>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-[#60A5FA] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {log.actor_email || 'System'}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-400">
                          {log.target_type}:{log.target_id}
                        </td>
                        <td className="px-4 py-3 text-slate-300">{log.details}</td>
                        <td className="px-4 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {log.created_at}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
