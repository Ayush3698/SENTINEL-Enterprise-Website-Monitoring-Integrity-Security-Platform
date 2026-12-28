# SENTINEL — Integrated Website Operations, Security & Visibility Platform

**Agency:** LaunchPixel  
**Status:** Functional MVP (Pilot-ready architecture for 50 websites, scalable toward 500+)

SENTINEL centralizes multi-tenant website availability monitoring, DNS/TLS inspection, bounded page integrity & change detection, incident management, technical SEO, performance & analytics integration readiness, encrypted evidence storage, SHA-256/Merkle blockchain verification, branded PDF/CSV reporting, and a dedicated client portal.

> **Important:** Monitoring findings are reviewable indicators for human investigation — never automatic proof of a cyberattack.

## Quick Start (Development)

```bash
# 1. Start PostgreSQL 16 (:5435) & Redis 7 (:6381)
docker compose up -d

# 2. Configure env (copy .env.example -> .env and fill secrets)
cp .env.example .env

# 3. Install, build shared package, migrate DB, apply RLS, and seed DEMO DATA
npm install
npm run build:shared
npm exec --workspace=@sentinel/api -- prisma generate
npm exec --workspace=@sentinel/api -- prisma migrate deploy
Get-Content -Raw apps\api\prisma\rls_policies.sql | docker exec -i launchpixel-sentinel-postgres psql -U sentinel -d sentinel -v ON_ERROR_STOP=1
npm run db:seed

# 4. Run API (:4000), Worker, Web UI (:5173), and Controlled Demo Target (:4100)
npm run dev
```

Visit **http://localhost:5173**.

### Development Demo Accounts (Seeded — NEVER use in production)
| Role | Email | Password |
| --- | --- | --- |
| Platform Administrator | `admin@launchpixel.demo` | `SentinelAdmin!2026` |
| Operator / Analyst | `operator@launchpixel.demo` | `SentinelOps!2026` |
| Client Admin (Acme Industrial) | `admin@acme.demo` | `AcmeAdmin!2026` |
| Client Viewer (Acme Industrial) | `viewer@acme.demo` | `AcmeViewer!2026` |
| Client Admin (Northstar Health) | `admin@northstar.demo` | `Northstar!2026` |

## Testing Commands
```bash
npm run test --workspace=@sentinel/shared     # Merkle, canonical JSON & RBAC unit tests
npm run test --workspace=@sentinel/api        # SSRF, auth, rotation, tenant isolation, evidence & change detection tests
npm run typecheck                             # Full workspace TypeScript checks
npm run build                                 # Production build (shared + API + web)
```

## External Credentials Required for Live Integrations
The platform gracefully surfaces honest unconfigured/connection-required states until real credentials are supplied in `.env`:
- **S3-compatible Storage:** `STORAGE_PROVIDER=s3`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (defaults to AES-256-GCM encrypted local storage in dev).
- **Polygon Amoy Blockchain Anchoring:** `BLOCKCHAIN_ENABLED=true`, `BLOCKCHAIN_RPC_URL`, `BLOCKCHAIN_CONTRACT_ADDRESS`, `BLOCKCHAIN_PUBLISHER_PRIVATE_KEY`.
- **PageSpeed Insights & CrUX:** `PAGESPEED_API_KEY`.
- **Google Analytics 4 & Search Console:** `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`.
- **SMTP Email Alerts:** `SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.

## Documentation Index
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)
- [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md)
- [TESTING_REPORT.md](TESTING_REPORT.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [SECURITY.md](SECURITY.md)
- [THREAT_MODEL.md](THREAT_MODEL.md)
- [SCANNER_SAFETY.md](SCANNER_SAFETY.md)
- [BLOCKCHAIN_DESIGN.md](BLOCKCHAIN_DESIGN.md)
- [DEPLOYMENT.md](DEPLOYMENT.md)
