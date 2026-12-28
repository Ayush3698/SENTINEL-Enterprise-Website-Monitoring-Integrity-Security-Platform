# SENTINEL — Security Architecture & OWASP ASVS Alignment

## 1. Authentication & Session Controls
- **Password Hashing:** Argon2id (`memoryCost: 65536 KiB`, `timeCost: 3`, `parallelism: 4`).
- **Password Policy:** 12–128 characters requiring uppercase, lowercase, digit, and special character.
- **Brute-Force Lockout:** 6 failed attempts locks the account for 15 minutes; all attempts are recorded in `LoginHistory`.
- **Short-Lived Access Tokens:** 15-minute HMAC-SHA256 JWTs checked against active DB user + membership status so deactivated accounts lose access immediately.
- **Refresh Token Rotation & Reuse Detection:** Refresh tokens are stored hashed (`SHA-256`) with a `familyId`. Presenting a previously rotated/revoked refresh token immediately invalidates the entire token family.
- **TOTP MFA:** RFC 6238 authenticator enrollment with QR code, encrypted secret storage (`AES-256-GCM`), and 8 single-use hashed backup codes.
- **Cookie & CSRF Protection:** `HttpOnly`, `SameSite=Lax` (and `Secure` in production) auth cookies + timing-safe double-submit CSRF validation (`X-CSRF-Token`) on all state-changing cookie requests.

## 2. Authorization & Multi-Tenant Isolation
- Explicit RBAC matrix (`packages/shared/src/roles.ts`) covering `PLATFORM_ADMIN`, `OPERATOR`, `CLIENT_ADMIN`, and `CLIENT_VIEWER`.
- `resolveScopedOrgFilter()` strictly rejects any client-supplied foreign `organizationId` query param with `403 Forbidden`.
- `assertCanAccessOrganization()` blocks IDOR access across tenants on websites, scans, findings, incidents, evidence, verification, and report downloads.
- PostgreSQL Row-Level Security (`apps/api/prisma/rls_policies.sql`) provides database-level defence in depth.

## 3. Data Protection & Privacy
- **Encryption at Rest:** AES-256-GCM (`v1:<iv>:<tag>:<ciphertext>`) for TOTP secrets, OAuth tokens, and local evidence storage objects; S3 storage enables AES-256 SSE alongside client-side AES-256-GCM encryption.
- **Log Redaction:** `pino` redacts `authorization`, cookies, passwords, tokens, API keys, and blockchain private keys.
- **On-Chain Privacy:** Only 32-byte Merkle roots and opaque batch hashes are written to the EVM smart contract.
- **CSV Formula Injection Neutralization:** Report CSV exporter prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` cells.
- **HTTP Security Headers:** `helmet` enforces strict CSP, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`, and disables `X-Powered-By`.
- **Generic Auth Errors:** Login and forgot-password responses avoid account enumeration.

## 4. Production Pre-Launch Checklist
1. Generate unique random `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `ENCRYPTION_KEY`.
2. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, and terminate TLS at reverse proxy / load balancer.
3. Ensure `SCANNER_ALLOW_LOCAL_DEMO_TARGET=false` (hard-enforced startup check rejects `true` in production).
4. Configure PostgreSQL `DATABASE_URL` with a **non-superuser** role lacking `BYPASSRLS`.
5. Run `npm audit` and patch high/critical transitive vulnerabilities regularly.
6. Enforce MFA on all `PLATFORM_ADMIN` and `OPERATOR` accounts.
7. Never run `prisma/seed.ts` in production.
