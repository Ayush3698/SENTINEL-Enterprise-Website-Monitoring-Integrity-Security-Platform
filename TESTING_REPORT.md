# SENTINEL — Testing & Verification Report

**Run Date:** 2026-12-25 (Final Cleanup, Dependency Upgrade & Empty-Workspace Verification)  
**Environment:** Windows, Node.js, PostgreSQL 16 (`127.0.0.1:5435`), Redis 7 (`127.0.0.1:6381`), Google Chrome via `playwright-core`.

> **Note:** Automated tests ran against a temporary seeded test state and controlled local demo target (`ALLOW_DEMO_SEED=true`), followed by a full cleanup purge and live empty-workspace verification. All 36 operational PostgreSQL tables were re-verified at `0` rows after testing.

## 1. Builds, Type Checks & Schema Validation

| Check | Command | Result |
| --- | --- | --- |
| Prisma Schema Validation | `prisma validate` | **PASS** |
| Prisma Migration Status | `prisma migrate status` | **PASS** (`20261225074803_init` up to date) |
| Shared build (`zod@4.6.7`) | `npm run build --workspace=@sentinel/shared` | **PASS** (`exit 0`) |
| API TypeScript build (`nodemailer@11.2.0`, `bullmq@5.81.6`, `cheerio@1.2.0`, `zod@4.6.7`) | `npm run build --workspace=@sentinel/api` | **PASS** (`exit 0`) |
| Web TypeScript + Vite production build (rebuilt after `ClientsPage`/`WebsitesPage` fixes) | `npm run build --workspace=@sentinel/web` | **PASS** (`exit 0` — 2,096 modules, `dist/assets/index-Si8-hB5Y.js` 861.89 kB) |
| Production bundle secret/demo scan (`apps/web/dist`) | Static scan | **PASS** (`0` secrets or demo credentials) |
| Solidity compile (`solc 0.8.24`) | `npx hardhat compile` | **PASS** (`exit 0`) |
| Clean-state PostgreSQL backup | `pg_dump -f` + `docker cp` + `pg_restore --list` | **PASS** (`exit 0`, 152,362 bytes, 359 TOC entries) |
| PostgreSQL RLS isolation test | Temporary `NOSUPERUSER NOBYPASSRLS` role | **PASS** (`empty_ctx=0`, `acme_rows=5`, `northstar_rows=2`) |

## 2. Hardening Guard Verification

| Check | Scenarios Tested | Result |
| --- | --- | --- |
| Production env validator (`apps/api/dist/config/env.js`) | 7 invalid `NODE_ENV=production` configs (default dev JWT secrets, matching access/refresh secrets, default `ENCRYPTION_KEY`, default dev DB password, default dev Redis password, `SCANNER_ALLOW_LOCAL_DEMO_TARGET=true`, `COOKIE_SECURE=false`) + 1 valid config | **PASS** (7 rejected with `exit 1`, valid passed with `exit 0`) |
| Seed script production guard (`apps/api/prisma/seed.ts`) | `NODE_ENV=production` with `ALLOW_DEMO_SEED=true`; default run without `ALLOW_DEMO_SEED=true` | **PASS** (both refused with `exit 1`) |
| CLI admin bootstrap (`npm run admin:bootstrap`) | Weak password; strong password creation; duplicate bootstrap attempt | **PASS** (weak `exit 1`, create `exit 0`, duplicate `exit 1`) |
| API health endpoint | `GET http://127.0.0.1:4000/api/health` | **PASS** (`200 OK`, `database: connected`) |

## 3. Automated Test Suites (**47 / 47 Passed** — post-upgrade)

All JavaScript/TypeScript test suites were re-executed under **Vitest 5.1.2**, **Zod 4.6.7**, **BullMQ 5.81.6**, **Cheerio 1.2.0**, and **Nodemailer 11.2.0**:

### A. `@sentinel/shared` — `vitest run` (**3 / 3 Passed**, 2.74s)
- Deterministic canonical JSON ordering (`canonicalizeJson`) — **PASS**
- Domain-separated Merkle tree build/proof verification (leaf counts `[1, 2, 3, 4, 5, 7]`) + tamper rejection — **PASS**
- RBAC matrix invariants — **PASS**

### B. `@sentinel/api` — `vitest run` (**43 / 43 Passed**, 20.59s)
Includes the previous 41 tests plus **2 new security regression tests**:
1. **SSRF Prevention & Scanner Safety (25 tests) — PASS**
   - Private/loopback/link-local/CGNAT/reserved IPv4, IPv6, IPv4-mapped IPv6, cloud metadata (`169.254.169.254`), internal ports, disallowed schemes, embedded credentials, DNS rebinding, and domain-scope escapes.
2. **Authentication, CSRF & Refresh Rotation (3 tests) — PASS**
   - Unauthenticated `401`, invalid password `401`, CSRF check on `/api/auth/refresh` (`403`), rotation (`200`), token-family reuse revocation (`401`).
