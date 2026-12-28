# SENTINEL — Security Audit Report

**Audit Date:** 2026-12-25 (Final Cleanup, Dependency Upgrade & Hardening Pass)  
**Scope:** Full monorepo (`packages/shared`, `apps/api`, `apps/web`, `contracts`, `docker-compose.yml`, PostgreSQL 16 + RLS, Redis 7 / BullMQ, `apps/api/.storage/evidence`, `apps/web/dist`, `npm audit`, live empty-workspace browser verification).  
**Important Note:** This is an engineering security audit backed by code review, automated tests, database checks, static bundle scans, and `npm audit` output — **not** an accredited third-party penetration test or formal certification.

## 1. Overall Verdict

- **Clean local onboarding safety:** **PASS** (zero demo accounts/data, `admin:bootstrap` enforced, `seed.ts` production-guarded, unverified domains blocked with `403 DOMAIN_UNVERIFIED`, production bundle secret scan clean).
- **Public production security gate:** **DO NOT DEPLOY YET.** **`12` High and `1` Moderate** dependency advisories remain open (`cheerio@1.2.0` tree + `prisma@6.19.3` CLI tooling), alongside required production cutover items (`sentinel_app` `NOBYPASSRLS` DB role + full `withTenantContext()` wiring, OAuth `/oauth/callback` + CSRF `state`, TLS reverse proxy, secret rotation, and egress-restricted worker subnet).

## 2. Control Area Summary

| Category | Status | Evidence |
| --- | --- | --- |
| Authentication, Cookies, CSRF & MFA | **HARDENED & VERIFIED** | Argon2id, 15m JWTs, double-submit CSRF on `/api/auth/refresh` (`403` without), refresh rotation & family reuse revocation (`401`), lockout (6 failures, incl. `/api/auth/mfa/verify`), TOTP MFA + hashed backup codes, demo creds removed from `LoginPage.tsx`. |
| Multi-Tenant Isolation, RBAC & CORS | **HARDENED & VERIFIED** | Negative IDOR tests (`403`), Client Viewer restrictions (`403`), internal agency notes stripped from client reads, cross-tenant `clientId` invite check (`400`), cross-tenant `websiteId`/`clientId` report check (`400`), cross-tenant `findingIds` incident filter, agency-only `/api/settings/integrations` & `/demo-target/state`, user-scoped `mark-all-read`, foreign-origin CORS rejected (`403 CORS_DENIED`). |
| PostgreSQL Row-Level Security | **PARTIAL (POLICY VERIFIED)** | RLS enabled on **24/24** tenant tables and verified live with a temporary `NOSUPERUSER NOBYPASSRLS` role (`empty_ctx=0`, `acme_rows=5`, `northstar_rows=2`). **Gap:** API still runs as dev role `sentinel` until prod creates `sentinel_app` (`NOBYPASSRLS`) and wires `withTenantContext()` across tenant-scoped routes. |
| Scanner Safety & SSRF Prevention | **HARDENED & VERIFIED** | 25/25 negative SSRF tests pass (IPv4/IPv6/mapped-IPv6 private, loopback, link-local, CGNAT, cloud metadata `169.254.169.254`, ports, schemes, DNS rebinding, domain-scope escape). Playwright sub-requests routed through `validateOutboundUrl()`. Unverified domains blocked (`403 DOMAIN_UNVERIFIED`). `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false` in `.env` and hard-blocked when `NODE_ENV=production`. |
| Evidence Storage & Crypto | **VERIFIED** | AES-256-GCM encrypted objects; canonical `import.meta.url` path (`apps/api/.storage/evidence`, currently `0` files); live SHA-256 recalculation & Merkle proofs pass; integrity check header returned. |
| Secrets, Prod Env Validation & Seed Guards | **VERIFIED** | `apps/api/dist/config/env.js` rejected 7/7 invalid `NODE_ENV=production` configs (`exit 1`) and accepted valid config (`exit 0`). `seed.ts` refuses `NODE_ENV=production` even with `ALLOW_DEMO_SEED=true` (`exit 1`). `apps/web/dist` scan: `0` secrets or demo credentials. |
| Smart Contract (`SentinelEvidenceRegistry.sol`) | **COMPILED & TESTED** | `solc 0.8.24`, Hardhat `1/1` passing; constructor event order & deduplication fixed. Live Polygon Amoy tx unconfigured (`BLOCKCHAIN_ENABLED=false`). |
| Infrastructure (`docker-compose.yml`) | **VERIFIED (LOCAL DEV)** | PostgreSQL (`5435`), Redis (`6381`, `--requirepass`), and optional MinIO profile (`9000`/`9001`) are bound strictly to `127.0.0.1` — not exposed on `0.0.0.0`. |
| Dependency Audit (`npm audit`) | **OPEN HIGH FINDINGS** | **ALL & PROD:** `0 critical, 12 high, 1 moderate (13 total)`. Reduced from `2 critical, 14 high, 5 moderate (21 total)`. See Section 4. |

