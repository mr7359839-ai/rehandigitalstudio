import React, { useEffect, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { apiFetch, ApiError } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';

export function AboutPage() {
  const { bootstrap } = useAuth();
  const content = bootstrap?.pages.about || '';

  useEffect(() => {
    applyRouteSeo({
      title: 'About Us | REHAN DIGITAL',
      description: 'Learn about REHAN DIGITAL, our digital creator marketplace mission, and our quality standards.',
      path: '/about',
    });
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
        About REHAN DIGITAL
      </h1>
      <p className="mt-2 text-sm text-[#60A5FA]">Everything Creators Need, In One Place.</p>
      <div className="mt-8 space-y-5 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8 text-base leading-relaxed text-slate-300">
        {content.split(/\n\n+/).map((para, i) => (
          <p key={i}>{para}</p>
        ))}
      </div>
    </div>
  );
}

export function ContactPage() {
  const { bootstrap } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    applyRouteSeo({
      title: 'Contact Us | REHAN DIGITAL',
      description: 'Get in touch with REHAN DIGITAL support regarding orders, UPI verification, or digital bundles.',
      path: '/contact',
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setFeedback({ type: 'success', text: res.message });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to send message.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">Contact Us</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Have a question about an order, UTR verification, licensing, or a bundle? Reach out
            directly and our team will respond by email.
          </p>
          <div className="mt-8 rounded-xl border border-white/[0.08] bg-[#0E131F] p-5">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <Mail className="h-4 w-4 text-[#3B82F6]" />
              <span>Support Email</span>
            </div>
            <p className="mt-2 text-sm text-slate-300">
              {bootstrap?.site.contactEmail || 'support@rehandigital.in'}
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Your Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white focus:border-[#3B82F6] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white focus:border-[#3B82F6] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Subject</label>
              <input
                type="text"
                required
                minLength={3}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Order verification or product inquiry"
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Message</label>
              <textarea
                rows={5}
                required
                minLength={10}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Include your Order Code if asking about a payment..."
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            {feedback && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  feedback.type === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'Sending...' : 'Send Message'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function LegalPage({
  docKey,
  title,
  path,
}: {
  docKey: 'privacy' | 'terms' | 'refund' | 'disclaimer';
  title: string;
  path: string;
}) {
  const { bootstrap } = useAuth();
  const content = bootstrap?.pages[docKey] || '';

  useEffect(() => {
    applyRouteSeo({
      title: `${title} | REHAN DIGITAL`,
      description: `Read the official ${title} for REHAN DIGITAL digital marketplace.`,
      path,
    });
  }, [title, path]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">{title}</h1>
      <p className="mt-2 text-xs text-slate-400">
        Editable policy managed via REHAN DIGITAL Administration
      </p>
      <div className="mt-8 space-y-5 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8 text-base leading-relaxed text-slate-300">
        {content.split(/\n\n+/).map((para, idx) => (
          <p key={idx}>{para}</p>
        ))}
      </div>
    </div>
  );
}

export function NotFoundPage() {
  useEffect(() => {
    applyRouteSeo({
      title: 'Page Not Found | REHAN DIGITAL',
      description: 'The requested page could not be found on REHAN DIGITAL.',
      path: '/404',
    });
  }, []);

  return (
    <div className="mx-auto max-w-2xl px-4 py-24 text-center">
      <p className="font-mono text-sm font-semibold text-[#3B82F6]">404</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">
        Page Not Found
      </h1>
      <p className="mt-3 text-sm text-slate-400">
        The URL you visited does not exist or may have been moved.
      </p>
      <div className="mt-8 flex items-center justify-center gap-3">
        <Link
          to="/"
          className="rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B82F6]"
        >
          Back to Home
        </Link>
        <Link
          to="/store"
          className="rounded-lg border border-white/15 bg-[#0E131F] px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-white/30"
        >
          Explore Store
        </Link>
      </div>
    </div>
  );
}
