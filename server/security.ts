import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';

export type UserRole = 'customer' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authMethod?: 'bearer' | 'cookie';
  sessionJti?: string;
}

let persistentDbSessionSecret: string | null = null;
let devEphemeralSecret: string | null = null;

export function getDataDir(): string {
  return path.resolve(process.env.DATA_DIR?.trim() || path.resolve(process.cwd(), 'data'));
}

export function getStorageRoot(): string {
  return path.resolve(process.env.STORAGE_DIR?.trim() || path.resolve(process.cwd(), 'storage'));
}

export const STORAGE_ROOT = getStorageRoot();
export const STORAGE_DIRS = {
  screenshots: path.resolve(STORAGE_ROOT, 'screenshots'),
  qr: path.resolve(STORAGE_ROOT, 'qr'),
  media: path.resolve(STORAGE_ROOT, 'media'),
  bundles: path.resolve(STORAGE_ROOT, 'bundles'),
} as const;

export function initPersistentSessionSecret(db: Database.Database): void {
  const envSecret = process.env.SESSION_SECRET?.trim() || '';
  if (envSecret.length >= 32) {
    persistentDbSessionSecret = envSecret;
    return;
  }

  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'session_secret'")
    .get() as { value: string } | undefined;

  if (row?.value && row.value.trim().length >= 32) {
    persistentDbSessionSecret = row.value.trim();
    return;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES ('session_secret', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(generated);
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore checkpoint error
  }
  persistentDbSessionSecret = generated;
}

export function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim() || '';
  if (envSecret.length >= 32) {
    return envSecret;
  }
  if (persistentDbSessionSecret && persistentDbSessionSecret.length >= 32) {
    return persistentDbSessionSecret;
  }
  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralSecret;
}

export function isStrongPasscodeConfigured(): boolean {
  const passcode = process.env.ADMIN_PASSCODE?.trim() || '';
  return passcode.length >= 12;
}

export function validateSecurityEnvironment(): void {
  const passcode = process.env.ADMIN_PASSCODE?.trim() || '';
  if (passcode.length > 0 && passcode.length < 12) {
    console.warn(
      '[SECURITY] Configured ADMIN_PASSCODE is shorter than 12 characters. Initial admin claim remains disabled until a 12+ character ADMIN_PASSCODE is set.'
    );
  }

  const publicDir = path.resolve(process.cwd(), 'public');
  const srcDir = path.resolve(process.cwd(), 'src');
  const distDir = path.resolve(process.cwd(), 'dist');
  const storageRoot = getStorageRoot();
  const dataDir = getDataDir();

  for (const dir of [storageRoot, dataDir]) {
    for (const forbidden of [publicDir, srcDir, distDir]) {
      if (dir === forbidden || dir.startsWith(forbidden + path.sep)) {
        throw new Error(
          `FATAL: Private storage/data path (${dir}) must never reside inside public/src/dist (${forbidden}).`
        );
      }
    }
  }
}

