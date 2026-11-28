import React, { createContext, useContext, useEffect, useState } from 'react';

export type PrivacyConsentChoice = 'undecided' | 'personalized' | 'essential';

interface ConsentContextValue {
  consent: PrivacyConsentChoice;
  preferencesOpen: boolean;
  setConsent: (choice: Exclude<PrivacyConsentChoice, 'undecided'>) => void;
  openPreferences: () => void;
  closePreferences: () => void;
}

const STORAGE_KEY = 'rd_privacy_consent_v1';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    adsbygoogle?: Array<Record<string, unknown>> & {
      requestNonPersonalizedAds?: 0 | 1;
    };
  }
}

function syncGoogleConsentMode(choice: PrivacyConsentChoice) {
  if (typeof window === 'undefined') return;

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer?.push(args);
    };
  }

  const granted = choice === 'personalized' ? 'granted' : 'denied';
  const modeAction = choice === 'undecided' ? 'default' : 'update';

  window.gtag('consent', modeAction, {
    ad_storage: granted,
    ad_user_data: granted,
    ad_personalization: granted,
    analytics_storage: granted,
  });

  window.adsbygoogle = window.adsbygoogle || [];
  window.adsbygoogle.requestNonPersonalizedAds = choice === 'essential' ? 1 : 0;
}

function readStoredConsent(): PrivacyConsentChoice {
  if (typeof window === 'undefined') return 'undecided';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return 'undecided';
    const parsed = JSON.parse(raw) as { choice?: string };
    if (parsed.choice === 'personalized' || parsed.choice === 'essential') {
      return parsed.choice;
    }
  } catch {
    // Ignore storage read issues
  }
  return 'undecided';
}

const ConsentContext = createContext<ConsentContextValue | null>(null);

export function ConsentProvider({ children }: { children: React.ReactNode }) {
  const [consent, setConsentState] = useState<PrivacyConsentChoice>(() => readStoredConsent());
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  useEffect(() => {
    syncGoogleConsentMode(consent);
  }, [consent]);

  const setConsent = (choice: Exclude<PrivacyConsentChoice, 'undecided'>) => {
    setConsentState(choice);
    setPreferencesOpen(false);
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ choice, updatedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage write issues
    }
  };

  return (
    <ConsentContext.Provider
      value={{
        consent,
        preferencesOpen,
        setConsent,
        openPreferences: () => setPreferencesOpen(true),
        closePreferences: () => setPreferencesOpen(false),
      }}
    >
      {children}
    </ConsentContext.Provider>
  );
}

export function useConsent(): ConsentContextValue {
  const ctx = useContext(ConsentContext);
  if (!ctx) {
    throw new Error('useConsent must be used inside ConsentProvider');
  }
  return ctx;
}
