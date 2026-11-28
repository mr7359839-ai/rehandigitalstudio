export interface SeoConfig {
  title: string;
  description: string;
  path: string;
  type?: 'website' | 'product' | 'article';
  structuredData?: Record<string, unknown>;
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyRouteSeo(config: SeoConfig): void {
  document.title = config.title;

  const canonicalUrl = `${window.location.origin}${config.path}`;
  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = canonicalUrl;

  setMetaTag('name', 'description', config.description);
  setMetaTag('property', 'og:type', config.type === 'article' ? 'article' : 'website');
  setMetaTag('property', 'og:title', config.title);
  setMetaTag('property', 'og:description', config.description);
  setMetaTag('property', 'og:url', canonicalUrl);
  setMetaTag('name', 'twitter:title', config.title);
  setMetaTag('name', 'twitter:description', config.description);

  const existingLd = document.getElementById('rehan-digital-jsonld');
  if (existingLd) existingLd.remove();

  const schemaPayload = config.structuredData || {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'REHAN DIGITAL',
    description: config.description,
    url: canonicalUrl,
  };

  const script = document.createElement('script');
  script.id = 'rehan-digital-jsonld';
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schemaPayload);
  document.head.appendChild(script);
}
