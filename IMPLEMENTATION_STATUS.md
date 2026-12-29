# SENTINEL — Implementation Status

**Last Updated:** 2026-12-25  
**Project Phase:** Feature Development Complete, Demo Data Purged, Clean Onboarding Verified (Pending Dependency Remediation & Production Cutover Prerequisites)

## Classification Legend
- **Completed and verified** — Implemented end-to-end, backed by PostgreSQL/API/UI, and verified by automated tests and/or live Chrome interaction.
- **Implemented but not fully verified** — Implemented in code; requires additional runtime/load/staging validation beyond local dev.
- **Partially implemented** — Core capability works; specific secondary workflows remain to be completed.
- **Not implemented** — Intentionally deferred or out of MVP scope.
- **Blocked by external credentials or configuration** — Interface, persistence, and error handling implemented honestly; live external service calls require real credentials/keys/wallet.

## Feature Matrix

| Module / Capability | Status | Evidence & Notes |
| --- | --- | --- |
| Workspace, Monorepo & Build Pipeline | **Completed and verified** | `@sentinel/shared`, `@sentinel/api`, `@sentinel/web`, `contracts` build cleanly (`exit 0`). |
| Clean Database & Demo Data Removal | **Completed and verified** | All 36 operational tables = `0` rows; `Role=4`, `Permission=36`, `RolePermission=75`, `_prisma_migrations=1` preserved; `apps/api/.storage/evidence` = `0` files; Redis cleared of demo jobs. See `FINAL_CLEANUP_REPORT.md`. |
| Secure First-Admin Bootstrap (`admin:bootstrap`) | **Completed and verified** | Weak password rejected (`exit 1`), strong creation succeeded (`exit 0`), duplicate blocked (`exit 1`). `seed.ts` refuses `NODE_ENV=production` and requires `ALLOW_DEMO_SEED=true`. |
| Production Env Validation (`env.ts`) | **Completed and verified** | 7 invalid prod configurations rejected (`exit 1`), valid config accepted (`exit 0`). |
| PostgreSQL 16 + Prisma Schema & Migrations | **Completed and verified** | `prisma validate` valid, migration `20261225074803_init` up to date, 40 tables present, binary-safe clean backup verified (`pg_restore --list` exit `0`). |
| PostgreSQL Row-Level Security (RLS) | **Partially implemented** | RLS enabled on 24/24 tables and verified with a temporary `NOBYPASSRLS` role (`empty_ctx=0`, `acme_rows=5`, `northstar_rows=2`). **Remaining:** production must switch `DATABASE_URL` to a `NOSUPERUSER NOBYPASSRLS` role (`sentinel_app`) and wire `withTenantContext()` across tenant-scoped route queries. |
| Authentication, Cookies, CSRF & Refresh Rotation | **Completed and verified** | Argon2id, 15m JWTs, double-submit CSRF on `/api/auth/refresh`, refresh rotation & family reuse revocation, lockout & `LoginHistory`, hardcoded demo creds removed from `LoginPage.tsx`. |
| TOTP MFA Enrollment & Verification | **Completed and verified** | QR enrollment, AES-256-GCM secret encryption, 8 hashed backup codes, `/api/auth/mfa/verify` lockout & failure counting. |
| Multi-Tenant RBAC, CORS & Cross-Tenant Guards | **Completed and verified** | 4 roles; IDOR/hijack tests return `403`; foreign CORS returns `403 CORS_DENIED`; `/api/settings/integrations` agency-only; `mark-all-read` user-scoped; cross-tenant `findingIds`/`websiteId`/`clientId` checks enforced. |
| Portfolio Overview & Charts (Module 1) | **Completed and verified** | PostgreSQL-backed KPIs, clean empty-state onboarding view (`0` fake metrics, no `DEMO DATA` badge), and 5 Recharts visualizations verified when populated. |
| Client & Website Management (Module 2) | **Completed and verified** | Fixed optional empty email validation & `slugTouched` bug (`ClientsPage.tsx`, `WebsitesPage.tsx`); create client + register website verified in live empty-workspace Chrome test. |
| Domain Ownership DNS TXT Verification (Module 3) | **Completed and verified** | Token generation, DNS TXT lookup, expiry, revocation, scope approval; unverified sites blocked (`403 DOMAIN_UNVERIFIED`) verified via API and live UI. |
| Availability, DNS & TLS Monitoring (Module 4) | **Completed and verified** | HTTP check + confirmation probe + 4xx `DEGRADED` + DNS/TLS inspection + maintenance windows. |
| BullMQ Background Scheduler & Workers (Redis) | **Completed and verified** | Redis healthy; stale scheduler reconciliation; worker daemon running cleanly with empty queue metadata. |
| Bounded Playwright Integrity Scanner (Module 5) | **Completed and verified** | Headless Chrome detected and executed (`usedPlaywright = t`); SSRF-guarded `page.route` hook enforces `validateOutboundUrl`. |
| Change Detection Engine & Deduplication (Module 6) | **Completed and verified** | Baseline vs current scan detects `SCRIPT_ADDED`, `FINGERPRINT_CHANGED`, `HEADER_REMOVED`, `REDIRECT_CHANGED`, `SCRIPT_HASH_CHANGED`. |
| Incident Management & Lifecycle (Module 7) | **Completed and verified** | Full lifecycle, internal vs client-visible note isolation, timeline events, finding escalation, cross-tenant `findingIds` validation. |
| Technical SEO Checks (Module 11) | **Completed and verified** | `robots.txt`, `sitemap.xml`, canonicals, indexability, HTTPS, title/meta, bounded broken links (max 10). |
| Evidence Vault & AES-256-GCM Storage (Module 12) | **Completed and verified** | Canonical `apps/api/.storage/evidence` path via `import.meta.url`, integrity match header, `LEGAL_HOLD` toggle, filter & pagination. |
| SHA-256 & Merkle Verification UI (Module 13 — local) | **Completed and verified** | Live SHA-256 recalculation, Merkle inclusion verification, honest `verificationMode`. |
| Solidity Smart Contract (`SentinelEvidenceRegistry.sol`) | **Completed and verified** | Hardhat `solc 0.8.24` compiles cleanly; `1/1` test passes; constructor event order fixed. |
| Dependency Vulnerability Remediation | **Partially implemented** | Fixed `2` Critical (`vitest`, `tinypool`), `2` High (`zod`, `nodemailer`), `3` Moderate (`bullmq`, `cron-parser`, `semver`). **Open:** `12` High + `1` Moderate remain in `cheerio@1.2.0` tree and `prisma@6.19.3` CLI (`@prisma/config`). See `SECURITY_AUDIT_REPORT.md`. |
| Polygon Amoy Live Testnet Anchoring | **Blocked by external credentials or configuration** | Requires `BLOCKCHAIN_ENABLED=true`, `BLOCKCHAIN_RPC_URL`, `BLOCKCHAIN_CONTRACT_ADDRESS`, and funded `BLOCKCHAIN_PUBLISHER_PRIVATE_KEY`. |
| AWS S3 / MinIO Production Storage | **Blocked by external credentials or configuration** | S3 client implemented; requires `STORAGE_PROVIDER=s3` and private bucket credentials. |
| PageSpeed Insights & CrUX (Module 8) | **Blocked by external credentials or configuration** | Live fetch implemented with LAB/FIELD separation; requires `PAGESPEED_API_KEY`. |
| Google Analytics 4 OAuth & Sync (Module 9) | **Partially implemented / Blocked by credentials** | Read-only `/oauth/start` and connection-required UI exist; requires `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET`, **plus** implementation of `/oauth/callback`, OAuth CSRF `state` validation, and sync worker. |
| Google Search Console OAuth & Sync (Module 10) | **Partially implemented / Blocked by credentials** | Read-only `/oauth/start` and connection-required UI exist; requires `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET`, **plus** implementation of `/oauth/callback`, OAuth CSRF `state` validation, and sync worker. |
| SMTP Email Notifications (Module 16 — email) | **Blocked by external credentials or configuration** | In-app notifications & preferences work; `nodemailer@11.2.0` relay disabled until `SMTP_ENABLED=true` and SMTP credentials are provided. |
| PDF & CSV Report Generation (Module 14) | **Completed and verified** | PDFKit & formula-safe CSV exports tested (`200`), audited, cross-tenant blocked (`403`), cross-tenant `websiteId`/`clientId` rejected (`400`). |
| Dedicated Client Portal (Module 15) | **Completed and verified** | 8/8 portal routes verified in prior seeded Chrome session; tenant isolation covered by 43 API tests (not re-clicked interactively while DB is empty). |
| All 20 Agency Routes & Empty Workspace UX | **Completed and verified** | 20/20 agency routes + `/login` verified against clean empty DB (`0` page errors, `0` unexpected failed API calls, `0` demo strings). |
| Async Workers for `REPORTS` & `INTEGRATIONS` | **Partially implemented** | Reports generate synchronously (fast for pilot size); async queues for heavy bulk reports & daily GA4/GSC sync remain to be wired. |
| 500-website Load Testing & Multi-Region Probing | **Not implemented** | Phase 7 / post-pilot work. |
| Production Deployment & External Cutover | **Not implemented** | Not deployed publicly (requires explicit user authorization and completion of `PRODUCTION_READINESS_REPORT.md` blockers). |
