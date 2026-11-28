import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { apiFetch, ApiError, formatDate, formatInr } from '../../lib/api.ts';
import type { BlogPost } from '../../types.ts';

const BLOG_CATEGORIES = [
  'Video Editing Tips',
  'Instagram Reels Tips',
  'Content Creation',
  'Creator Tools',
  'Social Media Growth',
  'Digital Resources',
  'Tutorials',
];

export function AdminBlogPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(BLOG_CATEGORIES[0]);
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [featuredImage, setFeaturedImage] = useState(
    '/src/assets/images/blog_editing_workflow_1795840217717.jpg'
  );
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [author, setAuthor] = useState('Rehan Digital Editorial');
  const [isPublished, setIsPublished] = useState(true);
  const [error, setError] = useState('');

  const loadPosts = async () => {
    const res = await apiFetch<{ posts: BlogPost[] }>('/api/admin/blog');
    setPosts(res.posts);
  };

  useEffect(() => {
    loadPosts();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory(BLOG_CATEGORIES[0]);
    setExcerpt('');
    setContent('');
    setFeaturedImage('/src/assets/images/blog_editing_workflow_1795840217717.jpg');
    setSeoTitle('');
    setSeoDescription('');
    setAuthor('Rehan Digital Editorial');
    setIsPublished(true);
    setError('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        title,
        category,
        excerpt,
        content,
        featuredImage,
        seoTitle: seoTitle || title,
        seoDescription: seoDescription || excerpt,
        author,
        isPublished,
      };
      if (editingId) {
        await apiFetch(`/api/admin/blog/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotice('Blog article updated.');
      } else {
        await apiFetch('/api/admin/blog', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotice('Blog article published.');
      }
      setShowForm(false);
      resetForm();
      await loadPosts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save article.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-white">Blog & SEO Articles</h2>
          <p className="text-xs text-slate-400">
            Original tutorials indexed automatically in /sitemap.xml
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm((p) => !p);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? 'Close Editor' : 'New Article'}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Article Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              >
                {BLOG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Excerpt</label>
            <input
              type="text"
              required
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Article Content (separate paragraphs with blank lines; start headings with ## )
            </label>
            <textarea
              rows={8}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white font-sans leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">SEO Meta Title</label>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">SEO Meta Description</label>
              <input
                type="text"
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Featured Image URL</label>
              <input
                type="text"
                value={featuredImage}
                onChange={(e) => setFeaturedImage(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Author</label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
            />
            <span>Published publicly</span>
          </label>

          {error && <p className="text-xs text-rose-400">{error}</p>}
          <button
            type="submit"
            className="rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white"
          >
            {editingId ? 'Save Article' : 'Publish Article'}
          </button>
        </form>
      )}

      <div className="space-y-3">
        {posts.map((post) => (
          <div
            key={post.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0E131F] p-4 text-xs"
          >
            <div className="min-w-0">
              <div className="font-semibold text-white">{post.title}</div>
              <div className="mt-1 text-slate-400">
                {post.category} · {formatDate(post.published_at)} ·{' '}
                {post.is_published ? 'Published' : 'Draft'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingId(post.id);
                  setTitle(post.title);
                  setCategory(post.category);
                  setExcerpt(post.excerpt);
                  setContent(post.content || '');
                  setFeaturedImage(post.featured_image);
                  setSeoTitle(post.seo_title);
                  setSeoDescription(post.seo_description);
                  setAuthor(post.author);
                  setIsPublished(Boolean(post.is_published));
                  setShowForm(true);
                }}
                className="inline-flex items-center gap-1 rounded border border-white/10 px-2.5 py-1 text-slate-200"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/admin/blog/${post.id}`, { method: 'DELETE' });
                  onNotice('Article deleted.');
                  await loadPosts();
                }}
                className="inline-flex items-center gap-1 rounded border border-rose-500/25 px-2.5 py-1 text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminCustomersPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [customers, setCustomers] = useState<
    Array<{
      id: number;
      name: string;
      email: string;
      created_at: string;
      total_orders: number;
      approved_orders: number;
      total_spent_inr: number;
    }>
  >([]);
  const [subscribers, setSubscribers] = useState<
    Array<{ id: number; email: string; created_at: string }>
  >([]);
  const [messages, setMessages] = useState<
    Array<{
      id: number;
      name: string;
      email: string;
      subject: string;
      message: string;
      status: string;
      created_at: string;
    }>
  >([]);

  const loadAll = async () => {
    const res = await apiFetch<{
      customers: typeof customers;
      subscribers: typeof subscribers;
      messages: typeof messages;
    }>('/api/admin/customers');
    setCustomers(res.customers);
    setSubscribers(res.subscribers);
    setMessages(res.messages);
  };

  useEffect(() => {
    loadAll();
  }, []);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-xl font-bold text-white mb-4">
          Registered Customers ({customers.length})
        </h2>
        <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0E131F]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium text-right">Orders</th>
                <th className="px-4 py-3 font-medium text-right">Approved Spend</th>
                <th className="px-4 py-3 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 text-white font-medium">{c.name}</td>
                  <td className="px-4 py-3 text-slate-300">{c.email}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                    {c.approved_orders}/{c.total_orders}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-white">
                    {formatInr(c.total_spent_inr)}
                  </td>
                  <td className="px-4 py-3 text-slate-400 tabular-nums">
                    {formatDate(c.created_at)}
                  </td>
                </tr>
              ))}
              {customers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No customer accounts registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="font-display text-lg font-bold text-white mb-3">
          Contact Inbox ({messages.length})
        </h2>
        <div className="space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-white">
                  {m.subject} · <span className="text-slate-400">{m.name} ({m.email})</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const next = m.status === 'RESOLVED' ? 'NEW' : 'RESOLVED';
                    await apiFetch(`/api/admin/contact-messages/${m.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({ status: next }),
                    });
                    onNotice(`Message marked ${next}.`);
                    await loadAll();
                  }}
                  className={`rounded px-2.5 py-1 font-medium ${
                    m.status === 'RESOLVED'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {m.status}
                </button>
              </div>
              <p className="mt-2 text-slate-300 leading-relaxed">{m.message}</p>
            </div>
          ))}
          {messages.length === 0 && (
            <p className="text-xs text-slate-400">No contact inquiries yet.</p>
          )}
        </div>
      </div>

      <div>
        <h2 className="font-display text-lg font-bold text-white mb-3">
          Newsletter Subscribers ({subscribers.length})
        </h2>
        <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-4 text-xs text-slate-300">
          {subscribers.length === 0
            ? 'No subscribers yet.'
            : subscribers.map((s) => s.email).join(', ')}
        </div>
      </div>
    </div>
  );
}

