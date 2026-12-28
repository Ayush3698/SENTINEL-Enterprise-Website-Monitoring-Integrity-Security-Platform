# SENTINEL — REST API Documentation

**Base URL (dev):** `http://localhost:4000/api`  
**Envelope:** All JSON responses follow:
- Success: `{ "success": true, "data": ... }`
- Error: `{ "success": false, "error": { "code": "...", "message": "...", "details"?: ... } }`

**Authentication:**  
- Browser SPA: Short-lived `HttpOnly; SameSite=Lax` JWT cookie (`sentinel_access`), rotating refresh cookie (`sentinel_refresh`, scoped to `/api/auth`), plus double-submit CSRF cookie (`sentinel_csrf`) echoed in `X-CSRF-Token` on all mutating requests.
- API Clients / Automation: `Authorization: Bearer <accessToken>` header.

## Endpoint Groups

| Group | Key Endpoints | Auth / Permission |
| --- | --- | --- |
| **Health** | `GET /health` | Public |
| **Auth** | `POST /auth/login`, `POST /auth/mfa/verify`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/mfa/enroll`, `POST /auth/mfa/enable`, `POST /auth/mfa/disable`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/accept-invite`, `GET /auth/login-history` | Rate-limited; `me` & MFA endpoints require auth |
| **Dashboard** | `GET /dashboard/overview` | Auth (tenant-scoped DB aggregations) |
| **Organizations** | `GET /organizations`, `POST /organizations` | `orgs:manage` for create |
| **Clients** | `GET /clients`, `GET /clients/:id`, `POST /clients`, `PATCH /clients/:id` | `clients:read` / `clients:write` |
| **Websites & Verification** | `GET /websites`, `GET /websites/:id`, `POST /websites`, `PATCH /websites/:id`, `DELETE /websites/:id`, `POST /websites/:id/verification/initiate`, `POST /websites/:id/verification/check`, `POST /websites/:id/verification/revoke`, `POST /websites/:id/scope/approve`, `POST /websites/:id/maintenance` | `websites:*`, `verification:manage`, `scope:approve`, `monitoring:configure` |
| **Monitoring & Scans** | `GET /monitoring/overview`, `GET /monitoring/scans`, `GET /monitoring/scans/:scanId`, `POST /monitoring/websites/:websiteId/check-availability`, `POST /monitoring/websites/:websiteId/scan-integrity`, `POST /monitoring/websites/:websiteId/check-seo` | `monitoring:read`, `scans:read`, `scans:trigger` (rate-limited) |
| **Findings** | `GET /findings`, `GET /findings/:id`, `PATCH /findings/:id` | `findings:read`, `findings:review` |
| **Incidents** | `GET /incidents`, `GET /incidents/:id`, `POST /incidents`, `PATCH /incidents/:id`, `POST /incidents/:id/notes` | `incidents:read`, `incidents:manage` |
| **Evidence Vault** | `GET /evidence`, `GET /evidence/:id`, `POST /evidence`, `GET /evidence/:id/download`, `PATCH /evidence/:id/retention` | `evidence:read`, `evidence:create`, `retention:manage` |
| **Blockchain** | `GET /blockchain/status`, `GET /blockchain/anchors`, `POST /blockchain/anchor`, `GET /blockchain/verify/:evidenceId` | `blockchain:read`, `blockchain:anchor` |
| **Insights** | `GET /performance`, `POST /performance/capture/:websiteId`, `GET /analytics`, `GET /analytics/oauth/start`, `GET /search-console`, `GET /search-console/oauth/start`, `GET /seo` | `performance:read`, `analytics:read`, `integrations:manage` |
| **Reports** | `GET /reports`, `POST /reports/generate`, `PATCH /reports/:id/visibility`, `GET /reports/:id/download` | `reports:read`, `reports:generate`, `reports:approve` |
| **Notifications** | `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/mark-all-read`, `GET /notifications/preferences`, `PUT /notifications/preferences` | Authenticated user |
| **Users & Roles** | `GET /users`, `POST /users/invite`, `PATCH /users/:userId/status`, `GET /users/roles` | `users:read`, `users:manage_all` / `users:manage_tenant` |
| **Audit** | `GET /audit` | `audit:read_all` or `audit:read_tenant` |
| **Settings & Search** | `GET /settings/integrations`, `GET /settings/platform`, `PUT /settings/platform/:key`, `GET /settings/search?q=`, `GET /settings/demo-target/state` (dev only), `POST /settings/demo-target/mode` (dev only) | Authenticated / `settings:manage` |

*Aliases mounted:* `/api/domains` and `/api/verification` alias `/api/websites`; `/api/scans` aliases `/api/monitoring`.