export function ensureStorageDirectories(): void {
  fs.mkdirSync(getDataDir(), { recursive: true });
  fs.mkdirSync(path.resolve(getDataDir(), 'backups'), { recursive: true });
  for (const dir of Object.values(STORAGE_DIRS)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function hashPassword(password: string): string {
  const normalized = password.normalize('NFC');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.trim().split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const original = Buffer.from(originalHex, 'hex');
    if (original.length !== 64) return false;

    const exact = password.normalize('NFC');
    const trimmed = password.trim().normalize('NFC');
    const candidates = trimmed && trimmed !== exact ? [exact, trimmed] : [exact];

    for (const candidate of candidates) {
      const derived = crypto.scryptSync(candidate, salt, 64);
      if (derived.length === original.length && crypto.timingSafeEqual(derived, original)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function verifyConstantTimeString(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export interface SessionPayload {
  uid: number;
  role: UserRole;
  jti: string;
  iat: number;
  exp: number;
}

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function signSessionToken(db: Database.Database, userId: number, role: UserRole): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + SESSION_TTL_SECONDS;
  const jti = crypto.randomBytes(16).toString('hex');

  // Prune expired sessions and persist active session in SQLite
  db.prepare("DELETE FROM user_sessions WHERE expires_at <= datetime('now')").run();
  db.prepare(
    `INSERT INTO user_sessions (jti, user_id, role, expires_at)
     VALUES (?, ?, ?, datetime('now', '+7 days'))`
  ).run(jti, userId, role);

  const payload: SessionPayload = {
    uid: userId,
    role,
    jti,
    iat: now,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (
      typeof parsed.uid !== 'number' ||
      (parsed.role !== 'customer' && parsed.role !== 'admin') ||
      typeof parsed.jti !== 'string' ||
      parsed.jti.length < 16 ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionByToken(db: Database.Database, token: string | null): void {
  if (!token) return;
  const payload = verifySessionToken(token);
  if (!payload) return;
  db.prepare(
    "UPDATE user_sessions SET revoked_at = datetime('now') WHERE jti = ? AND revoked_at IS NULL"
  ).run(payload.jti);
}

export function revokeAllUserSessions(db: Database.Database, userId: number): void {
  db.prepare(
    "UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL"
  ).run(userId);
}

export function findLatestProductBundleZip(productId: number): string | null {
  try {
    const bundlesDir = STORAGE_DIRS.bundles;
    if (!fs.existsSync(bundlesDir)) return null;
    const prefix = `bundle_${productId}_`;
    const matches = fs
      .readdirSync(bundlesDir)
      .filter((f) => f.startsWith(prefix) && f.toLowerCase().endsWith('.zip'))
      .sort();
    return matches.length > 0 ? matches[matches.length - 1] : null;
  } catch {
    return null;
  }
}

export function issueDownloadTicket(
  db: Database.Database,
  params: {
    orderId: number;
    orderCode: string;
    userId: number;
    productId: number;
  }
): string {
  // Clean up expired tickets
  db.prepare("DELETE FROM download_tickets WHERE expires_at <= datetime('now')").run();

  const rawTicket = crypto.randomBytes(32).toString('base64url');
  const ticketHash = crypto.createHash('sha256').update(rawTicket).digest('hex');

  db.prepare(
    `INSERT INTO download_tickets (ticket_hash, order_id, order_code, customer_id, product_id, expires_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', '+300 seconds'))`
  ).run(ticketHash, params.orderId, params.orderCode, params.userId, params.productId);

  return rawTicket;
}

export type TicketRedeemResult =
  | {
      ok: true;
      orderId: number;
      orderCode: string;
      productId: number;
      productTitleSnapshot: string;
      deliveryMethod: 'remote_stream' | 'local_zip';
      remoteStreamUrl: string | null;
      googleDriveFileId: string | null;
      safeZipPath: string | null;
    }
  | {
      ok: false;
      reason: string;
    };

export function redeemDownloadTicketAtomically(
  db: Database.Database,
  rawTicket: string,
  authenticatedUserId: number
): TicketRedeemResult {
  if (!rawTicket || typeof rawTicket !== 'string' || rawTicket.length < 20) {
    return { ok: false, reason: 'Invalid download ticket.' };
  }

  const ticketHash = crypto.createHash('sha256').update(rawTicket).digest('hex');

  const atomicTx = db.transaction((): TicketRedeemResult => {
    const consumeRes = db
      .prepare(
        `UPDATE download_tickets
         SET redeemed_at = datetime('now')
         WHERE ticket_hash = ?
           AND customer_id = ?
           AND redeemed_at IS NULL
           AND expires_at > datetime('now')`
      )
      .run(ticketHash, authenticatedUserId);

    if (consumeRes.changes !== 1) {
      return {
        ok: false,
        reason: 'Invalid, expired, unauthorized, or already redeemed download ticket.',
      };
    }

    const row = db
      .prepare(
        `SELECT dt.order_id, dt.order_code, dt.customer_id, dt.product_id,
                o.id AS db_order_id, o.customer_id AS db_customer_id,
                o.product_id AS db_product_id, o.product_title_snapshot, o.status,
                ps.bundle_filename, ps.drive_url
         FROM download_tickets dt
         JOIN orders o ON o.id = dt.order_id
         LEFT JOIN product_secrets ps ON ps.product_id = o.product_id
         WHERE dt.ticket_hash = ?`
      )
      .get(ticketHash) as
      | {
          order_id: number;
          order_code: string;
          customer_id: number;
          product_id: number;
          db_order_id: number;
          db_customer_id: number;
          db_product_id: number;
          product_title_snapshot: string;
          status: string;
          bundle_filename: string | null;
          drive_url: string | null;
        }
      | undefined;

    if (
      !row ||
      row.db_order_id !== row.order_id ||
      row.db_customer_id !== authenticatedUserId ||
      row.db_product_id !== row.product_id ||
      row.status !== 'APPROVED'
    ) {
      return { ok: false, reason: 'Download denied: verified payment approval required.' };
    }

    const rawDriveUrl = (row.drive_url || '').trim();
    const urlCheck = rawDriveUrl ? validateProductDownloadUrl(rawDriveUrl) : null;
    const hasValidRemoteUrl = Boolean(urlCheck && urlCheck.valid && urlCheck.directStreamUrl);

    let bundleFilename = (row.bundle_filename || '').trim();
    let safeZipPath = bundleFilename ? resolveSafeStoragePath('bundles', bundleFilename) : null;
    if (!safeZipPath || !fs.existsSync(safeZipPath)) {
      const recoveredFilename = findLatestProductBundleZip(row.db_product_id);
      if (recoveredFilename) {
        bundleFilename = recoveredFilename;
        safeZipPath = resolveSafeStoragePath('bundles', recoveredFilename);
        db.prepare(
          "UPDATE product_secrets SET bundle_filename = ?, updated_at = datetime('now') WHERE product_id = ?"
        ).run(recoveredFilename, row.db_product_id);
      }
    }
    const hasLocalZip = Boolean(safeZipPath && fs.existsSync(safeZipPath));

    if (!hasValidRemoteUrl && !hasLocalZip) {
      return {
        ok: false,
        reason: 'Product download link or private archive is currently unavailable.',
      };
    }

    // Prefer configured Product Download Link when set; fall back to existing local ZIP archive
    if (hasValidRemoteUrl && urlCheck?.directStreamUrl) {
      return {
        ok: true,
        orderId: row.db_order_id,
        orderCode: row.order_code,
        productId: row.db_product_id,
        productTitleSnapshot: row.product_title_snapshot,
        deliveryMethod: 'remote_stream',
        remoteStreamUrl: urlCheck.directStreamUrl,
        googleDriveFileId: urlCheck.googleDriveFileId || null,
        safeZipPath: hasLocalZip ? safeZipPath : null,
      };
    }

    db.prepare('UPDATE orders SET download_count = download_count + 1 WHERE id = ?').run(
      row.db_order_id
    );

    return {
      ok: true,
      orderId: row.db_order_id,
      orderCode: row.order_code,
      productId: row.db_product_id,
      productTitleSnapshot: row.product_title_snapshot,
      deliveryMethod: 'local_zip',
      remoteStreamUrl: null,
      googleDriveFileId: null,
      safeZipPath: safeZipPath!,
    };
  });

  return atomicTx.immediate();
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const segment of cookieHeader.split(';')) {
    const idx = segment.indexOf('=');
    if (idx === -1) continue;
    const key = segment.slice(0, idx).trim();
    const val = segment.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsContext(req?: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (process.env.APP_URL?.startsWith('https://')) return true;
  if (req?.secure) return true;
  const proto = req?.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return false;
}

function formatCookieHeader(name: string, value: string, maxAge: number, req?: Request): string {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsContext(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

export function setCustomerSessionCookie(req: Request, res: Response, token: string): void {
  appendSetCookie(res, formatCookieHeader('rd_customer_session', token, SESSION_TTL_SECONDS, req));
}

export function clearCustomerSessionCookie(req: Request, res: Response): void {
  appendSetCookie(res, formatCookieHeader('rd_customer_session', '', 0, req));
  appendSetCookie(res, formatCookieHeader('rd_session', '', 0, req));
}

export function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  appendSetCookie(res, formatCookieHeader('rd_admin_session', token, SESSION_TTL_SECONDS, req));
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  appendSetCookie(res, formatCookieHeader('rd_admin_session', '', 0, req));
}

// Backwards-compatible aliases
export function setSessionCookie(req: Request, res: Response, token: string): void {
  setAdminSessionCookie(req, res, token);
}

export function clearSessionCookie(req: Request, res: Response): void {
  clearCustomerSessionCookie(req, res);
}

export function extractCustomerToken(req: Request): {
  token: string | null;
  method: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, method: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.rd_customer_session) {
    return { token: cookies.rd_customer_session, method: 'cookie' };
  }
  if (cookies.rd_session) {
    return { token: cookies.rd_session, method: 'cookie' };
  }
  return { token: null, method: null };
}

export function extractAdminToken(req: Request): {
  token: string | null;
  method: 'bearer' | 'cookie' | null;
} {
  const adminHeader = req.headers['x-admin-authorization'];
  if (typeof adminHeader === 'string' && adminHeader.startsWith('Bearer ')) {
    const bearer = adminHeader.slice(7).trim();
    if (bearer) return { token: bearer, method: 'bearer' };
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, method: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.rd_admin_session) {
    return { token: cookies.rd_admin_session, method: 'cookie' };
  }
  return { token: null, method: null };
}

export function extractRequestToken(req: Request): {
  token: string | null;
  method: 'bearer' | 'cookie' | null;
} {
  if (req.baseUrl && req.baseUrl.startsWith('/api/admin')) {
    return extractAdminToken(req);
  }
  return extractCustomerToken(req);
}

export function hasActiveCustomerSession(db: Database.Database, req: Request): boolean {
  const { token } = extractCustomerToken(req);
  if (!token) return false;
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'customer') return false;
  const activeSession = db
    .prepare(
      `SELECT id FROM user_sessions
       WHERE jti = ? AND user_id = ? AND role = 'customer' AND revoked_at IS NULL AND expires_at > datetime('now')`
    )
    .get(payload.jti, payload.uid);
  return Boolean(activeSession);
}

export function createAuthMiddlewares(db: Database.Database) {
  function verifyCookieCsrf(req: Request): boolean {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
    if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    if (origin && host) {
      try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.host === host;
      } catch {
        return false;
      }
    }
    return false;
  }

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    try {
      const isAdminScope = Boolean(req.baseUrl && req.baseUrl.startsWith('/api/admin'));
      const { token, method } = isAdminScope ? extractAdminToken(req) : extractCustomerToken(req);

      if (!token || !method) {
        if (isAdminScope && hasActiveCustomerSession(db, req)) {
          res.status(403).json({
            error: 'Access denied. Customer accounts are not authorized to access administrator endpoints.',
          });
          return;
        }
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (method === 'cookie' && !verifyCookieCsrf(req)) {
        res.status(403).json({ error: 'Cross-origin request validation failed.' });
        return;
      }
      const payload = verifySessionToken(token);
      if (!payload) {
        if (isAdminScope && hasActiveCustomerSession(db, req)) {
          res.status(403).json({
            error: 'Access denied. Customer accounts are not authorized to access administrator endpoints.',
          });
          return;
        }
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }

      if (isAdminScope && payload.role !== 'admin') {
        res.status(403).json({
          error: 'Access denied. Administrator privileges required.',
        });
        return;
      }
      if (!isAdminScope && payload.role !== 'customer') {
        res.status(401).json({
          error: 'Customer authentication required.',
        });
        return;
      }

      const user = db
        .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
        .get(payload.uid) as AuthUser | undefined;
      if (!user || user.role !== payload.role) {
        res.status(isAdminScope ? 403 : 401).json({ error: 'User account verification failed.' });
        return;
      }

      const existingSession = db
        .prepare(
          `SELECT id, revoked_at, expires_at FROM user_sessions
           WHERE jti = ? AND user_id = ? AND role = ?`
        )
        .get(payload.jti, payload.uid, payload.role) as
        | { id: number; revoked_at: string | null; expires_at: string }
        | undefined;

      if (existingSession) {
        if (existingSession.revoked_at !== null) {
          res.status(401).json({ error: 'Session has been invalidated or expired.' });
          return;
        }
      } else if (payload.role === 'customer') {
        // Re-register valid, unexpired, HMAC-verified customer session if session table was cleared
        const expiresIso = new Date(payload.exp * 1000)
          .toISOString()
          .replace('T', ' ')
          .slice(0, 19);
        db.prepare(
          'INSERT OR IGNORE INTO user_sessions (jti, user_id, role, expires_at) VALUES (?, ?, ?, ?)'
        ).run(payload.jti, payload.uid, 'customer', expiresIso);
      } else {
        res.status(401).json({ error: 'Session has been invalidated or expired.' });
        return;
      }

      req.user = user;
      req.authMethod = method;
      req.sessionJti = payload.jti;
      next();
    } catch {
      res.status(401).json({ error: 'Authentication verification failed.' });
    }
  }

  function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  }

  return { requireAuth, requireAdmin };
}

export function resolveSafeStoragePath(
  subdir: keyof typeof STORAGE_DIRS,
  filename: string
): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const baseDir = STORAGE_DIRS[subdir];
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function validateImageMagicBytes(buffer: Buffer): {
  valid: boolean;
  ext?: '.png' | '.jpg' | '.webp' | '.gif' | '.bmp' | '.heic' | '.avif';
  mime?: string;
} {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, ext: '.png', mime: 'image/png' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, ext: '.jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, ext: '.webp', mime: 'image/webp' };
  }
  if (
    buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
    buffer.subarray(0, 6).toString('ascii') === 'GIF89a'
  ) {
    return { valid: true, ext: '.gif', mime: 'image/gif' };
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return { valid: true, ext: '.bmp', mime: 'image/bmp' };
  }
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return { valid: true, ext: '.avif', mime: 'image/avif' };
    }
    if (
      brand === 'heic' ||
      brand === 'heix' ||
      brand === 'hevc' ||
      brand === 'hevx' ||
      brand === 'mif1' ||
      brand === 'msf1'
    ) {
      return { valid: true, ext: '.heic', mime: 'image/heic' };
    }
  }
  return { valid: false };
}

export function validateZipMagicBytes(buffer: Buffer): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  );
}

export function isValidHttpUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isForbiddenPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || !h.includes('.')) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
  ) {
    return true;
  }
  return false;
}

