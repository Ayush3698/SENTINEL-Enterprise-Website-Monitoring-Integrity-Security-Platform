# SENTINEL — Final Cleanup Report

**Cleanup Date:** 2026-12-25  
**Scope:** PostgreSQL database (`launchpixel-sentinel-postgres`, `127.0.0.1:5435`), local encrypted evidence storage (`apps/api/.storage/evidence`), Redis (`launchpixel-sentinel-redis`, `127.0.0.1:6381`), frontend/API source code, production bundle, and `.env` runtime flags.

## 1. Executive Summary

- **All demo/sample/test operational data has been safely removed.** Every one of the **36 operational tables** in PostgreSQL has **`0` rows**.
- **Database schema, migrations, RBAC reference data, and RLS policies are preserved intact:** `Role=4`, `Permission=36`, `RolePermission=75`, `_prisma_migrations=1` (`20261225074803_init`), and **24 tables** with PostgreSQL Row-Level Security enabled.
- **Evidence storage is clean:** `0` files in `apps/api/.storage/evidence`; root `.storage` absent.
- **Redis is clean of demo queues/jobs:** only 4 empty BullMQ queue metadata hashes exist from the active worker (`bull:sentinel-availability:meta`, `bull:sentinel-integrity:meta`, `bull:sentinel-seo:meta`, `bull:sentinel-evidence-anchor:meta`). No queued, delayed, or repeatable website jobs exist.
- **Hardcoded demo credentials and quick-fill buttons were removed** from `apps/web/src/pages/auth/LoginPage.tsx`, and the production web bundle (`apps/web/dist`) passed a secret/demo-credential scan with `0` hits.
- **Backup caveat (disclosed honestly):** `backups/sentinel-pre-cleanup-20261225-201939.dump` is **corrupted** (UTF-16LE header written by PowerShell 5.1 `>` redirection) and **cannot** be restored with `pg_restore`. It was left untouched. Both `backups/evidence-pre-cleanup-20261225-201939.zip` and the newly created clean-state dump `backups/sentinel-clean-verified-20261225.dump` are valid and readable.

## 2. Backup Verification

All files in `backups/` were preserved without deletion or overwrite:

| Backup File | Size (Bytes) | Magic / Header Bytes | Verification Result |
| --- | ---: | --- | --- |
| `backups/sentinel-pre-cleanup-20261225-201939.dump` | 366,838 | `FF-FE-50-00-47-00-44-00-4D-00-50-00-01-00-0F-00` | **INVALID / CORRUPTED.** PowerShell 5.1 `>` encoded the PostgreSQL `PGDMP` stream as UTF-16LE. `pg_restore` rejects the archive. Preserved untouched for audit trail. |
| `backups/evidence-pre-cleanup-20261225-201939.zip` | 42,385 | Standard ZIP archive | **VALID & READABLE.** 25 archive entries; 21/21 files decompressed cleanly (`ZIP_READ_OK=21`, `ZIP_READ_ERR=0`). |
| `backups/sentinel-clean-verified-20261225.dump` | 152,362 | `50-47-44-4D-50-01-0F-00-04-08-01-01-00-1F-00-00` | **VALID.** Binary-safe PostgreSQL 16.15 CUSTOM dump created via `pg_dump -f /tmp/...` + `docker cp` after cleanup (359 TOC entries; `pg_restore --list` exit `0`). |

> **Operational note:** Always use `pg_dump -f <path>` followed by `docker cp` (never `>` shell redirection) when creating binary backups in Windows PowerShell 5.1.

## 3. PostgreSQL Table Counts — Before vs. After Cleanup

All pre-cleanup rows were confirmed to originate from the development seed script and automated verification runs.

### Operational Tables (Purged to `0`)

| Table | Before Cleanup | After Cleanup (Verified Live) |
| --- | ---: | ---: |
| `AnalyticsConnection` | 0 | 0 |
| `AnalyticsSnapshot` | 0 | 0 |
| `AuditLog` | 44 | 0 |
| `BackgroundJob` | 16 | 0 |
| `BlockchainAnchor` | 1 | 0 |
| `Client` | 2 | 0 |
| `DomainVerification` | 7 | 0 |
| `Evidence` | 17 | 0 |
| `EvidenceManifest` | 1 | 0 |
| `Finding` | 13 | 0 |
| `Incident` | 2 | 0 |
| `IncidentFinding` | 2 | 0 |
| `IncidentNote` | 1 | 0 |
| `IncidentTimelineEvent` | 3 | 0 |
| `LoginHistory` | 30 | 0 |
| `MaintenanceWindow` | 0 | 0 |
| `Membership` | 5 | 0 |
| `MerkleProof` | 2 | 0 |
| `MonitoringConfiguration` | 7 | 0 |
| `Notification` | 6 | 0 |
| `NotificationPreference` | 0 | 0 |
| `Organization` | 3 | 0 |
| `PasswordResetToken` | 0 | 0 |
| `PerformanceSnapshot` | 10 | 0 |
| `PlatformSetting` | 0 | 0 |
| `RefreshToken` | 30 | 0 |
| `Report` | 4 | 0 |
| `ReportDownload` | 4 | 0 |
| `ResourceInventory` | 32 | 0 |
| `Scan` | 99 | 0 |
| `ScanObservation` | 0 | 0 |
| `SearchConsoleSnapshot` | 0 | 0 |
| `SeoCheckSnapshot` | 5 | 0 |
| `User` | 5 | 0 |
| `UserInvite` | 0 | 0 |
| `Website` | 7 | 0 |

