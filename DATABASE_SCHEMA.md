# SENTINEL — Database Schema Documentation

**Engine:** PostgreSQL 16  
**ORM:** Prisma 6 (`apps/api/prisma/schema.prisma`)  
**Migration:** `apps/api/prisma/migrations/20261225074803_init/migration.sql`  
**Defence-in-Depth RLS:** `apps/api/prisma/rls_policies.sql`

## Design Standards
- **UUID Primary Keys** on all entities (prevents sequential ID enumeration).
- **UTC Timestamps** (`@db.Timestamptz`) for every temporal field.
- **Tenant Ownership:** Every tenant-scoped table stores an indexed `organizationId` UUID foreign key.
- **Referential Integrity & Retention:** Soft delete (`isDeleted`, `deletedAt`) on `Website` records and `LEGAL_HOLD` guards prevent accidental destruction of evidentiary history.

## Entity Groups

### 1. Identity, Multi-Tenancy & RBAC
- `Organization` — Tenant boundary (`AGENCY` or `CLIENT`).
- `Client` — Business client profile belonging to an isolated `Organization`.
- `Role`, `Permission`, `RolePermission` — Normalized RBAC tables backing `PLATFORM_ADMIN`, `OPERATOR`, `CLIENT_ADMIN`, `CLIENT_VIEWER`.
- `User` — Argon2id `passwordHash`, AES-256-GCM encrypted TOTP secrets (`mfaSecretEncrypted`, `mfaPendingEncrypted`), SHA-256 backup code hashes, lockout tracking (`failedLoginCount`, `lockedUntil`).
- `Membership` — Links `User` ↔ `Organization` ↔ optional `Client` ↔ `Role`.
- `RefreshToken` — Rotating refresh tokens stored as SHA-256 hashes with `familyId` reuse detection.
- `PasswordResetToken`, `UserInvite` — Hashed, single-use, expiring tokens.

### 2. Websites, Verification & Monitoring
- `Website` — Registered asset metadata, criticality, hosting/CMS, `healthStatus`, `verificationStatus`, `scopeApproved`, `monitoringEnabled`, `baselineScanId`, TLS snapshot metadata.
- `DomainVerification` — Cryptographically random DNS TXT token (`_sentinel-verify.<domain>`), expiry, observed values, status (`PENDING`, `VERIFIED`, `FAILED`, `EXPIRED`, `REVOKED`).
- `MonitoringConfiguration` — Per-site interval, integrity cadence, allowed paths, critical endpoints, timeout, max redirects, thresholds.
- `MaintenanceWindow` — Suppresses outage alerts and marks scans `SKIPPED_MAINTENANCE` during planned work.

### 3. Scans, Inventory, Findings & Incidents
- `Scan` — Immutable execution record (`AVAILABILITY`, `DNS`, `TLS`, `INTEGRITY`, `SEO`), redirect chain, DNS records, TLS details, security headers, `htmlFingerprint`, `probeLocation`, `isConfirmationProbe`.
- `ScanObservation` — Granular key/value observations per scan URL.
- `ResourceInventory` — Captured `SCRIPT`, `STYLESHEET`, `IMAGE`, `IFRAME` records with `isExternal`, `sha256Hash`, `sizeBytes`, and SRI `integrityAttr`.
- `Finding` — Deduplicated (`dedupKey`) reviewable indicators with previous/current values & hashes, `severity`, `confidence`, `occurrenceCount`, and human workflow status (`NEW`, `ACKNOWLEDGED`, `INVESTIGATING`, `RESOLVED`, `FALSE_POSITIVE`).
- `Incident`, `IncidentFinding`, `IncidentNote`, `IncidentTimelineEvent` — Full incident lifecycle, assignment, internal vs client-visible notes, and immutable timeline.

### 4. Evidence Vault & Blockchain Verification
- `Evidence` — Metadata pointing to encrypted object storage (`storageProvider`, `storageKey`), `sha256Digest`, MIME type, `retentionStatus` (`ACTIVE`, `LEGAL_HOLD`, etc.).
- `EvidenceManifest` — Canonicalized batch payload, `manifestHash`, `merkleRoot`, `evidenceCount`.
- `BlockchainAnchor` — EVM anchor metadata (`network`, `chainId`, `contractAddress`, `txHash`, `blockNumber`, `batchRef`, `status`).
- `MerkleProof` — Leaf hash, index, and proof array (`left`/`right` sibling steps) linking each `Evidence` record to its `EvidenceManifest` and `BlockchainAnchor`.

### 5. Insights & Operations
- `AnalyticsConnection` — Read-only GA4/GSC OAuth metadata with encrypted access/refresh tokens.
- `AnalyticsSnapshot` & `SearchConsoleSnapshot` — Distinct time-period GA4 & GSC metrics.
- `PerformanceSnapshot` — Core Web Vitals explicitly tagged `dataSource: LAB | FIELD`.
- `SeoCheckSnapshot` — `robots.txt`, `sitemap.xml`, canonicals, indexability, HTTPS, metadata, broken links.
- `Notification` & `NotificationPreference` — Deduplicated alerts and delivery settings.
- `Report` & `ReportDownload` — Encrypted PDF/CSV artifacts, client visibility flag, SHA-256 checksum, download audit log.
- `AuditLog`, `LoginHistory`, `BackgroundJob`, `PlatformSetting` — Governance, queue observability, and system policy.

## Row-Level Security (RLS)
`apps/api/prisma/rls_policies.sql` enables RLS across **24 tenant-owned tables** using `sentinel_tenant_allowed("organizationId")`, checking transaction-local `sentinel.current_org_id` and `sentinel.bypass_rls`. In production, configure the API `DATABASE_URL` with a **non-superuser** role lacking `BYPASSRLS`, while running migrations/seeds under `DATABASE_ADMIN_URL`.
