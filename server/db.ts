import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureStorageDirectories,
  getDataDir,
  getStorageRoot,
  initPersistentSessionSecret,
} from './security.ts';

export function initDatabase(): Database.Database {
  const dataDir = getDataDir();
  const dbPath = path.resolve(dataDir, 'rehan_digital.db');
  fs.mkdirSync(dataDir, { recursive: true });
  ensureStorageDirectories();

  const db = new Database(dbPath);
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore if not in WAL mode
  }
  db.pragma('journal_mode = DELETE');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer', 'admin')) DEFAULT 'customer',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_single_admin_user
      ON users(role)
      WHERE role = 'admin';

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jti TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('customer', 'admin')),
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked_at);

    CREATE TABLE IF NOT EXISTS admin_password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      admin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used_at TEXT,
      requested_ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_admin_reset_tokens_hash ON admin_password_reset_tokens(token_hash);

    CREATE TABLE IF NOT EXISTS download_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_hash TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      order_code TEXT NOT NULL,
      customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      redeemed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_download_tickets_expires ON download_tickets(expires_at);

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      description TEXT NOT NULL,
      whats_included TEXT NOT NULL DEFAULT '[]',
      preview_summary TEXT NOT NULL DEFAULT '',
      price_inr INTEGER NOT NULL CHECK (price_inr >= 0),
      image_url TEXT NOT NULL DEFAULT '',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_secrets (
      product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
      drive_url TEXT NOT NULL DEFAULT '',
      bundle_filename TEXT NOT NULL DEFAULT '',
      delivery_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      product_title_snapshot TEXT NOT NULL,
      amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      utr_number TEXT NOT NULL,
      screenshot_filename TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')) DEFAULT 'PENDING',
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_unique_active_utr
      ON orders(UPPER(TRIM(utr_number)))
      WHERE status IN ('PENDING', 'APPROVED');

    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS free_resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      category_label TEXT NOT NULL DEFAULT 'Creator Utility',
      image_url TEXT NOT NULL DEFAULT '',
      download_url TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS blog_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content TEXT NOT NULL,
      featured_image TEXT NOT NULL DEFAULT '',
      seo_title TEXT NOT NULL DEFAULT '',
      seo_description TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT 'Rehan Digital Editorial',
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      is_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'NEW',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_email TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'NEW_ORDER',
      channel TEXT NOT NULL CHECK (channel IN ('EMAIL', 'WHATSAPP')),
      recipient TEXT NOT NULL,
      status TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT '',
      provider_message_id TEXT NOT NULL DEFAULT '',
      http_status INTEGER NOT NULL DEFAULT 0,
      attempt_count INTEGER NOT NULL DEFAULT 1,
      details TEXT NOT NULL DEFAULT '',
      provider_response TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      whatsapp_direct_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notification_logs_order ON notification_logs(order_code, created_at DESC);

    CREATE TABLE IF NOT EXISTS notification_secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Migrate notification_logs table if created with older CHECK constraint or missing retry/response columns
  const notifCols = db.prepare('PRAGMA table_info(notification_logs)').all() as Array<{ name: string }>;
  const tableSqlRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notification_logs'")
    .get() as { sql?: string } | undefined;
  if (
    !notifCols.some((c) => c.name === 'provider_response') ||
    !notifCols.some((c) => c.name === 'attempt_count') ||
    !notifCols.some((c) => c.name === 'payload_json') ||
    (tableSqlRow?.sql && tableSqlRow.sql.includes('SKIPPED_UNCONFIGURED'))
  ) {
    db.exec(`
      DROP TABLE IF EXISTS notification_logs_v2;
      CREATE TABLE notification_logs_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_code TEXT NOT NULL,
        event_type TEXT NOT NULL DEFAULT 'NEW_ORDER',
        channel TEXT NOT NULL CHECK (channel IN ('EMAIL', 'WHATSAPP')),
        recipient TEXT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT '',
        provider_message_id TEXT NOT NULL DEFAULT '',
        http_status INTEGER NOT NULL DEFAULT 0,
        attempt_count INTEGER NOT NULL DEFAULT 1,
        details TEXT NOT NULL DEFAULT '',
        provider_response TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        whatsapp_direct_url TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO notification_logs_v2 (
        id, order_code, event_type, channel, recipient, status, provider, details, whatsapp_direct_url, created_at
      )
      SELECT
        id,
        order_code,
        event_type,
        channel,
        recipient,
        CASE
          WHEN status = 'SENT' THEN 'ACCEPTED BY PROVIDER'
          WHEN status IN ('SKIPPED_UNCONFIGURED', 'SKIPPED_DISABLED') THEN 'NOT CONFIGURED'
          ELSE 'FAILED'
        END,
        provider,
        details,
        whatsapp_direct_url,
        created_at
      FROM notification_logs;
      DROP TABLE notification_logs;
      ALTER TABLE notification_logs_v2 RENAME TO notification_logs;
      CREATE INDEX IF NOT EXISTS idx_notification_logs_order ON notification_logs(order_code, created_at DESC);
    `);
  }

  const secretCols = db.prepare('PRAGMA table_info(product_secrets)').all() as Array<{ name: string }>;
  if (!secretCols.some((c) => c.name === 'bundle_filename')) {
    db.exec("ALTER TABLE product_secrets ADD COLUMN bundle_filename TEXT NOT NULL DEFAULT ''");
  }

  const productCols = db.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>;
  if (!productCols.some((c) => c.name === 'is_coming_soon')) {
    db.exec('ALTER TABLE products ADD COLUMN is_coming_soon INTEGER NOT NULL DEFAULT 0');
  }

  seedInitialData(db);
  reconcileFromBackupsAndStorage(db);
  initPersistentSessionSecret(db);
  ensureAdminAccountIntegrity(db);
  return db;
}