### Preserved System, RBAC & Migration Tables

| Table | Before Cleanup | After Cleanup (Verified Live) | Notes |
| --- | ---: | ---: | --- |
| `Role` | 4 | 4 | `PLATFORM_ADMIN`, `OPERATOR`, `CLIENT_ADMIN`, `CLIENT_VIEWER` |
| `Permission` | 36 | 36 | Canonical RBAC permission catalog |
| `RolePermission` | 75 | 75 | Role-to-permission mappings |
| `_prisma_migrations` | 1 | 1 | `20261225074803_init` |

Total tables inspected: **40**. Tables with PostgreSQL RLS enabled: **24**.

## 4. Storage, Redis & Runtime Safety Flags

| Component | Verified Post-Cleanup State |
| --- | --- |
| `apps/api/.storage/evidence` | `0` files |
| Root `.storage` directory | Absent |
| Redis (`127.0.0.1:6381`) | `4` empty BullMQ queue metadata hashes (`bull:sentinel-{availability,integrity,seo,evidence-anchor}:meta`); `0` queued/active/delayed/repeatable jobs. Note: `DBSIZE` briefly reported `8` right after `FLUSHDB` while the daemon worker re-initialized; subsequent `KEYS "*"` and `--scan` returned only the 4 `meta` hashes. |
| API Health (`GET /api/health`) | `200 OK` — `status: "ok"`, `database: "connected"`, `scannerKillSwitch: false` |
| Controlled Demo Target (`:4100`) | Stopped |
| `.env` safety flags | `NODE_ENV=development`, `TRUST_PROXY=false`, `ENABLE_RLS_CONTEXT=true`, `COOKIE_SECURE=false`, `SCANNER_KILL_SWITCH=false`, `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false`, `PLAYWRIGHT_ENABLED=true`, `STORAGE_PROVIDER=local`, `BLOCKCHAIN_ENABLED=false`, `SMTP_ENABLED=false` |

## 5. Application Cleanup & Onboarding Guards

- **`apps/web/src/pages/auth/LoginPage.tsx`:** Removed hardcoded demo credentials, `DEV ONLY` quick-fill buttons, and demo email placeholder. Added a concise hint pointing first-time operators to `npm run admin:bootstrap`.
- **`apps/api/prisma/seed.ts`:** Preserved for automated tests only; hard-refuses `NODE_ENV=production` even with `ALLOW_DEMO_SEED=true` (`exit 1`), and refuses default execution without `ALLOW_DEMO_SEED=true` (`exit 1`).
- **`apps/api/src/scripts/bootstrapAdmin.ts` (`npm run admin:bootstrap`):** Verified CLI-only first-admin bootstrap: rejects weak passwords (`exit 1`), creates the first organization + `PLATFORM_ADMIN` user (`exit 0`), and refuses duplicate email/admin bootstrap (`exit 1`).
- **Source & Bundle Scan:** Zero hardcoded demo credentials or demo domains remain in `apps/web/src`, `apps/api/src` (only dev-gated `SCANNER_DEMO_TARGET_HOST` default in `env.ts` and `isDemoTarget` conditional UI flag in `WebsiteDetailPage.tsx`), or `apps/web/dist` (`0` hits).
- **Empty-State UX Verification:** Verified live in headless Chrome against the clean database — empty Overview shows onboarding guidance with zero fake metrics and no `DEMO DATA` badge; all 20 agency routes render without page errors; registering a client and website works; scanning an unverified website returns `403 DOMAIN_UNVERIFIED`. All temporary verification records created during that check were purged immediately afterwards and counts above were re-verified.

## 6. UI Bugs Discovered & Fixed During Empty-Workspace Testing

1. **`apps/web/src/pages/main/ClientsPage.tsx`:** Empty optional `primaryContactEmail` was submitted as `""` and rejected by Zod `.email()`; slug auto-generation stopped after the first keystroke (`form.slug || ...`). Fixed by trimming/nullifying optional strings and tracking manual edits with `slugTouched`.
2. **`apps/web/src/pages/main/WebsitesPage.tsx`:** Trimmed/nullified optional string fields on website registration so empty optional inputs do not fail validation.
