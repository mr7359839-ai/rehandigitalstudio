import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Lock,
  RefreshCw,
  Star,
  XCircle,
} from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { apiFetch, apiFetchBlob, ApiError, formatDate, formatInr } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { Order } from '../types.ts';

export function OrderStatusPage({
  orderCode,
  expectedView,
}: {
  orderCode: string;
  expectedView: 'pending' | 'success' | 'rejected';
}) {
  const { navigate } = useRouter();
  const { user, loadingAuth, openAuthModal } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accessingDownload, setAccessingDownload] = useState(false);
  const [downloadNote, setDownloadNote] = useState('');

  // Verified review state
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ order: Order }>(
        `/api/orders/${encodeURIComponent(orderCode)}`
      );
      setOrder(res.order);

      // Keep URL synced with authoritative server status
      if (res.order.status === 'APPROVED' && expectedView !== 'success') {
        navigate(`/order/${res.order.order_code}/success`);
      } else if (res.order.status === 'REJECTED' && expectedView !== 'rejected') {
        navigate(`/order/${res.order.order_code}/rejected`);
      } else if (res.order.status === 'PENDING' && expectedView !== 'pending') {
        navigate(`/order/${res.order.order_code}/pending`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load order.');
    } finally {
      setLoading(false);
    }
  }, [orderCode, user, expectedView, navigate]);

  useEffect(() => {
    applyRouteSeo({
      title: `Order ${orderCode} Status | REHAN DIGITAL`,
      description: 'Track your REHAN DIGITAL UPI verification and digital download access.',
      path: `/order/${orderCode}/${expectedView}`,
    });
  }, [orderCode, expectedView]);

  useEffect(() => {
    if (loadingAuth) return;
    if (!user) {
      setLoading(false);
      return;
    }
    loadOrder();
  }, [loadingAuth, user, loadOrder]);

  const handleAccessDownload = async () => {
    if (!order) return;
    setError('');
    setAccessingDownload(true);
    try {
      const res = await apiFetch<{
        redeemUrl: string;
        filename?: string;
        deliveryNotes: string;
      }>(`/api/orders/${encodeURIComponent(order.order_code)}/access`, { method: 'POST' });
      if (res.deliveryNotes) setDownloadNote(res.deliveryNotes);

      const blob = await apiFetchBlob(res.redeemUrl);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = res.filename || `${order.product_slug || order.order_code}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      await loadOrder();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error && err.message
            ? err.message
            : 'Download access denied.'
      );
    } finally {
      setAccessingDownload(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setReviewMsg('');
    setSubmittingReview(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({ orderCode: order.order_code, rating, comment }),
      });
      setReviewMsg(res.message);
      await loadOrder();
    } catch (err) {
      setReviewMsg(err instanceof ApiError ? err.message : 'Failed to submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loadingAuth || loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <div className="h-72 animate-pulse rounded-2xl bg-[#0E131F]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <Lock className="mx-auto h-10 w-10 text-[#3B82F6]" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">
          Sign In to View Order {orderCode}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          For your security, order status and digital downloads require authentication.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal(`/order/${orderCode}/${expectedView}`)}
          className="mt-6 rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Order Not Found</h1>
        <p className="mt-2 text-sm text-slate-400">{error || 'Unable to locate this order.'}</p>
        <Link
          to="/orders"
          className="mt-6 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white"
        >
          View My Orders
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8">
        {/* Authoritative Server Status Banner */}
        {order.status === 'PENDING' && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/[0.08] pb-6">
            <div className="flex items-start gap-3.5">
              <Clock className="h-7 w-7 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-xs font-semibold text-amber-300">
                  Pending Verification
                </span>
                <h1 className="mt-1 font-display text-2xl font-bold text-white">
                  Order Submitted — Awaiting Manual Verification
                </h1>
                <p className="mt-1.5 text-sm text-slate-400">
                  Your UTR and screenshot have been recorded. Digital download access remains
                  locked until an administrator verifies the credit against actual UPI/bank records.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadOrder}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#07090F] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-white/30 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh Status</span>
            </button>
          </div>
        )}

        {order.status === 'APPROVED' && (
          <div className="flex items-start gap-3.5 border-b border-white/[0.08] pb-6">
            <CheckCircle2 className="h-7 w-7 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-xs font-semibold text-emerald-300">
                Payment Verified & Approved
              </span>
              <h1 className="mt-1 font-display text-2xl font-bold text-white">
                Your Digital Product Is Unlocked
              </h1>
              <p className="mt-1.5 text-sm text-slate-400">
                Manual payment verification succeeded. Use the button below to access your private
                digital repository.
              </p>
            </div>
          </div>
        )}

        {order.status === 'REJECTED' && (
          <div className="flex items-start gap-3.5 border-b border-white/[0.08] pb-6">
            <XCircle className="h-7 w-7 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <span className="text-xs font-semibold text-rose-300">Payment Rejected</span>
              <h1 className="mt-1 font-display text-2xl font-bold text-white">
                Payment Could Not Be Verified
              </h1>
              <p className="mt-1.5 text-sm text-slate-400">
                Digital download access is disabled because this submission could not be matched to
                a verified UPI credit.
              </p>
              {order.admin_note && (
                <div className="mt-3 rounded-lg border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-200">
                  Reason: {order.admin_note}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Order Receipt Summary */}
        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">Order Code</dt>
            <dd className="mt-1 font-mono font-semibold text-white tabular-nums">
              {order.order_code}
            </dd>
          </div>
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">Amount Paid</dt>
            <dd className="mt-1 font-mono font-semibold text-white tabular-nums">
              {formatInr(order.amount_inr)}
            </dd>
          </div>
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">Product</dt>
            <dd className="mt-1 font-medium text-white">{order.product_title_snapshot}</dd>
          </div>
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">UTR Reference</dt>
            <dd className="mt-1 font-mono text-white tabular-nums">{order.utr_number}</dd>
          </div>
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">Submitted On</dt>
            <dd className="mt-1 text-slate-200 tabular-nums">{formatDate(order.created_at)}</dd>
          </div>
          <div className="rounded-lg bg-[#07090F] p-3.5 border border-white/[0.06]">
            <dt className="text-xs text-slate-400">Customer Email</dt>
            <dd className="mt-1 text-slate-200 truncate">{order.customer_email}</dd>
          </div>
        </dl>

        {error && (
          <div className="mt-5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Strict Gated Download Module */}
        <div className="mt-6 pt-6 border-t border-white/[0.08]">
          {order.status === 'APPROVED' && order.canDownload ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleAccessDownload}
                disabled={accessingDownload}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>
                  {accessingDownload
                    ? 'Verifying Authorization...'
                    : 'Access Secure Digital Download'}
                </span>
              </button>
              {downloadNote && (
                <p className="text-xs text-slate-400">Delivery Note: {downloadNote}</p>
              )}
              <p className="text-xs text-slate-500">
                Download links are authorized per session. Downloads recorded:{' '}
                <span className="font-mono tabular-nums">{order.download_count}</span>
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-400">
                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                <span>
                  {order.status === 'PENDING'
                    ? 'Digital download is locked until manual admin approval.'
                    : 'Download access is disabled for rejected submissions.'}
                </span>
              </div>
              <Link
                to={order.status === 'REJECTED' ? '/contact' : '/orders'}
                className="text-xs font-semibold text-[#60A5FA] hover:text-white whitespace-nowrap shrink-0"
              >
                {order.status === 'REJECTED' ? 'Contact Support' : 'All Orders'}
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Verified Buyer Review Form (only when APPROVED and not yet reviewed) */}
      {order.status === 'APPROVED' && !order.hasReviewed && (
        <div className="mt-8 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8">
          <h2 className="font-display text-lg font-bold text-white">
            Leave a Verified Buyer Review
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Share honest feedback on {order.product_title_snapshot}.
          </p>
          <form onSubmit={handleReviewSubmit} className="mt-4 space-y-4">
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  aria-label={`Rate ${n} stars`}
                  className={`p-1 ${n <= rating ? 'text-[#3B82F6]' : 'text-slate-600'}`}
                >
                  <Star className="h-5 w-5 fill-current" />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              minLength={10}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="How are you using this bundle in your content workflow?"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
            />
            {reviewMsg && <p className="text-xs text-[#60A5FA]">{reviewMsg}</p>}
            <button
              type="submit"
              disabled={submittingReview}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]"
            >
              {submittingReview ? 'Submitting...' : 'Publish Verified Review'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
