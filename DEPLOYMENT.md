# SENTINEL — Deployment & Operations Guide

## 1. Prerequisites
- Node.js ≥ 20 LTS (verified with Node v26.8.1)
- npm ≥ 10
- Docker Desktop / Docker Compose (for PostgreSQL 16, Redis 7, and optional MinIO S3 storage)
- Optional: AWS S3 bucket (or MinIO) for production evidence storage
- Optional: Polygon Amoy RPC endpoint & funded testnet wallet for blockchain anchoring
- Optional: Google Cloud OAuth 2.0 credentials (GA4 / Search Console) & PageSpeed Insights API key
- Optional: SMTP relay credentials for email notifications

## 2. Local Development Setup

```bash
# 1. Copy environment template and populate random secrets
cp .env.example .env

# 2. Install dependencies & build shared package
npm install
npm run build:shared

# 3. Start PostgreSQL 16 (port 5435) and Redis 7 (port 6381)
docker compose up -d
# Optional S3-compatible MinIO (ports 9000 / 9001):
# docker compose --profile storage up -d

# 4. Run Prisma migrations & apply PostgreSQL RLS policies
npm exec --workspace=@sentinel/api -- prisma generate
npm exec --workspace=@sentinel/api -- prisma migrate deploy
# Apply RLS policies (Linux/macOS):
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/prisma/rls_policies.sql
# Apply RLS policies (Windows PowerShell with Docker):
Get-Content -Raw apps\api\prisma\rls_policies.sql | docker exec -i launchpixel-sentinel-postgres psql -U sentinel -d sentinel -v ON_ERROR_STOP=1

# 5. Seed development DEMO DATA (NEVER run in production!)
npm run db:seed

# 6. Start all services (API :4000, BullMQ Worker, Web :5173, Controlled Demo Target :4100)
npm run dev
```

Or run individually:
- API Server: `npm run dev:api`
- BullMQ Worker: `npm run dev:worker`
- Frontend Vite SPA: `npm run dev:web`
- Controlled Demo Target: `npm run dev:demo`

## 3. Production Hardening & Rollout
1. **Database Role Isolation (RLS Enforcement):**
   Create a non-superuser role without `BYPASSRLS` for the API runtime `DATABASE_URL`, keeping `DATABASE_ADMIN_URL` strictly for CI migrations:
   ```sql
   CREATE ROLE sentinel_app LOGIN PASSWORD '<strong-random-password>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
   GRANT USAGE ON SCHEMA public TO sentinel_app;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sentinel_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sentinel_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sentinel_app;
   ```
   *(Verified live in dev: RLS blocks cross-tenant rows when queried by a `NOSUPERUSER NOBYPASSRLS` role.)*
2. **Environment Secrets (via Vault / Secrets Manager):**
   - `NODE_ENV=production`
   - `COOKIE_SECURE=true`
   - `TRUST_PROXY=true`
   - `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false` *(startup aborts if `true` in production)*
   - Strong random `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and 32-byte hex `ENCRYPTION_KEY`
   - `STORAGE_PROVIDER=s3` with private bucket, versioning enabled, and public access blocked *(in local dev mode, relative `LOCAL_STORAGE_DIR` always resolves against `apps/api/.storage/evidence`)*
3. **Build Artifacts & Runtime Processes:**
   ```bash
   npm run build
   node apps/api/dist/server.js       # API process (:4000)
   node apps/api/dist/worker.js       # BullMQ Worker process
   # Serve apps/web/dist via CDN / Nginx with SPA fallback and /api reverse proxy
   ```
4. **TLS & Reverse Proxy Example (Nginx):**
   ```nginx
   server {
     listen 443 ssl http2;
     server_name sentinel.launchpixel.example;

     add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
     client_max_body_size 5m;

     location /api/ {
       proxy_pass http://127.0.0.1:4000/api/;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }

     location / {
       root /var/www/sentinel-web;
       try_files $uri $uri/ /index.html;
     }
   }
   ```
5. **Backups & Restore Drill:**
   ```bash
   pg_dump -Fc "$DATABASE_ADMIN_URL" > sentinel-backup-$(date +%F).dump
   pg_restore --clean --if-exists -d "$DATABASE_ADMIN_URL" sentinel-backup-YYYY-MM-DD.dump
   ```
   *(Custom-format `pg_dump` verified against `launchpixel-sentinel-postgres`.)* Test restores into an isolated staging DB quarterly and verify evidence object versioning / SHA-256 digests match database records.
6. **Observability:** Monitor `/api/health`, BullMQ failed-job counts (`BackgroundJob` table & Monitoring UI), structured JSON `pino` logs, Chromium worker memory/CPU, and TLS certificate expiration of the platform domain itself.
7. **Dependency Upgrades Before Cutover:** Review open advisories in [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md) (especially upgrading `nodemailer` before enabling `SMTP_ENABLED=true`).
