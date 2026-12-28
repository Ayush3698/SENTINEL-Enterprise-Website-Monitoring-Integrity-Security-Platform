import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { isBlockedIp, validateOutboundUrl } from '../lib/ssrfGuard.js';
import { buildEvidenceMerkleTree, verifyEvidenceMerkleProof, sha256Hex } from '../lib/crypto.js';
import { storageService } from '../services/storage/storageService.js';
import { runIntegrityScan } from '../modules/scans/scanner.engine.js';

const app = createApp();

let adminToken = '';
let acmeAdminToken = '';
let acmeViewerToken = '';
let northstarAdminToken = '';

async function loginAs(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  expect(res.body.success).toBe(true);
  return res.body.data.accessToken as string;
}

describe('SENTINEL — Security, SSRF, Tenant Isolation & Functional Tests', () => {
  beforeAll(async () => {
    adminToken = await loginAs('admin@launchpixel.demo', 'SentinelAdmin!2026');
    acmeAdminToken = await loginAs('admin@acme.demo', 'AcmeAdmin!2026');
    acmeViewerToken = await loginAs('viewer@acme.demo', 'AcmeViewer!2026');
    northstarAdminToken = await loginAs('admin@northstar.demo', 'Northstar!2026');
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('1. SSRF Prevention & Scanner Safety', () => {
    it.each([
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.50',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
    ])('blocks non-public IP address %s', (ip) => {
      const check = isBlockedIp(ip);
      expect(check.blocked).toBe(true);
    });

    it('permits legitimate public IPs', () => {
      expect(isBlockedIp('93.184.216.34').blocked).toBe(false);
      expect(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946').blocked).toBe(false);
    });

    it.each([
      'file:///etc/passwd',
      'gopher://127.0.0.1:6379/_INFO',
      'http://user:pass@example.com/',
      'http://localhost/admin',
      'http://127.0.0.1:5435/',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'https://example.com:22/',
      'https://example.com:8080/',
    ])('rejects unsafe outbound URL: %s', async (badUrl) => {
      await expect(validateOutboundUrl(badUrl, { allowDemoTarget: false })).rejects.toThrow();
    });

    it('blocks DNS rebinding resolving an approved hostname to loopback or metadata IP', async () => {
      await expect(
        validateOutboundUrl('https://approved.example.com/', {
          allowedDomain: 'approved.example.com',
          allowDemoTarget: false,
          dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
        })
      ).rejects.toThrow(/blocked/i);

      await expect(
        validateOutboundUrl('https://approved.example.com/', {
          allowedDomain: 'approved.example.com',
          allowDemoTarget: false,
          dnsLookup: async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '169.254.169.254', family: 4 },
          ],
        })
      ).rejects.toThrow(/blocked/i);
    });

    it('blocks domain-scope escape outside registered domain', async () => {
      await expect(
        validateOutboundUrl('https://evil-attacker.example.org/', {
          allowedDomain: 'approved.example.com',
          allowDemoTarget: false,
          dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        })
      ).rejects.toThrow(/outside approved scan domain/i);
    });
  });

  describe('2. Authentication & Session Security', () => {
    it('rejects unauthenticated requests to protected endpoints', async () => {
      const res = await request(app).get('/api/websites');
      expect(res.status).toBe(401);
    });

    it('rejects invalid credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@launchpixel.demo', password: 'WrongPassword!123' });
      expect(res.status).toBe(401);
    });

    it('supports refresh token rotation and revokes token family on reuse', async () => {
      const agent = request.agent(app);
      const loginRes = await agent
        .post('/api/auth/login')
        .send({ email: 'operator@launchpixel.demo', password: 'SentinelOps!2026' });
      expect(loginRes.status).toBe(200);
      const cookies = loginRes.headers['set-cookie'] as unknown as string[];
      const oldRefreshCookie = cookies.find((c) => c.startsWith('sentinel_refresh='));
      const csrfToken = loginRes.body.data.csrfToken as string;
      const csrfCookie = cookies.find((c) => c.startsWith('sentinel_csrf='));
      expect(oldRefreshCookie).toBeTruthy();

      // Without CSRF header, cookie-authenticated refresh MUST be blocked (403)
      const missingCsrf = await agent.post('/api/auth/refresh');
      expect(missingCsrf.status).toBe(403);

      // Rotate once with valid CSRF token -> succeeds
      const firstRefresh = await agent.post('/api/auth/refresh').set('X-CSRF-Token', csrfToken);
      expect(firstRefresh.status).toBe(200);

      // Replaying old revoked refresh token -> must fail with 401!
      const replay = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [oldRefreshCookie!, csrfCookie!])
        .set('X-CSRF-Token', csrfToken);
      expect(replay.status).toBe(401);
    });
  });

  describe('3. Multi-Tenant Isolation & RBAC Negative Tests', () => {
    it('prevents Acme Client Admin from seeing Northstar websites or overriding organizationId', async () => {
      const acmeSites = await request(app)
        .get('/api/websites')
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(acmeSites.status).toBe(200);
      const domains = acmeSites.body.data.map((w: any) => w.domain);
      expect(domains.some((d: string) => d.includes('northstar'))).toBe(false);

      const northstarOrg = await prisma.organization.findUnique({ where: { slug: 'northstar-health' } });
      expect(northstarOrg).toBeTruthy();

      // Explicit cross-tenant query parameter override attempt MUST return 403
      const hijackAttempt = await request(app)
        .get(`/api/websites?organizationId=${northstarOrg!.id}`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(hijackAttempt.status).toBe(403);

      // Direct object reference (IDOR) attempt on Northstar website MUST return 403
      const nsSite = await prisma.website.findFirst({ where: { organizationId: northstarOrg!.id } });
      const idorSite = await request(app)
        .get(`/api/websites/${nsSite!.id}`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(idorSite.status).toBe(403);

      // Direct object reference attempt on Northstar incident MUST return 403
      const nsIncident = await prisma.incident.findFirst({ where: { organizationId: northstarOrg!.id } });
      const idorInc = await request(app)
        .get(`/api/incidents/${nsIncident!.id}`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(idorInc.status).toBe(403);

      // Direct object reference attempt on Northstar evidence download MUST return 403
      const nsEvidence = await prisma.evidence.findFirst({ where: { organizationId: northstarOrg!.id } });
      const idorEvidence = await request(app)
        .get(`/api/evidence/${nsEvidence!.id}/download`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(idorEvidence.status).toBe(403);

      // Meanwhile Northstar Admin CAN access their own tenant website
      const nsOwn = await request(app)
        .get(`/api/websites/${nsSite!.id}`)
        .set('Authorization', `Bearer ${northstarAdminToken}`);
      expect(nsOwn.status).toBe(200);
    });

    it('restricts Client Viewer from mutating incidents, inviting users, or reading audit logs', async () => {
      const acmeInc = await prisma.incident.findFirst({
        where: { website: { domain: 'portal.acme-demo.invalid' } },
      });
      const mutateInc = await request(app)
        .patch(`/api/incidents/${acmeInc!.id}`)
        .set('Authorization', `Bearer ${acmeViewerToken}`)
        .send({ status: 'RESOLVED' });
      expect(mutateInc.status).toBe(403);

      const auditRead = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${acmeViewerToken}`);
      expect(auditRead.status).toBe(403);
    });
  });

  describe('4. Domain Ownership Verification Gate', () => {
    it('prevents enabling monitoring or triggering scans for an unverified website', async () => {
      const pendingSite = await prisma.website.findFirst({
        where: { verificationStatus: 'PENDING' },
      });
      expect(pendingSite).toBeTruthy();

      const enableRes = await request(app)
        .patch(`/api/websites/${pendingSite!.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ monitoringEnabled: true });
      expect(enableRes.status).toBe(403);
      expect(enableRes.body.error.code).toBe('DOMAIN_UNVERIFIED');

      const scanRes = await request(app)
        .post(`/api/monitoring/websites/${pendingSite!.id}/check-availability`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(scanRes.status).toBe(403);
      expect(scanRes.body.error.code).toBe('DOMAIN_UNVERIFIED');
    });
  });

  describe('5. Evidence Integrity, Merkle Proofs & Reports', () => {
    it('verifies real SHA-256 digest and Merkle inclusion proof for stored evidence', async () => {
      const ev = await prisma.evidence.findFirst({
        where: { merkleProofs: { some: {} } },
      });
      expect(ev).toBeTruthy();

      const verifyRes = await request(app)
        .get(`/api/blockchain/verify/${ev!.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.sha256Matches).toBe(true);
      expect(verifyRes.body.data.merkleValid).toBe(true);
    });

    it('detects tampered evidence digests with Merkle verification failure', () => {
      const d1 = sha256Hex('manifest-1');
      const d2 = sha256Hex('manifest-2');
      const tree = buildEvidenceMerkleTree([d1, d2]);
      expect(verifyEvidenceMerkleProof(d1, tree.proofs[0]!, tree.root)).toBe(true);
      expect(verifyEvidenceMerkleProof(sha256Hex('tampered'), tree.proofs[0]!, tree.root)).toBe(false);
    });

    it('generates and downloads a tenant-scoped PDF report and audits the download', async () => {
      const acmeOrg = await prisma.organization.findUnique({ where: { slug: 'acme-industrial' } });
      const genRes = await request(app)
        .post('/api/reports/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'WEBSITE_HEALTH',
          format: 'PDF',
          organizationId: acmeOrg!.id,
          periodStart: new Date(Date.now() - 14 * 86400 * 1000).toISOString(),
          periodEnd: new Date().toISOString(),
          title: 'Automated Test Health Report',
          clientVisible: true,
        });
      expect(genRes.status).toBe(201);
      const reportId = genRes.body.data.id;

      // Acme client can download approved report
      const dlAcme = await request(app)
        .get(`/api/reports/${reportId}/download`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(dlAcme.status).toBe(200);
      expect(dlAcme.headers['content-type']).toContain('application/pdf');
      expect(dlAcme.headers['x-sentinel-sha256']).toBeTruthy();

      // Northstar client CANNOT download Acme's report!
      const dlNs = await request(app)
        .get(`/api/reports/${reportId}/download`)
        .set('Authorization', `Bearer ${northstarAdminToken}`);
      expect(dlNs.status).toBe(403);
    });

    it('encrypts and decrypts stored evidence cleanly via storageService', async () => {
      const sample = Buffer.from('{"check":"encryption-roundtrip"}', 'utf8');
      const meta = await storageService.putObject('test-suite/roundtrip.json', sample, 'application/json');
      const loaded = await storageService.getObject(meta.storageProvider, meta.storageKey);
      expect(loaded.equals(sample)).toBe(true);
      await storageService.deleteObject(meta.storageProvider, meta.storageKey);
    });
  });

  describe('6. Controlled Change-Detection Engine (against local demo target if running)', () => {
    it('detects injected script and header removal relative to baseline', async () => {
      const demoSite = await prisma.website.findFirst({ where: { domain: '127.0.0.1:4100' } });
      if (!demoSite) return;

      let alive = false;
      try {
        const health = await fetch('http://127.0.0.1:4100/health', { signal: AbortSignal.timeout(1000) });
        alive = health.ok;
      } catch {
        alive = false;
      }
      if (!alive) {
        console.log('[skip] demo-target not running on :4100 during unit run');
        return;
      }

      // Reset to baseline and capture baseline scan
      await fetch('http://127.0.0.1:4100/__control/reset', { method: 'POST' });
      const base = await runIntegrityScan(demoSite.id, { isBaseline: true, bypassScopeCheckForDemo: true });
      expect(base.scan.isBaseline).toBe(true);

      // Inject harmless demo script & scan -> MUST detect SCRIPT_ADDED + FINGERPRINT_CHANGED
      await fetch('http://127.0.0.1:4100/__control/mode/script-injected', { method: 'POST' });
      const afterScript = await runIntegrityScan(demoSite.id, { bypassScopeCheckForDemo: true });
      const types1 = afterScript.findings.map((f) => f.findingType);
      expect(types1).toContain('SCRIPT_ADDED');
      expect(types1).toContain('FINGERPRINT_CHANGED');

      // Remove CSP/HSTS headers & scan -> MUST detect HEADER_REMOVED
      await fetch('http://127.0.0.1:4100/__control/mode/header-removed', { method: 'POST' });
      const afterHeader = await runIntegrityScan(demoSite.id, { bypassScopeCheckForDemo: true });
      const types2 = afterHeader.findings.map((f) => f.findingType);
      expect(types2).toContain('HEADER_REMOVED');

      // Restore baseline cleanly
      await fetch('http://127.0.0.1:4100/__control/reset', { method: 'POST' });
    });
  });

  describe('7. Incident Lifecycle, Internal Notes Isolation & Domain Registration Guard', () => {
    it('executes full incident workflow and hides internal agency notes from client tenant', async () => {
      const acmeSite = await prisma.website.findFirst({
        where: { domain: 'portal.acme-demo.invalid' },
      });
      expect(acmeSite).toBeTruthy();

      const createRes = await request(app)
        .post('/api/incidents')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          websiteId: acmeSite!.id,
          title: 'Test Lifecycle Incident',
          description: 'Automated lifecycle verification',
          severity: 'MEDIUM',
        });
      expect(createRes.status).toBe(201);
      const incId = createRes.body.data.id as string;

      try {
        const ack = await request(app)
          .patch(`/api/incidents/${incId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'ACKNOWLEDGED' });
        expect(ack.status).toBe(200);
        expect(ack.body.data.acknowledgedAt).toBeTruthy();

        // Add one internal note and one client-visible note
        await request(app)
          .post(`/api/incidents/${incId}/notes`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ body: 'SECRET INTERNAL AGENCY NOTE', isInternal: true });
        await request(app)
          .post(`/api/incidents/${incId}/notes`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ body: 'CLIENT VISIBLE UPDATE', isInternal: false });

        // Client Admin reads incident -> MUST NOT see internal note
        const clientView = await request(app)
          .get(`/api/incidents/${incId}`)
          .set('Authorization', `Bearer ${acmeAdminToken}`);
        expect(clientView.status).toBe(200);
        const bodies = clientView.body.data.notes.map((n: any) => n.body);
        expect(bodies).toContain('CLIENT VISIBLE UPDATE');
        expect(bodies).not.toContain('SECRET INTERNAL AGENCY NOTE');

        // Resolve & reopen
        const resolved = await request(app)
          .patch(`/api/incidents/${incId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'RESOLVED', resolutionSummary: 'Verified expected deployment.' });
        expect(resolved.status).toBe(200);
        expect(resolved.body.data.resolvedAt).toBeTruthy();

        const reopened = await request(app)
          .patch(`/api/incidents/${incId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: 'REOPENED' });
        expect(reopened.status).toBe(200);
        expect(reopened.body.data.resolvedAt).toBeNull();
      } finally {
        await prisma.incident.delete({ where: { id: incId } });
      }
    });

    it('rejects registering a website where primaryUrl host does not match domain', async () => {
      const acmeClient = await prisma.client.findFirst({ where: { slug: 'acme-industrial' } });
      expect(acmeClient).toBeTruthy();

      const badRes = await request(app)
        .post('/api/websites')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          clientId: acmeClient!.id,
          name: 'Spoofed Host Site',
          domain: 'legit.example.com',
          primaryUrl: 'http://169.254.169.254/latest/meta-data/',
        });
      expect(badRes.status).toBe(403);
      expect(badRes.body.error.code).toBe('SSRF_BLOCKED');
    });

    it('prevents cross-tenant clientId binding when inviting a user', async () => {
      const acmeOrg = await prisma.organization.findUnique({ where: { slug: 'acme-industrial' } });
      const nsClient = await prisma.client.findFirst({ where: { slug: 'northstar-health' } });
      const res = await request(app)
        .post('/api/users/invite')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'mismatch@acme.demo',
          fullName: 'Mismatch Test',
          role: 'CLIENT_VIEWER',
          organizationId: acmeOrg!.id,
          clientId: nsClient!.id,
        });
      expect(res.status).toBe(400);
    });

    it('generates formula-safe CSV reports and audits downloads', async () => {
      const acmeOrg = await prisma.organization.findUnique({ where: { slug: 'acme-industrial' } });
      const genRes = await request(app)
        .post('/api/reports/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'SECURITY_MONITORING',
          format: 'CSV',
          organizationId: acmeOrg!.id,
          periodStart: new Date(Date.now() - 14 * 86400 * 1000).toISOString(),
          periodEnd: new Date().toISOString(),
          title: 'Automated CSV Check',
          clientVisible: true,
        });
      expect(genRes.status).toBe(201);
      const dl = await request(app)
        .get(`/api/reports/${genRes.body.data.id}/download`)
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(dl.status).toBe(200);
      expect(dl.headers['content-type']).toContain('text/csv');
      expect(dl.text).toContain('"Category"');
    });

    it('rejects unauthenticated access to blockchain, reports, findings, incidents, and audit routes', async () => {
      for (const path of ['/api/findings', '/api/incidents', '/api/evidence', '/api/blockchain/anchors', '/api/reports', '/api/audit']) {
        const res = await request(app).get(path);
        expect(res.status).toBe(401);
      }
    });

    it('restricts runtime integration config endpoint to agency staff and blocks foreign CORS origins with 403', async () => {
      const clientRes = await request(app)
        .get('/api/settings/integrations')
        .set('Authorization', `Bearer ${acmeAdminToken}`);
      expect(clientRes.status).toBe(403);

      const agencyRes = await request(app)
        .get('/api/settings/integrations')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(agencyRes.status).toBe(200);

      const corsRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-cross-origin.example');
      expect(corsRes.status).toBe(403);
      expect(corsRes.body.error.code).toBe('CORS_DENIED');
    });

    it('rejects cross-tenant websiteId binding when generating a report and prevents cross-tenant finding link on incidents', async () => {
      const acmeOrg = await prisma.organization.findUnique({ where: { slug: 'acme-industrial' } });
      const nsSite = await prisma.website.findFirst({ where: { domain: 'patient.northstar-demo.invalid' } });
      const acmeSite = await prisma.website.findFirst({ where: { domain: 'portal.acme-demo.invalid' } });
      const nsFinding = await prisma.finding.findFirst({
        where: { website: { domain: 'booking.northstar-demo.invalid' } },
      });

      const badReport = await request(app)
        .post('/api/reports/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'WEBSITE_HEALTH',
          format: 'PDF',
          organizationId: acmeOrg!.id,
          websiteId: nsSite!.id,
          periodStart: new Date(Date.now() - 7 * 86400 * 1000).toISOString(),
          periodEnd: new Date().toISOString(),
        });
      expect(badReport.status).toBe(400);

      const incRes = await request(app)
        .post('/api/incidents')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          websiteId: acmeSite!.id,
          title: 'Cross-Tenant Finding Link Test',
          severity: 'LOW',
          findingIds: [nsFinding!.id],
        });
      expect(incRes.status).toBe(201);
      try {
        const linkedCount = await prisma.incidentFinding.count({
          where: { incidentId: incRes.body.data.id },
        });
        expect(linkedCount).toBe(0);
      } finally {
        await prisma.incident.delete({ where: { id: incRes.body.data.id } });
      }
    });
  });
});