3. **Multi-Tenant Isolation & RBAC Negative Tests (2 tests) — PASS**
   - Cross-tenant `?organizationId`, website/incident/evidence IDOR (`403`), Client Viewer mutations & audit reads (`403`).
4. **Domain Ownership Verification Gate (1 test) — PASS**
   - Unverified (`PENDING`) site blocked from monitoring & scanning (`403 DOMAIN_UNVERIFIED`).
5. **Evidence Integrity, Merkle Proofs, Encryption & PDF Reports (4 tests) — PASS**
   - Live SHA-256 recomputation, Merkle proof validation, tamper rejection, PDF generation/download/audit, cross-tenant denial (`403`), AES-256-GCM roundtrip.
6. **Live Playwright Change-Detection Engine (1 test) — PASS**
   - Headless Chrome rendered controlled local demo target (`usedPlaywright = t` for baseline, `script-injected`, and `header-removed`).
7. **Incident Lifecycle, Note Isolation, Host Validation & CSV (5 tests) — PASS**
   - Incident lifecycle (`OPEN → ACKNOWLEDGED → INVESTIGATING → RESOLVED → REOPENED`), internal notes stripped from Client Admin reads, `primaryUrl`/`domain` host mismatch rejection (`403 SSRF_BLOCKED`), cross-tenant `clientId` invite rejection (`400`), formula-safe CSV export & `401` guards.
8. **New Security Regression Tests (2 tests) — PASS**
   - Agency-only restriction on `GET /api/settings/integrations` (`403` for clients) + foreign-origin CORS rejection (`403 CORS_DENIED`).
   - Cross-tenant `websiteId` rejection on `POST /api/reports/generate` (`400`) + cross-tenant `findingIds` filtering on `POST /api/incidents`.

### C. `@sentinel/contracts` — `hardhat test` (**1 / 1 Passed**, 1s)
- `SentinelEvidenceRegistry`: unauthorized publisher revert, authorized anchor + event emission, `verifyRoot`, duplicate Merkle root & `batchRef` prevention, publisher revocation.

## 4. Live Chrome Verification — Clean Empty Workspace (`verify_empty_workspace.mjs`)

Executed against the rebuilt web bundle (`:5173`), compiled API (`:4000`), and a temporary bootstrapped `PLATFORM_ADMIN` account (purged cleanly afterwards):

| Check | Result |
| --- | --- |
| Unauthenticated redirect to `/login` | **PASS** (`unauthRedirectOk: true`) |
| Login page free of demo creds / quick-fill buttons | **PASS** (`loginPageClean: true`) |
| Admin login flow | **PASS** (`loginOk: true`) |
| Empty Overview (onboarding guidance, no fake metrics) | **PASS** (`emptyOverviewClean: true`) |
| No `DEMO DATA` badge on empty workspace | **PASS** (`emptyDemoBadgeAbsent: true`) |
| Agency routes (`/`, `/portfolio`, `/websites`, `/clients`, `/monitoring`, `/security`, `/findings`, `/incidents`, `/evidence`, `/blockchain`, `/performance`, `/analytics`, `/search-console`, `/seo`, `/reports`, `/notifications`, `/users`, `/integrations`, `/audit`, `/settings`) | **20 / 20 PASS** |
| No demo text across all 20 routes | **PASS** (`noDemoTextAnywhere: true`) |
| Create client via UI modal | **PASS** (`clientCreateOk: true`) |
| Register website via UI modal & display DNS TXT challenge | **PASS** (`websiteRegisterOk: true`, visually confirmed in screenshot `04-onboarding-verification.png`) |
| Unverified website scan blocked | **PASS** (`unverifiedScanBlocked: true` — intentional `403` on `/api/monitoring/websites/:id/check-availability`) |
| Logout flow | **PASS** (`logoutOk: true`) |
| Uncaught page errors | **`0`** |
| Unexpected failed API requests | **`0`** (only failed request was the intentional `403` on `/check-availability`; 3 expected pre-login `401` console logs occurred on initial unauthenticated `/` probe before redirect to `/login`) |

> **Gap noted transparently:** Client Portal routes (`/portal` through `/portal/account`) were verified **8/8 PASS** during the prior seeded-session Chrome run, **not** re-clicked interactively during the empty-workspace run because the clean workspace contains zero client users (tenant isolation & Client Viewer RBAC remain covered by the 43 API tests).

## 5. Checks Not Executed / Out of Scope in This Environment
- Live Polygon Amoy testnet transaction & contract deployment (no RPC key / funded wallet configured).
- Live AWS S3 / MinIO upload & presigned URL roundtrip (`STORAGE_PROVIDER=local`).
- Live Google PageSpeed Insights / CrUX, GA4 Data API, and Search Console OAuth callback & sync (no API keys / OAuth client credentials; `/oauth/callback` not yet implemented).
- Live SMTP email delivery (`SMTP_ENABLED=false`).
- Load / soak testing at 50–500 monitored websites.
- Accredited third-party penetration test / OWASP ASVS formal audit.