export function reconcileFromBackupsAndStorage(db: Database.Database): void {
  try {
    const backupDir = path.resolve(getDataDir(), 'backups');
    if (fs.existsSync(backupDir)) {
      const backupFiles = fs
        .readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .sort();

      for (const file of backupFiles) {
        const fullPath = path.resolve(backupDir, file);
        let bdb: Database.Database | null = null;
        try {
          bdb = new Database(fullPath, { readonly: true });

          // 1. Reconcile customer users
          const bUsers = bdb
            .prepare('SELECT id, name, email, password_hash, role, created_at FROM users')
            .all() as Array<{
            id: number;
            name: string;
            email: string;
            password_hash: string;
            role: 'customer' | 'admin';
            created_at: string;
          }>;

          for (const u of bUsers) {
            if (u.role === 'customer') {
              if (u.email.startsWith('cust_') || u.email.startsWith('checkout_test_')) {
                continue;
              }
              db.prepare(
                `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, created_at)
                 VALUES (?, ?, ?, ?, 'customer', ?)`
              ).run(u.id, u.name, u.email, u.password_hash, u.created_at);
            } else if (u.role === 'admin' && !file.endsWith('_startup.db') && u.password_hash.includes(':')) {
              db.prepare(
                "UPDATE users SET name = ?, email = ?, password_hash = ? WHERE role = 'admin'"
              ).run(u.name, u.email, u.password_hash);
              db.prepare(
                `INSERT INTO settings (key, value, updated_at)
                 VALUES ('admin_password_hash', ?, datetime('now'))
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
              ).run(u.password_hash);
            }
          }

          // 2. Reconcile product_secrets (preserve non-empty drive_url and bundle_filename)
          const bSecrets = bdb
            .prepare(
              "SELECT product_id, drive_url, bundle_filename, delivery_notes, updated_at FROM product_secrets WHERE drive_url != '' OR bundle_filename != ''"
            )
            .all() as Array<{
            product_id: number;
            drive_url: string;
            bundle_filename: string;
            delivery_notes: string;
            updated_at: string;
          }>;

          for (const sec of bSecrets) {
            const currentSec = db
              .prepare('SELECT drive_url, bundle_filename FROM product_secrets WHERE product_id = ?')
              .get(sec.product_id) as { drive_url: string; bundle_filename: string } | undefined;

            if (!currentSec) {
              db.prepare(
                `INSERT OR IGNORE INTO product_secrets (product_id, drive_url, bundle_filename, delivery_notes, updated_at)
                 VALUES (?, ?, ?, ?, ?)`
              ).run(
                sec.product_id,
                sec.drive_url,
                sec.bundle_filename,
                sec.delivery_notes,
                sec.updated_at
              );
            } else {
              if (!currentSec.drive_url && sec.drive_url) {
                db.prepare('UPDATE product_secrets SET drive_url = ? WHERE product_id = ?').run(
                  sec.drive_url,
                  sec.product_id
                );
              }
              if (!currentSec.bundle_filename && sec.bundle_filename) {
                db.prepare('UPDATE product_secrets SET bundle_filename = ? WHERE product_id = ?').run(
                  sec.bundle_filename,
                  sec.product_id
                );
              }
            }
          }

          // 3. Reconcile orders (restore missing orders and upgrade PENDING -> APPROVED/REJECTED)
          const bOrders = bdb
            .prepare(
              `SELECT id, order_code, customer_id, product_id, product_title_snapshot, amount_inr,
                      customer_name, customer_email, utr_number, screenshot_filename, status,
                      admin_note, reviewed_by, reviewed_at, download_count, created_at, updated_at
               FROM orders`
            )
            .all() as Array<{
            id: number;
            order_code: string;
            customer_id: number;
            product_id: number;
            product_title_snapshot: string;
            amount_inr: number;
            customer_name: string;
            customer_email: string;
            utr_number: string;
            screenshot_filename: string;
            status: 'PENDING' | 'APPROVED' | 'REJECTED';
            admin_note: string;
            reviewed_by: number | null;
            reviewed_at: string | null;
            download_count: number;
            created_at: string;
            updated_at: string;
          }>;

          for (const ord of bOrders) {
            if (ord.customer_email.startsWith('checkout_test_') || ord.customer_email.startsWith('cust_')) {
              continue;
            }
            const existingOrd = db
              .prepare('SELECT id, status, download_count FROM orders WHERE order_code = ?')
              .get(ord.order_code) as
              | { id: number; status: string; download_count: number }
              | undefined;

            if (!existingOrd) {
              const customerExists = db
                .prepare('SELECT id FROM users WHERE id = ?')
                .get(ord.customer_id);
              if (customerExists) {
                db.prepare(
                  `INSERT OR IGNORE INTO orders (
                     id, order_code, customer_id, product_id, product_title_snapshot, amount_inr,
                     customer_name, customer_email, utr_number, screenshot_filename, status,
                     admin_note, reviewed_by, reviewed_at, download_count, created_at, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                  ord.id,
                  ord.order_code,
                  ord.customer_id,
                  ord.product_id,
                  ord.product_title_snapshot,
                  ord.amount_inr,
                  ord.customer_name,
                  ord.customer_email,
                  ord.utr_number,
                  ord.screenshot_filename,
                  ord.status,
                  ord.admin_note,
                  ord.reviewed_by,
                  ord.reviewed_at,
                  ord.download_count,
                  ord.created_at,
                  ord.updated_at
                );
              }
            } else {
              if (existingOrd.status === 'PENDING' && ord.status !== 'PENDING') {
                db.prepare(
                  `UPDATE orders
                   SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
                   WHERE id = ?`
                ).run(
                  ord.status,
                  ord.admin_note,
                  ord.reviewed_by,
                  ord.reviewed_at,
                  ord.updated_at,
                  existingOrd.id
                );
              }
              if (ord.download_count > existingOrd.download_count) {
                db.prepare('UPDATE orders SET download_count = ? WHERE id = ?').run(
                  ord.download_count,
                  existingOrd.id
                );
              }
            }
          }

          // 4. Reconcile active user_sessions
          const bSessions = bdb
            .prepare(
              'SELECT jti, user_id, role, expires_at, revoked_at, created_at FROM user_sessions WHERE revoked_at IS NULL'
            )
            .all() as Array<{
            jti: string;
            user_id: number;
            role: 'customer' | 'admin';
            expires_at: string;
            revoked_at: string | null;
            created_at: string;
          }>;

          for (const sess of bSessions) {
            const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(sess.user_id);
            if (userExists) {
              db.prepare(
                `INSERT OR IGNORE INTO user_sessions (jti, user_id, role, expires_at, revoked_at, created_at)
                 VALUES (?, ?, ?, ?, ?, ?)`
              ).run(
                sess.jti,
                sess.user_id,
                sess.role,
                sess.expires_at,
                sess.revoked_at,
                sess.created_at
              );
            }
          }
        } catch {
          // Ignore corrupted or incompatible backup file
        } finally {
          try {
            bdb?.close();
          } catch {
            // ignore close error
          }
        }
      }
    }

    // 5. Auto-link any uploaded bundle_<productId>_*.zip on disk in STORAGE_ROOT/bundles if product_secrets.bundle_filename is blank
    const bundlesDir = path.resolve(getStorageRoot(), 'bundles');
    if (fs.existsSync(bundlesDir)) {
      const files = fs
        .readdirSync(bundlesDir)
        .filter((f) => /^bundle_\d+_.*\.zip$/i.test(f))
        .sort();
      for (const file of files) {
        const match = file.match(/^bundle_(\d+)_/i);
        if (!match) continue;
        const productId = Number(match[1]);
        const current = db
          .prepare('SELECT bundle_filename FROM product_secrets WHERE product_id = ?')
          .get(productId) as { bundle_filename: string } | undefined;
        if (current && (!current.bundle_filename || !fs.existsSync(path.resolve(bundlesDir, current.bundle_filename)))) {
          db.prepare(
            "UPDATE product_secrets SET bundle_filename = ?, updated_at = datetime('now') WHERE product_id = ?"
          ).run(file, productId);
        }
      }
    }
  } catch (err) {
    console.warn('[DB] Backup/storage reconciliation warning:', err);
  }
}

