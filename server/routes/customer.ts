import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import type Database from 'better-sqlite3';
import {
  clearCustomerSessionCookie,
  createAuthMiddlewares,
  extractCustomerToken,
  findLatestProductBundleZip,
  hashPassword,
  issueDownloadTicket,
  logAudit,
  redeemDownloadTicketAtomically,
  resolveSafeStoragePath,
  revokeSessionByToken,
  setCustomerSessionCookie,
  signSessionToken,
  validateImageMagicBytes,
  validateProductDownloadUrl,
  verifyPassword,
  type AuthenticatedRequest,
} from '../security.ts';
import { backupDatabase } from '../db.ts';
import { dispatchNewOrderNotifications } from '../notifications.ts';

function extractDispositionFilename(contentDisposition: string | null, fallbackBase: string): string {
  if (contentDisposition) {
    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
    if (utf8Match && utf8Match[1]) {
      try {
        const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
        const safe = decoded.replace(/[^a-zA-Z0-9._-]/g, '_');
        if (safe) return safe;
      } catch {
        // ignore decode error
      }
    }
    const plainMatch = contentDisposition.match(/filename=["']?([^"';\r\n]+)["']?/i);
    if (plainMatch && plainMatch[1]) {
      const safe = plainMatch[1].trim().replace(/[^a-zA-Z0-9._-]/g, '_');
      if (safe) return safe;
    }
  }
  return `${fallbackBase}.zip`;
}

async function resolveRemoteBinaryResponse(
  remoteStreamUrl: string,
  googleDriveFileId: string | null
): Promise<{ ok: true; response: globalThis.Response } | { ok: false; status: number; error: string }> {
  const requestHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    Accept: '*/*',
  };

  let res = await fetch(remoteStreamUrl, {
    method: 'GET',
    headers: requestHeaders,
    redirect: 'follow',
  });

  // If Google Drive returns a large-file virus-scan confirmation HTML page, parse form tokens and request binary stream
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (res.ok && googleDriveFileId && contentType.includes('text/html')) {
    const html = await res.text();
    const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
    const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
    const atMatch = html.match(/name="at"\s+value="([^"]+)"/i);

    if (uuidMatch || confirmMatch) {
      const confirmedUrl = new URL('https://drive.usercontent.google.com/download');
      confirmedUrl.searchParams.set('id', googleDriveFileId);
      confirmedUrl.searchParams.set('export', 'download');
      confirmedUrl.searchParams.set('confirm', confirmMatch?.[1] || 't');
      if (uuidMatch?.[1]) confirmedUrl.searchParams.set('uuid', uuidMatch[1]);
      if (atMatch?.[1]) confirmedUrl.searchParams.set('at', atMatch[1]);

      res = await fetch(confirmedUrl.toString(), {
        method: 'GET',
        headers: requestHeaders,
        redirect: 'follow',
      });
    } else if (/ServiceLogin|accounts\.google\.com/i.test(html)) {
      return {
        ok: false,
        status: 502,
        error:
          'The Google Drive file requires sign-in permission. In Google Drive, set general access to "Anyone with the link" (Viewer) so the server can stream it to approved buyers.',
      };
    }
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 404 ? 404 : 502,
      error:
        res.status === 404
          ? 'The configured Product Download Link returned 404 (File Not Found). Please ask the administrator to verify the download link.'
          : `The remote download host returned HTTP ${res.status}. Please ask the administrator to verify the Product Download Link.`,
    };
  }

  const finalType = (res.headers.get('content-type') || '').toLowerCase();
  const finalDisposition = res.headers.get('content-disposition') || '';
  if (finalType.includes('text/html') && !finalDisposition.toLowerCase().includes('attachment')) {
    return {
      ok: false,
      status: 502,
      error:
        'The configured Product Download Link returned a web page instead of a downloadable file. Please ensure the link points directly to a downloadable file (such as a .zip file on Google Drive with link sharing enabled).',
    };
  }

  if (!res.body) {
    return {
      ok: false,
      status: 502,
      error: 'The remote download stream was empty.',
    };
  }

  return { ok: true, response: res };
}

const screenshotUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function handleScreenshotUpload(req: AuthenticatedRequest, res: Response, next: () => void): void {
  const uploadSingle = screenshotUpload.single('screenshot');
  uploadSingle(req, res, (err: unknown) => {
    if (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: 'Payment screenshot file is too large. Please upload an image under 15 MB.',
        });
        return;
      }
      res.status(400).json({
        error:
          err instanceof Error && err.message
            ? `Screenshot upload error: ${err.message}`
            : 'Unable to process uploaded payment screenshot.',
      });
      return;
    }
    next();
  });
}

export function createCustomerRouter(db: Database.Database): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddlewares(db);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait 15 minutes.' },
  });

  const orderLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many order submissions. Please wait before trying again.' },
  });

  const downloadLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many download requests. Please wait a few minutes.' },
  });

  function isReservedAdminEmail(email: string): boolean {
    const normalized = email.trim().toLowerCase();
    const adminRow = db
      .prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND role = 'admin'")
      .get(normalized);
    if (adminRow) return true;

    const settingRows = db
      .prepare("SELECT value FROM settings WHERE key IN ('admin_account_email', 'notify_admin_email')")
      .all() as Array<{ value: string }>;
    return settingRows.some((r) => (r.value || '').trim().toLowerCase() === normalized);
  }

  router.post('/auth/register', authLimiter, (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (name.length < 2 || name.length > 80) {
        res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      if (isReservedAdminEmail(email)) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = hashPassword(password);
      // Role is ALWAYS forced to 'customer' on public registration
      const result = db
        .prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer')")
        .run(name, email, passwordHash);

      const userId = Number(result.lastInsertRowid);
      const { token: priorToken } = extractCustomerToken(req);
      revokeSessionByToken(db, priorToken);

      const token = signSessionToken(db, userId, 'customer');
      setCustomerSessionCookie(req, res, token);

      logAudit(db, {
        actorUserId: userId,
        actorEmail: email,
        action: 'CUSTOMER_REGISTERED',
        targetType: 'user',
        targetId: String(userId),
        details: 'New customer account registered',
        ipAddress: req.ip,
      });

      res.status(201).json({
        token,
        user: { id: userId, name, email, role: 'customer' },
      });
    } catch {
      res.status(500).json({ error: 'Registration failed.' });
    }
  });

  router.post('/auth/login', authLimiter, (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      // Customer login strictly authenticates customer accounts only
      const user = db
        .prepare(
          "SELECT id, name, email, password_hash, role FROM users WHERE LOWER(TRIM(email)) = ? AND role = 'customer'"
        )
        .get(email) as
        | { id: number; name: string; email: string; password_hash: string; role: 'customer' }
        | undefined;

      if (!user || !verifyPassword(password, user.password_hash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const { token: priorToken } = extractCustomerToken(req);
      revokeSessionByToken(db, priorToken);

      const token = signSessionToken(db, user.id, 'customer');
      setCustomerSessionCookie(req, res, token);

      res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, role: 'customer' },
      });
    } catch {
      res.status(500).json({ error: 'Sign-in failed.' });
    }
  });

  router.post('/auth/logout', (req, res) => {
    const { token } = extractCustomerToken(req);
    revokeSessionByToken(db, token);
    clearCustomerSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!req.user || req.user.role !== 'customer') {
      res.status(401).json({ error: 'Customer authentication required.' });
      return;
    }
    res.json({ user: req.user });
  });

  router.post(
    '/orders',
    requireAuth,
    orderLimiter,
    handleScreenshotUpload,
    async (req: AuthenticatedRequest, res) => {
      try {
        if (!req.user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }

        const activeSetting = db
          .prepare("SELECT value FROM settings WHERE key = 'payment_processing_active'")
          .get() as { value: string } | undefined;
        if (activeSetting?.value === '0') {
          res.status(403).json({
            error: 'Payment processing is currently paused by the administrator.',
          });
          return;
        }

        const productId = Number(req.body?.productId);
        const rawCustomerName =
          typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '';
        const customerName = rawCustomerName || req.user.name || 'Customer';
        const rawCustomerEmail =
          typeof req.body?.customerEmail === 'string'
            ? req.body.customerEmail.trim().toLowerCase()
            : '';
        const customerEmail = rawCustomerEmail || req.user.email;
        const rawUtrNumber =
          typeof req.body?.utrNumber === 'string' ? req.body.utrNumber.trim() : '';
        const utrNumber = rawUtrNumber.replace(/[\s\-_:./]+/g, '').toUpperCase();

        if (!Number.isInteger(productId) || productId <= 0) {
          res.status(400).json({ error: 'Invalid product selected.' });
          return;
        }
        if (customerName.length < 2 || customerName.length > 100) {
          res.status(400).json({ error: 'Please enter your full name.' });
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
          res.status(400).json({ error: 'Please enter a valid email address.' });
          return;
        }
        if (!/^[A-Z0-9]{6,36}$/.test(utrNumber)) {
          res.status(400).json({
            error: 'Please enter a valid UTR / UPI reference number (6–36 alphanumeric characters).',
          });
          return;
        }
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'Payment screenshot image is required.' });
          return;
        }

        const magicCheck = validateImageMagicBytes(req.file.buffer);
        if (!magicCheck.valid || !magicCheck.ext) {
          res.status(400).json({
            error: 'Invalid screenshot file. Please upload a valid image file (PNG, JPG, WebP, or HEIC).',
          });
          return;
        }

        // Authoritative price & product lookup from database (never trust client price)
        const product = db
          .prepare(
            'SELECT id, title, price_inr, is_coming_soon FROM products WHERE id = ? AND is_active = 1'
          )
          .get(productId) as
          | { id: number; title: string; price_inr: number; is_coming_soon?: number }
          | undefined;

        if (!product) {
          res.status(404).json({ error: 'Selected product is unavailable.' });
          return;
        }
        if (product.is_coming_soon) {
          res.status(403).json({
            error: 'This bundle is marked Coming Soon and is not yet open for purchase.',
          });
          return;
        }

        // Prevent duplicate/reused UTR numbers across pending or approved orders
        const existingUtr = db
          .prepare(
            "SELECT id FROM orders WHERE UPPER(TRIM(utr_number)) = ? AND status IN ('PENDING', 'APPROVED')"
          )
          .get(utrNumber);
        if (existingUtr) {
          res.status(409).json({
            error:
              'This UTR / UPI reference number has already been submitted. Duplicate transaction reuse is not permitted.',
          });
          return;
        }

        const safeFilename = `proof_${Date.now()}_${crypto.randomBytes(12).toString('hex')}${magicCheck.ext}`;
        const destPath = resolveSafeStoragePath('screenshots', safeFilename);
        if (!destPath) {
          res.status(400).json({ error: 'Invalid upload path.' });
          return;
        }

        fs.writeFileSync(destPath, req.file.buffer);

        const orderCode = `RD-${new Date().getFullYear()}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

        // Strictly force status = 'PENDING' on creation
        try {
          db.prepare(
            `INSERT INTO orders (
               order_code, customer_id, product_id, product_title_snapshot, amount_inr,
               customer_name, customer_email, utr_number, screenshot_filename, status
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`
          ).run(
            orderCode,
            req.user.id,
            product.id,
            product.title,
            product.price_inr,
            customerName,
            customerEmail,
            utrNumber,
            safeFilename
          );
        } catch (err) {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          throw err;
        }

        logAudit(db, {
          actorUserId: req.user.id,
          actorEmail: req.user.email,
          action: 'ORDER_SUBMITTED',
          targetType: 'order',
          targetId: orderCode,
          details: `Product #${product.id} (${product.title}) · INR ${product.price_inr} · UTR ${utrNumber} · Status PENDING`,
          ipAddress: req.ip,
        });

        backupDatabase(db, 'order_submitted').catch(() => {
          // ignore async backup error
        });

        // Trigger Email & WhatsApp admin notifications with a 2.5s max wait so order submission stays fast
        try {
          const notifyPromise = dispatchNewOrderNotifications(db, {
            orderCode,
            productId: product.id,
            productTitle: product.title,
            amountInr: product.price_inr,
            customerName,
            customerEmail,
            utrNumber,
            screenshotFilename: safeFilename,
            status: 'PENDING',
          }).catch((err) => {
            console.error('[Notifications] New order notification dispatch error:', err);
          });

          await Promise.race([
            notifyPromise,
            new Promise<void>((resolve) => setTimeout(resolve, 2500)),
          ]);
        } catch (err) {
          console.error('[Notifications] New order notification race error:', err);
        }

        res.status(201).json({
          order: {
            orderCode,
            productTitle: product.title,
            amountInr: product.price_inr,
            utrNumber,
            status: 'PENDING',
          },
        });
      } catch (err) {
        console.error('[Orders] Order submission error:', err);
        res.status(500).json({ error: 'Failed to submit payment verification request.' });
      }
    }
  );

  router.get('/orders/my', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      // Strictly scoped to req.user.id; NEVER exposes product_secrets.drive_url
      const orders = db
        .prepare(
          `SELECT o.id, o.order_code, o.product_id, o.product_title_snapshot, o.amount_inr,
                  o.customer_name, o.customer_email, o.utr_number, o.status, o.admin_note,
                  o.reviewed_at, o.download_count, o.created_at,
                  p.slug AS product_slug, p.image_url AS product_image
           FROM orders o
           LEFT JOIN products p ON p.id = o.product_id
           WHERE o.customer_id = ?
           ORDER BY o.created_at DESC`
        )
        .all(req.user.id);
      res.json({ orders });
    } catch {
      res.status(500).json({ error: 'Failed to load orders.' });
    }
  });

  router.get('/orders/:orderCode', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const orderCode = req.params.orderCode.trim().toUpperCase();
      const order = db
        .prepare(
          `SELECT o.id, o.order_code, o.customer_id, o.product_id, o.product_title_snapshot,
                  o.amount_inr, o.customer_name, o.customer_email, o.utr_number, o.status,
                  o.admin_note, o.reviewed_at, o.download_count, o.created_at,
                  p.slug AS product_slug, p.image_url AS product_image, p.whats_included
           FROM orders o
           LEFT JOIN products p ON p.id = o.product_id
           WHERE o.order_code = ?`
        )
        .get(orderCode) as Record<string, unknown> | undefined;

      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      // IDOR protection: strictly owner or admin
      if (order.customer_id !== req.user.id && req.user.role !== 'admin') {
        res.status(403).json({ error: 'Access denied for this order.' });
        return;
      }

      const existingReview = db
        .prepare('SELECT id FROM reviews WHERE order_id = ?')
        .get(order.id);

      let whatsIncluded: string[] = [];
      try {
        whatsIncluded = JSON.parse(String(order.whats_included || '[]'));
      } catch {
        whatsIncluded = [];
      }

      res.json({
        order: {
          id: order.id,
          order_code: order.order_code,
          product_id: order.product_id,
          product_title_snapshot: order.product_title_snapshot,
          amount_inr: order.amount_inr,
          customer_name: order.customer_name,
          customer_email: order.customer_email,
          utr_number: order.utr_number,
          status: order.status,
          admin_note: order.admin_note,
          reviewed_at: order.reviewed_at,
          download_count: order.download_count,
          created_at: order.created_at,
          product_slug: order.product_slug,
          product_image: order.product_image,
          whats_included: whatsIncluded,
          canDownload: order.status === 'APPROVED',
          hasReviewed: Boolean(existingReview),
        },
      });
    } catch {
      res.status(500).json({ error: 'Failed to load order status.' });
    }
  });

  // FAIL-CLOSED authorized digital download access endpoint (supports protected Product Download Link & private ZIP storage)
  router.post(
    '/orders/:orderCode/access',
    requireAuth,
    downloadLimiter,
    (req: AuthenticatedRequest, res) => {
      try {
        if (!req.user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        const orderCode = req.params.orderCode.trim().toUpperCase();
        const order = db
          .prepare(
            `SELECT o.id, o.order_code, o.customer_id, o.product_id, o.product_title_snapshot, o.status,
                    ps.bundle_filename, ps.drive_url, ps.delivery_notes
             FROM orders o
             LEFT JOIN product_secrets ps ON ps.product_id = o.product_id
             WHERE o.order_code = ?`
          )
          .get(orderCode) as
          | {
              id: number;
              order_code: string;
              customer_id: number;
              product_id: number;
              product_title_snapshot: string;
              status: string;
              bundle_filename: string | null;
              drive_url: string | null;
              delivery_notes: string | null;
            }
          | undefined;

        if (!order) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }

        if (order.customer_id !== req.user.id) {
          logAudit(db, {
            actorUserId: req.user.id,
            actorEmail: req.user.email,
            action: 'DOWNLOAD_DENIED_IDOR',
            targetType: 'order',
            targetId: orderCode,
            details: 'Attempted access to another user order',
            ipAddress: req.ip,
          });
          res.status(403).json({ error: 'Access denied.' });
          return;
        }

        if (order.status !== 'APPROVED') {
          logAudit(db, {
            actorUserId: req.user.id,
            actorEmail: req.user.email,
            action: 'DOWNLOAD_DENIED_UNPAID',
            targetType: 'order',
            targetId: orderCode,
            details: `Access blocked because order status is ${order.status}`,
            ipAddress: req.ip,
          });
          res.status(403).json({
            error: 'Download locked. Payment must be verified and approved by an administrator.',
          });
          return;
        }

        const rawDriveUrl = (order.drive_url || '').trim();
        const urlValidation = rawDriveUrl ? validateProductDownloadUrl(rawDriveUrl) : null;
        const hasValidDownloadUrl = Boolean(urlValidation && urlValidation.valid);

        let bundleFilename = (order.bundle_filename || '').trim();
        let safeZipPath = bundleFilename
          ? resolveSafeStoragePath('bundles', bundleFilename)
          : null;
        if (!safeZipPath || !fs.existsSync(safeZipPath)) {
          const recoveredFilename = findLatestProductBundleZip(order.product_id);
          if (recoveredFilename) {
            bundleFilename = recoveredFilename;
            safeZipPath = resolveSafeStoragePath('bundles', recoveredFilename);
            db.prepare(
              "UPDATE product_secrets SET bundle_filename = ?, updated_at = datetime('now') WHERE product_id = ?"
            ).run(recoveredFilename, order.product_id);
          }
        }
        const hasZipFile = Boolean(safeZipPath && fs.existsSync(safeZipPath));

        if (!hasValidDownloadUrl && !hasZipFile) {
          res.status(503).json({
            error:
              'Product download link or archive is not configured on the backend yet. Please contact support.',
          });
          return;
        }

        const ticket = issueDownloadTicket(db, {
          orderId: order.id,
          orderCode: order.order_code,
          userId: req.user.id,
          productId: order.product_id,
        });

        logAudit(db, {
          actorUserId: req.user.id,
          actorEmail: req.user.email,
          action: 'DOWNLOAD_TICKET_ISSUED',
          targetType: 'order',
          targetId: orderCode,
          details: `Authorized 60s single-use DB download ticket issued for product #${order.product_id}`,
          ipAddress: req.ip,
        });

        const cleanBase =
          order.product_title_snapshot
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'digital-bundle';

        // Security: Never expose the underlying drive_url / Product Download Link in API responses
        res.json({
          redeemUrl: `/api/downloads/redeem?ticket=${encodeURIComponent(ticket)}`,
          filename: `${cleanBase}.zip`,
          deliveryNotes: order.delivery_notes || '',
        });
      } catch {
        // FAIL CLOSED: never expose download on error
        res.status(403).json({ error: 'Download authorization check failed.' });
      }
    }
  );

  // Authenticated, atomic, persistent single-use ticket redemption endpoint (server-proxied download stream or private ZIP)
  router.get(
    '/downloads/redeem',
    requireAuth,
    downloadLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!req.user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }

        const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
        const outcome = redeemDownloadTicketAtomically(db, ticket, req.user.id);

        if (!outcome.ok) {
          logAudit(db, {
            actorUserId: req.user.id,
            actorEmail: req.user.email,
            action: 'DOWNLOAD_REDEEM_DENIED',
            targetType: 'download_ticket',
            targetId: 'redeem',
            details: outcome.reason,
            ipAddress: req.ip,
          });
          res.status(403).json({ error: outcome.reason });
          return;
        }

        const cleanBase =
          outcome.productTitleSnapshot
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'digital-bundle';

        if (outcome.deliveryMethod === 'remote_stream' && outcome.remoteStreamUrl) {
          const remoteResult = await resolveRemoteBinaryResponse(
            outcome.remoteStreamUrl,
            outcome.googleDriveFileId
          );

          if (!remoteResult.ok) {
            // If a legacy local ZIP exists on disk for this product, fall back to serving it
            if (outcome.safeZipPath && fs.existsSync(outcome.safeZipPath)) {
              db.prepare('UPDATE orders SET download_count = download_count + 1 WHERE id = ?').run(
                outcome.orderId
              );
              logAudit(db, {
                actorUserId: req.user.id,
                actorEmail: req.user.email,
                action: 'DOWNLOAD_REDEEMED',
                targetType: 'order',
                targetId: outcome.orderCode,
                details: `Verified fallback private ZIP download granted for product #${outcome.productId}`,
                ipAddress: req.ip,
              });
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Content-Type', 'application/zip');
              res.download(outcome.safeZipPath, `${cleanBase}.zip`);
              return;
            }

            logAudit(db, {
              actorUserId: req.user.id,
              actorEmail: req.user.email,
              action: 'DOWNLOAD_STREAM_ERROR',
              targetType: 'order',
              targetId: outcome.orderCode,
              details: `Remote stream failed (HTTP ${remoteResult.status}): ${remoteResult.error}`,
              ipAddress: req.ip,
            });
            res.status(remoteResult.status).json({ error: remoteResult.error });
            return;
          }

          db.prepare('UPDATE orders SET download_count = download_count + 1 WHERE id = ?').run(
            outcome.orderId
          );

          logAudit(db, {
            actorUserId: req.user.id,
            actorEmail: req.user.email,
            action: 'DOWNLOAD_REDEEMED',
            targetType: 'order',
            targetId: outcome.orderCode,
            details: `Verified server-proxied download stream granted for product #${outcome.productId}`,
            ipAddress: req.ip,
          });

          const upstreamRes = remoteResult.response;
          const outFilename = extractDispositionFilename(
            upstreamRes.headers.get('content-disposition'),
            cleanBase
          );
          const contentType =
            upstreamRes.headers.get('content-type') || 'application/octet-stream';
          const contentLength = upstreamRes.headers.get('content-length');

          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Type', contentType);
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="${outFilename.replace(/"/g, '')}"`
          );
          if (contentLength && /^\d+$/.test(contentLength)) {
            res.setHeader('Content-Length', contentLength);
          }

          const nodeStream = Readable.fromWeb(
            upstreamRes.body as unknown as WebReadableStream
          );
          nodeStream.on('error', () => {
            if (!res.headersSent) {
              res.status(502).end();
            } else {
              res.end();
            }
          });
          nodeStream.pipe(res);
          return;
        }

        if (outcome.safeZipPath && fs.existsSync(outcome.safeZipPath)) {
          logAudit(db, {
            actorUserId: req.user.id,
            actorEmail: req.user.email,
            action: 'DOWNLOAD_REDEEMED',
            targetType: 'order',
            targetId: outcome.orderCode,
            details: `Verified private ZIP download granted for product #${outcome.productId}`,
            ipAddress: req.ip,
          });

          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Type', 'application/zip');
          res.download(outcome.safeZipPath, `${cleanBase}.zip`);
          return;
        }

        res.status(503).json({ error: 'Product download resource is unavailable.' });
      } catch {
        if (!res.headersSent) {
          res.status(403).json({ error: 'Download access denied.' });
        }
      }
    }
  );

  // Verified-buyer-only genuine reviews
  router.post('/reviews', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const orderCode =
        typeof req.body?.orderCode === 'string' ? req.body.orderCode.trim().toUpperCase() : '';
      const rating = Number(req.body?.rating);
      const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';

      if (!orderCode) {
        res.status(400).json({ error: 'Order code is required.' });
        return;
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        res.status(400).json({ error: 'Rating must be between 1 and 5.' });
        return;
      }
      if (comment.length < 10 || comment.length > 800) {
        res.status(400).json({ error: 'Review must be 10–800 characters.' });
        return;
      }

      const order = db
        .prepare('SELECT id, customer_id, product_id, status FROM orders WHERE order_code = ?')
        .get(orderCode) as
        | { id: number; customer_id: number; product_id: number; status: string }
        | undefined;

      if (!order || order.customer_id !== req.user.id) {
        res.status(403).json({ error: 'Order not found for your account.' });
        return;
      }
      if (order.status !== 'APPROVED') {
        res.status(403).json({ error: 'Only verified approved purchases can submit a review.' });
        return;
      }

      const existing = db.prepare('SELECT id FROM reviews WHERE order_id = ?').get(order.id);
      if (existing) {
        res.status(409).json({ error: 'You have already reviewed this order.' });
        return;
      }

      db.prepare(
        `INSERT INTO reviews (order_id, product_id, customer_id, customer_name, rating, comment, is_approved)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      ).run(order.id, order.product_id, req.user.id, req.user.name, rating, comment);

      res.status(201).json({ ok: true, message: 'Thank you for your verified review.' });
    } catch {
      res.status(500).json({ error: 'Failed to submit review.' });
    }
  });

  return router;
}
