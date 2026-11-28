import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Lock, LogOut, XCircle } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { apiFetch, formatDate, formatInr } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { Order } from '../types.ts';

export function OrdersPage() {
  const { navigate } = useRouter();
  const { user, loadingAuth, openAuthModal, logout } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    applyRouteSeo({
      title: 'My Orders & Downloads | REHAN DIGITAL',
      description: 'View your REHAN DIGITAL order history, UPI verification statuses, and approved downloads.',
      path: '/orders',
    });
  }, []);

  useEffect(() => {
    if (loadingAuth) return;
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch<{ orders: Order[] }>('/api/orders/my')
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, [loadingAuth, user]);

  if (loadingAuth || loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14">
        <div className="h-64 animate-pulse rounded-2xl bg-[#0E131F]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <Lock className="mx-auto h-10 w-10 text-[#3B82F6]" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">
          Customer Orders & Downloads
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Sign in to check your UPI verification status and access approved digital products.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('/orders')}
          className="mt-6 rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  const routeForStatus = (o: Order) => {
    if (o.status === 'APPROVED') return `/order/${o.order_code}/success`;
    if (o.status === 'REJECTED') return `/order/${o.order_code}/rejected`;
    return `/order/${o.order_code}/pending`;
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">My Orders</h1>
          <p className="mt-1 text-sm text-slate-400">
            Signed in as <span className="text-slate-200">{user.name}</span> ({user.email})
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0E131F] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/[0.08] bg-[#0E131F] p-12 text-center">
          <p className="font-display text-lg font-semibold text-white">No Orders Yet</p>
          <p className="mt-2 text-sm text-slate-400">
            Explore our digital creator bundles to place your first order.
          </p>
          <Link
            to="/store"
            className="mt-5 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white"
          >
            Explore Store
          </Link>
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0E131F]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/[0.08] text-xs text-slate-400">
              <tr>
                <th className="px-5 py-3.5 font-medium">Order Code</th>
                <th className="px-5 py-3.5 font-medium">Product</th>
                <th className="px-5 py-3.5 font-medium">UTR Reference</th>
                <th className="px-5 py-3.5 font-medium text-right">Amount</th>
                <th className="px-5 py-3.5 font-medium">Status</th>
                <th className="px-5 py-3.5 font-medium">Date</th>
                <th className="px-5 py-3.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-white tabular-nums whitespace-nowrap">
                    {order.order_code}
                  </td>
                  <td className="px-5 py-4 text-slate-200 font-medium">
                    {order.product_title_snapshot}
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                    {order.utr_number}
                  </td>
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-white text-right tabular-nums whitespace-nowrap">
                    {formatInr(order.amount_inr)}
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap">
                    {order.status === 'APPROVED' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approved</span>
                      </span>
                    )}
                    {order.status === 'PENDING' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Pending Verification</span>
                      </span>
                    )}
                    {order.status === 'REJECTED' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Rejected</span>
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4 text-xs text-slate-400 tabular-nums whitespace-nowrap">
                    {formatDate(order.created_at)}
                  </td>
                  <td className="px-5 py-4 text-right whitespace-nowrap">
                    <Link
                      to={routeForStatus(order)}
                      className={`inline-flex rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        order.status === 'APPROVED'
                          ? 'bg-[#2563EB] text-white hover:bg-[#3B82F6]'
                          : 'border border-white/10 bg-[#07090F] text-slate-200 hover:border-white/25'
                      }`}
                    >
                      {order.status === 'APPROVED' ? 'Access Download' : 'View Status'}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