export function ensureAdminAccountIntegrity(db: Database.Database): void {
  const adminUser = db
    .prepare("SELECT id, name, email, password_hash FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: number; name: string; email: string; password_hash: string } | undefined;

  const getSetting = (key: string): string =>
    (
      db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
        | { value: string }
        | undefined
    )?.value?.trim() || '';

  const upsertSetting = db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );

  if (adminUser && adminUser.password_hash.includes(':')) {
    upsertSetting.run('admin_account_email', adminUser.email.trim().toLowerCase());
    upsertSetting.run('admin_account_name', adminUser.name.trim() || 'Rehan');
    upsertSetting.run('admin_password_hash', adminUser.password_hash);
    return;
  }

  const savedHash = getSetting('admin_password_hash');
  const savedEmail = (
    getSetting('admin_account_email') ||
    getSetting('notify_admin_email') ||
    'mr7359839@gmail.com'
  )
    .trim()
    .toLowerCase();
  const savedName = getSetting('admin_account_name') || 'Rehan';

  if (savedHash && savedHash.includes(':') && savedEmail) {
    const restoreTx = db.transaction(() => {
      db.prepare("UPDATE users SET role = 'customer' WHERE role = 'admin' AND LOWER(email) != ?").run(
        savedEmail
      );
      const existingByEmail = db
        .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
        .get(savedEmail) as { id: number } | undefined;
      if (existingByEmail) {
        db.prepare(
          "UPDATE users SET name = ?, email = ?, password_hash = ?, role = 'admin' WHERE id = ?"
        ).run(savedName, savedEmail, savedHash, existingByEmail.id);
      } else {
        db.prepare(
          "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')"
        ).run(savedName, savedEmail, savedHash);
      }
    });
    restoreTx.immediate();
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // ignore checkpoint error
    }
  }
}

