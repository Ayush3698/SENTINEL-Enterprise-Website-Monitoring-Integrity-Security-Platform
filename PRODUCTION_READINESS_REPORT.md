# SENTINEL — Production Readiness Report

**Assessment Date:** 2026-12-25  
**Workspace State:** Clean, empty operational database (`0` rows across all 36 operational tables), no demo credentials, ready for local real-data onboarding.

## 1. Verdict

- **Clean & ready for local real-data onboarding / internal pilot setup:** **YES.** All demo data is purged, `admin:bootstrap` works, domain ownership verification blocks unverified scans (`403 DOMAIN_UNVERIFIED`), empty states render cleanly with zero fake metrics, and **47/47** automated tests + all production builds pass.
- **Ready for public / multi-customer production deployment:** **NO (BLOCKED).** Do **not** cut over to external production until the open **High** dependency advisories (`cheerio@1.2.0` tree and `prisma@6.19.3` CLI tooling) and the mandatory production infrastructure/security prerequisites listed below are resolved or formally risk-accepted.

## 2. Production Blockers (Must Resolve Before Public Launch)

1. **Open High Dependency Advisories (`12 high, 1 moderate, 0 critical`):**
   - `cheerio@1.2.0` dependency tree (HTML parsing in scanner): **8 high + 1 moderate** (ReDoS/DoS/stack-overflow on adversarial HTML). See `SECURITY_AUDIT_REPORT.md` for exact GHSAs, mitigations, and options.
   - `prisma@6.19.3` CLI tooling (`@prisma/config` → `deepmerge-ts`, `effect`): **3 high** (CLI/config tooling, not imported by runtime API `@prisma/client`; fix requires major Prisma 6 → 8 migration).
2. **Database Least-Privilege Role & `withTenantContext()` Wiring:**
   - Local development connects as PostgreSQL role `sentinel`. Production **must** create a dedicated `NOSUPERUSER NOBYPASSRLS` role (`sentinel_app`) for `DATABASE_URL` and wire `withTenantContext()` around every tenant-scoped Prisma query so PostgreSQL RLS enforces defence-in-depth automatically (currently verified via a temporary `NOBYPASSRLS` test role, not yet wired across all route handlers).
3. **Production Secrets, TLS & Reverse Proxy:**
   - Generate unique random secrets for `JWT_ACCESS_SECRET` (≥ 64 hex chars), `JWT_REFRESH_SECRET` (distinct, ≥ 64 hex chars), `ENCRYPTION_KEY` (32-byte hex), `POSTGRES_PASSWORD`, and `REDIS_PASSWORD` in a secret manager.
   - Set `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false`, and exact production `CORS_ORIGINS` / `APP_URL` / `API_URL`.
   - Terminate HTTPS at a hardened reverse proxy (Nginx / Caddy / Cloud ALB) with strict security headers and rate limiting.
4. **Network Egress Isolation for Scanner Workers:**
   - Run the BullMQ worker (`apps/api/dist/worker.js`) inside an egress-restricted subnet/firewall blocking RFC1918, loopback, link-local, and cloud metadata (`169.254.169.254`) in addition to application-level SSRF checks.
5. **External OAuth Callback & CSRF State (before enabling GA4/GSC):**
   - `apps/api/src/modules/insights/insights.routes.ts` currently implements `/oauth/start` only. Before turning on live Google Analytics 4 or Search Console, add `/oauth/callback`, cryptographically random `state` CSRF validation, encrypted token storage/refresh, and a scheduled sync worker.
6. **Private Object Storage & Backups:**
   - Switch from `STORAGE_PROVIDER=local` to a private encrypted S3-compatible bucket (`STORAGE_PROVIDER=s3`) with versioning and lifecycle retention.
   - Configure automated binary-safe PostgreSQL backups (`pg_dump -Fc -f <file>`, never PowerShell `>` redirection) and verify periodic restore drills.

## 3. Environment Variables & External Credentials Required

