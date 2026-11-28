const DUMMY_PUB_IDS = new Set([
  'ca-pub-0000000000000000',
  'ca-pub-1111111111111111',
  'ca-pub-1234567890123456',
  'ca-pub-9999999999999999',
]);

const DUMMY_SLOT_IDS = new Set([
  '0000000000',
  '1111111111',
  '1234567890',
  '9999999999',
]);

export function isValidAdSensePublisherId(raw: string): boolean {
  const val = raw.trim();
  if (!/^ca-pub-\d{10,20}$/.test(val)) return false;
  if (DUMMY_PUB_IDS.has(val)) return false;
  return true;
}

export function isValidAdSenseSlotId(raw: string): boolean {
  const val = raw.trim();
  if (!/^\d{6,20}$/.test(val)) return false;
  if (DUMMY_SLOT_IDS.has(val)) return false;
  if (/^(\d)\1+$/.test(val)) return false;
  return true;
}

export function sanitizeAdsTxtContent(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.replace(/\r\n/g, '\n').trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }
  if (trimmed.length > 4000) {
    return { ok: false, error: 'ads.txt content must be 4,000 characters or less.' };
  }
  if (/[<>]/.test(trimmed)) {
    return { ok: false, error: 'ads.txt content cannot contain HTML or script characters.' };
  }

  const lines = trimmed
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    if (line.startsWith('#')) continue;
    // Standard IAB ads.txt format: domain, publisher_id, DIRECT|RESELLER[, cert_id]
    // or VARIABLE=VALUE (e.g. CONTACT=..., SUBDOMAIN=...)
    const isRecord = /^([a-z0-9.-]+)\s*,\s*([^,\s]+)\s*,\s*(DIRECT|RESELLER)(\s*,\s*([a-z0-9]+))?(\s*#.*)?$/i.test(
      line
    );
    const isVar = /^[A-Z][A-Z0-9_]*=[^\r\n]+$/.test(line);
    if (!isRecord && !isVar) {
      return {
        ok: false,
        error: `Invalid ads.txt line format: "${line.slice(0, 60)}". Expected format like: google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`,
      };
    }
  }

  return { ok: true, value: lines.join('\n') };
}

export function buildAdsTxtResponse(settingsMap: Record<string, string>): string {
  const customAdsTxt = (settingsMap.adsense_ads_txt || '').trim();
  if (customAdsTxt) {
    return `${customAdsTxt}\n`;
  }

  const pubId = (settingsMap.adsense_publisher_id || '').trim();
  if (isValidAdSensePublisherId(pubId)) {
    const cleanPubId = pubId.replace(/^ca-/, '');
    return `google.com, ${cleanPubId}, DIRECT, f08c47fec0942fa0\n`;
  }

  return [
    '# REHAN DIGITAL ads.txt',
    '# Google AdSense is not yet enabled or approved on this site.',
    '# Configure your real Publisher ID or official ads.txt record in Admin Dashboard -> Settings.',
    '',
  ].join('\n');
}