export function persistAdminCredentials(
  db: Database.Database,
  params: { name?: string; email: string; passwordHash: string }
): { id: number; name: string; email: string; role: 'admin' } {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = (params.name || '').trim() || 'Rehan';
  const cleanHash = params.passwordHash.trim();

  const saveTx = db.transaction(() => {
    const currentAdmin = db
      .prepare("SELECT id, name, email FROM users WHERE role = 'admin' LIMIT 1")
      .get() as { id: number; name: string; email: string } | undefined;

    let adminId: number;
    let finalName = cleanName;

    if (currentAdmin) {
      finalName = (params.name || '').trim() || currentAdmin.name || 'Rehan';
      db.prepare(
        "UPDATE users SET name = ?, email = ?, password_hash = ?, role = 'admin' WHERE id = ?"
      ).run(finalName, cleanEmail, cleanHash, currentAdmin.id);
      adminId = currentAdmin.id;
    } else {
      const existingByEmail = db
        .prepare('SELECT id, name FROM users WHERE LOWER(email) = ?')
        .get(cleanEmail) as { id: number; name: string } | undefined;
      if (existingByEmail) {
        finalName = (params.name || '').trim() || existingByEmail.name || 'Rehan';
        db.prepare(
          "UPDATE users SET name = ?, email = ?, password_hash = ?, role = 'admin' WHERE id = ?"
        ).run(finalName, cleanEmail, cleanHash, existingByEmail.id);
        adminId = existingByEmail.id;
      } else {
        const ins = db
          .prepare(
            "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')"
          )
          .run(finalName, cleanEmail, cleanHash);
        adminId = Number(ins.lastInsertRowid);
      }
    }

    const upsertSetting = db.prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    upsertSetting.run('admin_account_email', cleanEmail);
    upsertSetting.run('admin_account_name', finalName);
    upsertSetting.run('admin_password_hash', cleanHash);
    upsertSetting.run('admin_password_reset_armed', '0');
    upsertSetting.run('admin_reset_code_hash', '');
    upsertSetting.run('admin_reset_code_expires_at', '0');

    db.prepare(
      "UPDATE admin_password_reset_tokens SET used_at = datetime('now') WHERE admin_user_id = ? AND used_at IS NULL"
    ).run(adminId);

    return {
      id: adminId,
      name: finalName,
      email: cleanEmail,
      role: 'admin' as const,
    };
  });

  const adminUser = saveTx.immediate();
  backupDatabase(db, 'admin_password').catch(() => {
    // ignore async backup error
  });
  return adminUser;
}