## 3. Findings Discovered & Remediated

| Severity | Finding | Remediation & Verification |
| --- | --- | --- |
| **Critical** | Dev-only `vitest` / `tinypool` advisories (2) | Upgraded `vitest@5.1.2` across `@sentinel/shared`, `@sentinel/api`, `@sentinel/web`; `47/47` tests pass. |
| **High** | `nodemailer@6.10.0` SMTP command injection / domain interpretation | Upgraded to `nodemailer@11.2.0` + `@types/nodemailer@8.0.2` (`emailService.ts` type import updated). `SMTP_ENABLED=false` remains default. |
| **High** | `zod@3.24.2` memory exhaustion (`GHSA-mrhx-c7xc-m3w5`) | Upgraded to `zod@4.6.7` across `@sentinel/shared`, `@sentinel/api`, `@sentinel/web`; `errorHandler.ts` updated for Zod 4 `ParsedQs` typing. Builds & tests pass. |
| **High** | Playwright sub-request SSRF gap (`scanner.engine.ts`) | Routed every `http:`/`https:` sub-request through `validateOutboundUrl()`, blocked non-HTTP(S) schemes (except `data:` / `about:blank`), scoped `allowDemoTarget` solely to the demo host. |
| **High** | Split-brain local evidence storage path (`storageService.ts`) | Anchored relative `LOCAL_STORAGE_DIR` to `apps/api` root via `import.meta.url`. |
| **Medium** | `bullmq` / `cron-parser` / `semver` DoS advisories (3 moderate) | Upgraded `bullmq@5.81.6` and added root `package.json` `overrides` (`cron-parser@5.12.0`, `semver@7.8.6`). |
| **Medium** | Permissive/missing CORS denial error (`app.ts`) | Foreign origins now explicitly throw `AppError(403, 'CORS_DENIED', ...)`; covered by regression test. |
| **Medium** | Integrations & demo-target state endpoints accessible outside agency staff (`settings.routes.ts`) | Restricted `GET /api/settings/integrations` (`CLIENTS_READ` + `req.auth.isAgency`) and `GET /api/settings/demo-target/state` (`req.auth.isAgency`); covered by regression test. |
| **Medium** | Unscoped `mark-all-read` notifications (`notifications.routes.ts`) | Scoped to caller's own or broadcast notifications (`OR: [{ userId: auth.userId }, { userId: null }]`). |
| **Medium** | Missing cross-tenant entity ownership checks (`incidents.routes.ts`, `reports.routes.ts`, `users.routes.ts`) | Validated `findingIds` belong to `website.organizationId`, `websiteId`/`clientId` on report generation belong to `targetOrgId` (`400`), and invite `clientId` belongs to `organizationId` (`400`). Covered by regression tests. |
| **Medium** | MFA verify brute-force gap & deactivated invite acceptance (`auth.routes.ts`) | Enforced `lockedUntil`, `failedLoginCount`, `LoginHistory` on `/api/auth/mfa/verify`; blocked deactivated users on `/api/auth/accept-invite` (`403`) with audit log. |
| **Medium** | `domain` vs `primaryUrl` host mismatch on registration (`websites.routes.ts`) | Enforced `assertMatchesAllowedDomain()` (`403 SSRF_BLOCKED`). |
| **Medium** | Weak production env validation (`env.ts`) | Hard-fails `NODE_ENV=production` on default JWT secrets, identical access/refresh secrets, default `ENCRYPTION_KEY`, default DB/Redis passwords, `SCANNER_ALLOW_LOCAL_DEMO_TARGET=true`, or `COOKIE_SECURE=false`. |
| **Medium** | Hardcoded demo credentials on `/login` (`LoginPage.tsx`) | Removed all demo emails, passwords, and `DEV ONLY` quick-fill buttons. |
| **Low** | Dishonest DB-only blockchain `VERIFIED` state (`blockchain.service.ts`) | Added explicit `verificationMode` (`ON_CHAIN_CONFIRMED` / `DB_RECORD_ONLY_RPC_UNCONFIGURED` / `LOCAL_MERKLE_ONLY`). |
| **Low** | BullMQ stale scheduler retention (`queues.ts`) | Added scheduler reconciliation removing jobs for disabled, revoked, or deleted websites. |
| **Low** | Availability HTTP 4xx treated as `OPERATIONAL` (`monitoring.engine.ts`) | Transitions health to `DEGRADED`. |
| **Low** | Solidity constructor event order (`SentinelEvidenceRegistry.sol`) | Sets `authorizedPublishers[msg.sender] = true` before emitting `PublisherUpdated` and deduplicates event. |

## 4. Remaining Open Findings (Unresolved)

### A. Open Dependency Advisories (`npm audit` & `npm audit --omit=dev` — identical totals)

