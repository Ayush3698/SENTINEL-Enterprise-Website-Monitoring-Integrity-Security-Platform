# SENTINEL — System Architecture

**Product:** SENTINEL — Integrated Website Operations, Security & Visibility Platform  
**Agency:** LaunchPixel  
**Target Capacity:** Initial pilot of 50 websites, horizontally scalable toward 500+ websites with worker scaling and managed PostgreSQL/Redis.

## 1. High-Level Topology

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          React 18 + Vite SPA                            │
│  Tailwind CSS • Recharts • TanStack Query • React Router • Agency/Portal│
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │ HTTPS / REST JSON + HttpOnly Cookies + CSRF
┌──────────────────────────────────▼──────────────────────────────────────┐
│                       Express.js + TypeScript API                       │
│  Helmet • CORS • Rate Limit • Argon2id • JWT Rotation • RBAC • Tenant   │
│  Guards • Zod Validation • PDFKit/CSV • Audit Logger • Ethers.js        │
└──┬──────────────────┬───────────────────┬──────────────────┬────────────┘
   │                  │                   │                  │
   ▼                  ▼                   ▼                  ▼
┌────────────┐ ┌──────────────┐ ┌──────────────────┐ ┌───────────────────┐
│PostgreSQL16│ │   Redis 7    │ │Private Storage   │ │ EVM Testnet       │
│Prisma ORM  │ │ BullMQ Queue │ │S3-compatible OR  │ │ Polygon Amoy      │
│+ RLS Policy│ │ + Schedulers │ │AES-256-GCM local │ │ SentinelEvidence  │
└────────────┘ └──────┬───────┘ └──────────────────┘ │ Registry.sol      │
                      │                              └───────────────────┘
                      ▼
       ┌──────────────────────────────┐
       │   SENTINEL Worker Process    │
       │  • Availability / DNS / TLS  │
       │  • Bounded Playwright/HTTP   │
       │  • Change Detection Engine   │
       │  • Technical SEO Checks      │
       │  • Evidence Anchor Batching  │
       └──────────────┬───────────────┘
                      │ Strict SSRF Guard + DNS Pinning + Kill Switch
                      ▼
        Verified & Scope-Approved Public Domains
        (and local Demo Target http://127.0.0.1:4100 in dev only)
```

## 2. Monorepo Workspace Layout

| Package / App | Responsibility |
| --- | --- |
| `packages/shared` | Shared RBAC matrix (`ROLES`, `PERMISSIONS`), domain enums, Zod validation schemas, deterministic RFC 8785 canonical JSON & domain-separated Merkle tree builder/verifier. |
| `apps/api` | Express REST API, Prisma schema/migrations/RLS policies, security middlewares, monitoring/integrity/SEO engines, evidence vault, blockchain anchoring service, PDF/CSV report generator, BullMQ workers, and Vitest/Supertest suite. |
| `apps/web` | Responsive React 18 cybersecurity command-centre dashboard (20 agency routes + 8 dedicated client portal routes + authentication flows). |
| `apps/demo-target` | Controlled local test fixture (`127.0.0.1:4100`) to safely demonstrate baseline capture, script injection detection, header drift, and redirect changes. |
| `contracts` | Solidity `SentinelEvidenceRegistry.sol` contract, Hardhat config, deploy script (Polygon Amoy), and unit tests. |

## 3. Architectural Principles

1. **Zero Fabrication:** Dashboard KPIs, trends, health states, findings, and evidence verification strictly reflect PostgreSQL rows and live cryptographic calculations. External APIs without credentials (GA4, GSC, PageSpeed Insights, Polygon Amoy) honestly display a configuration-required state.
2. **Defence-in-Depth Multi-Tenancy:** Every tenant-scoped request enforces backend RBAC permissions, rejects untrusted foreign `organizationId` parameters, validates record ownership (`assertCanAccessOrganization`), AND ships PostgreSQL Row-Level Security policies (`apps/api/prisma/rls_policies.sql`).
3. **Human-in-the-Loop Indicators:** Monitoring findings are explicitly framed as reviewable indicators for human investigation, never automatic proof of a cyberattack.
4. **Decoupled Evidence Integrity:** Evidence artifacts are encrypted and persisted *before* any blockchain anchoring attempt. Blockchain downtime never blocks scan storage.
5. **Bounded Non-Destructive Scanning:** All outbound HTTP/TLS/Playwright operations route through `ssrfGuard.ts` with DNS rebinding pinning, redirect hop validation, port restrictions, byte/timeout caps, and a global kill switch.

## 4. Scaling from 50 → 500 Websites

- **Stateless API horizontal scaling:** Multiple API replicas behind TLS reverse proxy; sessions backed by PostgreSQL refresh-token families.
- **Worker concurrency partitioning:** Split BullMQ worker pools by queue (`sentinel-availability` lightweight I/O vs `sentinel-integrity` Chromium-heavy).
- **Database partitioning & retention:** Time-partition `Scan`, `ResourceInventory`, and `AuditLog` tables by month past 10M+ rows; run scheduled retention cleanup respecting `LEGAL_HOLD`.
- **Multi-region probing:** Deploy independent confirmation probe workers across ≥2 regions (configure `SCANNER_PROBE_REGION` and `SCANNER_SECONDARY_PROBE_URL`).
