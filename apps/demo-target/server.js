import http from 'node:http';
import crypto from 'node:crypto';

/**
 * SENTINEL Controlled Demo Target Website
 * -----------------------------------------
 * Safe, local-only test website for demonstrating:
 *  - Baseline HTML fingerprint capture
 *  - Script inventory & SHA-256 hash tracking
 *  - Security header drift detection
 *  - Redirect change detection
 *  - Technical SEO metadata checks
 *
 * Control endpoints (ONLY accessible on loopback):
 *   GET  /__control/state         -> inspect current simulation mode
 *   POST /__control/mode/:mode    -> switch between: baseline | script-injected | header-removed | redirect-added | content-modified
 *   POST /__control/reset         -> restore baseline
 */

const PORT = Number(process.env.DEMO_TARGET_PORT || 4100);
const MODES = new Set(['baseline', 'script-injected', 'header-removed', 'redirect-added', 'content-modified']);
let currentMode = 'baseline';
let lastChangedAt = new Date().toISOString();

const baselineScript = `console.log("Acme Demo Storefront v1.0.0 initialized");window.__DEMO_BUILD__="1.0.0";`;
const modifiedScript = `console.log("Acme Demo Storefront v1.0.1 altered");window.__DEMO_BUILD__="1.0.1-modified";/* DEMO CHANGE INDICATOR */`;

function renderHomePage() {
  const injectedTag =
    currentMode === 'script-injected'
      ? `\n  <script src="/assets/unapproved-tracker-demo.js" data-demo="true"></script>`
      : '';
  const bodyCopy =
    currentMode === 'content-modified'
      ? 'Updated storefront notice: Checkout maintenance scheduled for Sunday 02:00 UTC (DEMO CHANGE).'
      : 'Reliable industrial components delivered worldwide. Demo target operated exclusively for SENTINEL testing.';
  const title =
    currentMode === 'content-modified'
      ? 'Acme Demo Storefront — Notice Updated'
      : 'Acme Demo Storefront — Controlled SENTINEL Test Target';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="Controlled LaunchPixel SENTINEL demonstration website for safe monitoring and change detection tests." />
  <link rel="canonical" href="http://127.0.0.1:${PORT}/" />
  <link rel="stylesheet" href="/assets/site.css" />
  <script src="/assets/app.js"></script>${injectedTag}
</head>
<body>
  <header>
    <h1>Acme Demo Storefront</h1>
    <nav>
      <a href="/">Home</a>
      <a href="/products">Products</a>
      <a href="/about">About</a>
      <a href="/non-existent-demo-check">Legacy Link</a>
    </nav>
  </header>
  <main>
    <section class="card">
      <span class="badge">DEMO TARGET MODE: ${currentMode}</span>
      <h2>Welcome to the SENTINEL Controlled Test Site</h2>
      <p>${bodyCopy}</p>
      <p class="muted">Last state change: ${lastChangedAt}</p>
    </section>
  </main>
  <footer>
    <p>Operated solely as a local test fixture for LaunchPixel SENTINEL. No real customer data.</p>
  </footer>
</body>
</html>`;
}

function applyHeaders(res) {
  if (currentMode !== 'header-removed') {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  } else {
    // Deliberately drop key security headers to trigger reviewable findings
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (path === '/__control/state' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mode: currentMode, lastChangedAt, availableModes: [...MODES] }));
    return;
  }

  if (path.startsWith('/__control/mode/') && req.method === 'POST') {
    const mode = path.replace('/__control/mode/', '').trim();
    if (!MODES.has(mode)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unknown mode', availableModes: [...MODES] }));
      return;
    }
    currentMode = mode;
    lastChangedAt = new Date().toISOString();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: currentMode, lastChangedAt }));
    return;
  }

  if (path === '/__control/reset' && req.method === 'POST') {
    currentMode = 'baseline';
    lastChangedAt = new Date().toISOString();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: currentMode, lastChangedAt }));
    return;
  }

  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'sentinel-demo-target', mode: currentMode }));
    return;
  }

  if (path === '/' && currentMode === 'redirect-added') {
    res.writeHead(302, { Location: '/promo-landing' });
    res.end();
    return;
  }

  if (path === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`User-agent: *\nAllow: /\nSitemap: http://127.0.0.1:${PORT}/sitemap.xml\n`);
    return;
  }

  if (path === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>http://127.0.0.1:${PORT}/</loc></url>\n  <url><loc>http://127.0.0.1:${PORT}/products</loc></url>\n  <url><loc>http://127.0.0.1:${PORT}/about</loc></url>\n</urlset>`
    );
    return;
  }

  if (path === '/assets/site.css') {
    applyHeaders(res);
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
    res.end(
      `body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:2rem}header,main,footer{max-width:760px;margin:0 auto}a{color:#2dd4bf;margin-right:1rem}.card{background:#1e293b;border:1px solid #334155;border-radius:12px;padding:1.5rem;margin:1.5rem 0}.badge{background:#0f766e;color:#f0fdfa;padding:.25rem .6rem;border-radius:999px;font-size:.75rem}.muted{color:#94a3b8;font-size:.875rem}`
    );
    return;
  }

  if (path === '/assets/app.js') {
    applyHeaders(res);
    const body = currentMode === 'content-modified' ? modifiedScript : baselineScript;
    const etag = `"${crypto.createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', ETag: etag });
    res.end(body);
    return;
  }

  if (path === '/assets/unapproved-tracker-demo.js') {
    applyHeaders(res);
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    res.end('/* HARMLESS DEMO SCRIPT FOR SENTINEL DETECTION TEST */ window.__UNAPPROVED_DEMO__ = true;');
    return;
  }

  if (path === '/' || path === '/products' || path === '/about' || path === '/promo-landing') {
    applyHeaders(res);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderHomePage());
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><body><h1>404 Not Found</h1></body></html>');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[SENTINEL demo-target] listening at http://127.0.0.1:${PORT} (mode=${currentMode})`);
});