| Group | Variables | Required When |
| --- | --- | --- |
| Core Runtime | `NODE_ENV`, `APP_URL`, `API_URL`, `API_PORT`, `TRUST_PROXY`, `CORS_ORIGINS` | Always (production) |
| Database | `DATABASE_URL` (`sentinel_app` `NOBYPASSRLS`), `DATABASE_ADMIN_URL` (migrations), `POSTGRES_PASSWORD`, `ENABLE_RLS_CONTEXT=true` | Always |
| Redis / BullMQ | `REDIS_URL`, `REDIS_PASSWORD` | Always |
| Auth & Crypto | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `COOKIE_SECURE=true`, `COOKIE_DOMAIN` | Always |
| Scanner Safety | `SCANNER_KILL_SWITCH=false`, `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false`, `SCANNER_USER_AGENT`, `SCANNER_SECONDARY_PROBE_URL` (optional) | Always (prod) |
| Object Storage | `STORAGE_PROVIDER=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Production evidence vault |
| Email / SMTP | `SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Password reset, invites & email alerts |
| PageSpeed / CrUX | `PAGESPEED_API_KEY` | Live Module 8 performance snapshots |
| Google OAuth (GA4 & GSC) | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GSC_OAUTH_REDIRECT_URI` | Live Modules 9 & 10 (after adding `/oauth/callback` + `state`) |
| Blockchain (Testnet) | `BLOCKCHAIN_ENABLED=true`, `BLOCKCHAIN_NETWORK`, `BLOCKCHAIN_CHAIN_ID`, `BLOCKCHAIN_RPC_URL`, `BLOCKCHAIN_CONTRACT_ADDRESS`, `BLOCKCHAIN_PUBLISHER_PRIVATE_KEY`, `BLOCKCHAIN_EXPLORER_BASE_URL` | On-chain Merkle anchoring (Polygon Amoy) |
| Frontend Build | `VITE_API_BASE_URL` | Build-time `@sentinel/web` config |

## 4. DNS & Domain Configuration Checklist
1. DNS `A`/`AAAA`/`CNAME` records pointing your frontend domain (`APP_URL`) and API domain (`API_URL`) to your TLS-terminating reverse proxy.
2. SPF, DKIM, and DMARC records for the `SMTP_FROM` sending domain before enabling SMTP alerts.
3. For each customer website onboarded: the customer adds the generated TXT record `_sentinel-verify.<domain>` with the exact `sentinel-verify=<token>` value shown in SENTINEL before monitoring or scanning is approved.

## 5. Checks That Could Not Be Performed Locally
- Live Polygon Amoy contract deployment and on-chain anchor verification.
- Live AWS S3 / MinIO upload, encryption-at-rest, and bucket-policy audit.
- Live PageSpeed Insights / CrUX, GA4, and Search Console API syncs.
- Live SMTP delivery and bounce/SPF/DKIM verification.
- Load testing at 50–500 monitored websites and failover/recovery drills.
- Independent third-party penetration test / OWASP ASVS Level 2 assessment.

## 6. Exact Steps to Start Using SENTINEL Locally with Real Data
1. Keep PostgreSQL and Redis running (`docker compose up -d` if stopped).
2. Create your real first organization and `PLATFORM_ADMIN` account (choose a strong unique password, never a weak/default password):
   ```powershell
   $env:BOOTSTRAP_ORG_NAME="LaunchPixel"
   $env:BOOTSTRAP_ADMIN_NAME="Your Name"
   $env:BOOTSTRAP_ADMIN_EMAIL="you@yourdomain.com"
   $env:BOOTSTRAP_ADMIN_PASSWORD="<strong-unique-password>"
   npm run admin:bootstrap
   ```
   Clear `$env:BOOTSTRAP_ADMIN_PASSWORD` from your shell immediately after completion.
3. Log in at `http://localhost:5173/login`, open **Settings**, and **enroll TOTP MFA** (save backup codes offline).
4. Create your first real client in **Clients**.
5. Register your first authorized domain in **Websites**.
6. Publish the generated `_sentinel-verify.<domain>` DNS TXT record, click **Verify DNS TXT**, and approve the monitoring scope.
7. Only after ownership verification and explicit customer authorization should recurring HTTP/TLS/DNS checks and Playwright baseline scans be enabled.
8. Keep `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false` and do not run `npm run db:seed` against your real database.
