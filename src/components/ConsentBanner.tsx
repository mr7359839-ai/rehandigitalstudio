import { Shield, X } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { useConsent } from '../lib/consent.tsx';

export function ConsentBanner() {
  const { path } = useRouter();
  const { bootstrap } = useAuth();
  const { consent, preferencesOpen, setConsent, closePreferences } = useConsent();

  // Keep admin workspace clear and avoid covering checkout QR codes when already decided
  const cleanPath = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (cleanPath.startsWith('/admin')) return null;

  const isVisible = consent === 'undecided' || preferencesOpen;
  if (!isVisible) return null;

  const adsEnabled = Boolean(bootstrap?.adsense.enabled);

  return (
    <div
      role="dialog"
      aria-label="Privacy and cookie preferences"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0B101B]/95 backdrop-blur-md shadow-2xl"
    >
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3 max-w-3xl">
            <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[#60A5FA]" />
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-white">
                  Privacy & Cookie Preferences
                </p>
                {consent !== 'undecided' && (
                  <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                    Current:{' '}
                    {consent === 'personalized'
                      ? 'Personalized Ads Allowed'
                      : 'Essential / Non-Personalized Only'}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                {adsEnabled
                  ? 'REHAN DIGITAL uses essential cookies for login and checkout security, and supports Google AdSense. Choose whether to allow personalized advertising cookies or restrict to essential / non-personalized mode.'
                  : 'REHAN DIGITAL uses essential cookies required for account login and checkout security. Advertising cookies remain disabled until AdSense is approved and enabled. Set your preference anytime.'}{' '}
                <Link
                  to="/privacy-policy"
                  className="font-medium text-[#60A5FA] underline hover:text-white"
                >
                  Read Privacy Policy
                </Link>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setConsent('essential')}
              className="rounded-lg border border-white/15 bg-[#0E131F] px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-white/30 hover:text-white whitespace-nowrap"
            >
              Essential / Non-Personalized Only
            </button>
            <button
              type="button"
              onClick={() => setConsent('personalized')}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap"
            >
              Accept Personalized Ads
            </button>
            {preferencesOpen && consent !== 'undecided' && (
              <button
                type="button"
                onClick={closePreferences}
                aria-label="Close privacy preferences"
                className="rounded-lg p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
