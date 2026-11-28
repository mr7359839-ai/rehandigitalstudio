import { Link } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { useConsent } from '../lib/consent.tsx';

export function Footer() {
  const { bootstrap } = useAuth();
  const { openPreferences } = useConsent();
  const categories = bootstrap?.categories || [];
  const siteName = bootstrap?.site.name || 'REHAN DIGITAL';
  const tagline = bootstrap?.site.tagline || 'Everything Creators Need, In One Place.';
  const contactEmail = bootstrap?.site.contactEmail || 'support@rehandigital.in';

  return (
    <footer className="border-t border-white/[0.08] bg-[#05070C] text-slate-400">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <Link
              to="/"
              className="font-display text-lg font-bold tracking-tight text-white inline-flex items-center gap-2.5"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#2563EB] text-xs font-extrabold text-white">
                R
              </span>
              <span>{siteName}</span>
            </Link>
            <p className="text-sm leading-relaxed text-slate-400 max-w-xs">{tagline}</p>
            <p className="text-xs text-slate-500">
              Support:{' '}
              <a
                href={`mailto:${contactEmail}`}
                className="text-slate-300 hover:text-white transition-colors"
              >
                {contactEmail}
              </a>
            </p>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-white mb-4">
              Marketplace Categories
            </h3>
            <ul className="space-y-2.5 text-sm">
              {categories.slice(0, 6).map((cat) => (
                <li key={cat.id}>
                  <Link
                    to={`/store?category=${encodeURIComponent(cat.slug)}`}
                    className="hover:text-white transition-colors"
                  >
                    {cat.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-white mb-4">
              Creator Hub
            </h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/store" className="hover:text-white transition-colors">
                  All Digital Bundles
                </Link>
              </li>
              <li>
                <Link to="/free-resources" className="hover:text-white transition-colors">
                  Free Resources
                </Link>
              </li>
              <li>
                <Link to="/blog" className="hover:text-white transition-colors">
                  Creator Blog & Tutorials
                </Link>
              </li>
              <li>
                <Link to="/orders" className="hover:text-white transition-colors">
                  Customer Order History
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-white transition-colors">
                  About Us
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white transition-colors">
                  Contact Us
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-white mb-4">
              Legal & Policies
            </h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/privacy-policy" className="hover:text-white transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms-and-conditions" className="hover:text-white transition-colors">
                  Terms & Conditions
                </Link>
              </li>
              <li>
                <Link to="/refund-policy" className="hover:text-white transition-colors">
                  Refund Policy
                </Link>
              </li>
              <li>
                <Link to="/disclaimer" className="hover:text-white transition-colors">
                  Disclaimer
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openPreferences}
                  className="hover:text-white transition-colors text-left"
                >
                  Cookie & Ad Preferences
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-white/[0.06] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <p>
            © {new Date().getFullYear()} {siteName}. All rights reserved. Digital deliveries are
            unlocked after manual UPI payment verification.
          </p>
          <div className="flex items-center gap-5">
            <Link to="/admin" className="hover:text-slate-300 transition-colors">
              Admin
            </Link>
            <a href="/sitemap.xml" className="hover:text-slate-300 transition-colors">
              Sitemap
            </a>
            <a href="/robots.txt" className="hover:text-slate-300 transition-colors">
              Robots
            </a>
            <a href="/ads.txt" className="hover:text-slate-300 transition-colors">
              ads.txt
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
