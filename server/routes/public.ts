import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { isValidHttpUrl, resolveSafeStoragePath } from '../security.ts';
import { isValidAdSensePublisherId, isValidAdSenseSlotId } from '../adsense.ts';
import { markNotificationDeliveredByProviderId } from '../notifications.ts';

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function createPublicRouter(db: Database.Database): Router {
  const router = Router();

  const publicFormLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many submissions. Please wait a few minutes and try again.' },
  });

  router.get('/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({ status: 'ok' });
    } catch {
      res.status(500).json({ status: 'error' });
    }
  });

  router.get('/store/bootstrap', (_req, res) => {
    try {
      const settingRows = db
        .prepare(
          `SELECT key, value FROM settings
           WHERE key IN (
             'site_name', 'site_tagline', 'contact_email',
             'adsense_publisher_id', 'adsense_enabled', 'adsense_auto_ads_enabled',
             'adsense_slot_home', 'adsense_slot_blog', 'adsense_slot_article', 'adsense_slot_sidebar',
             'about_content', 'legal_privacy', 'legal_terms', 'legal_refund', 'legal_disclaimer'
           )`
        )
        .all() as Array<{
        key: string;
        value: string;
      }>;
      const settingsMap: Record<string, string> = {};
      for (const row of settingRows) {
        settingsMap[row.key] = row.value;
      }

      const categories = db
        .prepare('SELECT id, name, slug, description, sort_order FROM categories ORDER BY sort_order ASC, id ASC')
        .all();

      const rawPubId = (settingsMap.adsense_publisher_id || '').trim();
      const validPub = isValidAdSensePublisherId(rawPubId);
      const adsenseEnabled = settingsMap.adsense_enabled === '1' && validPub;
      const cleanSlot = (val?: string) => {
        const s = (val || '').trim();
        return adsenseEnabled && isValidAdSenseSlotId(s) ? s : '';
      };

      res.json({
        site: {
          name: settingsMap.site_name || 'REHAN DIGITAL',
          tagline: settingsMap.site_tagline || 'Everything Creators Need, In One Place.',
          contactEmail: settingsMap.contact_email || 'support@rehandigital.in',
        },
        adsense: {
          enabled: adsenseEnabled,
          autoAdsEnabled: adsenseEnabled && settingsMap.adsense_auto_ads_enabled === '1',
          publisherId: validPub ? rawPubId : '',
          slotHome: cleanSlot(settingsMap.adsense_slot_home),
          slotBlog: cleanSlot(settingsMap.adsense_slot_blog),
          slotArticle: cleanSlot(settingsMap.adsense_slot_article),
          slotSidebar: cleanSlot(settingsMap.adsense_slot_sidebar),
        },
        pages: {
          about: settingsMap.about_content || '',
          privacy: settingsMap.legal_privacy || '',
          terms: settingsMap.legal_terms || '',
          refund: settingsMap.legal_refund || '',
          disclaimer: settingsMap.legal_disclaimer || '',
        },
        categories,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load marketplace configuration.' });
    }
  });

  router.get('/products', (req, res) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'featured';
      const featured = req.query.featured === '1' || req.query.featured === 'true';
      const bestseller = req.query.bestseller === '1' || req.query.bestseller === 'true';

      const conditions: string[] = ['p.is_active = 1'];
      const params: Array<string | number> = [];

      if (category && category !== 'all') {
        conditions.push('c.slug = ?');
        params.push(category);
      }
      if (search) {
        conditions.push('(p.title LIKE ? OR p.description LIKE ? OR c.name LIKE ?)');
        const q = `%${search}%`;
        params.push(q, q, q);
      }
      if (featured) {
        conditions.push('p.is_featured = 1');
      }
      if (bestseller) {
        conditions.push('p.is_bestseller = 1');
      }

      let orderBy = 'p.is_featured DESC, p.is_bestseller DESC, p.is_coming_soon ASC, p.id DESC';
      if (sort === 'price_asc') orderBy = 'p.is_coming_soon ASC, p.price_inr ASC, p.id DESC';
      else if (sort === 'price_desc') orderBy = 'p.is_coming_soon ASC, p.price_inr DESC, p.id DESC';
      else if (sort === 'newest') orderBy = 'p.created_at DESC, p.id DESC';

      // NEVER select or join product_secrets in public endpoints
      const rows = db
        .prepare(
          `SELECT p.id, p.title, p.slug, p.category_id, c.name AS category_name, c.slug AS category_slug,
                  p.description, p.whats_included, p.preview_summary, p.price_inr, p.image_url,
                  p.is_featured, p.is_bestseller, p.is_coming_soon, p.created_at
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY ${orderBy}`
        )
        .all(...params) as Array<Record<string, unknown>>;

      const products = rows.map((r) => ({
        ...r,
        whats_included: parseJsonArray(String(r.whats_included || '[]')),
        is_featured: Boolean(r.is_featured),
        is_bestseller: Boolean(r.is_bestseller),
        is_coming_soon: Boolean(r.is_coming_soon),
      }));

      res.json({ products });
    } catch {
      res.status(500).json({ error: 'Failed to load products.' });
    }
  });

  router.get('/products/:slug', (req, res) => {
    try {
      const slug = req.params.slug.trim();
      const row = db
        .prepare(
          `SELECT p.id, p.title, p.slug, p.category_id, c.name AS category_name, c.slug AS category_slug,
                  p.description, p.whats_included, p.preview_summary, p.price_inr, p.image_url,
                  p.is_featured, p.is_bestseller, p.is_coming_soon, p.created_at
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE p.slug = ? AND p.is_active = 1`
        )
        .get(slug) as Record<string, unknown> | undefined;

      if (!row) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const reviews = db
        .prepare(
          `SELECT id, customer_name, rating, comment, created_at
           FROM reviews
           WHERE product_id = ? AND is_approved = 1
           ORDER BY created_at DESC`
        )
        .all(row.id);

      const relatedRows = db
        .prepare(
          `SELECT p.id, p.title, p.slug, c.name AS category_name, c.slug AS category_slug,
                  p.description, p.whats_included, p.preview_summary, p.price_inr, p.image_url,
                  p.is_featured, p.is_bestseller, p.is_coming_soon, p.created_at
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1
           ORDER BY p.is_featured DESC, p.id DESC
           LIMIT 3`
        )
        .all(row.category_id, row.id) as Array<Record<string, unknown>>;

      const related = relatedRows.map((r) => ({
        ...r,
        whats_included: parseJsonArray(String(r.whats_included || '[]')),
        is_featured: Boolean(r.is_featured),
        is_bestseller: Boolean(r.is_bestseller),
        is_coming_soon: Boolean(r.is_coming_soon),
      }));

      res.json({
        product: {
          ...row,
          whats_included: parseJsonArray(String(row.whats_included || '[]')),
          is_featured: Boolean(row.is_featured),
          is_bestseller: Boolean(row.is_bestseller),
          is_coming_soon: Boolean(row.is_coming_soon),
        },
        reviews,
        related,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load product details.' });
    }
  });

  router.get('/reviews/recent', (_req, res) => {
    try {
      const reviews = db
        .prepare(
          `SELECT r.id, r.customer_name, r.rating, r.comment, r.created_at,
                  p.title AS product_title, p.slug AS product_slug
           FROM reviews r
           JOIN products p ON p.id = r.product_id
           WHERE r.is_approved = 1
           ORDER BY r.created_at DESC
           LIMIT 6`
        )
        .all();
      res.json({ reviews });
    } catch {
      res.status(500).json({ error: 'Failed to load verified reviews.' });
    }
  });

  router.get('/checkout/payment-config', (_req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT key, value FROM settings WHERE key IN ('upi_id', 'upi_qr_filename', 'payment_instructions', 'payment_processing_active')`
        )
        .all() as Array<{ key: string; value: string }>;
      const map: Record<string, string> = {};
      for (const r of rows) map[r.key] = r.value;

      const qrFilename = map.upi_qr_filename?.trim() || '';
      const qrFileExists =
        qrFilename.length > 0 &&
        (() => {
          const safe = resolveSafeStoragePath('qr', qrFilename);
          return safe ? fs.existsSync(safe) : false;
        })();

      res.json({
        upiId: map.upi_id || '',
        hasQrCode: qrFileExists,
        qrUrl: qrFileExists ? `/api/media/qr/${encodeURIComponent(qrFilename)}` : null,
        paymentInstructions: map.payment_instructions || '',
        paymentProcessingActive: map.payment_processing_active !== '0',
      });
    } catch {
      res.status(500).json({ error: 'Failed to load UPI payment configuration.' });
    }
  });

  router.get('/media/qr/:filename', (req, res) => {
    const safePath = resolveSafeStoragePath('qr', req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'QR image not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(safePath);
  });

  router.get('/media/catalog/:filename', (req, res) => {
    const safePath = resolveSafeStoragePath('media', req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(safePath);
  });

  router.get('/free-resources', (_req, res) => {
    try {
      const resources = db
        .prepare(
          `SELECT id, title, slug, description, category_label, image_url, created_at
           FROM free_resources
           WHERE is_active = 1
           ORDER BY id DESC`
        )
        .all();
      res.json({ resources });
    } catch {
      res.status(500).json({ error: 'Failed to load free resources.' });
    }
  });

  router.get('/free-resources/:slug/download', (req, res) => {
    try {
      const resource = db
        .prepare(
          'SELECT id, title, download_url FROM free_resources WHERE slug = ? AND is_active = 1'
        )
        .get(req.params.slug.trim()) as
        | { id: number; title: string; download_url: string }
        | undefined;
      if (!resource || !isValidHttpUrl(resource.download_url)) {
        res.status(404).json({ error: 'Free resource not found.' });
        return;
      }
      res.json({ downloadUrl: resource.download_url, title: resource.title });
    } catch {
      res.status(500).json({ error: 'Failed to access free resource.' });
    }
  });

  router.get('/blog', (req, res) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const conditions: string[] = ['is_published = 1'];
      const params: string[] = [];

      if (category && category !== 'all') {
        conditions.push('category = ?');
        params.push(category);
      }
      if (search) {
        conditions.push('(title LIKE ? OR excerpt LIKE ? OR content LIKE ?)');
        const q = `%${search}%`;
        params.push(q, q, q);
      }

      const posts = db
        .prepare(
          `SELECT id, title, slug, category, excerpt, featured_image, seo_title, seo_description, author, published_at
           FROM blog_posts
           WHERE ${conditions.join(' AND ')}
           ORDER BY published_at DESC, id DESC`
        )
        .all(...params);

      res.json({ posts });
    } catch {
      res.status(500).json({ error: 'Failed to load blog articles.' });
    }
  });

  router.get('/blog/:slug', (req, res) => {
    try {
      const post = db
        .prepare(
          `SELECT id, title, slug, category, excerpt, content, featured_image,
                  seo_title, seo_description, author, published_at
           FROM blog_posts
           WHERE slug = ? AND is_published = 1`
        )
        .get(req.params.slug.trim()) as Record<string, unknown> | undefined;

      if (!post) {
        res.status(404).json({ error: 'Article not found.' });
        return;
      }

      const related = db
        .prepare(
          `SELECT id, title, slug, category, excerpt, featured_image, author, published_at
           FROM blog_posts
           WHERE is_published = 1 AND id != ?
           ORDER BY CASE WHEN category = ? THEN 0 ELSE 1 END, published_at DESC
           LIMIT 3`
        )
        .all(post.id, post.category);

      res.json({ post, related });
    } catch {
      res.status(500).json({ error: 'Failed to load article.' });
    }
  });

  router.post('/newsletter', publicFormLimiter, (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(email);
      res.json({ ok: true, message: 'Subscribed to REHAN DIGITAL updates.' });
    } catch {
      res.status(500).json({ error: 'Subscription failed. Please try again.' });
    }
  });

  router.post('/contact', publicFormLimiter, (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

      if (name.length < 2 || name.length > 100) {
        res.status(400).json({ error: 'Please enter your name (2–100 characters).' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (subject.length < 3 || subject.length > 150) {
        res.status(400).json({ error: 'Please enter a subject (3–150 characters).' });
        return;
      }
      if (message.length < 10 || message.length > 3000) {
        res.status(400).json({ error: 'Please enter a message (10–3000 characters).' });
        return;
      }

      db.prepare(
        'INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)'
      ).run(name, email, subject, message);

      res.status(201).json({ ok: true, message: 'Your message has been received.' });
    } catch {
      res.status(500).json({ error: 'Could not send message. Please try again.' });
    }
  });

  // Meta WhatsApp / Provider Delivery Confirmation Webhook verification & receipt handler
  router.get('/webhooks/notifications/delivery', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
    if (mode === 'subscribe' && expectedToken && token === expectedToken) {
      res.status(200).send(String(challenge || ''));
      return;
    }
    res.status(403).json({ error: 'Webhook verification token mismatch.' });
  });

  router.post('/webhooks/notifications/delivery', (req, res) => {
    try {
      const body = req.body || {};
      const rawJson = JSON.stringify(body);
      let updated = false;

      // 1. Meta WhatsApp Cloud API delivery status webhook format
      const entries = Array.isArray(body.entry) ? body.entry : [];
      for (const entry of entries) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
          for (const st of statuses) {
            if (
              typeof st?.id === 'string' &&
              String(st?.status || '').toLowerCase() === 'delivered'
            ) {
              if (markNotificationDeliveredByProviderId(db, st.id, rawJson)) {
                updated = true;
              }
            }
          }
        }
      }

      // 2. Resend / generic email or WhatsApp webhook delivery event format
      const directId =
        typeof body?.data?.email_id === 'string'
          ? body.data.email_id
          : typeof body?.providerMessageId === 'string'
            ? body.providerMessageId
            : typeof body?.messageId === 'string'
              ? body.messageId
              : '';
      const eventStatus = String(body?.type || body?.status || '').toLowerCase();
      if (
        directId &&
        (eventStatus === 'email.delivered' || eventStatus === 'delivered')
      ) {
        if (markNotificationDeliveredByProviderId(db, directId, rawJson)) {
          updated = true;
        }
      }

      res.json({ ok: true, updated });
    } catch {
      res.status(500).json({ error: 'Failed to process delivery receipt.' });
    }
  });

  return router;
}