export async function backupDatabase(
  db: Database.Database,
  reason = 'manual'
): Promise<string> {
  const backupDir = path.resolve(getDataDir(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'backup';
  const destPath = path.resolve(backupDir, `rehan_digital_${stamp}_${safeReason}.db`);
  await db.backup(destPath);

  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.db'))
    .sort()
    .reverse();
  for (const stale of files.slice(10)) {
    try {
      fs.unlinkSync(path.resolve(backupDir, stale));
    } catch {
      // Ignore prune error
    }
  }
  return destPath;
}

function seedInitialData(db: Database.Database): void {
  const categoryCount = (db.prepare('SELECT COUNT(*) AS cnt FROM categories').get() as { cnt: number }).cnt;
  if (categoryCount === 0) {
    const insertCategory = db.prepare(
      'INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)'
    );
    const categories = [
      [
        'Viral Reels Bundles',
        'viral-reels-bundles',
        'Curated high-retention short-form video hooks, B-roll packs, and vertical storytelling assets.',
        1,
      ],
      [
        'Car Crash Reels Bundles',
        'car-crash-reels-bundles',
        'Automotive high-impact clip collections and sound-synced vertical edits ready for customization.',
        2,
      ],
      [
        'Video Editing Resources',
        'video-editing-resources',
        'LUTs, sound effects, motion transitions, and timeline presets for Premiere Pro, DaVinci, and CapCut.',
        3,
      ],
      [
        'Creator Packs',
        'creator-packs',
        'Complete starter toolkits combining overlays, typography presets, and audio beds.',
        4,
      ],
      [
        'Social Media Resources',
        'social-media-resources',
        'Carousel templates, thumbnail grids, hook frameworks, and posting checklists.',
        5,
      ],
      [
        'Premium Digital Bundles',
        'premium-digital-bundles',
        'All-in-one master collections designed for full-time editors and content studios.',
        6,
      ],
    ];
    for (const c of categories) {
      insertCategory.run(...c);
    }
  }

  const productCount = (db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number }).cnt;
  if (productCount === 0) {
    const getCatId = (slug: string): number =>
      (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug) as { id: number }).id;

    const insertProduct = db.prepare(`
      INSERT INTO products (
        title, slug, category_id, description, whats_included, preview_summary,
        price_inr, image_url, is_featured, is_bestseller, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insertSecret = db.prepare(`
      INSERT INTO product_secrets (product_id, drive_url, delivery_notes)
      VALUES (?, ?, ?)
    `);

    const sampleProducts = [
      {
        title: 'Dark Studio Viral Reels Archive (Sample)',
        slug: 'dark-studio-viral-reels-archive',
        categorySlug: 'viral-reels-bundles',
        description:
          'A structured collection of vertical 9:16 visual hooks, moody B-roll clips, and retention-focused pacing templates built for commentary, faceless, and tech creators. Editable placeholder price and sample archive.',
        whatsIncluded: [
          '150+ 1080x1920 vertical B-roll sequences (MP4)',
          '40 high-contrast text hook overlays',
          'Ambient whoosh and riser sound design folder',
          'Creator usage & workflow setup guide (PDF)',
        ],
        previewSummary:
          'Includes 4K/1080p MP4 vertical clips organized by hook, transition, and atmospheric background folders compatible with Premiere Pro, CapCut, VN, and DaVinci Resolve.',
        priceInr: 499,
        imageUrl: '/src/assets/images/bundle_viral_reels_1795840216097.jpg',
        isFeatured: 1,
        isBestseller: 1,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products before publishing.',
      },
      {
        title: 'Automotive & Car Crash Reels Pack (Sample)',
        slug: 'automotive-car-crash-reels-pack',
        categorySlug: 'car-crash-reels-bundles',
        description:
          'High-energy automotive motion sequences, dashcam-style cutaway assets, and bass-heavy impact SFX organized for fast-paced short-form automotive channels. Publish only assets you hold distribution rights for.',
        whatsIncluded: [
          '120+ vertical automotive action & cutaway clips',
          '35 impact, tire-screech, and engine rev SFX',
          'Speed-ramp velocity presets for CapCut & Premiere',
          'Aspect-ratio framing & caption safe-zone guide',
        ],
        previewSummary:
          'Formatted in crisp 9:16 60fps MP4 containers with zero watermarks, indexed by pacing tempo for rapid daily reel publishing.',
        priceInr: 399,
        imageUrl: '/src/assets/images/bundle_car_crash_reels_1795840216431.jpg',
        isFeatured: 1,
        isBestseller: 1,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products.',
      },
      {
        title: 'Obsidian Pro Video Editing Suite (Sample)',
        slug: 'obsidian-pro-video-editing-suite',
        categorySlug: 'video-editing-resources',
        description:
          'Precision color grading LUTs, film-grain overlays, clean motion transitions, and calibrated audio stems engineered to give talking-head and documentary reels a sharp studio finish.',
        whatsIncluded: [
          '28 cinematic .CUBE LUTs (Rec.709 & Log profiles)',
          '65 seamless whip, zoom, and matte transitions',
          '110 studio foley & sub-bass SFX stems (24-bit WAV)',
          '4K film grain & halation overlay textures',
        ],
        previewSummary:
          'Drag-and-drop editing assets tested across DaVinci Resolve, Adobe Premiere Pro, Final Cut Pro, and CapCut Desktop.',
        priceInr: 699,
        imageUrl: '/src/assets/images/bundle_video_editing_1795840216812.jpg',
        isFeatured: 1,
        isBestseller: 0,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products.',
      },
      {
        title: 'Solo Creator Production Toolkit (Sample)',
        slug: 'solo-creator-production-toolkit',
        categorySlug: 'creator-packs',
        description:
          'Everything solo video creators need to go from raw script to polished reel: animated lower-thirds, clean social callouts, voiceover EQ presets, and repeatable Notion content planners.',
        whatsIncluded: [
          '45 animated caption & lower-third templates',
          'Voiceover clarity EQ & compressor presets',
          '30-day Reels & Shorts scripting tracker',
          'Royalty-clear ambient background loops',
        ],
        previewSummary:
          'Built for solo educators, tech reviewers, and founders who want consistent visual branding without hiring a full post-production team.',
        priceInr: 599,
        imageUrl: '/src/assets/images/bundle_creator_pack_1795840217577.jpg',
        isFeatured: 0,
        isBestseller: 1,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products.',
      },
      {
        title: 'Instagram Growth & Carousel System (Sample)',
        slug: 'instagram-growth-carousel-system',
        categorySlug: 'social-media-resources',
        description:
          'Modular carousel layouts, dark editorial thumbnail grids, and 100+ proven content hook structures designed to improve saves, shares, and profile visits organically.',
        whatsIncluded: [
          '30 dark-mode Figma & Canva carousel templates',
          '100 categorized opening hook blueprints',
          'Thumbnail typography & contrast checklist',
          'Weekly analytics & retention review sheet',
        ],
        previewSummary:
          'Clean modular layouts sized for 1080x1350 Instagram carousels and 1280x720 YouTube cover frames.',
        priceInr: 299,
        imageUrl: '/src/assets/images/bundle_viral_reels_1795840216097.jpg',
        isFeatured: 0,
        isBestseller: 0,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products.',
      },
      {
        title: 'REHAN DIGITAL All-Access Studio Bundle (Sample)',
        slug: 'rehan-digital-all-access-studio-bundle',
        categorySlug: 'premium-digital-bundles',
        description:
          'Our flagship master collection combining vertical B-roll archives, cinema LUTs, studio sound effects, caption systems, and social templates in one organized repository.',
        whatsIncluded: [
          'Complete Viral Reels & Automotive clip libraries',
          'Full Obsidian Video Editing Suite (LUTs + SFX + Transitions)',
          'Solo Creator Production & Carousel Systems',
          'Structured folder index & software quick-start guide',
        ],
        previewSummary:
          'Over 12 GB of categorized digital assets structured by project type for agencies, freelance editors, and multi-channel creators.',
        priceInr: 1499,
        imageUrl: '/src/assets/images/hero_creator_studio_1795840215045.jpg',
        isFeatured: 1,
        isBestseller: 1,
        driveUrl: '',
        deliveryNotes: 'Upload private product ZIP in Admin Dashboard -> Products.',
      },
    ];

    for (const p of sampleProducts) {
      const res = insertProduct.run(
        p.title,
        p.slug,
        getCatId(p.categorySlug),
        p.description,
        JSON.stringify(p.whatsIncluded),
        p.previewSummary,
        p.priceInr,
        p.imageUrl,
        p.isFeatured,
        p.isBestseller
      );
      insertSecret.run(res.lastInsertRowid, p.driveUrl, p.deliveryNotes);
    }
  }

  const freeCount = (db.prepare('SELECT COUNT(*) AS cnt FROM free_resources').get() as { cnt: number }).cnt;
  if (freeCount === 0) {
    const insertFree = db.prepare(`
      INSERT INTO free_resources (title, slug, description, category_label, image_url, download_url, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    insertFree.run(
      '9:16 Reels Safe-Zone Overlay Guide (PNG)',
      'reels-safe-zone-overlay-guide',
      'Transparent 1080x1920 timeline overlay showing exact Instagram Reels and YouTube Shorts UI dead zones so your captions and subjects never get covered.',
      'Editing Utility',
      '/src/assets/images/bundle_video_editing_1795840216812.jpg',
      'https://drive.google.com/drive/folders/sample-free-safe-zone-pack'
    );
    insertFree.run(
      'Essential Creator SFX Starter Pack (15 WAV)',
      'essential-creator-sfx-starter-pack',
      'Fifteen clean, royalty-free risers, subtle UI clicks, and crisp whoosh transitions mastered at -14 LUFS for vertical videos.',
      'Audio Assets',
      '/src/assets/images/bundle_creator_pack_1795840217577.jpg',
      'https://drive.google.com/drive/folders/sample-free-sfx-pack'
    );
    insertFree.run(
      'Short-Form Hook & Retention Checklist (PDF)',
      'short-form-hook-retention-checklist',
      'A concise pre-publish checklist covering visual hook framing, first-3-second audio pacing, and caption legibility before exporting.',
      'Creator Guide',
      '/src/assets/images/bundle_viral_reels_1795840216097.jpg',
      'https://drive.google.com/drive/folders/sample-free-hook-checklist'
    );
  }

  const blogCount = (db.prepare('SELECT COUNT(*) AS cnt FROM blog_posts').get() as { cnt: number }).cnt;
  if (blogCount === 0) {
    const insertBlog = db.prepare(`
      INSERT INTO blog_posts (
        title, slug, category, excerpt, content, featured_image,
        seo_title, seo_description, author, published_at, is_published
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    insertBlog.run(
      'How to Structure the First 3 Seconds of an Instagram Reel for Higher Retention',
      'structure-first-3-seconds-instagram-reel-retention',
      'Instagram Reels Tips',
      'A practical breakdown of visual pattern interrupts, audio pacing, and safe-zone caption placement that keep viewers watching past the opening hook.',
      `Most short-form videos lose the majority of their audience before the fourth second—not because the topic lacks value, but because the opening frame creates uncertainty.

## 1. Lead With Visual Motion or Concrete Context

Avoid starting with slow fade-ins or generic greetings. Open on the final outcome, a clean close-up action, or a crisp on-screen thesis statement placed strictly inside the central 9:16 safe zone.

## 2. Pair Visual Cuts With Subtle Audio Anchors

A clean whoosh or crisp UI tap right on frame one signals intentional editing. Keep dialogue peaks clear around -12 dB to -6 dB while tucking background music underneath at -24 dB.

## 3. Eliminate Dead Air Between Sentences

Tighten pauses in your timeline without making speech feel unnatural. Use J-cuts—where the next sentence's audio begins 4 to 6 frames before the visual cut—to maintain forward momentum.

## 4. Keep On-Screen Text Scannable

Limit each caption block to 3–5 words in a clean sans-serif weight with high contrast against the background footage. Never place essential text in the bottom 25% where platform controls sit.`,
      '/src/assets/images/blog_editing_workflow_1795840217717.jpg',
      'How to Structure the First 3 Seconds of an Instagram Reel | REHAN DIGITAL',
      'Learn practical visual hook framing, J-cut audio pacing, and safe-zone caption rules to boost Instagram Reels retention.',
      'Rehan Digital Editorial',
      '2026-11-12T10:00:00Z'
    );

    insertBlog.run(
      'Building a Repeatable Color Grading Pipeline for Short-Form Creators',
      'repeatable-color-grading-pipeline-short-form-creators',
      'Video Editing Tips',
      'Stop grading every vertical clip from scratch. Learn how to balance skin tones, contrast curves, and subtle LUTs in under five minutes per reel.',
      `Consistency across your feed helps viewers recognize your videos instantly before reading your handle. A lightweight, repeatable grading pipeline gives every reel a cohesive visual signature.

## Normalize Exposure and White Balance First

Before applying any creative LUT, always correct exposure, contrast, and white balance on your base node or adjustment layer. LUTs behave unpredictably on underexposed or mismatched footage.

## Keep Creative LUT Intensity Subtle

Dialing a look LUT to 35%–55% opacity preserves natural skin tones while still introducing the tonal mood you want. Over-graded footage often compresses poorly on mobile social platforms.

## Export Settings That Preserve Sharpness

Export vertical reels at 1080x1920, matching your source frame rate (30fps or 60fps), using H.264 High Profile at a steady 15–20 Mbps target bitrate to avoid harsh platform re-compression artifacts.`,
      '/src/assets/images/bundle_video_editing_1795840216812.jpg',
      'Repeatable Color Grading Pipeline for Short-Form Video | REHAN DIGITAL',
      'A fast 5-minute color grading workflow for Instagram Reels and YouTube Shorts using balanced exposure, subtle LUTs, and optimal export settings.',
      'Rehan Digital Editorial',
      '2026-11-18T10:00:00Z'
    );

    insertBlog.run(
      'Organizing Your Digital Asset Library So You Can Edit Twice as Fast',
      'organizing-digital-asset-library-edit-twice-as-fast',
      'Creator Tools',
      'A clean folder taxonomy for B-roll, sound effects, fonts, and project templates that removes friction from daily video publishing.',
      `Hunting through cluttered Downloads folders is one of the biggest silent time sinks in video editing. A single master asset structure lets you locate the exact clip or sound effect in seconds.

## Separate Raw Projects From Reusable Assets

Keep active client or channel timelines in a dedicated Projects drive, while storing B-roll packs, SFX, LUTs, and typography presets in a read-only Library folder.

## Use Action-Oriented Naming Conventions

Instead of keeping generic filenames like Clip_0042.mp4, tag folders by purpose: 01_Hooks_Motion, 02_Automotive_Night, 03_SFX_Whooshes, and 04_Overlays_Grain.

## Maintain a Starter Timeline Template

Save an empty project file pre-loaded with your audio bus levels, caption styles, and safe-zone guide layer so every new edit starts 30% finished.`,
      '/src/assets/images/hero_creator_studio_1795840215045.jpg',
      'Organizing Your Digital Asset Library for Faster Editing | REHAN DIGITAL',
      'Set up a clean creator asset folder taxonomy for B-roll, SFX, LUTs, and starter timelines to cut editing time in half.',
      'Rehan Digital Editorial',
      '2026-11-22T10:00:00Z'
    );

    insertBlog.run(
      'Essential Audio Mixing Rules for Talking-Head & Faceless Reels',
      'essential-audio-mixing-rules-talking-head-faceless-reels',
      'Content Creation',
      'Why viewers forgive imperfect camera lighting faster than harsh audio—and four straightforward mixing habits every creator can apply today.',
      `Audio clarity directly controls how trustworthy and professional your content feels on mobile speakers. Even basic microphones sound crisp when paired with disciplined mixing levels.

## Target Consistent Loudness

Aim for -14 LUFS integrated loudness on your final export with true peaks capped at -1.0 dBTP. This keeps your reel punchy without triggering aggressive limiter distortion on phone speakers.

## Clean Up Low-End Rumble

Apply a gentle high-pass filter around 80 Hz–100 Hz on voiceover tracks to remove room rumble, desk bumps, and air-conditioning hum without thinning out vocal warmth.

## Duck Background Music Dynamically

Instead of leaving music at one flat volume, lower it by 4–6 dB whenever speech enters so every word stays effortless to understand.`,
      '/src/assets/images/bundle_creator_pack_1795840217577.jpg',
      'Essential Audio Mixing Rules for Reels & Shorts | REHAN DIGITAL',
      'Four practical audio mixing habits—loudness targets, high-pass EQ, and music ducking—for crisp short-form creator videos.',
      'Rehan Digital Editorial',
      '2026-11-25T10:00:00Z'
    );
  }

  const defaultSettings: Record<string, string> = {
    site_name: 'REHAN DIGITAL',
    site_tagline: 'Everything Creators Need, In One Place.',
    contact_email: 'support@rehandigital.in',
    upi_id: '',
    upi_qr_filename: '',
    payment_processing_active: '1',
    primary_setup_product_id: '',
    notify_email_enabled: '1',
    notify_admin_email: 'mr7359839@gmail.com',
    notify_whatsapp_enabled: '1',
    notify_admin_whatsapp: '9886660850',
    notify_customer_email_on_verify: '1',
    payment_instructions:
      '1. Open Google Pay, PhonePe, Paytm, or BHIM on your phone.\n2. Scan the personal UPI QR code shown on this page and pay the exact INR amount.\n3. Note your 12-digit UTR / UPI Transaction Reference ID from the payment receipt.\n4. Enter your UTR number and upload your payment screenshot below.\n5. Your order will remain Pending Verification until the admin confirms the credit against actual bank/UPI records.',
    adsense_enabled: '0',
    adsense_auto_ads_enabled: '0',
    adsense_publisher_id: '',
    adsense_slot_home: '',
    adsense_slot_blog: '',
    adsense_slot_article: '',
    adsense_slot_sidebar: '',
    adsense_ads_txt: '',
    about_content:
      'REHAN DIGITAL is an independent digital creator marketplace dedicated to equipping video editors, short-form storytellers, and digital brands with practical editing resources, curated reels bundles, and actionable tutorials.\n\nEvery digital product and free resource listed on our platform is organized for immediate creative utility, backed by transparent pricing in INR (₹), direct manual UPI verification, and dedicated creator support.',
    legal_privacy:
      'REHAN DIGITAL respects your privacy. When you register an account, subscribe to our newsletter, contact support, or submit a UPI payment verification request, we collect only the information required to process your order, verify your payment manually, and grant secure access to your purchased digital downloads.\n\nPayment screenshots and UTR numbers are stored securely on our server and reviewed strictly by authorized administrators for payment reconciliation. We do not sell or rent customer email addresses or order records to third parties.\n\nCookies, Consent & Advertising Disclosures:\nWe use essential session cookies required for account login and checkout security. If Google AdSense monetization is enabled by the site administrator after Google approval, Google and third-party vendors may use cookies (including the DoubleClick/Google advertising cookie) to serve ads based on your consent choice.\n\nVisitors can choose between Personalized Ads and Essential / Non-Personalized Only via our Privacy & Ad Preferences banner or the "Cookie & Ad Preferences" link in the footer at any time. Users may also manage or opt out of personalized advertising through Google Ad Settings (https://adssettings.google.com).',
    legal_terms:
      'By accessing REHAN DIGITAL and purchasing or downloading resources, you agree to use all digital assets strictly in accordance with the individual license scope stated on each product page.\n\nRedistribution, resale, public re-uploading, or sharing of private download links is strictly prohibited. All orders submitted via manual UPI QR payment remain in Pending Verification status until confirmed against actual bank/UPI transaction records by an administrator.',
    legal_refund:
      'Because REHAN DIGITAL delivers non-tangible, irrevocable digital products and downloadable asset bundles, all approved orders are final once digital download access has been unlocked.\n\nIf a payment submission is rejected during manual verification—or if a duplicate transaction occurs before approval—please contact our support team with your Order Code and UTR reference for resolution.',
    legal_disclaimer:
      'All tutorials, creator guides, and digital editing bundles on REHAN DIGITAL are provided for educational and creative production purposes. Individual social media growth, reach, or monetization outcomes depend entirely on your own content strategy, consistency, and platform algorithms. We do not guarantee viral performance or specific earnings.\n\nOnly assets for which REHAN DIGITAL holds appropriate distribution rights are offered on this marketplace.',
  };

  const upsertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  // Upgrade unmodified legacy default privacy policy to include AdSense consent & cookie disclosures
  const legacyPrivacyText =
    'REHAN DIGITAL respects your privacy. When you register an account, subscribe to our newsletter, contact support, or submit a UPI payment verification request, we collect only the information required to process your order, verify your payment manually, and grant secure access to your purchased digital downloads.\n\nPayment screenshots and UTR numbers are stored securely on our server and reviewed strictly by authorized administrators for payment reconciliation. We do not sell or rent customer email addresses or order records to third parties.\n\nIf you configure Google AdSense in the future, standard advertising cookies may apply in accordance with Google policies.';
  db.prepare(
    "UPDATE settings SET value = ?, updated_at = datetime('now') WHERE key = 'legal_privacy' AND value = ?"
  ).run(defaultSettings.legal_privacy, legacyPrivacyText);

  applyOwnerConfiguredDefaults(db);
}

function applyOwnerConfiguredDefaults(db: Database.Database): void {
  const getSetting = (key: string): string =>
    ((db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)
      ?.value || '').trim();

  // Only populate primary_setup_product_id once if not yet assigned
  if (!getSetting('primary_setup_product_id')) {
    const carCat = db
      .prepare("SELECT id FROM categories WHERE slug = 'car-crash-reels-bundles'")
      .get() as { id: number } | undefined;

    let targetProd = db
      .prepare("SELECT id FROM products WHERE slug IN ('5000-car-crash-reels-bundle', 'automotive-car-crash-reels-pack') ORDER BY id ASC LIMIT 1")
      .get() as { id: number } | undefined;

    if (!targetProd && carCat) {
      const ins = db
        .prepare(
          `INSERT INTO products (
             title, slug, category_id, description, whats_included, preview_summary,
             price_inr, image_url, is_featured, is_bestseller, is_active
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1)`
        )
        .run(
          '5000+ Car Crash Reels Bundle',
          '5000-car-crash-reels-bundle',
          carCat.id,
          '5000+ Car Crash Reels Videos Bundle.',
          JSON.stringify([
            '5000+ vertical 9:16 Car Crash & automotive reels clips',
            'Ready-to-edit MP4 assets compatible with CapCut, Premiere & VN',
            'High-impact sound design & velocity cutaways',
            'Organized folder access unlocked after UPI verification',
          ]),
          'Complete 5000+ Car Crash Reels Videos Bundle organized for short-form creators.',
          149,
          '/assets/aistudio/WhatsApp_Image_2026-11-28_at_12.57.46_PM_99b2f371.jpeg'
        );
      targetProd = { id: Number(ins.lastInsertRowid) };
    } else if (targetProd) {
      db.prepare(
        `UPDATE products
         SET title = '5000+ Car Crash Reels Bundle',
             slug = '5000-car-crash-reels-bundle',
             description = '5000+ Car Crash Reels Videos Bundle.',
             price_inr = 149,
             image_url = '/assets/aistudio/WhatsApp_Image_2026-11-28_at_12.57.46_PM_99b2f371.jpeg',
             is_featured = 1,
             is_bestseller = 1,
             is_active = 1,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(targetProd.id);
    }

    if (targetProd) {
      db.prepare(
        `INSERT INTO product_secrets (product_id, drive_url, delivery_notes, updated_at)
         VALUES (?, '', ?, datetime('now'))
         ON CONFLICT(product_id) DO UPDATE SET
           drive_url = '',
           delivery_notes = excluded.delivery_notes,
           updated_at = datetime('now')`
      ).run(
        targetProd.id,
        'Upload your private product ZIP in Admin Setup. Verified buyers download directly from protected server storage.'
      );
      db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('primary_setup_product_id', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
      ).run(String(targetProd.id));
    }
  }

  // Update ONLY the product image field of the existing 5000+ Car Crash Reels Bundle to the owner-provided image
  db.prepare(
    `UPDATE products
     SET image_url = '/assets/aistudio/WhatsApp_Image_2026-11-28_at_12.57.46_PM_99b2f371.jpeg',
         is_coming_soon = 0
     WHERE slug = '5000-car-crash-reels-bundle'
       AND (image_url = '' OR image_url = '/src/assets/images/bundle_car_crash_reels_1795840216431.jpg')`
  ).run();

  // Mark REHAN DIGITAL All-Access Studio Bundle and Dark Studio Viral Reels Archive as Coming Soon (purchasing disabled)
  db.prepare(
    `UPDATE products
     SET is_coming_soon = 1
     WHERE slug IN ('rehan-digital-all-access-studio-bundle', 'dark-studio-viral-reels-archive')
       AND is_coming_soon = 0`
  ).run();

  // Populate owner UPI ID once if still blank
  if (!getSetting('upi_id')) {
    db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('upi_id', '8431680850@ptyes', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
    ).run();
  }

  // Populate owner notification email and WhatsApp number once if still blank
  if (!getSetting('notify_admin_email')) {
    db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('notify_admin_email', 'mr7359839@gmail.com', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
    ).run();
  }
  if (!getSetting('notify_admin_whatsapp')) {
    db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('notify_admin_whatsapp', '9886660850', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
    ).run();
  }

  // Copy uploaded QR attachment into protected storage/qr/ once if no QR configured yet
  if (!getSetting('upi_qr_filename')) {
    const attachedQr = path.resolve(process.cwd(), 'public/assets/aistudio/qr_code_3a01214b.jpeg');
    if (fs.existsSync(attachedQr)) {
      const qrDestFilename = 'owner_upi_qr_3a01214b.jpeg';
      const qrDestPath = path.resolve(getStorageRoot(), 'qr', qrDestFilename);
      fs.mkdirSync(path.dirname(qrDestPath), { recursive: true });
      fs.copyFileSync(attachedQr, qrDestPath);
      db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('upi_qr_filename', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
      ).run(qrDestFilename);
    }
  }
}
