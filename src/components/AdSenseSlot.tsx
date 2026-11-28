import { useEffect, useRef } from 'react';
import { useAuth } from '../lib/auth.tsx';
import { useConsent } from '../lib/consent.tsx';
import { useRouter } from '../lib/router.tsx';

export type AdSensePlacement = 'home' | 'blog' | 'article' | 'sidebar';

const EXCLUDED_ROUTE_PREFIXES = ['/admin', '/checkout', '/order', '/orders', '/free-resources'];

export function isAdEligibleRoute(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return !EXCLUDED_ROUTE_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

function ensureAdSenseScript(publisherId: string, nonPersonalized: boolean) {
  if (typeof document === 'undefined') return;
  window.adsbygoogle = window.adsbygoogle || [];
  window.adsbygoogle.requestNonPersonalizedAds = nonPersonalized ? 1 : 0;

  const scriptId = 'rehan-digital-adsense-script';
  if (!document.getElementById(scriptId)) {
    const s = document.createElement('script');
    s.id = scriptId;
    s.async = true;
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
      publisherId
    )}`;
    s.crossOrigin = 'anonymous';
    document.head.appendChild(s);
  }
}

/**
 * Manages AdSense verification meta tag (when Publisher ID is saved)
 * and Google AdSense Auto Ads script injection (strictly after approval + consent
 * and never on checkout, order status, free-download, or admin routes).
 */
export function AdSenseAutoAds() {
  const { bootstrap } = useAuth();
  const { consent } = useConsent();
  const { path } = useRouter();

  const publisherId = bootstrap?.adsense.publisherId?.trim() || '';
  const enabled = Boolean(bootstrap?.adsense.enabled);
  const autoAdsEnabled = Boolean(bootstrap?.adsense.autoAdsEnabled);
  const eligibleRoute = isAdEligibleRoute(path);

  useEffect(() => {
    const metaName = 'google-adsense-account';
    let meta = document.querySelector(`meta[name="${metaName}"]`);
    if (publisherId && /^ca-pub-\d{10,20}$/.test(publisherId)) {
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', metaName);
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', publisherId);
    } else if (meta) {
      meta.remove();
    }
  }, [publisherId]);

  useEffect(() => {
    if (!enabled || !autoAdsEnabled || !publisherId || !eligibleRoute) return;
    if (consent === 'undecided') return;

    ensureAdSenseScript(publisherId, consent === 'essential');
  }, [enabled, autoAdsEnabled, publisherId, eligibleRoute, consent]);

  return null;
}

interface AdSenseSlotProps {
  placement: AdSensePlacement;
  className?: string;
}

export function AdSenseSlot({ placement, className = '' }: AdSenseSlotProps) {
  const { bootstrap } = useAuth();
  const { consent } = useConsent();
  const { path } = useRouter();
  const pushedKeyRef = useRef<string>('');

  const enabled = Boolean(bootstrap?.adsense.enabled);
  const publisherId = bootstrap?.adsense.publisherId?.trim() || '';
  const slotId =
    placement === 'home'
      ? bootstrap?.adsense.slotHome?.trim() || ''
      : placement === 'blog'
        ? bootstrap?.adsense.slotBlog?.trim() || ''
        : placement === 'article'
          ? bootstrap?.adsense.slotArticle?.trim() || ''
          : bootstrap?.adsense.slotSidebar?.trim() || '';

  const cleanPath = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const eligibleRoute = isAdEligibleRoute(cleanPath);
  const canRender =
    enabled &&
    Boolean(publisherId && slotId) &&
    eligibleRoute &&
    consent !== 'undecided';

  const instanceKey = `${placement}:${slotId}:${cleanPath}:${consent}`;

  useEffect(() => {
    if (!canRender) return;
    if (pushedKeyRef.current === instanceKey) return;

    ensureAdSenseScript(publisherId, consent === 'essential');
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushedKeyRef.current = instanceKey;
    } catch {
      // Ignore AdSense push errors in sandboxed/preview contexts
    }
  }, [canRender, instanceKey, publisherId, consent]);

  if (!canRender) {
    // Strictly disabled until real AdSense IDs are saved, site is approved/enabled, and consent is given.
    // Never render dummy banners, fake ads, or visible empty boxes.
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      data-adsense-placement={placement}
      className={`overflow-hidden rounded-xl border border-white/[0.06] bg-[#0B101B] p-4 ${
        placement === 'sidebar' ? 'min-h-[250px]' : 'min-h-[100px]'
      } ${className}`}
    >
      <div className="mb-2 text-[11px] font-medium tracking-wide text-slate-500">
        Advertisement
      </div>
      <ins
        key={instanceKey}
        className="adsbygoogle block"
        style={{ display: 'block' }}
        data-ad-client={publisherId}
        data-ad-slot={slotId}
        data-ad-format={placement === 'sidebar' ? 'vertical' : 'auto'}
        data-full-width-responsive="true"
      />
    </aside>
  );
}