**Totals:** `0 critical`, **`12 high`**, **`1 moderate`** (`13` total — down from `21` total / `18` prod).

| Severity | Package Tree | Advisories (GHSA / CVSS) | Runtime Exposure & Mitigation | Why Unresolved |
| --- | --- | --- | --- | --- |
| **High** (8 pkg entries) + **Moderate** (1 pkg entry) | `cheerio@1.2.0` → `cheerio-select`, `domutils`, `htmlparser2`, `parse5`, `parse5-htmlparser2-tree-adapter`, `parse5-parser-stream`, `css-select`, `css-what` (Moderate) | `domutils`: `GHSA-42h4-gpjh-8xhf` (High 7.5), `GHSA-67qx-9g9r-35qr` (High 7.5), `GHSA-qx47-vpjg-465w` / `GHSA-f3vc-4w2g-4762` / `GHSA-5pwf-qwq7-cwxj` / `GHSA-pvqx-4ghw-x6gp` (Mod 5.3); `parse5`: `GHSA-wp8c-jm64-5g84` (High 7.5); `css-what`: `GHSA-4x64-245j-54h4` / `GHSA-2xp8-p559-r942` / `GHSA-9j36-46c5-8qff` (Mod 5.3) | **Direct runtime exposure** when scanner parses HTML from monitored websites (DoS/CPU/stack exhaustion on malformed/deeply nested HTML). **Mitigated partially** by verified-domain-only scanning, `SCANNER_MAX_RESPONSE_BYTES=5MB`, and timeouts — **not** eliminated without parser upgrade/replacement. | `cheerio@1.2.0` is the latest release on npm. `npm audit` suggests a breaking downgrade to `0.22.0`; patched transitive majors (`parse5@8.x`, `domutils@4.x`, `htmlparser2@12.x`, `css-select@7.x`, `css-what@8.x`) are incompatible with `cheerio@1.2.0` ranges. Requires either upstream `cheerio` release or replacing `cheerio` with an alternative parser. |
| **High** (3 pkg entries) | `prisma@6.19.3` → `@prisma/config` → `deepmerge-ts`, `effect` | `deepmerge-ts`: `GHSA-ggr8-5vv4-36mx` (High, stack exhaustion `<8.0.0`); `effect`: `GHSA-7589-6fvf-x4pw` (High, ReDoS `<=3.22.0`) | **CLI / build-time tooling only** (`prisma` is listed in `devDependencies`; runtime API imports only `@prisma/client`). `npm` flags it under `--omit=dev` due to workspace/peer metadata. | Fix requires a breaking major migration from Prisma 6 to Prisma 8 (high risk of schema/client incompatibility). Plan as a dedicated staging upgrade PR. |

### B. Open Architectural / Code Findings

| Severity | Finding | Current State & Required Action |
| --- | --- | --- |
| **High** (Prod Gate) | API connects as dev superuser role (`sentinel`) | RLS policies are active on 24 tables, but superuser/owner bypasses RLS. Create `sentinel_app` (`NOSUPERUSER NOBYPASSRLS`) for production `DATABASE_URL` and wrap tenant-scoped Prisma calls in `withTenantContext()`. |
| **Medium** | GA4 & GSC OAuth missing `/oauth/callback` & CSRF `state` (`apps/api/src/modules/insights/insights.routes.ts`) | `/oauth/start` builds a Google auth URL without a `state` parameter, and no `/oauth/callback` handler exists yet. Implement `state` CSRF protection, token exchange, encryption, and sync worker before enabling real Google OAuth. |
| **Medium** | Pre-cleanup database dump corrupted (`backups/sentinel-pre-cleanup-20261225-201939.dump`) | PowerShell 5.1 `>` wrote UTF-16LE (`FF-FE`). Preserved untouched; clean-state replacement `backups/sentinel-clean-verified-20261225.dump` verified valid (`pg_restore --list` exit `0`). |
| **Low** | Login user-enumeration timing difference (`apps/api/src/modules/auth/auth.routes.ts:169-174`) | Non-existent/inactive accounts return `401` immediately without executing `verifyPassword`. Consider verifying against a constant dummy Argon2id hash to equalize response latency. |
| **Low** | No mandatory MFA enforcement flag for `PLATFORM_ADMIN` / `OPERATOR` | TOTP enrollment works, but login does not force enrollment before accessing admin routes. Enforce MFA requirement in production policy. |
| **Informational** | Frontend single JS bundle chunk size warning (`861.89 kB`) | Vite emits a chunk-size advisory; consider route-based dynamic imports for performance polish. |
| **Informational** | Local development uses `COOKIE_SECURE=false`, `STORAGE_PROVIDER=local`, `TRUST_PROXY=false` | Acceptable strictly on `127.0.0.1` local dev; `env.ts` rejects `COOKIE_SECURE=false` in `NODE_ENV=production`. |
