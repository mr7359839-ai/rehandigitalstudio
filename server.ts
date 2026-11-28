import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initDatabase, backupDatabase } from './server/db.ts';
import { validateSecurityEnvironment } from './server/security.ts';
import { createPublicRouter } from './server/routes/public.ts';
import { createCustomerRouter } from './server/routes/customer.ts';
import { createAdminRouter } from './server/routes/admin.ts';
import { buildAdsTxtResponse } from './server/adsense.ts';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function startServer(): Promise<void> {
  validateSecurityEnvironment();
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = isProd ? Number(process.env.PORT) || 3000 : 3000;
  const db = initDatabase();
  backupDatabase(db, 'startup').catch((err) => {
    console.warn('[Backup] Initial startup backup skipped:', err);
  });

  app.set('trust proxy', 1);

  // Baseline security headers (avoid X-Frame-Options so AI Studio preview iframe works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Dynamic SEO & AdSense endpoints
  app.get('/robots.txt', (req, res) => {
    const baseUrl =
      process.env.APP_URL?.replace(/\/+$/, '') ||
      `${req.protocol}://${req.get('host')}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /checkout',
        'Disallow: /orders',
        'Disallow: /api/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/ads.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    const rows = db
      .prepare("SELECT key, value FROM settings WHERE key IN ('adsense_ads_txt', 'adsense_publisher_id')")
      .all() as Array<{ key: string; value: string }>;
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;
    res.send(buildAdsTxtResponse(map));
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl =
      process.env.APP_URL?.replace(/\/+$/, '') ||
      `${req.protocol}://${req.get('host')}`;

    const staticPaths = [
      '/',
      '/store',
      '/free-resources',
      '/blog',
      '/about',
      '/contact',
      '/privacy-policy',
      '/terms-and-conditions',
      '/refund-policy',
      '/disclaimer',
    ];

    const products = db
      .prepare('SELECT slug, updated_at FROM products WHERE is_active = 1')
      .all() as Array<{ slug: string; updated_at: string }>;
    const posts = db
      .prepare('SELECT slug, updated_at FROM blog_posts WHERE is_published = 1')
      .all() as Array<{ slug: string; updated_at: string }>;

    const urls: string[] = [];
    for (const p of staticPaths) {
      urls.push(
        `<url><loc>${escapeXml(`${baseUrl}${p}`)}</loc><changefreq>weekly</changefreq></url>`
      );
    }
    for (const prod of products) {
      urls.push(
        `<url><loc>${escapeXml(`${baseUrl}/product/${prod.slug}`)}</loc><lastmod>${escapeXml(
          prod.updated_at.slice(0, 10)
        )}</lastmod></url>`
      );
    }
    for (const post of posts) {
      urls.push(
        `<url><loc>${escapeXml(`${baseUrl}/blog/${post.slug}`)}</loc><lastmod>${escapeXml(
          post.updated_at.slice(0, 10)
        )}</lastmod></url>`
      );
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
        '\n'
      )}\n</urlset>`
    );
  });

  // API Routes
  app.use('/api', createPublicRouter(db));
  app.use('/api', createCustomerRouter(db));
  app.use('/api/admin', createAdminRouter(db));

  // Unhandled API 404 fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error handler (including multer file size errors)
  app.use(
    (
      err: Error & { code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Uploaded file exceeds the maximum allowed size limit.' });
        return;
      }
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  // Vite dev middleware or static production build
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build first.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`REHAN DIGITAL server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start REHAN DIGITAL server:', err);
  process.exit(1);
});
