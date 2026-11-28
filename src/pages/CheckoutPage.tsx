import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Lock,
  QrCode,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { apiFetch, ApiError, formatInr } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import { isProductComingSoon, type PaymentConfig, type Product } from '../types.ts';
import { MediaImage } from '../components/MediaImage.tsx';

export function CheckoutPage({ slug }: { slug: string }) {
  const { navigate } = useRouter();
  const { user, openAuthModal, refreshUser } = useAuth();

  const [product, setProduct] = useState<Product | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [utrNumber, setUtrNumber] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.name);
      setCustomerEmail((prev) => prev || user.email);
    }
  }, [user]);

  useEffect(() => {
    applyRouteSeo({
      title: 'UPI Checkout — Complete Payment Verification | REHAN DIGITAL',
      description: 'Pay via personal UPI QR and submit your UTR reference for manual verification.',
      path: `/checkout/${slug}`,
    });

    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<{ product: Product }>(`/api/products/${encodeURIComponent(slug)}`),
      apiFetch<PaymentConfig>('/api/checkout/payment-config'),
    ])
      .then(([prodRes, payRes]) => {
        if (!active) return;
        setProduct(prodRes.product);
        setPaymentConfig(payRes);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Checkout failed to load.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    return () => {
      if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    };
  }, [screenshotPreview]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (screenshotPreview) URL.revokeObjectURL(screenshotPreview);
    if (!file) {
      setScreenshotFile(null);
      setScreenshotPreview(null);
      return;
    }
    const allowedMimes = [
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
      'image/avif',
      'image/bmp',
    ];
    const hasImageExt = /\.(png|jpe?g|webp|gif|heic|heif|avif|bmp)$/i.test(file.name);
    if (file.type && !allowedMimes.includes(file.type.toLowerCase()) && !hasImageExt) {
      setSubmitError('Please upload a valid payment screenshot image (PNG, JPG, WebP, or HEIC).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setSubmitError('Screenshot file size must be 15 MB or less.');
      return;
    }
    setSubmitError('');
    setScreenshotFile(file);
    setScreenshotPreview(URL.createObjectURL(file));
  };

  const handleCopyUpi = async () => {
    if (!paymentConfig?.upiId) return;
    try {
      await navigator.clipboard.writeText(paymentConfig.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      // Clipboard fallback not needed
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    if (!user) {
      openAuthModal(`/checkout/${slug}`);
      return;
    }
    if (!screenshotFile) {
      setSubmitError('Please upload your UPI payment screenshot.');
      return;
    }
    const normalizedUtr = utrNumber.replace(/[\s\-_:./]+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{6,36}$/.test(normalizedUtr)) {
      setSubmitError(
        'Please enter a valid UTR / UPI reference number (6–36 letters or digits).'
      );
      return;
    }

    setSubmitError('');
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('productId', String(product.id));
      formData.append('customerName', (customerName || user.name || '').trim());
      formData.append('customerEmail', (customerEmail || user.email || '').trim());
      formData.append('utrNumber', normalizedUtr);
      formData.append('screenshot', screenshotFile);

      const res = await apiFetch<{
        order: { orderCode: string; status: string };
      }>('/api/orders', {
        method: 'POST',
        body: formData,
      });

      navigate(`/order/${res.order.orderCode}/pending`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await refreshUser();
        openAuthModal(`/checkout/${slug}`);
        setSubmitError(
          'Your customer session expired. Please sign in again to submit your payment verification.'
        );
        return;
      }
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error && err.message
            ? err.message
            : 'Unable to submit payment verification.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14">
        <div className="h-96 animate-pulse rounded-2xl bg-[#0E131F]" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Checkout Unavailable</h1>
        <p className="mt-2 text-sm text-slate-400">{error || 'Product not found.'}</p>
        <Link
          to="/store"
          className="mt-6 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Return to Store
        </Link>
      </div>
    );
  }

  if (isProductComingSoon(product)) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="rounded-2xl border border-amber-400/30 bg-[#0E131F] p-8">
          <span className="inline-flex items-center rounded-md border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
            COMING SOON
          </span>
          <h1 className="mt-4 font-display text-2xl font-bold text-white">{product.title}</h1>
          <p className="mt-2 text-sm text-slate-400">
            This bundle is marked Coming Soon and purchasing is currently disabled.
          </p>
          <Link
            to="/store"
            className="mt-6 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6]"
          >
            Browse Available Products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <Link
        to={`/product/${product.slug}`}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white mb-6"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Product</span>
      </Link>

      <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
        Direct UPI QR Checkout
      </h1>
      <p className="mt-1.5 text-sm text-slate-400">
        Pay via Google Pay, PhonePe, Paytm, or BHIM and submit your UTR reference for manual
        verification.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Personal UPI QR & Instructions */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6">
            <div className="flex items-center gap-4 border-b border-white/[0.08] pb-5">
              <div className="h-16 w-20 overflow-hidden rounded-lg bg-[#07090F] shrink-0">
                <MediaImage
                  src={product.image_url}
                  alt={product.title}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs text-[#60A5FA]">{product.category_name}</div>
                <div className="font-display text-sm font-semibold text-white truncate">
                  {product.title}
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                  {formatInr(product.price_inr)}
                </div>
              </div>
            </div>

            {/* Personal UPI QR Display (strictly real uploaded image or clear placeholder) */}
            <div className="mt-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Scan Personal UPI QR Code
                </h2>
                <span className="font-mono text-xs font-semibold text-[#60A5FA] tabular-nums">
                  Pay Exact: {formatInr(product.price_inr)}
                </span>
              </div>

              {paymentConfig?.hasQrCode && paymentConfig.qrUrl ? (
                <div className="mt-3 grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-white p-4 sm:grid-cols-12 sm:items-center">
                  <div className="sm:col-span-7 text-center">
                    <img
                      src={paymentConfig.qrUrl}
                      alt="Merchant Personal UPI QR Code"
                      className="mx-auto max-h-56 w-auto object-contain"
                    />
                  </div>
                  <div className="sm:col-span-5 border-t border-slate-200 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4 text-left">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Exact Amount to Pay
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {formatInr(product.price_inr)}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      Scan using Google Pay, PhonePe, Paytm, or BHIM and pay this exact INR amount.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-6 text-center">
                  <QrCode className="mx-auto h-10 w-10 text-amber-400" />
                  <p className="mt-3 text-sm font-semibold text-amber-200">
                    UPI QR Code Not Uploaded Yet
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    The store administrator has not uploaded their personal UPI QR image in Admin
                    Dashboard → Admin Setup yet. Please upload a real QR code before accepting
                    live payments.
                  </p>
                </div>
              )}

              {paymentConfig?.upiId && (
                <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">UPI ID</div>
                    <div className="font-mono text-xs font-medium text-white truncate">
                      {paymentConfig.upiId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0E131F] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 whitespace-nowrap shrink-0"
                  >
                    {copiedUpi ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="mt-5 space-y-2 text-xs leading-relaxed text-slate-400">
                <div className="font-semibold text-slate-200">Payment Instructions</div>
                {(paymentConfig?.paymentInstructions || '')
                  .split('\n')
                  .filter(Boolean)
                  .map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Customer Verification Submission Form */}
        <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8">
          {paymentConfig && !paymentConfig.paymentProcessingActive ? (
            <div className="py-10 text-center">
              <ShieldAlert className="mx-auto h-9 w-9 text-amber-400" />
              <h2 className="mt-4 font-display text-xl font-bold text-white">
                Payment Processing Currently Paused
              </h2>
              <p className="mt-2 max-w-md mx-auto text-sm text-slate-400">
                The store administrator has temporarily paused new UPI checkout submissions while
                updating store settings. Please check back shortly.
              </p>
            </div>
          ) : !user ? (
            <div className="py-8 text-center">
              <Lock className="mx-auto h-9 w-9 text-[#3B82F6]" />
              <h2 className="mt-4 font-display text-xl font-bold text-white">
                Sign in to Submit Payment Proof
              </h2>
              <p className="mt-2 max-w-md mx-auto text-sm text-slate-400">
                Your order, payment verification status, and digital download access are tied
                securely to your REHAN DIGITAL customer account.
              </p>
              <button
                type="button"
                onClick={() => openAuthModal(`/checkout/${slug}`)}
                className="mt-6 rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6]"
              >
                Sign In or Create Account
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitOrder} className="space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Submit UPI Payment Details
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Signed in as <span className="text-slate-200">{user.email}</span>
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white focus:border-[#3B82F6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Customer Email
                  </label>
                  <input
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white focus:border-[#3B82F6] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  UTR / UPI Transaction Reference Number
                </label>
                <input
                  type="text"
                  required
                  minLength={6}
                  maxLength={36}
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. 432891045612"
                  className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Enter the exact 12-digit UTR / reference number shown in GPay, PhonePe, Paytm, or
                  BHIM. Duplicate UTR reuse is blocked.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Upload Payment Screenshot (PNG, JPG, or WebP · Max 15 MB)
                </label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#07090F] p-5 text-center transition-colors hover:border-[#3B82F6]/60">
                  <Upload className="h-6 w-6 text-[#3B82F6]" />
                  <span className="mt-2 text-xs font-medium text-slate-200">
                    {screenshotFile ? screenshotFile.name : 'Click to select payment screenshot'}
                  </span>
                  <span className="mt-1 text-[11px] text-slate-500">
                    Stored securely for administrator review only
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,image/gif"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>

                {screenshotPreview && (
                  <div className="mt-3 overflow-hidden rounded-lg border border-white/10 bg-[#07090F] p-2">
                    <img
                      src={screenshotPreview}
                      alt="Selected payment screenshot preview"
                      className="max-h-48 mx-auto object-contain rounded"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-[#07090F] p-3.5 text-xs text-slate-400">
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Submitting this form creates an order in{' '}
                  <strong className="text-slate-200">Pending Verification</strong> status. No
                  payment is considered received until verified manually against bank/UPI records.
                </span>
              </div>

              {submitError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#2563EB] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting for Verification...'
                  : `Submit Payment Proof (${formatInr(product.price_inr)})`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