type NotificationDeliveryStatus =
  | 'NOT CONFIGURED'
  | 'FAILED'
  | 'ACCEPTED BY PROVIDER'
  | 'DELIVERED';

interface NotificationTransportInfo {
  email: {
    enabled: boolean;
    recipient: string;
    configured: boolean;
    status: NotificationDeliveryStatus;
    provider: 'smtp' | 'resend' | 'brevo' | 'sendgrid' | 'unconfigured';
    missingEnvVars: string[];
    configuredEnvVars: string[];
    lastDeliveryStatus: NotificationDeliveryStatus | null;
    lastError: string | null;
  };
  whatsapp: {
    enabled: boolean;
    recipient: string;
    normalizedRecipient: string;
    configured: boolean;
    status: NotificationDeliveryStatus;
    provider: 'meta_cloud_api' | 'twilio' | 'webhook' | 'unconfigured';
    missingEnvVars: string[];
    configuredEnvVars: string[];
    lastDeliveryStatus: NotificationDeliveryStatus | null;
    lastError: string | null;
  };
  customerEmailOnVerify: boolean;
}

interface NotificationChannelTestResult {
  logId?: number;
  channel: 'EMAIL' | 'WHATSAPP';
  recipient: string;
  status: NotificationDeliveryStatus;
  provider: string;
  providerMessageId: string;
  httpStatus: number;
  attemptCount: number;
  details: string;
  providerResponse: string;
  whatsappDirectUrl?: string;
}

