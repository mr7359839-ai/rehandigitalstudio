import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import type Database from 'better-sqlite3';
import { backupDatabase, persistAdminCredentials } from '../db.ts';
import {
  isValidAdSensePublisherId,
  isValidAdSenseSlotId,
  sanitizeAdsTxtContent,
} from '../adsense.ts';
import {
  clearAdminSessionCookie,
  createAuthMiddlewares,
  extractAdminToken,
  hasActiveCustomerSession,
  hashPassword,
  isStrongPasscodeConfigured,
  isValidHttpUrl,
  isValidPublicAssetOrUrl,
  logAudit,
  resolveSafeStoragePath,
  revokeAllUserSessions,
  revokeSessionByToken,
  setAdminSessionCookie,
  signSessionToken,
  STORAGE_DIRS,
  validateImageMagicBytes,
  validateProductDownloadUrl,
  validateZipMagicBytes,
  verifyConstantTimeString,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest,
} from '../security.ts';
import {
  buildOrderWhatsAppMessage,
  buildWhatsAppDirectUrl,
  dispatchAdminPasswordResetCodeEmail,
  dispatchCustomerOrderStatusEmail,
  dispatchNewOrderNotifications,
  getNotificationTransportStatus,
  isValidEmailAddress,
  isValidWhatsAppNumber,
  normalizeWhatsAppNumber,
  retryNotificationLogById,
} from '../notifications.ts';

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function createAdminRouter(db: Database.Database): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddlewares(db);

  const adminAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many admin authentication attempts. Please wait 15 minutes.' },
  });

  const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many password reset requests. Please wait 15 minutes before trying again.',
    },
  });

  function getAdminAccountRow():
    | { id: number; name: string; email: string; password_hash: string; role: 'admin' }
    | undefined {
    return db
      .prepare(
        "SELECT id, name, email, password_hash, role FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1"
      )
      .get() as
      | { id: number; name: string; email: string; password_hash: string; role: 'admin' }
      | undefined;
  }

  function hasAdminAccount(): boolean {
    const admin = getAdminAccountRow();
    return Boolean(admin && admin.password_hash && admin.password_hash.includes(':'));
  }

  function getConfiguredOwnerEmail(): string {
    const admin = getAdminAccountRow();
    if (admin?.email) return admin.email.trim().toLowerCase();
    const row = db
      .prepare(
        "SELECT value FROM settings WHERE key IN ('admin_account_email', 'notify_admin_email') AND TRIM(value) != '' ORDER BY CASE WHEN key = 'admin_account_email' THEN 0 ELSE 1 END LIMIT 1"
      )
      .get() as { value: string } | undefined;
    return (row?.value || '').trim().toLowerCase();
  }

  function isPasswordResetArmed(): boolean {
    const row = db
      .prepare("SELECT value FROM settings WHERE key = 'admin_password_reset_armed'")
      .get() as { value: string } | undefined;
    return row?.value === '1';
  }

  function getAuthenticatedAdminFromRequest(
    req: AuthenticatedRequest
  ): { id: number; name: string; email: string; role: 'admin' } | null {
    const { token } = extractAdminToken(req);
    if (!token) return null;
    const verified = verifySessionToken(token);
    if (!verified || verified.role !== 'admin') return null;

    const activeSession = db
      .prepare(
        `SELECT jti FROM user_sessions
         WHERE jti = ? AND user_id = ? AND role = 'admin'
           AND revoked_at IS NULL AND expires_at > datetime('now')`
      )
      .get(verified.jti, verified.uid);
    if (!activeSession) return null;

    const adminUser = db
      .prepare("SELECT id, name, email, role FROM users WHERE id = ? AND role = 'admin'")
      .get(verified.uid) as
      | { id: number; name: string; email: string; role: 'admin' }
      | undefined;
    return adminUser || null;
  }

  // Enforce strict Customer/Admin separation: logged-in customers are denied access to all /api/admin/* endpoints
  router.use((req: AuthenticatedRequest, res, next) => {
    const activeAdmin = getAuthenticatedAdminFromRequest(req);
    if (!activeAdmin && hasActiveCustomerSession(db, req)) {
      logAudit(db, {
        action: 'ADMIN_ACCESS_DENIED_CUSTOMER_ROLE',
        targetType: 'admin_api',
        targetId: req.path,
        details: 'Blocked logged-in customer account from accessing private admin endpoint',
        ipAddress: req.ip,
      });
      res.status(403).json({
        error: 'Access denied. Customer accounts are not authorized to access the Admin Console.',
      });
      return;
    }
    next();
  });

  router.get('/auth/status', (_req, res) => {
    try {
      const adminExists = hasAdminAccount();
      const resetArmed = isPasswordResetArmed();
      res.json({
        needsSetup: !adminExists || resetArmed,
        passcodeConfigured: isStrongPasscodeConfigured(),
        singleAdminLocked: adminExists && !resetArmed,
        passwordResetArmed: resetArmed,
      });
    } catch {
      res.status(500).json({ error: 'Failed to inspect admin status.' });
    }
  });

  router.get('/auth/me', (req: AuthenticatedRequest, res) => {
    const adminUser = getAuthenticatedAdminFromRequest(req);
    if (!adminUser) {
      res.status(401).json({ error: 'Administrator authentication required.' });
      return;
    }
    res.json({ user: adminUser });
  });

  router.post('/auth/logout', (req, res) => {
    const { token } = extractAdminToken(req);
    revokeSessionByToken(db, token);
    clearAdminSessionCookie(req, res);
    res.json({ ok: true });
  });

  // One-time atomic admin password setup — allowed only when no admin password is set yet or when passwordResetArmed is true.
  router.post('/auth/claim', adminAuthLimiter, (req, res) => {
    try {
      const name =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : 'REHAN DIGITAL Admin';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : password;
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

      if (hasAdminAccount() && !isPasswordResetArmed()) {
        res.status(403).json({
          error:
            'Administrator account is already configured and locked. Please sign in with your Admin Password.',
        });
        return;
      }

      if (isStrongPasscodeConfigured()) {
        const expectedPasscode = process.env.ADMIN_PASSCODE!.trim();
        if (!passcode || !verifyConstantTimeString(passcode, expectedPasscode)) {
          logAudit(db, {
            actorEmail: email || null,
            action: 'ADMIN_CLAIM_DENIED',
            targetType: 'user',
            targetId: 'admin_setup',
            details: 'Rejected admin claim with missing or invalid server ADMIN_PASSCODE',
            ipAddress: req.ip,
          });
          res.status(403).json({ error: 'Invalid server ADMIN_PASSCODE.' });
          return;
        }
      }

      if (name.length < 2 || name.length > 80) {
        res.status(400).json({ error: 'Admin name must be 2–80 characters.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid admin email is required.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
        return;
      }
      if (!verifyConstantTimeString(password, confirmPassword)) {
        res.status(400).json({ error: 'Password and confirm password do not match.' });
        return;
      }

      const configuredOwnerEmail = getConfiguredOwnerEmail();
      if (configuredOwnerEmail && email !== configuredOwnerEmail) {
        logAudit(db, {
          actorEmail: email,
          action: 'ADMIN_CLAIM_DENIED',
          targetType: 'user',
          targetId: 'admin_setup',
          details: 'Rejected admin setup: email does not match configured owner email',
          ipAddress: req.ip,
        });
        res.status(403).json({
          error: 'Only the registered site owner email is authorized to configure the Admin Password.',
        });
        return;
      }

      const passwordHash = hashPassword(password);
      const savedAdmin = persistAdminCredentials(db, {
        name,
        email,
        passwordHash,
      });

      const verifyStored = db
        .prepare("SELECT password_hash FROM users WHERE id = ? AND role = 'admin'")
        .get(savedAdmin.id) as { password_hash: string } | undefined;
      if (!verifyStored || !verifyPassword(password, verifyStored.password_hash)) {
        res.status(500).json({ error: 'Failed to verify persisted administrator password hash.' });
        return;
      }

      revokeAllUserSessions(db, savedAdmin.id);
      const token = signSessionToken(db, savedAdmin.id, 'admin');
      setAdminSessionCookie(req, res, token);

      logAudit(db, {
        actorUserId: savedAdmin.id,
        actorEmail: savedAdmin.email,
        action: 'ADMIN_CLAIMED',
        targetType: 'user',
        targetId: String(savedAdmin.id),
        details:
          'Single administrator password permanently configured and checkpointed to database',
        ipAddress: req.ip,
      });

      res.status(201).json({
        token,
        user: {
          id: savedAdmin.id,
          name: savedAdmin.name,
          email: savedAdmin.email,
          role: 'admin',
        },
      });
    } catch {
      res.status(500).json({ error: 'Admin setup failed.' });
    }
  });

  router.post('/auth/login', adminAuthLimiter, (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Admin email and password are required.' });
        return;
      }

      const user = db
        .prepare(
          "SELECT id, name, email, password_hash, role FROM users WHERE LOWER(TRIM(email)) = ? AND role = 'admin'"
        )
        .get(email) as
        | { id: number; name: string; email: string; password_hash: string; role: 'admin' }
        | undefined;

      if (!user || !verifyPassword(password, user.password_hash)) {
        logAudit(db, {
          actorEmail: email,
          action: 'ADMIN_LOGIN_FAILED',
          targetType: 'session',
          targetId: email,
          details: 'Invalid administrator login attempt',
          ipAddress: req.ip,
        });
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }

      // Ensure backup settings mirror and reset flag are consistent and WAL is flushed
      persistAdminCredentials(db, {
        name: user.name,
        email: user.email,
        passwordHash: user.password_hash,
      });

      // Prevent session fixation: revoke any prior token presented on the request before issuing a new session
      const { token: priorToken } = extractAdminToken(req);
      revokeSessionByToken(db, priorToken);

      const token = signSessionToken(db, user.id, 'admin');
      setAdminSessionCookie(req, res, token);

      logAudit(db, {
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'ADMIN_LOGIN',
        targetType: 'session',
        targetId: String(user.id),
        details: 'Admin login via verified password',
        ipAddress: req.ip,
      });

      res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, role: 'admin' },
      });
    } catch {
      res.status(500).json({ error: 'Admin authentication failed.' });
    }
  });

  async function handleForgotPasswordRequest(req: AuthenticatedRequest, res: any) {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      // Generic response message that NEVER reveals whether an admin email address exists
      const genericMessage =
        'If the email matches the registered administrator account, a single-use password reset token has been sent and is valid for 15 minutes.';

      const adminUser = db
        .prepare(
          "SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ? AND role = 'admin'"
        )
        .get(email) as { id: number; name: string; email: string } | undefined;

      if (!adminUser) {
        logAudit(db, {
          actorEmail: email,
          action: 'ADMIN_RESET_TOKEN_IGNORED_UNKNOWN_EMAIL',
          targetType: 'user',
          targetId: 'admin_reset',
          details: 'Forgot-password request for non-admin email (uniform response returned)',
          ipAddress: req.ip,
        });
        res.json({ ok: true, message: genericMessage });
        return;
      }

      // Generate a cryptographically random single-use 15-minute reset token
      const rawToken = crypto.randomBytes(6).toString('hex').toUpperCase();
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAtSec = Math.floor(Date.now() / 1000) + 900;

      const issueTx = db.transaction(() => {
        db.prepare(
          "UPDATE admin_password_reset_tokens SET used_at = datetime('now') WHERE admin_user_id = ? AND used_at IS NULL"
        ).run(adminUser.id);

        db.prepare(
          `INSERT INTO admin_password_reset_tokens (token_hash, admin_user_id, expires_at, requested_ip)
           VALUES (?, ?, ?, ?)`
        ).run(tokenHash, adminUser.id, expiresAtSec, req.ip || '');
      });
      issueTx.immediate();

      try {
        db.pragma('wal_checkpoint(PASSIVE)');
      } catch {
        // ignore
      }

      const emailResult = await dispatchAdminPasswordResetCodeEmail(adminUser.email, rawToken);

      logAudit(db, {
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        action: 'ADMIN_RESET_TOKEN_ISSUED',
        targetType: 'user',
        targetId: String(adminUser.id),
        details: `Single-use 15-min password reset token generated (email delivery: ${emailResult.status})`,
        ipAddress: req.ip,
      });

      res.json({
        ok: true,
        message: genericMessage,
      });
    } catch {
      res.status(500).json({ error: 'Failed to process password reset request.' });
    }
  }

  router.post('/auth/forgot-password', forgotPasswordLimiter, handleForgotPasswordRequest);
  router.post('/auth/request-reset-code', forgotPasswordLimiter, handleForgotPasswordRequest);

  router.post('/auth/reset-password', adminAuthLimiter, (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
      const rawSubmittedToken =
        typeof req.body?.resetToken === 'string' && req.body.resetToken.trim()
          ? req.body.resetToken.trim()
          : typeof req.body?.verificationCode === 'string'
            ? req.body.verificationCode.trim()
            : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid administrator email is required.' });
        return;
      }
      if (!rawSubmittedToken) {
        res.status(400).json({ error: 'Single-use password reset token is required.' });
        return;
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        res
          .status(400)
          .json({ error: 'New admin password must be between 8 and 128 characters.' });
        return;
      }
      if (!confirmPassword || !verifyConstantTimeString(newPassword, confirmPassword)) {
        res.status(400).json({ error: 'New password and confirm password do not match.' });
        return;
      }

      const adminUser = db
        .prepare(
          "SELECT id, name, email, role FROM users WHERE LOWER(TRIM(email)) = ? AND role = 'admin'"
        )
        .get(email) as { id: number; name: string; email: string; role: 'admin' } | undefined;

      if (!adminUser) {
        logAudit(db, {
          actorEmail: email,
          action: 'ADMIN_PASSWORD_RESET_DENIED',
          targetType: 'user',
          targetId: 'admin_reset',
          details: 'Rejected password reset attempt for non-admin email',
          ipAddress: req.ip,
        });
        res.status(403).json({
          error: 'Invalid or expired password reset token.',
        });
        return;
      }

      const submittedHash = crypto
        .createHash('sha256')
        .update(rawSubmittedToken.toUpperCase())
        .digest('hex');
      const submittedExactHash = crypto
        .createHash('sha256')
        .update(rawSubmittedToken)
        .digest('hex');
      const nowSec = Math.floor(Date.now() / 1000);

      const redeemAndResetTx = db.transaction(
        (): { ok: true; method: string } | { ok: false; error: string } => {
          const tokenRow = db
            .prepare(
              `SELECT id, token_hash, used_at, expires_at
               FROM admin_password_reset_tokens
               WHERE admin_user_id = ? AND (token_hash = ? OR token_hash = ?)
               ORDER BY id DESC LIMIT 1`
            )
            .get(adminUser.id, submittedHash, submittedExactHash) as
            | { id: number; token_hash: string; used_at: string | null; expires_at: number }
            | undefined;

          let method = '';
          if (tokenRow) {
            if (tokenRow.used_at !== null) {
              return {
                ok: false,
                error:
                  'This password reset token has already been used. Please request a new single-use token.',
              };
            }
            if (Number(tokenRow.expires_at) <= nowSec) {
              return {
                ok: false,
                error:
                  'This password reset token has expired (15-minute limit). Please request a new token.',
              };
            }

            const markUsed = db
              .prepare(
                "UPDATE admin_password_reset_tokens SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL"
              )
              .run(tokenRow.id);
            if (markUsed.changes !== 1) {
              return {
                ok: false,
                error: 'This password reset token has already been used.',
              };
            }
            method = 'single_use_reset_token';
          } else if (isStrongPasscodeConfigured()) {
            const expectedPasscode = process.env.ADMIN_PASSCODE!.trim();
            if (verifyConstantTimeString(rawSubmittedToken, expectedPasscode)) {
              method = 'server_admin_passcode';
            }
          }

          if (!method) {
            return {
              ok: false,
              error: 'Invalid or expired password reset token.',
            };
          }

          const newPasswordHash = hashPassword(newPassword);
          persistAdminCredentials(db, {
            name: adminUser.name,
            email: adminUser.email,
            passwordHash: newPasswordHash,
          });

          revokeAllUserSessions(db, adminUser.id);
          return { ok: true, method };
        }
      );

      const outcome = redeemAndResetTx.immediate();
      if (!outcome.ok) {
        logAudit(db, {
          actorUserId: adminUser.id,
          actorEmail: adminUser.email,
          action: 'ADMIN_PASSWORD_RESET_DENIED',
          targetType: 'user',
          targetId: String(adminUser.id),
          details: `Rejected password reset: ${outcome.error}`,
          ipAddress: req.ip,
        });
        res.status(403).json({ error: outcome.error });
        return;
      }

      const freshToken = signSessionToken(db, adminUser.id, 'admin');
      setAdminSessionCookie(req, res, freshToken);

      logAudit(db, {
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        action: 'ADMIN_PASSWORD_RESET',
        targetType: 'user',
        targetId: String(adminUser.id),
        details: `Admin password securely reset and checkpointed (method=${outcome.method})`,
        ipAddress: req.ip,
      });

      res.json({
        ok: true,
        token: freshToken,
        user: {
          id: adminUser.id,
          name: adminUser.name,
          email: adminUser.email,
          role: 'admin',
        },
      });
    } catch {
      res.status(500).json({ error: 'Failed to reset administrator password.' });
    }
  });

  // All routes below require authenticated ADMIN role
  router.use(requireAuth, requireAdmin);

  router.post('/auth/change-password', (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (!currentPassword) {
        res.status(400).json({ error: 'Current password is required.' });
        return;
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        res
          .status(400)
          .json({ error: 'New admin password must be between 8 and 128 characters.' });
        return;
      }
      if (!confirmPassword || !verifyConstantTimeString(newPassword, confirmPassword)) {
        res.status(400).json({ error: 'New password and confirm password do not match.' });
        return;
      }

      const dbUser = db
        .prepare(
          "SELECT id, name, email, password_hash FROM users WHERE id = ? AND role = 'admin'"
        )
        .get(req.user.id) as
        | { id: number; name: string; email: string; password_hash: string }
        | undefined;

      if (!dbUser || !verifyPassword(currentPassword, dbUser.password_hash)) {
        logAudit(db, {
          actorUserId: req.user.id,
          actorEmail: req.user.email,
          action: 'ADMIN_PASSWORD_CHANGE_FAILED',
          targetType: 'user',
          targetId: String(req.user.id),
          details: 'Incorrect current password during password change',
          ipAddress: req.ip,
        });
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      const newPasswordHash = hashPassword(newPassword);
      persistAdminCredentials(db, {
        name: dbUser.name,
        email: dbUser.email,
        passwordHash: newPasswordHash,
      });

      revokeAllUserSessions(db, req.user.id);
      const freshToken = signSessionToken(db, req.user.id, 'admin');
      setAdminSessionCookie(req, res, freshToken);

      logAudit(db, {
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: 'ADMIN_PASSWORD_CHANGED',
        targetType: 'user',
        targetId: String(req.user.id),
        details: 'Admin password rotated and checkpointed by authenticated administrator',
        ipAddress: req.ip,
      });

      res.json({ ok: true, token: freshToken, user: req.user });
    } catch {
      res.status(500).json({ error: 'Failed to change administrator password.' });
    }
  });

  router.post('/auth/revoke-sessions', (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      revokeAllUserSessions(db, req.user.id);
      const freshToken = signSessionToken(db, req.user.id, 'admin');
      setAdminSessionCookie(req, res, freshToken);

      logAudit(db, {
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: 'ADMIN_SESSIONS_REVOKED',
        targetType: 'session',
        targetId: String(req.user.id),
        details: 'All prior admin sessions invalidated; fresh session issued',
        ipAddress: req.ip,
      });

      res.json({ ok: true, token: freshToken, user: req.user });
    } catch {
      res.status(500).json({ error: 'Failed to revoke sessions.' });
    }
  });

  router.post('/system/backup', async (req: AuthenticatedRequest, res) => {
    try {
      const backupPath = await backupDatabase(db, 'manual_admin');
      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'DB_BACKUP_CREATED',
        targetType: 'database',
        targetId: path.basename(backupPath),
        details: `Manual SQLite snapshot saved (${path.basename(backupPath)})`,
        ipAddress: req.ip,
      });
      res.json({ ok: true, filename: path.basename(backupPath) });
    } catch {
      res.status(500).json({ error: 'Database backup failed.' });
    }
  });

  function getSetupState() {
    const rows = db
      .prepare(
        `SELECT key, value FROM settings
         WHERE key IN ('upi_id', 'upi_qr_filename', 'payment_instructions', 'payment_processing_active', 'primary_setup_product_id')`
      )
      .all() as Array<{ key: string; value: string }>;
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;

    const qrFilename = map.upi_qr_filename?.trim() || '';
    const qrSafePath = qrFilename ? resolveSafeStoragePath('qr', qrFilename) : null;
    const hasQrCode = Boolean(qrSafePath && fs.existsSync(qrSafePath));

    const configuredId = Number(map.primary_setup_product_id || 0);
    let primaryProduct: Record<string, unknown> | undefined;
    if (configuredId > 0) {
      primaryProduct = db
        .prepare(
          `SELECT p.*, c.name AS category_name, ps.bundle_filename, ps.drive_url, ps.delivery_notes
           FROM products p
           JOIN categories c ON c.id = p.category_id
           LEFT JOIN product_secrets ps ON ps.product_id = p.id
           WHERE p.id = ?`
        )
        .get(configuredId) as Record<string, unknown> | undefined;
    }
    if (!primaryProduct) {
      primaryProduct = db
        .prepare(
          `SELECT p.*, c.name AS category_name, ps.bundle_filename, ps.drive_url, ps.delivery_notes
           FROM products p
           JOIN categories c ON c.id = p.category_id
           LEFT JOIN product_secrets ps ON ps.product_id = p.id
           ORDER BY p.is_active DESC, p.id ASC LIMIT 1`
        )
        .get() as Record<string, unknown> | undefined;
    }

    const bundleFilename = String(primaryProduct?.bundle_filename || '').trim();
    const bundleSafePath = bundleFilename ? resolveSafeStoragePath('bundles', bundleFilename) : null;
    const hasBundleZip = Boolean(bundleSafePath && fs.existsSync(bundleSafePath));
    const downloadUrl = String(primaryProduct?.drive_url || '').trim();
    const hasDownloadUrl = Boolean(downloadUrl && validateProductDownloadUrl(downloadUrl).valid);

    return {
      product: primaryProduct
        ? {
            id: Number(primaryProduct.id),
            title: String(primaryProduct.title || ''),
            slug: String(primaryProduct.slug || ''),
            category_id: Number(primaryProduct.category_id),
            category_name: String(primaryProduct.category_name || ''),
            description: String(primaryProduct.description || ''),
            price_inr: Number(primaryProduct.price_inr || 0),
            image_url: String(primaryProduct.image_url || ''),
            is_active: Boolean(primaryProduct.is_active),
            download_url: downloadUrl,
            has_download_url: hasDownloadUrl,
            bundle_filename: hasBundleZip ? bundleFilename : '',
            has_bundle_zip: hasBundleZip,
            delivery_notes: String(primaryProduct.delivery_notes || ''),
          }
        : null,
      payment: {
        upiId: map.upi_id || '',
        hasQrCode,
        qrUrl: hasQrCode ? `/api/media/qr/${encodeURIComponent(qrFilename)}` : null,
        paymentInstructions: map.payment_instructions || '',
        paymentProcessingActive: map.payment_processing_active !== '0',
      },
    };
  }

  router.get('/overview', (_req, res) => {
    try {
      const stats = db
        .prepare(
          `SELECT
            COUNT(*) AS totalOrders,
            SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pendingOrders,
            SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approvedOrders,
            SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejectedOrders,
            COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN amount_inr ELSE 0 END), 0) AS approvedRevenueInr
           FROM orders`
        )
        .get() as Record<string, number>;

      const counts = {
        products: (db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number }).cnt,
        freeResources: (
          db.prepare('SELECT COUNT(*) AS cnt FROM free_resources').get() as { cnt: number }
        ).cnt,
        blogPosts: (db.prepare('SELECT COUNT(*) AS cnt FROM blog_posts').get() as { cnt: number })
          .cnt,
        customers: (
          db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer'").get() as {
            cnt: number;
          }
        ).cnt,
      };

      const setup = getSetupState();
      const setupSummary = {
        productId: setup.product?.id ?? null,
        productName: setup.product?.title ?? '',
        productPriceInr: setup.product?.price_inr ?? 0,
        productActive: setup.product?.is_active ?? false,
        upiId: setup.payment.upiId,
        hasQrCode: setup.payment.hasQrCode,
        qrUrl: setup.payment.qrUrl,
        paymentProcessingActive: setup.payment.paymentProcessingActive,
      };

      const recentLogs = db
        .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12')
        .all();

      res.json({ stats, counts, setupSummary, recentLogs });
    } catch {
      res.status(500).json({ error: 'Failed to load dashboard overview.' });
    }
  });

  // Dedicated Admin Setup (Product + Payment + Private Delivery)
  router.get('/setup', (_req, res) => {
    try {
      res.json(getSetupState());
    } catch {
      res.status(500).json({ error: 'Failed to load admin setup configuration.' });
    }
  });

  router.put('/setup', (req: AuthenticatedRequest, res) => {
    try {
      const setup = getSetupState();
      const targetProductId =
        Number(req.body?.productId) || setup.product?.id || 0;

      if (!Number.isInteger(targetProductId) || targetProductId <= 0) {
        res.status(404).json({ error: 'No setup product found. Create a product first.' });
        return;
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const priceInr = Math.round(Number(req.body?.priceInr));
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const isActive = req.body?.isActive !== false;
      const rawDownloadUrl =
        typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : undefined;
      const deliveryNotes =
        typeof req.body?.deliveryNotes === 'string' ? req.body.deliveryNotes.trim() : '';
      const upiId = typeof req.body?.upiId === 'string' ? req.body.upiId.trim() : '';
      const paymentInstructions =
        typeof req.body?.paymentInstructions === 'string'
          ? req.body.paymentInstructions.trim()
          : '';
      const paymentProcessingActive = req.body?.paymentProcessingActive !== false;

      if (title.length < 3 || !Number.isFinite(priceInr) || priceInr < 0) {
        res.status(400).json({ error: 'Valid product name and INR price are required.' });
        return;
      }
      if (description.length < 3) {
        res.status(400).json({ error: 'Product description is required.' });
        return;
      }
      if (imageUrl && !isValidPublicAssetOrUrl(imageUrl)) {
        res.status(400).json({ error: 'Invalid product cover image URL.' });
        return;
      }
      if (upiId && !/^[a-zA-Z0-9._-]{2,80}@[a-zA-Z0-9.-]{2,40}$/.test(upiId)) {
        res.status(400).json({ error: 'Please enter a valid UPI ID (e.g., 8431680850@ptyes).' });
        return;
      }

      const existingSecret = db
        .prepare('SELECT bundle_filename, drive_url FROM product_secrets WHERE product_id = ?')
        .get(targetProductId) as { bundle_filename: string; drive_url: string } | undefined;
      const bundleSafePath = existingSecret?.bundle_filename
        ? resolveSafeStoragePath('bundles', existingSecret.bundle_filename)
        : null;
      const hasBundleZip = Boolean(bundleSafePath && fs.existsSync(bundleSafePath));

      const effectiveDownloadUrl =
        rawDownloadUrl !== undefined ? rawDownloadUrl : String(existingSecret?.drive_url || '').trim();
      let normalizedDownloadUrl = '';
      if (effectiveDownloadUrl) {
        const urlCheck = validateProductDownloadUrl(effectiveDownloadUrl);
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.error });
          return;
        }
        normalizedDownloadUrl = urlCheck.normalizedUrl || '';
      }
      const hasDownloadUrl = Boolean(normalizedDownloadUrl);

      if (isActive && !hasDownloadUrl && !hasBundleZip) {
        res.status(400).json({
          error:
            'Enter a valid Product Download Link (or keep an existing private ZIP file) in Section 3 before marking Product Status as Active.',
        });
        return;
      }

      const saveTx = db.transaction(() => {
        db.prepare(
          `UPDATE products
           SET title = ?, description = ?, price_inr = ?, image_url = ?, is_active = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          title,
          description,
          priceInr,
          imageUrl || '/src/assets/images/bundle_car_crash_reels_1795840216431.jpg',
          isActive ? 1 : 0,
          targetProductId
        );

        db.prepare(
          `INSERT INTO product_secrets (product_id, drive_url, delivery_notes, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(product_id) DO UPDATE SET
             drive_url = excluded.drive_url,
             delivery_notes = excluded.delivery_notes,
             updated_at = datetime('now')`
        ).run(targetProductId, normalizedDownloadUrl, deliveryNotes);

        const upsert = db.prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
        );
        upsert.run('primary_setup_product_id', String(targetProductId));
        upsert.run('upi_id', upiId);
        upsert.run('payment_instructions', paymentInstructions);
        upsert.run('payment_processing_active', paymentProcessingActive ? '1' : '0');
      });

      saveTx();

      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'ADMIN_SETUP_UPDATED',
        targetType: 'setup',
        targetId: String(targetProductId),
        details: `${title} · ₹${priceInr} · Active=${isActive} · Payments=${paymentProcessingActive ? 'ACTIVE' : 'PAUSED'}`,
        ipAddress: req.ip,
      });

      backupDatabase(db, 'setup_updated').catch(() => {});
      res.json({ ok: true, setup: getSetupState() });
    } catch {
      res.status(500).json({ error: 'Failed to save admin setup settings.' });
    }
  });

  // Payment Verification Queue
  router.get('/orders', (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const hasStatus = ['PENDING', 'APPROVED', 'REJECTED'].includes(status);
      const orders = db
        .prepare(
          `SELECT o.*, p.slug AS product_slug
           FROM orders o
           LEFT JOIN products p ON p.id = o.product_id
           ${hasStatus ? 'WHERE o.status = ?' : ''}
           ORDER BY CASE WHEN o.status = 'PENDING' THEN 0 ELSE 1 END, o.created_at DESC`
        )
        .all(...(hasStatus ? [status] : []));
      res.json({ orders });
    } catch {
      res.status(500).json({ error: 'Failed to load orders.' });
    }
  });

  router.post('/orders/:id/verify', (req: AuthenticatedRequest, res) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const orderId = Number(req.params.id);
      const decision = req.body?.decision;
      const bankVerifiedConfirm = req.body?.bankVerifiedConfirm === true;
      const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim() : '';

      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.status(400).json({ error: 'Invalid order ID.' });
        return;
      }
      if (decision !== 'APPROVED' && decision !== 'REJECTED') {
        res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
        return;
      }
      if (decision === 'APPROVED' && !bankVerifiedConfirm) {
        res.status(400).json({
          error:
            'Explicit confirmation that the UTR was verified against bank/UPI statement is required before approval.',
        });
        return;
      }
      if (decision === 'REJECTED' && adminNote.length < 3) {
        res.status(400).json({ error: 'Please include a short rejection reason for the customer.' });
        return;
      }

      const verifyTx = db.transaction(() => {
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
          | {
              id: number;
              order_code: string;
              product_id: number;
              product_title_snapshot: string;
              status: string;
              utr_number: string;
              amount_inr: number;
              customer_name: string;
              customer_email: string;
              screenshot_filename: string;
            }
          | undefined;
        if (!order) return { error: 'Order not found.', code: 404 };
        if (order.status !== 'PENDING') {
          return {
            error: `Order ${order.order_code} is already ${order.status}. Duplicate review is blocked.`,
            code: 409,
          };
        }

        if (decision === 'APPROVED') {
          const duplicateApproved = db
            .prepare(
              "SELECT id FROM orders WHERE UPPER(TRIM(utr_number)) = UPPER(TRIM(?)) AND status = 'APPROVED' AND id != ?"
            )
            .get(order.utr_number, order.id);
          if (duplicateApproved) {
            return { error: 'Duplicate approved UTR detected. Approval blocked.', code: 409 };
          }
        }

        const update = db
          .prepare(
            `UPDATE orders
             SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
             WHERE id = ? AND status = 'PENDING'`
          )
          .run(decision, adminNote, req.user!.id, order.id);

        if (update.changes === 0) {
          return { error: 'Order status changed concurrently.', code: 409 };
        }
        return { order };
      });

      const outcome = verifyTx();
      if ('error' in outcome) {
        res.status(outcome.code ?? 400).json({ error: outcome.error });
        return;
      }

      logAudit(db, {
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: decision === 'APPROVED' ? 'ORDER_APPROVED' : 'ORDER_REJECTED',
        targetType: 'order',
        targetId: outcome.order.order_code,
        details: `Manual verification: ${decision} · UTR ${outcome.order.utr_number} · Note: ${adminNote || 'None'}`,
        ipAddress: req.ip,
      });

      if (decision === 'APPROVED') {
        backupDatabase(db, 'order_approved').catch(() => {});
      }

      // Optionally notify customer by email when order is approved or rejected (if SMTP/Resend configured)
      dispatchCustomerOrderStatusEmail(db, {
        orderCode: outcome.order.order_code,
        productId: outcome.order.product_id,
        productTitle: outcome.order.product_title_snapshot,
        amountInr: outcome.order.amount_inr,
        customerName: outcome.order.customer_name,
        customerEmail: outcome.order.customer_email,
        utrNumber: outcome.order.utr_number,
        screenshotFilename: outcome.order.screenshot_filename,
        status: decision,
        adminNote,
      }).catch((err) => {
        console.error('[Notifications] Customer verification email error:', err);
      });

      res.json({ ok: true, status: decision, orderCode: outcome.order.order_code });
    } catch {
      res.status(500).json({ error: 'Payment verification failed.' });
    }
  });

  // Protected Payment Screenshot Viewer (Admin Only)
  router.get('/uploads/screenshots/:filename', (req, res) => {
    const safePath = resolveSafeStoragePath('screenshots', req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Screenshot not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const mimeByExt: Record<string, string> = {
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.bmp': 'image/bmp',
      '.avif': 'image/avif',
      '.heic': 'image/heic',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
    };
    const mime = mimeByExt[ext] || 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(safePath);
  });

  // Payment Settings (UPI QR Code + UPI ID + Instructions + Active Toggle)
  router.get('/payment-settings', (_req, res) => {
    try {
      const rows = db
        .prepare(
          "SELECT key, value FROM settings WHERE key IN ('upi_id', 'upi_qr_filename', 'payment_instructions', 'payment_processing_active')"
        )
        .all() as Array<{ key: string; value: string }>;
      const map: Record<string, string> = {};
      for (const r of rows) map[r.key] = r.value;
      const qrFilename = map.upi_qr_filename?.trim() || '';
      const safePath = qrFilename ? resolveSafeStoragePath('qr', qrFilename) : null;
      const hasQrCode = Boolean(safePath && fs.existsSync(safePath));

      res.json({
        upiId: map.upi_id || '',
        hasQrCode,
        qrUrl: hasQrCode ? `/api/media/qr/${encodeURIComponent(qrFilename)}` : null,
        paymentInstructions: map.payment_instructions || '',
        paymentProcessingActive: map.payment_processing_active !== '0',
      });
    } catch {
      res.status(500).json({ error: 'Failed to load payment settings.' });
    }
  });

  router.put('/payment-settings', (req: AuthenticatedRequest, res) => {
    try {
      const upiId = typeof req.body?.upiId === 'string' ? req.body.upiId.trim() : '';
      const paymentInstructions =
        typeof req.body?.paymentInstructions === 'string'
          ? req.body.paymentInstructions.trim()
          : '';
      const hasToggle = typeof req.body?.paymentProcessingActive === 'boolean';

      if (upiId && !/^[a-zA-Z0-9._-]{2,80}@[a-zA-Z0-9.-]{2,40}$/.test(upiId)) {
        res.status(400).json({ error: 'Please enter a valid UPI ID format (e.g., name@okaxis).' });
        return;
      }

      const upsert = db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
      );
      upsert.run('upi_id', upiId);
      upsert.run('payment_instructions', paymentInstructions);
      if (hasToggle) {
        upsert.run('payment_processing_active', req.body.paymentProcessingActive ? '1' : '0');
      }

      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'PAYMENT_SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'upi_config',
        details: `UPI ID set to ${upiId || '(empty)'}`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update payment settings.' });
    }
  });

  router.post(
    '/payment-settings/qr',
    imageUpload.single('qr'),
    (req: AuthenticatedRequest, res) => {
      try {
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'Please choose a QR image file.' });
          return;
        }
        const magic = validateImageMagicBytes(req.file.buffer);
        if (!magic.valid || !magic.ext) {
          res.status(400).json({ error: 'Only valid PNG, JPG, or WebP QR images are supported.' });
          return;
        }

        const prevRow = db
          .prepare("SELECT value FROM settings WHERE key = 'upi_qr_filename'")
          .get() as { value: string } | undefined;

        const newFilename = `upi_qr_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${magic.ext}`;
        const dest = path.resolve(STORAGE_DIRS.qr, newFilename);
        if (!dest.startsWith(STORAGE_DIRS.qr + path.sep)) {
          res.status(400).json({ error: 'Invalid target path.' });
          return;
        }

        fs.writeFileSync(dest, req.file.buffer);
        db.prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES ('upi_qr_filename', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
        ).run(newFilename);

        if (prevRow?.value) {
          const oldPath = resolveSafeStoragePath('qr', prevRow.value);
          if (oldPath && fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }

        logAudit(db, {
          actorUserId: req.user?.id,
          actorEmail: req.user?.email,
          action: 'UPI_QR_UPLOADED',
          targetType: 'settings',
          targetId: 'upi_qr_filename',
          details: `Uploaded personal UPI QR image (${newFilename})`,
          ipAddress: req.ip,
        });

        res.json({
          ok: true,
          qrUrl: `/api/media/qr/${encodeURIComponent(newFilename)}`,
        });
      } catch {
        res.status(500).json({ error: 'Failed to upload QR code.' });
      }
    }
  );

  router.delete('/payment-settings/qr', (req: AuthenticatedRequest, res) => {
    try {
      const prevRow = db
        .prepare("SELECT value FROM settings WHERE key = 'upi_qr_filename'")
        .get() as { value: string } | undefined;

      if (prevRow?.value) {
        const oldPath = resolveSafeStoragePath('qr', prevRow.value);
        if (oldPath && fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }
      db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('upi_qr_filename', '', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = '', updated_at = datetime('now')"
      ).run();

      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'UPI_QR_REMOVED',
        targetType: 'settings',
        targetId: 'upi_qr_filename',
        details: 'Removed UPI QR code image',
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to remove QR code.' });
    }
  });

  // Admin Media Upload (for product covers, blog covers, free resource previews)
  router.post(
    '/media/upload',
    imageUpload.single('image'),
    (req: AuthenticatedRequest, res) => {
      try {
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'Image file is required.' });
          return;
        }
        const magic = validateImageMagicBytes(req.file.buffer);
        if (!magic.valid || !magic.ext) {
          res.status(400).json({ error: 'Invalid image format. Use PNG, JPG, or WebP.' });
          return;
        }
        const filename = `media_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${magic.ext}`;
        const dest = path.resolve(STORAGE_DIRS.media, filename);
        if (!dest.startsWith(STORAGE_DIRS.media + path.sep)) {
          res.status(400).json({ error: 'Invalid upload path.' });
          return;
        }
        fs.writeFileSync(dest, req.file.buffer);
        res.status(201).json({ url: `/api/media/catalog/${encodeURIComponent(filename)}` });
      } catch {
        res.status(500).json({ error: 'Image upload failed.' });
      }
    }
  );

  // Categories Management
  router.get('/categories', (_req, res) => {
    const categories = db
      .prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')
      .all();
    res.json({ categories });
  });

  router.post('/categories', (req: AuthenticatedRequest, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const sortOrder = Number(req.body?.sortOrder) || 0;
      if (name.length < 2) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const slug = slugify(req.body?.slug || name);
      const ins = db
        .prepare('INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)')
        .run(name, slug, description, sortOrder);
      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'CATEGORY_CREATED',
        targetType: 'category',
        targetId: String(ins.lastInsertRowid),
        details: name,
        ipAddress: req.ip,
      });
      res.status(201).json({ id: ins.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Category slug already exists or invalid data.' });
    }
  });

  router.put('/categories/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const sortOrder = Number(req.body?.sortOrder) || 0;
      if (!name) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      db.prepare('UPDATE categories SET name = ?, description = ?, sort_order = ? WHERE id = ?').run(
        name,
        description,
        sortOrder,
        id
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update category.' });
    }
  });

  router.delete('/categories/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const used = (
        db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?').get(id) as {
          cnt: number;
        }
      ).cnt;
      if (used > 0) {
        res.status(409).json({ error: 'Cannot delete a category that still contains products.' });
        return;
      }
      db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete category.' });
    }
  });

  // Products & Private Download Link / Legacy ZIP Storage Management
  router.get('/products', (_req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT p.*, c.name AS category_name, ps.bundle_filename, ps.drive_url, ps.delivery_notes
           FROM products p
           JOIN categories c ON c.id = p.category_id
           LEFT JOIN product_secrets ps ON ps.product_id = p.id
           ORDER BY p.id DESC`
        )
        .all() as Array<Record<string, unknown>>;
      const products = rows.map((r) => {
        let whatsIncluded: string[] = [];
        try {
          whatsIncluded = JSON.parse(String(r.whats_included || '[]'));
        } catch {
          whatsIncluded = [];
        }
        const bundleFilename = String(r.bundle_filename || '').trim();
        const safeZipPath = bundleFilename ? resolveSafeStoragePath('bundles', bundleFilename) : null;
        const hasBundleZip = Boolean(safeZipPath && fs.existsSync(safeZipPath));
        const downloadUrl = String(r.drive_url || '').trim();
        const hasDownloadUrl = Boolean(downloadUrl && validateProductDownloadUrl(downloadUrl).valid);

        return {
          ...r,
          download_url: downloadUrl,
          has_download_url: hasDownloadUrl,
          bundle_filename: hasBundleZip ? bundleFilename : '',
          has_bundle_zip: hasBundleZip,
          whats_included: whatsIncluded,
          is_featured: Boolean(r.is_featured),
          is_bestseller: Boolean(r.is_bestseller),
          is_active: Boolean(r.is_active),
        };
      });
      res.json({ products });
    } catch {
      res.status(500).json({ error: 'Failed to load admin products.' });
    }
  });

  router.post('/products', (req: AuthenticatedRequest, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const categoryId = Number(req.body?.categoryId);
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const previewSummary =
        typeof req.body?.previewSummary === 'string' ? req.body.previewSummary.trim() : '';
      const priceInr = Math.round(Number(req.body?.priceInr));
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const rawDownloadUrl =
        typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : '';
      const deliveryNotes =
        typeof req.body?.deliveryNotes === 'string' ? req.body.deliveryNotes.trim() : '';
      const whatsIncluded = Array.isArray(req.body?.whatsIncluded)
        ? req.body.whatsIncluded.map((item: unknown) => String(item).trim()).filter(Boolean)
        : [];
      const isFeatured = req.body?.isFeatured ? 1 : 0;
      const isBestseller = req.body?.isBestseller ? 1 : 0;
      const requestedActive = req.body?.isActive === true;

      if (title.length < 3 || !Number.isInteger(categoryId) || categoryId <= 0 || priceInr < 0) {
        res.status(400).json({ error: 'Valid title, category, and INR price are required.' });
        return;
      }

      let normalizedDownloadUrl = '';
      if (rawDownloadUrl) {
        const urlCheck = validateProductDownloadUrl(rawDownloadUrl);
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.error });
          return;
        }
        normalizedDownloadUrl = urlCheck.normalizedUrl || '';
      }

      if (requestedActive && !normalizedDownloadUrl) {
        res.status(400).json({
          error:
            'Please enter a valid Product Download Link to publish as Active immediately, or uncheck Active to save as a draft first.',
        });
        return;
      }
      if (imageUrl && !isValidPublicAssetOrUrl(imageUrl)) {
        res.status(400).json({ error: 'Invalid product image URL.' });
        return;
      }

      const isActive = requestedActive && normalizedDownloadUrl ? 1 : 0;
      const baseSlug = slugify(req.body?.slug || title) || `product-${Date.now()}`;
      const existingSlug = db.prepare('SELECT id FROM products WHERE slug = ?').get(baseSlug);
      const slug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

      const createTx = db.transaction(() => {
        const ins = db
          .prepare(
            `INSERT INTO products (
               title, slug, category_id, description, whats_included, preview_summary,
               price_inr, image_url, is_featured, is_bestseller, is_active
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            title,
            slug,
            categoryId,
            description,
            JSON.stringify(whatsIncluded),
            previewSummary,
            priceInr,
            imageUrl || '/src/assets/images/bundle_viral_reels_1795840216097.jpg',
            isFeatured,
            isBestseller,
            isActive
          );
        const productId = Number(ins.lastInsertRowid);
        db.prepare(
          'INSERT INTO product_secrets (product_id, drive_url, delivery_notes) VALUES (?, ?, ?)'
        ).run(productId, normalizedDownloadUrl, deliveryNotes);
        return productId;
      });

      const productId = createTx();
      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'PRODUCT_CREATED',
        targetType: 'product',
        targetId: String(productId),
        details: `${title} (INR ${priceInr}) · DownloadLink=${normalizedDownloadUrl ? 'Configured' : 'None'}`,
        ipAddress: req.ip,
      });
      backupDatabase(db, 'product_created').catch(() => {});
      res.status(201).json({ id: productId, slug, isActive: Boolean(isActive) });
    } catch {
      res.status(500).json({ error: 'Failed to create product.' });
    }
  });

  router.put('/products/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const categoryId = Number(req.body?.categoryId);
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const previewSummary =
        typeof req.body?.previewSummary === 'string' ? req.body.previewSummary.trim() : '';
      const priceInr = Math.round(Number(req.body?.priceInr));
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const rawDownloadUrl =
        typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : undefined;
      const deliveryNotes =
        typeof req.body?.deliveryNotes === 'string' ? req.body.deliveryNotes.trim() : '';
      const whatsIncluded = Array.isArray(req.body?.whatsIncluded)
        ? req.body.whatsIncluded.map((item: unknown) => String(item).trim()).filter(Boolean)
        : [];
      const isFeatured = req.body?.isFeatured ? 1 : 0;
      const isBestseller = req.body?.isBestseller ? 1 : 0;
      const isActive = req.body?.isActive === false ? 0 : 1;

      if (!Number.isInteger(id) || id <= 0 || title.length < 3 || priceInr < 0) {
        res.status(400).json({ error: 'Invalid product fields.' });
        return;
      }

      const existingSecret = db
        .prepare('SELECT bundle_filename, drive_url FROM product_secrets WHERE product_id = ?')
        .get(id) as { bundle_filename: string; drive_url: string } | undefined;
      const bundleSafePath = existingSecret?.bundle_filename
        ? resolveSafeStoragePath('bundles', existingSecret.bundle_filename)
        : null;
      const hasBundleZip = Boolean(bundleSafePath && fs.existsSync(bundleSafePath));

      const effectiveDownloadUrl =
        rawDownloadUrl !== undefined ? rawDownloadUrl : String(existingSecret?.drive_url || '').trim();
      let normalizedDownloadUrl = '';
      if (effectiveDownloadUrl) {
        const urlCheck = validateProductDownloadUrl(effectiveDownloadUrl);
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.error });
          return;
        }
        normalizedDownloadUrl = urlCheck.normalizedUrl || '';
      }
      const hasDownloadUrl = Boolean(normalizedDownloadUrl);

      if (isActive && !hasDownloadUrl && !hasBundleZip) {
        res.status(400).json({
          error:
            'Please provide a valid Product Download Link (or keep an existing legacy ZIP archive) before activating a product.',
        });
        return;
      }
      if (imageUrl && !isValidPublicAssetOrUrl(imageUrl)) {
        res.status(400).json({ error: 'Invalid product image URL.' });
        return;
      }

      const updateTx = db.transaction(() => {
        db.prepare(
          `UPDATE products
           SET title = ?, category_id = ?, description = ?, whats_included = ?, preview_summary = ?,
               price_inr = ?, image_url = ?, is_featured = ?, is_bestseller = ?, is_active = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          title,
          categoryId,
          description,
          JSON.stringify(whatsIncluded),
          previewSummary,
          priceInr,
          imageUrl,
          isFeatured,
          isBestseller,
          isActive,
          id
        );
        db.prepare(
          `INSERT INTO product_secrets (product_id, drive_url, delivery_notes, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(product_id) DO UPDATE SET
             drive_url = excluded.drive_url,
             delivery_notes = excluded.delivery_notes,
             updated_at = datetime('now')`
        ).run(id, normalizedDownloadUrl, deliveryNotes);
      });

      updateTx();
      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'PRODUCT_UPDATED',
        targetType: 'product',
        targetId: String(id),
        details: `${title} (INR ${priceInr}) · DownloadLink=${hasDownloadUrl ? 'Configured' : 'None'}`,
        ipAddress: req.ip,
      });
      backupDatabase(db, 'product_updated').catch(() => {});
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update product.' });
    }
  });

  // Upload Private ZIP Product Bundle (Legacy / Optional Backend Storage — Never Public)
  router.post(
    '/products/:id/bundle-zip',
    zipUpload.single('bundleZip'),
    (req: AuthenticatedRequest, res) => {
      try {
        const productId = Number(req.params.id);
        if (!Number.isInteger(productId) || productId <= 0) {
          res.status(400).json({ error: 'Invalid product ID.' });
          return;
        }
        const product = db.prepare('SELECT id, title FROM products WHERE id = ?').get(productId) as
          | { id: number; title: string }
          | undefined;
        if (!product) {
          res.status(404).json({ error: 'Product not found.' });
          return;
        }
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'Please select a .zip archive file.' });
          return;
        }
        if (!validateZipMagicBytes(req.file.buffer)) {
          res.status(400).json({ error: 'Invalid ZIP archive. Only valid .zip files are permitted.' });
          return;
        }

        const prevSecret = db
          .prepare('SELECT bundle_filename FROM product_secrets WHERE product_id = ?')
          .get(productId) as { bundle_filename: string } | undefined;

        const newFilename = `bundle_${productId}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.zip`;
        const dest = path.resolve(STORAGE_DIRS.bundles, newFilename);
        if (!dest.startsWith(STORAGE_DIRS.bundles + path.sep)) {
          res.status(400).json({ error: 'Invalid storage path.' });
          return;
        }

        fs.writeFileSync(dest, req.file.buffer);
        db.prepare(
          `INSERT INTO product_secrets (product_id, drive_url, bundle_filename, updated_at)
           VALUES (?, '', ?, datetime('now'))
           ON CONFLICT(product_id) DO UPDATE SET
             bundle_filename = excluded.bundle_filename,
             updated_at = datetime('now')`
        ).run(productId, newFilename);

        if (prevSecret?.bundle_filename) {
          const oldPath = resolveSafeStoragePath('bundles', prevSecret.bundle_filename);
          if (oldPath && fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }

        logAudit(db, {
          actorUserId: req.user?.id,
          actorEmail: req.user?.email,
          action: 'PRODUCT_ZIP_UPLOADED',
          targetType: 'product',
          targetId: String(productId),
          details: `Uploaded private ZIP bundle for ${product.title} (${newFilename})`,
          ipAddress: req.ip,
        });

        res.status(201).json({ ok: true, bundleFilename: newFilename });
      } catch {
        res.status(500).json({ error: 'Failed to upload private ZIP bundle.' });
      }
    }
  );

  router.delete('/products/:id/bundle-zip', (req: AuthenticatedRequest, res) => {
    try {
      const productId = Number(req.params.id);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'Invalid product ID.' });
        return;
      }
      const prevSecret = db
        .prepare('SELECT bundle_filename FROM product_secrets WHERE product_id = ?')
        .get(productId) as { bundle_filename: string } | undefined;

      if (prevSecret?.bundle_filename) {
        const oldPath = resolveSafeStoragePath('bundles', prevSecret.bundle_filename);
        if (oldPath && fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }
      db.prepare(
        "UPDATE product_secrets SET bundle_filename = '', updated_at = datetime('now') WHERE product_id = ?"
      ).run(productId);

      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'PRODUCT_ZIP_REMOVED',
        targetType: 'product',
        targetId: String(productId),
        details: 'Removed private ZIP bundle file',
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to remove ZIP bundle.' });
    }
  });

  router.delete('/products/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const orderCount = (
        db.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE product_id = ?').get(id) as {
          cnt: number;
        }
      ).cnt;
      if (orderCount > 0) {
        // Archive instead of deleting to preserve historical order integrity
        db.prepare("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(
          id
        );
        res.json({
          ok: true,
          archived: true,
          message: 'Product had existing orders, so it was archived from the public storefront.',
        });
        return;
      }
      db.prepare('DELETE FROM products WHERE id = ?').run(id);
      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'PRODUCT_DELETED',
        targetType: 'product',
        targetId: String(id),
        details: 'Product deleted',
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete product.' });
    }
  });

  // Free Resources CRUD
  router.get('/free-resources', (_req, res) => {
    const resources = db.prepare('SELECT * FROM free_resources ORDER BY id DESC').all();
    res.json({ resources });
  });

  router.post('/free-resources', (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const categoryLabel =
        typeof req.body?.categoryLabel === 'string' ? req.body.categoryLabel.trim() : 'Creator Utility';
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const downloadUrl =
        typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : '';

      if (title.length < 3 || !isValidHttpUrl(downloadUrl)) {
        res.status(400).json({ error: 'Title and valid download URL are required.' });
        return;
      }
      if (imageUrl && !isValidPublicAssetOrUrl(imageUrl)) {
        res.status(400).json({ error: 'Invalid preview image URL.' });
        return;
      }
      const slug = `${slugify(title)}-${Date.now().toString().slice(-4)}`;
      const ins = db
        .prepare(
          `INSERT INTO free_resources (title, slug, description, category_label, image_url, download_url, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          title,
          slug,
          description,
          categoryLabel,
          imageUrl || '/src/assets/images/bundle_creator_pack_1795840217577.jpg',
          downloadUrl
        );
      res.status(201).json({ id: ins.lastInsertRowid });
    } catch {
      res.status(500).json({ error: 'Failed to create free resource.' });
    }
  });

  router.put('/free-resources/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const categoryLabel =
        typeof req.body?.categoryLabel === 'string' ? req.body.categoryLabel.trim() : 'Creator Utility';
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const downloadUrl =
        typeof req.body?.downloadUrl === 'string' ? req.body.downloadUrl.trim() : '';
      const isActive = req.body?.isActive === false ? 0 : 1;

      if (!title || !isValidHttpUrl(downloadUrl)) {
        res.status(400).json({ error: 'Title and valid download URL are required.' });
        return;
      }
      db.prepare(
        `UPDATE free_resources
         SET title = ?, description = ?, category_label = ?, image_url = ?, download_url = ?, is_active = ?
         WHERE id = ?`
      ).run(title, description, categoryLabel, imageUrl, downloadUrl, isActive, id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update free resource.' });
    }
  });

  router.delete('/free-resources/:id', (req, res) => {
    db.prepare('DELETE FROM free_resources WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // Blog Management
  router.get('/blog', (_req, res) => {
    const posts = db.prepare('SELECT * FROM blog_posts ORDER BY id DESC').all();
    res.json({ posts });
  });

  router.post('/blog', (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const category =
        typeof req.body?.category === 'string' ? req.body.category.trim() : 'Content Creation';
      const excerpt = typeof req.body?.excerpt === 'string' ? req.body.excerpt.trim() : '';
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const featuredImage =
        typeof req.body?.featuredImage === 'string' ? req.body.featuredImage.trim() : '';
      const seoTitle = typeof req.body?.seoTitle === 'string' ? req.body.seoTitle.trim() : title;
      const seoDescription =
        typeof req.body?.seoDescription === 'string' ? req.body.seoDescription.trim() : excerpt;
      const author =
        typeof req.body?.author === 'string'
          ? req.body.author.trim()
          : 'Rehan Digital Editorial';
      const isPublished = req.body?.isPublished === false ? 0 : 1;

      if (title.length < 5 || content.length < 30) {
        res.status(400).json({ error: 'Title and article body are required.' });
        return;
      }
      const baseSlug = slugify(req.body?.slug || title) || `post-${Date.now()}`;
      const existing = db.prepare('SELECT id FROM blog_posts WHERE slug = ?').get(baseSlug);
      const slug = existing ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

      const ins = db
        .prepare(
          `INSERT INTO blog_posts (
             title, slug, category, excerpt, content, featured_image,
             seo_title, seo_description, author, is_published
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          title,
          slug,
          category,
          excerpt,
          content,
          featuredImage || '/src/assets/images/blog_editing_workflow_1795840217717.jpg',
          seoTitle,
          seoDescription,
          author,
          isPublished
        );
      res.status(201).json({ id: ins.lastInsertRowid, slug });
    } catch {
      res.status(500).json({ error: 'Failed to create blog article.' });
    }
  });

  router.put('/blog/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const category =
        typeof req.body?.category === 'string' ? req.body.category.trim() : 'Content Creation';
      const excerpt = typeof req.body?.excerpt === 'string' ? req.body.excerpt.trim() : '';
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const featuredImage =
        typeof req.body?.featuredImage === 'string' ? req.body.featuredImage.trim() : '';
      const seoTitle = typeof req.body?.seoTitle === 'string' ? req.body.seoTitle.trim() : title;
      const seoDescription =
        typeof req.body?.seoDescription === 'string' ? req.body.seoDescription.trim() : excerpt;
      const author =
        typeof req.body?.author === 'string'
          ? req.body.author.trim()
          : 'Rehan Digital Editorial';
      const isPublished = req.body?.isPublished === false ? 0 : 1;

      if (!title || !content) {
        res.status(400).json({ error: 'Title and content are required.' });
        return;
      }

      db.prepare(
        `UPDATE blog_posts
         SET title = ?, category = ?, excerpt = ?, content = ?, featured_image = ?,
             seo_title = ?, seo_description = ?, author = ?, is_published = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        title,
        category,
        excerpt,
        content,
        featuredImage,
        seoTitle,
        seoDescription,
        author,
        isPublished,
        id
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to update article.' });
    }
  });

  router.delete('/blog/:id', (req, res) => {
    db.prepare('DELETE FROM blog_posts WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // Customers, Subscribers, Contact Messages
  router.get('/customers', (_req, res) => {
    try {
      const customers = db
        .prepare(
          `SELECT u.id, u.name, u.email, u.created_at,
                  COUNT(o.id) AS total_orders,
                  SUM(CASE WHEN o.status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_orders,
                  COALESCE(SUM(CASE WHEN o.status = 'APPROVED' THEN o.amount_inr ELSE 0 END), 0) AS total_spent_inr
           FROM users u
           LEFT JOIN orders o ON o.customer_id = u.id
           WHERE u.role = 'customer'
           GROUP BY u.id
           ORDER BY u.created_at DESC`
        )
        .all();
      const subscribers = db
        .prepare('SELECT id, email, created_at FROM newsletter_subscribers ORDER BY created_at DESC')
        .all();
      const messages = db
        .prepare('SELECT * FROM contact_messages ORDER BY created_at DESC')
        .all();
      res.json({ customers, subscribers, messages });
    } catch {
      res.status(500).json({ error: 'Failed to load customer records.' });
    }
  });

  router.put('/contact-messages/:id', (req, res) => {
    const status = req.body?.status === 'RESOLVED' ? 'RESOLVED' : 'NEW';
    db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(
      status,
      Number(req.params.id)
    );
    res.json({ ok: true });
  });

  // Website, AdSense & Legal Settings
  router.get('/settings', (_req, res) => {
    const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  });

  router.put('/settings', (req: AuthenticatedRequest, res) => {
    try {
      const allowedKeys = [
        'site_name',
        'site_tagline',
        'contact_email',
        'notify_email_enabled',
        'notify_admin_email',
        'notify_whatsapp_enabled',
        'notify_admin_whatsapp',
        'notify_customer_email_on_verify',
        'adsense_enabled',
        'adsense_auto_ads_enabled',
        'adsense_publisher_id',
        'adsense_slot_home',
        'adsense_slot_blog',
        'adsense_slot_article',
        'adsense_slot_sidebar',
        'adsense_ads_txt',
        'about_content',
        'legal_privacy',
        'legal_terms',
        'legal_refund',
        'legal_disclaimer',
      ];
      const updates = req.body?.settings;
      if (!updates || typeof updates !== 'object') {
        res.status(400).json({ error: 'Invalid settings payload.' });
        return;
      }

      const normalized: Record<string, string> = {};
      for (const key of allowedKeys) {
        if (typeof updates[key] === 'string') {
          normalized[key] = updates[key].trim();
        }
      }

      // Validate notification email & WhatsApp number if provided
      if ('notify_admin_email' in normalized && normalized.notify_admin_email !== '') {
        if (!isValidEmailAddress(normalized.notify_admin_email)) {
          res.status(400).json({
            error: 'Please enter a valid Admin Notification Email address (e.g., mr7359839@gmail.com).',
          });
          return;
        }
      }
      if ('notify_admin_whatsapp' in normalized && normalized.notify_admin_whatsapp !== '') {
        if (!isValidWhatsAppNumber(normalized.notify_admin_whatsapp)) {
          res.status(400).json({
            error: 'Please enter a valid 10–15 digit Admin WhatsApp phone number (e.g., 9886660850).',
          });
          return;
        }
      }

      // Validate AdSense Publisher ID if provided (reject dummy/malformed IDs)
      if ('adsense_publisher_id' in normalized && normalized.adsense_publisher_id !== '') {
        if (!isValidAdSensePublisherId(normalized.adsense_publisher_id)) {
          res.status(400).json({
            error:
              'Invalid AdSense Publisher ID. Use your real ca-pub-XXXXXXXXXXXXXXXX identifier (no placeholder or dummy IDs).',
          });
          return;
        }
      }

      // Validate AdSense manual slot IDs if provided
      const slotKeys = [
        ['adsense_slot_home', 'Homepage Ad Slot ID'],
        ['adsense_slot_blog', 'Blog Listing Ad Slot ID'],
        ['adsense_slot_article', 'Blog Article Ad Slot ID'],
        ['adsense_slot_sidebar', 'Sidebar Ad Slot ID'],
      ] as const;
      for (const [slotKey, label] of slotKeys) {
        if (slotKey in normalized && normalized[slotKey] !== '') {
          if (!isValidAdSenseSlotId(normalized[slotKey])) {
            res.status(400).json({
              error: `Invalid ${label}. Enter the numeric Ad Unit ID from your Google AdSense dashboard.`,
            });
            return;
          }
        }
      }

      // Normalize boolean flags
      for (const boolKey of [
        'adsense_enabled',
        'adsense_auto_ads_enabled',
        'notify_email_enabled',
        'notify_whatsapp_enabled',
        'notify_customer_email_on_verify',
      ]) {
        if (boolKey in normalized) {
          normalized[boolKey] = normalized[boolKey] === '1' ? '1' : '0';
        }
      }

      // Prevent enabling live AdSense without a valid real Publisher ID
      const existingPubId =
        (
          db.prepare("SELECT value FROM settings WHERE key = 'adsense_publisher_id'").get() as
            | { value: string }
            | undefined
        )?.value || '';
      const effectivePubId =
        'adsense_publisher_id' in normalized ? normalized.adsense_publisher_id : existingPubId;
      if (normalized.adsense_enabled === '1' && !isValidAdSensePublisherId(effectivePubId)) {
        res.status(400).json({
          error:
            'Enter a valid Google AdSense Publisher ID (ca-pub-...) before enabling live ads.',
        });
        return;
      }

      // Validate & sanitize ads.txt record
      if ('adsense_ads_txt' in normalized) {
        const adsTxtCheck = sanitizeAdsTxtContent(normalized.adsense_ads_txt);
        if (!adsTxtCheck.ok) {
          res.status(400).json({ error: adsTxtCheck.error });
          return;
        }
        normalized.adsense_ads_txt = adsTxtCheck.value;
      }

      const upsert = db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
      );
      const saveAll = db.transaction(() => {
        for (const [key, value] of Object.entries(normalized)) {
          upsert.run(key, value);
        }
      });
      saveAll();

      logAudit(db, {
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        action: 'SITE_SETTINGS_UPDATED',
        targetType: 'settings',
        targetId: 'global',
        details: 'Updated website, notification, AdSense, or legal page settings',
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to save settings.' });
    }
  });

  // Order Notification Transport Status & Logs (WhatsApp & Email)
  router.get('/notifications/status', (_req, res) => {
    try {
      const transport = getNotificationTransportStatus(db);
      const logs = db
        .prepare('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 35')
        .all();
      res.json({ transport, logs });
    } catch {
      res.status(500).json({ error: 'Failed to load notification status.' });
    }
  });

  // Trigger a Real Test Notification for Email, WhatsApp, or Both
  router.post('/notifications/test', async (req: AuthenticatedRequest, res) => {
    try {
      const rawChannel =
        typeof req.body?.channel === 'string' ? req.body.channel.trim().toUpperCase() : 'ALL';
      const channels: Array<'EMAIL' | 'WHATSAPP'> =
        rawChannel === 'EMAIL'
          ? ['EMAIL']
          : rawChannel === 'WHATSAPP'
            ? ['WHATSAPP']
            : ['EMAIL', 'WHATSAPP'];

      const sampleOrderCode = `RD-TEST-${Date.now().toString().slice(-4)}`;
      const results = await dispatchNewOrderNotifications(
        db,
        {
          orderCode: sampleOrderCode,
          productId: 1,
          productTitle: '5000+ Car Crash Reels Bundle (Test Notification)',
          amountInr: 149,
          customerName: req.user?.name || 'Rehan Test Customer',
          customerEmail: req.user?.email || 'mr7359839@gmail.com',
          utrNumber: 'TESTUTR9886660850',
          screenshotFilename: 'test_payment_screenshot.jpg',
          status: 'PENDING',
        },
        'TEST_NOTIFICATION',
        channels
      );

      const transport = getNotificationTransportStatus(db);
      const logs = db
        .prepare('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 35')
        .all();

      res.json({
        ok: true,
        orderCode: sampleOrderCode,
        channel: rawChannel,
        results,
        transport,
        logs,
      });
    } catch {
      res.status(500).json({ error: 'Failed to dispatch test notification.' });
    }
  });

  // Retry a Failed or Unconfigured Notification Log Row
  router.post('/notifications/:id/retry', async (req: AuthenticatedRequest, res) => {
    try {
      const logId = Number(req.params.id);
      if (!Number.isInteger(logId) || logId <= 0) {
        res.status(400).json({ error: 'Invalid notification log ID.' });
        return;
      }

      const result = await retryNotificationLogById(db, logId);
      if (!result) {
        res.status(404).json({ error: 'Notification log entry not found.' });
        return;
      }

      const transport = getNotificationTransportStatus(db);
      const logs = db
        .prepare('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 35')
        .all();

      res.json({
        ok: true,
        result,
        transport,
        logs,
      });
    } catch {
      res.status(500).json({ error: 'Failed to retry notification.' });
    }
  });

  // Pre-formatted WhatsApp Click-to-Chat URL for a specific Order
  router.get('/orders/:id/whatsapp-link', (req, res) => {
    try {
      const orderId = Number(req.params.id);
      const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
        | {
            id: number;
            order_code: string;
            product_id: number;
            product_title_snapshot: string;
            amount_inr: number;
            customer_name: string;
            customer_email: string;
            utr_number: string;
            screenshot_filename: string;
            status: 'PENDING' | 'APPROVED' | 'REJECTED';
          }
        | undefined;
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const transport = getNotificationTransportStatus(db);
      const baseUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
      const text = buildOrderWhatsAppMessage(
        {
          orderCode: order.order_code,
          productId: order.product_id,
          productTitle: order.product_title_snapshot,
          amountInr: order.amount_inr,
          customerName: order.customer_name,
          customerEmail: order.customer_email,
          utrNumber: order.utr_number,
          screenshotFilename: order.screenshot_filename,
          status: order.status,
        },
        baseUrl
      );
      const whatsappUrl = buildWhatsAppDirectUrl(transport.whatsapp.recipient, text);
      res.json({ whatsappUrl, recipient: transport.whatsapp.recipient });
    } catch {
      res.status(500).json({ error: 'Failed to build WhatsApp link.' });
    }
  });

  router.get('/audit-logs', (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    res.json({ logs });
  });

  return router;
}
