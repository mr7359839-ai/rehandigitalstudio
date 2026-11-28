import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Store', to: '/store' },
  { label: 'Free Resources', to: '/free-resources' },
  { label: 'Blog', to: '/blog' },
  { label: 'About', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

export function Navbar() {
  const { path, navigate } = useRouter();
  const { user, openAuthModal } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (to: string) => {
    if (to === '/') return path === '/';
    return path === to || path.startsWith(`${to}/`);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#07090F]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link
          to="/"
          className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 flex items-center gap-2.5"
        >
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#2563EB] text-xs font-extrabold text-white">
            R
          </span>
          <span>REHAN DIGITAL</span>
        </Link>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_LINKS.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  active
                    ? 'border-[#3B82F6] text-white'
                    : 'border-transparent text-slate-300 hover:text-white hover:border-white/25'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action + Admin Button + Mobile Drawer Toggle */}
        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to="/admin"
            className={`hidden sm:inline-flex items-center justify-center rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isActive('/admin')
                ? 'border-[#3B82F6] bg-[#2563EB]/20 text-white'
                : 'border-white/15 bg-[#0E131F] text-slate-200 hover:border-white/30 hover:text-white'
            }`}
          >
            Admin
          </Link>

          {user ? (
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
            >
              My Orders
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('/orders')}
              className="hidden sm:inline-flex items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#0E131F] text-slate-200 lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/[0.08] bg-[#0A0E18] px-4 py-4 lg:hidden">
          <nav className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive(item.to)
                    ? 'bg-[#2563EB]/15 text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-col gap-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    navigate('/orders');
                  }}
                  className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white"
                >
                  My Orders
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    openAuthModal('/orders');
                  }}
                  className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white"
                >
                  Sign In / Account
                </button>
              )}
              <Link
                to="/admin"
                onClick={() => setMobileOpen(false)}
                className="w-full rounded-lg border border-white/15 bg-[#0E131F] px-4 py-2.5 text-center text-sm font-semibold text-slate-200 hover:border-white/30 hover:text-white"
              >
                Admin Sign In
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