interface NotificationLogRow {
  id: number;
  order_code: string;
  event_type: string;
  channel: 'EMAIL' | 'WHATSAPP';
  recipient: string;
  status: NotificationDeliveryStatus;
  provider: string;
  provider_message_id: string;
  http_status: number;
  attempt_count: number;
  details: string;
  provider_response: string;
  whatsapp_direct_url: string;
  created_at: string;
  updated_at?: string;
}

function getStatusBadgeClasses(status?: NotificationDeliveryStatus | string | null): string {
  switch (status) {
    case 'DELIVERED':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'ACCEPTED BY PROVIDER':
      return 'border-[#3B82F6]/40 bg-[#2563EB]/15 text-[#60A5FA]';
    case 'FAILED':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    case 'NOT CONFIGURED':
    default:
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }
}

export function AdminSiteSettingsPanel({
  onSaved,
  onNotice,
}: {
  onSaved: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [transport, setTransport] = useState<NotificationTransportInfo | null>(null);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLogRow[]>([]);
  const [testingChannel, setTestingChannel] = useState<'EMAIL' | 'WHATSAPP' | 'ALL' | null>(null);
  const [retryingLogId, setRetryingLogId] = useState<number | null>(null);
  const [testResults, setTestResults] = useState<NotificationChannelTestResult[]>([]);
  const [lastTestOrderCode, setLastTestOrderCode] = useState('');
  const [selectedLogForResponse, setSelectedLogForResponse] = useState<NotificationLogRow | null>(
    null
  );

  const loadNotificationStatus = async () => {
    try {
      const res = await apiFetch<{
        transport: NotificationTransportInfo;
        logs: NotificationLogRow[];
      }>('/api/admin/notifications/status');
      setTransport(res.transport);
      setNotificationLogs(res.logs);
    } catch {
      // ignore initial status fetch error
    }
  };

  useEffect(() => {
    apiFetch<{ settings: Record<string, string> }>('/api/admin/settings').then((res) =>
      setSettings(res.settings)
    );
    loadNotificationStatus();
  }, []);

  const updateField = (key: string, val: string) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      await Promise.all([onSaved(), loadNotificationStatus()]);
      onNotice('Website, notification, AdSense, and legal settings saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestChannel = async (channel: 'EMAIL' | 'WHATSAPP' | 'ALL') => {
    setTestingChannel(channel);
    setError('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });

      const res = await apiFetch<{
        ok: boolean;
        orderCode: string;
        channel: string;
        results: NotificationChannelTestResult[];
        transport: NotificationTransportInfo;
        logs: NotificationLogRow[];
      }>('/api/admin/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });

      setTransport(res.transport);
      setNotificationLogs(res.logs);
      setLastTestOrderCode(res.orderCode);
      setTestResults(res.results);
      const summary = res.results.map((r) => `${r.channel}: ${r.status}`).join(' · ');
      onNotice(`Test ${res.orderCode} completed — ${summary}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Notification test failed.');
    } finally {
      setTestingChannel(null);
    }
  };

  const handleRetryLog = async (logId: number) => {
    setRetryingLogId(logId);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        result: NotificationChannelTestResult;
        transport: NotificationTransportInfo;
        logs: NotificationLogRow[];
      }>(`/api/admin/notifications/${logId}/retry`, {
        method: 'POST',
      });
      setTransport(res.transport);
      setNotificationLogs(res.logs);
      setTestResults([res.result]);
      setLastTestOrderCode(`RETRY-#${logId}`);
      onNotice(
        `Retry #${res.result.attemptCount} for ${res.result.channel}: ${res.result.status}`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Retry failed.');
    } finally {
      setRetryingLogId(null);
    }
  };

  const isLiveEnabled =
    settings.adsense_enabled === '1' && Boolean(settings.adsense_publisher_id?.trim());

  const emailProviderBadgeStatus: NotificationDeliveryStatus = transport
    ? transport.email.configured
      ? transport.email.lastDeliveryStatus &&
        transport.email.lastDeliveryStatus !== 'NOT CONFIGURED'
        ? transport.email.lastDeliveryStatus
        : 'ACCEPTED BY PROVIDER'
      : 'NOT CONFIGURED'
    : 'NOT CONFIGURED';

  const whatsappProviderBadgeStatus: NotificationDeliveryStatus = transport
    ? transport.whatsapp.configured
      ? transport.whatsapp.lastDeliveryStatus &&
        transport.whatsapp.lastDeliveryStatus !== 'NOT CONFIGURED'
        ? transport.whatsapp.lastDeliveryStatus
        : 'ACCEPTED BY PROVIDER'
      : 'NOT CONFIGURED'
    : 'NOT CONFIGURED';

  return (
    <form onSubmit={handleSave} className="space-y-8">
      <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4">
        <h2 className="font-display text-lg font-bold text-white">Website Settings</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Brand Name</label>
            <input
              type="text"
              value={settings.site_name || ''}
              onChange={(e) => updateField('site_name', e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Tagline</label>
            <input
              type="text"
              value={settings.site_tagline || ''}
              onChange={(e) => updateField('site_tagline', e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Support Email</label>
            <input
              type="email"
              value={settings.contact_email || ''}
              onChange={(e) => updateField('contact_email', e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
          </div>
        </div>
      </div>

      {/* New Order Notifications (WhatsApp & Email) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              New Order Notifications (WhatsApp & Email)
            </h2>
            <p className="mt-1 text-xs text-slate-400 max-w-2xl">
              Automatically triggers after every new order is saved as{' '}
              <span className="font-mono text-amber-300">PENDING</span>. Every order remains{' '}
              <span className="font-mono text-amber-300">PENDING</span> even if notifications fail,
              and paid downloads are never automatically approved or unlocked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleTestChannel('EMAIL')}
              disabled={testingChannel !== null}
              className="rounded-lg border border-[#3B82F6]/40 bg-[#2563EB]/15 px-3 py-2 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB] hover:text-white disabled:opacity-50"
            >
              {testingChannel === 'EMAIL' ? 'Testing Email...' : 'Test Email'}
            </button>
            <button
              type="button"
              onClick={() => handleTestChannel('WHATSAPP')}
              disabled={testingChannel !== null}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-600 hover:text-white disabled:opacity-50"
            >
              {testingChannel === 'WHATSAPP' ? 'Testing WhatsApp...' : 'Test WhatsApp'}
            </button>
            <button
              type="button"
              onClick={() => handleTestChannel('ALL')}
              disabled={testingChannel !== null}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-50"
            >
              {testingChannel === 'ALL' ? 'Testing Both...' : 'Test Both'}
            </button>
          </div>
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.06] bg-[#07090F] px-3.5 py-2.5 text-[11px] text-slate-400">
          <span className="font-semibold text-slate-300 mr-1">Delivery Statuses:</span>
          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
            NOT CONFIGURED
          </span>
          <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
            FAILED
          </span>
          <span className="rounded border border-[#3B82F6]/40 bg-[#2563EB]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#60A5FA]">
            ACCEPTED BY PROVIDER
          </span>
          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
            DELIVERED
          </span>
          <span className="text-[10px] text-slate-500">
            (DELIVERED shown only when confirmed by provider delivery receipt)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Email Notification Card */}
          <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.notify_email_enabled !== '0'}
                  onChange={(e) =>
                    updateField('notify_email_enabled', e.target.checked ? '1' : '0')
                  }
                />
                <span>Email New Order Alerts</span>
              </label>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold border ${getStatusBadgeClasses(
                  emailProviderBadgeStatus
                )}`}
              >
                {emailProviderBadgeStatus}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Admin Notification Email Address
              </label>
              <input
                type="email"
                value={settings.notify_admin_email ?? ''}
                onChange={(e) => updateField('notify_admin_email', e.target.value)}
                placeholder="Configured administrator email"
                className="w-full rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 font-mono text-xs text-white"
              />
            </div>

            <div className="rounded border border-white/[0.05] bg-[#0E131F] p-2.5 text-[11px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Detected Email Transport:</span>
                <span className="font-mono font-semibold text-slate-200">
                  {transport?.email.provider
                    ? transport.email.provider.toUpperCase()
                    : 'UNCONFIGURED'}
                </span>
              </div>
              {!transport?.email.configured ? (
                <div className="text-amber-300/90 leading-relaxed pt-1">
                  Missing server credentials:{' '}
                  <span className="font-mono">
                    {transport?.email.missingEnvVars.join(', ') ||
                      'SMTP_HOST, SMTP_USER, SMTP_PASS or RESEND_API_KEY'}
                  </span>
                </div>
              ) : (
                <div className="text-emerald-300/90 leading-relaxed pt-1">
                  Loaded env secrets:{' '}
                  <span className="font-mono">
                    {transport.email.configuredEnvVars.join(', ')}
                  </span>
                </div>
              )}
            </div>

            <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.notify_customer_email_on_verify !== '0'}
                onChange={(e) =>
                  updateField('notify_customer_email_on_verify', e.target.checked ? '1' : '0')
                }
                className="mt-0.5"
              />
              <span>
                Also email customer when their order is manually Approved or Rejected (when Email provider is configured)
              </span>
            </label>
          </div>

          {/* WhatsApp Notification Card */}
          <div className="rounded-lg border border-white/[0.06] bg-[#07090F] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.notify_whatsapp_enabled !== '0'}
                  onChange={(e) =>
                    updateField('notify_whatsapp_enabled', e.target.checked ? '1' : '0')
                  }
                />
                <span>WhatsApp New Order Alerts</span>
              </label>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold border ${getStatusBadgeClasses(
                  whatsappProviderBadgeStatus
                )}`}
              >
                {whatsappProviderBadgeStatus}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Admin WhatsApp Number (10-digit India or E.164)
              </label>
              <input
                type="text"
                value={settings.notify_admin_whatsapp ?? ''}
                onChange={(e) => updateField('notify_admin_whatsapp', e.target.value)}
                placeholder="10-digit WhatsApp number"
                className="w-full rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 font-mono text-xs text-white"
              />
              {transport?.whatsapp.normalizedRecipient && (
                <div className="mt-1 text-[11px] text-slate-500">
                  Normalized E.164 target:{' '}
                  <span className="font-mono text-slate-300">
                    +{transport.whatsapp.normalizedRecipient}
                  </span>
                </div>
              )}
            </div>

            <div className="rounded border border-white/[0.05] bg-[#0E131F] p-2.5 text-[11px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Detected WhatsApp Transport:</span>
                <span className="font-mono font-semibold text-slate-200">
                  {transport?.whatsapp.provider
                    ? transport.whatsapp.provider.toUpperCase()
                    : 'UNCONFIGURED'}
                </span>
              </div>
              {!transport?.whatsapp.configured ? (
                <div className="text-amber-300/90 leading-relaxed pt-1">
                  Missing server credentials:{' '}
                  <span className="font-mono">
                    {transport?.whatsapp.missingEnvVars.join(', ') ||
                      'WHATSAPP_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_WEBHOOK_URL'}
                  </span>
                </div>
              ) : (
                <div className="text-emerald-300/90 leading-relaxed pt-1">
                  Loaded env secrets:{' '}
                  <span className="font-mono">
                    {transport.whatsapp.configuredEnvVars.join(', ')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Actual Provider Test / Retry Response Output */}
        {testResults.length > 0 && (
          <div className="rounded-lg border border-[#3B82F6]/30 bg-[#07090F] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Actual Provider Response ({lastTestOrderCode})
              </span>
              <button
                type="button"
                onClick={() => setTestResults([])}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                Dismiss
              </button>
            </div>
            <div className="space-y-3">
              {testResults.map((res, idx) => (
                <div
                  key={`${res.channel}-${idx}`}
                  className="rounded border border-white/[0.06] bg-[#0E131F] p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-white">{res.channel}</span>
                      <span className="font-mono text-slate-400">→ {res.recipient}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        (Provider: {res.provider.toUpperCase()} · HTTP {res.httpStatus || 'N/A'} · Attempt #{res.attemptCount})
                      </span>
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold border ${getStatusBadgeClasses(
                        res.status
                      )}`}
                    >
                      {res.status}
                    </span>
                  </div>
                  <div className="text-slate-300">{res.details}</div>
                  {res.providerMessageId && (
                    <div className="text-[11px] text-slate-400">
                      Provider Message ID:{' '}
                      <span className="font-mono text-slate-200">{res.providerMessageId}</span>
                    </div>
                  )}
                  {res.providerResponse && (
                    <pre className="overflow-x-auto rounded bg-[#07090F] p-2.5 font-mono text-[11px] text-slate-300 border border-white/[0.05]">
                      {res.providerResponse}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Selected Log Provider Response Inspector */}
        {selectedLogForResponse && (
          <div className="rounded-lg border border-white/15 bg-[#07090F] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">
                Log #{selectedLogForResponse.id} · {selectedLogForResponse.order_code} ·{' '}
                {selectedLogForResponse.channel} Raw Provider Response
              </span>
              <button
                type="button"
                onClick={() => setSelectedLogForResponse(null)}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="text-slate-300">{selectedLogForResponse.details}</div>
            <pre className="overflow-x-auto rounded bg-[#0E131F] p-2.5 font-mono text-[11px] text-slate-300 border border-white/[0.05]">
              {selectedLogForResponse.provider_response || 'No raw provider response recorded.'}
            </pre>
          </div>
        )}

        {/* Notification Retry & Error Logs Table */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-300">
              Notification Retry & Error Logs ({notificationLogs.length})
            </div>
            <button
              type="button"
              onClick={loadNotificationStatus}
              className="text-[11px] text-[#60A5FA] hover:text-white"
            >
              Refresh Logs
            </button>
          </div>
          {notificationLogs.length === 0 ? (
            <div className="rounded-lg border border-white/[0.06] bg-[#07090F] px-4 py-6 text-center text-xs text-slate-500">
              No notification logs recorded yet. Click &ldquo;Test Email&rdquo; or &ldquo;Test WhatsApp&rdquo; above to inspect the live provider response.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-lg border border-white/[0.06] bg-[#07090F]">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-white/[0.06] text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Order</th>
                    <th className="px-3 py-2 font-medium">Channel</th>
                    <th className="px-3 py-2 font-medium">Recipient</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Tries</th>
                    <th className="px-3 py-2 font-medium">Provider Response & Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {notificationLogs.slice(0, 20).map((log) => (
                    <tr key={log.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-white whitespace-nowrap">
                        {log.order_code}
                      </td>
                      <td className="px-3 py-2 font-mono text-[#60A5FA]">{log.channel}</td>
                      <td className="px-3 py-2 font-mono text-slate-300">{log.recipient}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold border ${getStatusBadgeClasses(
                            log.status
                          )}`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-400">
                        #{log.attempt_count || 1}
                      </td>
                      <td className="px-3 py-2 text-slate-400">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate max-w-xs" title={log.details}>
                            {log.details}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setSelectedLogForResponse(log)}
                              className="rounded border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.1]"
                            >
                              Response
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRetryLog(log.id)}
                              disabled={retryingLogId === log.id}
                              className="rounded border border-[#3B82F6]/40 bg-[#2563EB]/15 px-2 py-0.5 text-[10px] font-semibold text-[#60A5FA] hover:bg-[#2563EB] hover:text-white disabled:opacity-50"
                            >
                              {retryingLogId === log.id ? 'Retrying...' : 'Retry'}
                            </button>
                            {log.whatsapp_direct_url && (
                              <a
                                href={log.whatsapp_direct_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                              >
                                WhatsApp Link
                              </a>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Google AdSense Monetization & ads.txt
            </h2>
            <p className="mt-1 text-xs text-slate-400 max-w-2xl">
              Ads stay completely disabled until you enter your real Google AdSense Publisher ID
              and turn on live ads after Google approves your site. No fake IDs or dummy ads are
              ever displayed. Checkout, order status, free-download, and admin pages never show ads.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold border ${
              isLiveEnabled
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
          >
            {isLiveEnabled ? 'Live Ads Enabled' : 'Disabled · Pending Google Approval'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-white/[0.06] bg-[#07090F] p-4">
          <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.adsense_enabled === '1'}
              onChange={(e) => updateField('adsense_enabled', e.target.checked ? '1' : '0')}
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-white block">
                Enable Live Google AdSense Ads
              </span>
              <span className="text-[11px] text-slate-400">
                Check this only after Google AdSense approves your website.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.adsense_auto_ads_enabled === '1'}
              onChange={(e) =>
                updateField('adsense_auto_ads_enabled', e.target.checked ? '1' : '0')
              }
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-white block">
                Enable AdSense Auto Ads
              </span>
              <span className="text-[11px] text-slate-400">
                Loads Google Auto Ads on eligible public content pages when live ads are enabled.
              </span>
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-300 mb-1">
              AdSense Publisher ID (e.g. ca-pub-XXXXXXXXXXXXXXXX)
            </label>
            <input
              type="text"
              value={settings.adsense_publisher_id || ''}
              onChange={(e) => updateField('adsense_publisher_id', e.target.value)}
              placeholder="Leave blank until you have a real Google AdSense Publisher ID"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Homepage Manual Ad Unit Slot ID
            </label>
            <input
              type="text"
              value={settings.adsense_slot_home || ''}
              onChange={(e) => updateField('adsense_slot_home', e.target.value)}
              placeholder="Optional numeric Ad Unit ID"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Blog Listing Manual Ad Unit Slot ID
            </label>
            <input
              type="text"
              value={settings.adsense_slot_blog || ''}
              onChange={(e) => updateField('adsense_slot_blog', e.target.value)}
              placeholder="Optional numeric Ad Unit ID"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Blog Article Manual Ad Unit Slot ID
            </label>
            <input
              type="text"
              value={settings.adsense_slot_article || ''}
              onChange={(e) => updateField('adsense_slot_article', e.target.value)}
              placeholder="Optional numeric Ad Unit ID"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Blog Sidebar Manual Ad Unit Slot ID
            </label>
            <input
              type="text"
              value={settings.adsense_slot_sidebar || ''}
              onChange={(e) => updateField('adsense_slot_sidebar', e.target.value)}
              placeholder="Optional numeric Ad Unit ID"
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs text-slate-300">
              Official Google ads.txt Record (served at /ads.txt)
            </label>
            <a
              href="/ads.txt"
              className="text-[11px] font-medium text-[#60A5FA] hover:text-white underline"
            >
              Inspect /ads.txt
            </a>
          </div>
          <textarea
            rows={3}
            value={settings.adsense_ads_txt || ''}
            onChange={(e) => updateField('adsense_ads_txt', e.target.value)}
            placeholder="Paste Google's official ads.txt line here (e.g. google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0)"
            className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white leading-relaxed"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            If left blank while a valid Publisher ID is saved, /ads.txt automatically formats
            Google&apos;s standard DIRECT record using your Publisher ID.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4">
        <h2 className="font-display text-lg font-bold text-white">Editable About & Legal Pages</h2>
        {[
          ['about_content', 'About Us Content'],
          ['legal_privacy', 'Privacy Policy'],
          ['legal_terms', 'Terms and Conditions'],
          ['legal_refund', 'Refund Policy'],
          ['legal_disclaimer', 'Disclaimer'],
        ].map(([key, label]) => (
          <div key={key}>
            <label className="block text-xs font-medium text-slate-300 mb-1">{label}</label>
            <textarea
              rows={4}
              value={settings[key] || ''}
              onChange={(e) => updateField(key, e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white leading-relaxed"
            />
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
      >
        {saving ? 'Saving Settings...' : 'Save All Settings'}
      </button>
    </form>
  );
}