export interface ProductDownloadUrlValidation {
  valid: boolean;
  error?: string;
  normalizedUrl?: string;
  directStreamUrl?: string;
  googleDriveFileId?: string;
}

export function validateProductDownloadUrl(raw: string): ProductDownloadUrlValidation {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, error: 'Product Download Link is required.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2000) {
    return { valid: false, error: 'Product Download Link is too long (max 2000 characters).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error:
        'Invalid Product Download Link format. Please enter a complete https:// URL (for example, a Google Drive file link).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Product Download Link must use a secure https:// URL.',
    };
  }

  if (isForbiddenPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      valid: false,
      error: 'Product Download Link must point to a valid external public host.',
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Google Drive & Google Docs handling
  if (
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com'
  ) {
    if (/\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{10,})/.test(parsed.pathname)) {
      return {
        valid: false,
        error:
          'Google Drive folder links cannot be streamed as a protected file download. Please upload your product as a .zip file to Google Drive and paste the file link (https://drive.google.com/file/d/.../view).',
      };
    }

    const filePathMatch = parsed.pathname.match(
      /\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/
    );
    const queryId = parsed.searchParams.get('id');
    const fileId = (filePathMatch && filePathMatch[1]) || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : '');

    if (!fileId) {
      return {
        valid: false,
        error:
          'Invalid Google Drive file link. Could not find a valid file ID. Use a link in the format https://drive.google.com/file/d/FILE_ID/view?usp=sharing.',
      };
    }

    if (parsed.pathname.includes('/document/d/')) {
      return {
        valid: true,
        normalizedUrl: trimmed,
        directStreamUrl: `https://docs.google.com/document/d/${fileId}/export?format=pdf`,
        googleDriveFileId: fileId,
      };
    }
    if (parsed.pathname.includes('/spreadsheets/d/')) {
      return {
        valid: true,
        normalizedUrl: trimmed,
        directStreamUrl: `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`,
        googleDriveFileId: fileId,
      };
    }
    if (parsed.pathname.includes('/presentation/d/')) {
      return {
        valid: true,
        normalizedUrl: trimmed,
        directStreamUrl: `https://docs.google.com/presentation/d/${fileId}/export/pdf`,
        googleDriveFileId: fileId,
      };
    }

    return {
      valid: true,
      normalizedUrl: trimmed,
      directStreamUrl: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
      googleDriveFileId: fileId,
    };
  }

  // Dropbox sharing URL normalization (?dl=0 -> ?dl=1 for direct binary stream)
  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    const dropboxUrl = new URL(trimmed);
    dropboxUrl.searchParams.set('dl', '1');
    return {
      valid: true,
      normalizedUrl: trimmed,
      directStreamUrl: dropboxUrl.toString(),
    };
  }

  return {
    valid: true,
    normalizedUrl: trimmed,
    directStreamUrl: trimmed,
  };
}

export function isValidPublicAssetOrUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/api/media/')
  ) {
    return !trimmed.includes('..');
  }
  return isValidHttpUrl(trimmed);
}

export function logAudit(
  db: Database.Database,
  params: {
    actorUserId?: number | null;
    actorEmail?: string | null;
    action: string;
    targetType: string;
    targetId: string;
    details: string;
    ipAddress?: string;
  }
): void {
  try {
    db.prepare(
      `INSERT INTO audit_logs (actor_user_id, actor_email, action, target_type, target_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.actorUserId ?? null,
      params.actorEmail ?? null,
      params.action,
      params.targetType,
      params.targetId,
      params.details,
      params.ipAddress ?? ''
    );
  } catch (err) {
    console.error('[AuditLog] Failed to record audit entry:', err);
  }
}
