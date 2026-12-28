import 'dotenv/config';
import path from 'node:path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

import { PERMISSIONS, ROLE_PERMISSIONS, ROLES, type RoleName } from '@sentinel/shared';
import { prisma } from '../src/db/prisma.js';
import {
  buildEvidenceMerkleTree,
  hashPassword,
  sha256CanonicalJson,
  sha256Hex,
} from '../src/lib/crypto.js';
import { storageService } from '../src/services/storage/storageService.js';

const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  PLATFORM_ADMIN: 'LaunchPixel Platform Administrator with full portfolio, policy, and tenant governance.',
  OPERATOR: 'LaunchPixel Operator / Analyst responsible for monitoring review, incident handling, and reporting.',
  CLIENT_ADMIN: 'Client Administrator restricted strictly to their own organization.',
  CLIENT_VIEWER: 'Read-only Client Viewer restricted to assigned tenant health, alerts, and approved reports.',
};

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('REFUSED: Demo seed script must NEVER run when NODE_ENV=production.');
  }
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error(
      'REFUSED: Demo seeding is disabled by default to protect real workspaces. Set ALLOW_DEMO_SEED=true explicitly only for automated tests or isolated dev sandboxes.'
    );
  }
  console.log('[SENTINEL seed] Seeding RBAC roles & permissions...');

  const permissionMap = new Map<string, string>();
  for (const key of Object.values(PERMISSIONS)) {
    const p = await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: `Permission: ${key}` },
    });
    permissionMap.set(key, p.id);
  }

  const roleMap = new Map<RoleName, string>();
  for (const roleName of Object.values(ROLES)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: { description: ROLE_DESCRIPTIONS[roleName] },
      create: { name: roleName, description: ROLE_DESCRIPTIONS[roleName] },
    });
    roleMap.set(roleName, role.id);

    for (const permKey of ROLE_PERMISSIONS[roleName]) {
      const permId = permissionMap.get(permKey);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: {},
        create: { roleId: role.id, permissionId: permId },
      });
    }
  }

  console.log('[SENTINEL seed] Seeding DEMO organizations & clients...');
  const agencyOrg = await prisma.organization.upsert({
    where: { slug: 'launchpixel-agency' },
    update: {},
    create: {
      name: 'LaunchPixel Agency',
      slug: 'launchpixel-agency',
      type: 'AGENCY',
      contactEmail: 'ops@launchpixel.demo',
      isDemoData: true,
    },
  });

  const acmeOrg = await prisma.organization.upsert({
    where: { slug: 'acme-industrial' },
    update: {},
    create: {
      name: 'Acme Industrial Corp (DEMO)',
      slug: 'acme-industrial',
      type: 'CLIENT',
      contactEmail: 'security@acme.demo',
      isDemoData: true,
    },
  });

  const northstarOrg = await prisma.organization.upsert({
    where: { slug: 'northstar-health' },
    update: {},
    create: {
      name: 'Northstar Health Labs (DEMO)',
      slug: 'northstar-health',
      type: 'CLIENT',
      contactEmail: 'it@northstar.demo',
      isDemoData: true,
    },
  });

  const acmeClient = await prisma.client.upsert({
    where: { organizationId_slug: { organizationId: acmeOrg.id, slug: 'acme-industrial' } },
    update: {},
    create: {
      organizationId: acmeOrg.id,
      name: 'Acme Industrial Corp',
      slug: 'acme-industrial',
      industry: 'Manufacturing & B2B',
      primaryContactName: 'Priya Menon',
      primaryContactEmail: 'admin@acme.demo',
      notificationEmail: 'alerts@acme.demo',
      notes: 'DEMO DATA client tenant for platform evaluation.',
      isDemoData: true,
    },
  });

  const northstarClient = await prisma.client.upsert({
    where: { organizationId_slug: { organizationId: northstarOrg.id, slug: 'northstar-health' } },
    update: {},
    create: {
      organizationId: northstarOrg.id,
      name: 'Northstar Health Labs',
      slug: 'northstar-health',
      industry: 'Diagnostics & Healthcare',
      primaryContactName: 'David Okafor',
      primaryContactEmail: 'admin@northstar.demo',
      notificationEmail: 'ops@northstar.demo',
      notes: 'DEMO DATA second isolated client tenant.',
      isDemoData: true,
    },
  });

  console.log('[SENTINEL seed] Seeding demo user accounts...');
  const seedUsers = [
    {
      email: 'admin@launchpixel.demo',
      fullName: 'Aarav Sharma',
      password: 'SentinelAdmin!2026',
      orgId: agencyOrg.id,
      clientId: null,
      role: ROLES.PLATFORM_ADMIN,
    },
    {
      email: 'operator@launchpixel.demo',
      fullName: 'Maya Patel',
      password: 'SentinelOps!2026',
      orgId: agencyOrg.id,
      clientId: null,
      role: ROLES.OPERATOR,
    },
    {
      email: 'admin@acme.demo',
      fullName: 'Priya Menon',
      password: 'AcmeAdmin!2026',
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      role: ROLES.CLIENT_ADMIN,
    },
    {
      email: 'viewer@acme.demo',
      fullName: 'Rohan Desai',
      password: 'AcmeViewer!2026',
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      role: ROLES.CLIENT_VIEWER,
    },
    {
      email: 'admin@northstar.demo',
      fullName: 'David Okafor',
      password: 'Northstar!2026',
      orgId: northstarOrg.id,
      clientId: northstarClient.id,
      role: ROLES.CLIENT_ADMIN,
    },
  ];

  const userIds: Record<string, string> = {};
  for (const u of seedUsers) {
    const existing = await prisma.user.findUnique({ where: { email: u.email } });
    const user =
      existing ??
      (await prisma.user.create({
        data: {
          email: u.email,
          fullName: u.fullName,
          passwordHash: await hashPassword(u.password),
          isActive: true,
        },
      }));
    userIds[u.email] = user.id;

    await prisma.membership.upsert({
      where: { userId_organizationId: { userId: user.id, organizationId: u.orgId } },
      update: { roleId: roleMap.get(u.role)!, clientId: u.clientId },
      create: {
        userId: user.id,
        organizationId: u.orgId,
        clientId: u.clientId,
        roleId: roleMap.get(u.role)!,
        isPrimary: true,
      },
    });
  }

  console.log('[SENTINEL seed] Seeding DEMO websites, verification, telemetry & evidence...');

  const websiteDefs = [
    {
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      name: 'Acme Controlled Demo Target',
      domain: '127.0.0.1:4100',
      primaryUrl: 'http://127.0.0.1:4100/',
      hostingProvider: 'Local Test Fixture',
      cmsPlatform: 'Custom Node HTML',
      environment: 'DEMO' as const,
      criticality: 'HIGH' as const,
      tags: ['demo-target', 'change-detection', 'local'],
      healthStatus: 'OPERATIONAL' as const,
      verificationStatus: 'VERIFIED' as const,
      monitoringEnabled: true,
      scopeApproved: true,
      lastResponseTimeMs: 18,
      lastHttpStatus: 200,
      tlsDaysAhead: null,
      tlsIssuer: null,
    },
    {
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      name: 'Acme Industrial Portal',
      domain: 'portal.acme-demo.invalid',
      primaryUrl: 'https://portal.acme-demo.invalid/',
      hostingProvider: 'AWS CloudFront',
      cmsPlatform: 'Next.js',
      environment: 'PRODUCTION' as const,
      criticality: 'CRITICAL' as const,
      tags: ['storefront', 'b2b', 'demo-data'],
      healthStatus: 'DEGRADED' as const,
      verificationStatus: 'VERIFIED' as const,
      monitoringEnabled: false,
      scopeApproved: true,
      lastResponseTimeMs: 842,
      lastHttpStatus: 200,
      tlsDaysAhead: 14,
      tlsIssuer: "Let's Encrypt R11",
    },
    {
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      name: 'Acme Marketing Site',
      domain: 'www.acme-demo.invalid',
      primaryUrl: 'https://www.acme-demo.invalid/',
      hostingProvider: 'Vercel',
      cmsPlatform: 'Webflow',
      environment: 'PRODUCTION' as const,
      criticality: 'MEDIUM' as const,
      tags: ['marketing', 'demo-data'],
      healthStatus: 'OPERATIONAL' as const,
      verificationStatus: 'VERIFIED' as const,
      monitoringEnabled: false,
      scopeApproved: true,
      lastResponseTimeMs: 214,
      lastHttpStatus: 200,
      tlsDaysAhead: 74,
      tlsIssuer: 'Google Trust Services WE1',
    },
    {
      orgId: acmeOrg.id,
      clientId: acmeClient.id,
      name: 'Acme Careers (Pending Verify)',
      domain: 'careers.acme-demo.invalid',
      primaryUrl: 'https://careers.acme-demo.invalid/',
      hostingProvider: 'Netlify',
      cmsPlatform: 'Astro',
      environment: 'STAGING' as const,
      criticality: 'LOW' as const,
      tags: ['unverified', 'demo-data'],
      healthStatus: 'UNKNOWN' as const,
      verificationStatus: 'PENDING' as const,
      monitoringEnabled: false,
      scopeApproved: false,
      lastResponseTimeMs: null,
      lastHttpStatus: null,
      tlsDaysAhead: null,
      tlsIssuer: null,
    },
    {
      orgId: northstarOrg.id,
      clientId: northstarClient.id,
      name: 'Northstar Patient Portal',
      domain: 'patient.northstar-demo.invalid',
      primaryUrl: 'https://patient.northstar-demo.invalid/',
      hostingProvider: 'GCP Cloud Run',
      cmsPlatform: 'React SPA',
      environment: 'PRODUCTION' as const,
      criticality: 'CRITICAL' as const,
      tags: ['healthcare', 'portal', 'demo-data'],
      healthStatus: 'OPERATIONAL' as const,
      verificationStatus: 'VERIFIED' as const,
      monitoringEnabled: false,
      scopeApproved: true,
      lastResponseTimeMs: 189,
      lastHttpStatus: 200,
      tlsDaysAhead: 62,
      tlsIssuer: 'DigiCert TLS RSA SHA256',
    },
    {
      orgId: northstarOrg.id,
      clientId: northstarClient.id,
      name: 'Northstar Lab Booking API',
      domain: 'booking.northstar-demo.invalid',
      primaryUrl: 'https://booking.northstar-demo.invalid/',
      hostingProvider: 'Cloudflare Pages',
      cmsPlatform: 'WordPress',
      environment: 'PRODUCTION' as const,
      criticality: 'HIGH' as const,
      tags: ['booking', 'wordpress', 'demo-data'],
      healthStatus: 'DOWN' as const,
      verificationStatus: 'VERIFIED' as const,
      monitoringEnabled: false,
      scopeApproved: true,
      lastResponseTimeMs: 5200,
      lastHttpStatus: 503,
      tlsDaysAhead: 9,
      tlsIssuer: "Let's Encrypt E5",
    },
  ];

  const existingSiteCount = await prisma.website.count();
  if (existingSiteCount === 0) {
    const createdSites: { id: string; domain: string; orgId: string; clientId: string; name: string }[] = [];

    for (const def of websiteDefs) {
      const site = await prisma.website.create({
        data: {
          organizationId: def.orgId,
          clientId: def.clientId,
          name: def.name,
          domain: def.domain,
          primaryUrl: def.primaryUrl,
          hostingProvider: def.hostingProvider,
          cmsPlatform: def.cmsPlatform,
          environment: def.environment,
          criticality: def.criticality,
          tags: def.tags,
          healthStatus: def.healthStatus,
          verificationStatus: def.verificationStatus,
          monitoringEnabled: def.monitoringEnabled,
          scopeApproved: def.scopeApproved,
          scopeApprovedAt: def.scopeApproved ? new Date() : null,
          scopeApprovedById: def.scopeApproved ? userIds['admin@launchpixel.demo'] : null,
          lastCheckAt: def.lastHttpStatus ? new Date() : null,
          lastSuccessfulCheckAt: def.lastHttpStatus === 200 ? new Date() : null,
          lastResponseTimeMs: def.lastResponseTimeMs,
          lastHttpStatus: def.lastHttpStatus,
          tlsExpiresAt: def.tlsDaysAhead !== null ? new Date(Date.now() + def.tlsDaysAhead * 86400 * 1000) : null,
          tlsIssuer: def.tlsIssuer,
          isDemoData: true,
          monitoringConfig: {
            create: {
              organizationId: def.orgId,
              checkIntervalSec: 300,
              integrityIntervalHours: 24,
              allowedPaths: ['/', '/about', '/contact'],
              maxPagesPerScan: 5,
            },
          },
        },
      });
      createdSites.push({ id: site.id, domain: site.domain, orgId: site.organizationId, clientId: site.clientId, name: site.name });

      // DomainVerification row
      const token = sha256Hex(`demo-verify-${def.domain}`).slice(0, 32);
      await prisma.domainVerification.create({
        data: {
          organizationId: def.orgId,
          websiteId: site.id,
          method: def.domain.startsWith('127.0.0.1') ? 'DEMO_FIXTURE_LOCAL' : 'DNS_TXT',
          token,
          dnsRecordName: `_sentinel-verify.${def.domain.split(':')[0]}`,
          dnsRecordValue: `sentinel-verify=${token}`,
          status: def.verificationStatus,
          verifiedAt: def.verificationStatus === 'VERIFIED' ? new Date() : null,
          expiresAt: new Date(Date.now() + 14 * 86400 * 1000),
        },
      });

      // Seed 14 days of historical availability scans for real DB-backed charts
      if (def.lastHttpStatus !== null) {
        const scansData = [];
        for (let d = 13; d >= 0; d--) {
          const ts = new Date(Date.now() - d * 86400 * 1000 - 3600_000);
          const isOutageSample = def.healthStatus === 'DOWN' && d <= 1;
          scansData.push({
            organizationId: def.orgId,
            websiteId: site.id,
            type: 'AVAILABILITY' as const,
            status: isOutageSample ? ('FAILED' as const) : ('COMPLETED' as const),
            probeLocation: 'demo-seed-fixture',
            targetUrl: def.primaryUrl,
            finalUrl: def.primaryUrl,
            httpStatus: isOutageSample ? 503 : 200,
            responseTimeMs: isOutageSample
              ? 4800 + d * 120
              : Math.max(20, (def.lastResponseTimeMs ?? 200) + ((d * 37) % 140) - 70),
            startedAt: ts,
            completedAt: new Date(ts.getTime() + 250),
            durationMs: 250,
            isDemoData: true,
            createdAt: ts,
          });
        }
        await prisma.scan.createMany({ data: scansData });

        // Performance snapshots (clearly separated LAB vs FIELD)
        await prisma.performanceSnapshot.createMany({
          data: [
            {
              organizationId: def.orgId,
              websiteId: site.id,
              url: def.primaryUrl,
              dataSource: 'LAB',
              strategy: 'MOBILE',
              lcpMs: def.healthStatus === 'DEGRADED' ? 3420 : 1850,
              inpMs: def.healthStatus === 'DEGRADED' ? 290 : 130,
              cls: def.healthStatus === 'DEGRADED' ? 0.14 : 0.04,
              ttfbMs: def.lastResponseTimeMs ?? 240,
              fcpMs: 1120,
              performanceScore: def.healthStatus === 'DEGRADED' ? 68 : 91,
              rawMetrics: { note: 'DEMO DATA Lighthouse lab fixture' },
              isDemoData: true,
            },
            {
              organizationId: def.orgId,
              websiteId: site.id,
              url: def.primaryUrl,
              dataSource: 'FIELD',
              strategy: 'MOBILE',
              lcpMs: def.healthStatus === 'DEGRADED' ? 2890 : 1620,
              inpMs: def.healthStatus === 'DEGRADED' ? 210 : 98,
              cls: 0.05,
              ttfbMs: 310,
              fcpMs: 1290,
              performanceScore: null,
              rawMetrics: { note: 'DEMO DATA CrUX real-user field fixture' },
              isDemoData: true,
            },
          ],
        });

        // SEO Check Snapshot
        await prisma.seoCheckSnapshot.create({
          data: {
            organizationId: def.orgId,
            websiteId: site.id,
            robotsTxtOk: true,
            robotsTxtUrl: `${def.primaryUrl}robots.txt`,
            sitemapOk: def.name !== 'Acme Marketing Site',
            sitemapUrl: `${def.primaryUrl}sitemap.xml`,
            canonicalUrl: def.primaryUrl,
            indexable: true,
            httpsEnabled: def.primaryUrl.startsWith('https://'),
            pageTitle: `${def.name} — Home`,
            metaDescription: `DEMO technical SEO observation for ${def.name}.`,
            brokenLinks: def.healthStatus === 'DEGRADED' ? [{ url: `${def.primaryUrl}legacy`, statusCode: 404 }] : [],
            redirectIssues: [],
            issues:
              def.healthStatus === 'DEGRADED'
                ? [{ code: 'BROKEN_LINKS', severity: 'MEDIUM', message: '1 broken internal link detected (DEMO DATA).' }]
                : [],
            isDemoData: true,
          },
        });
      }
    }

    const acmePortal = createdSites.find((s) => s.domain === 'portal.acme-demo.invalid')!;
    const acmeMarketing = createdSites.find((s) => s.domain === 'www.acme-demo.invalid')!;
    const nsBooking = createdSites.find((s) => s.domain === 'booking.northstar-demo.invalid')!;
    const nsPatient = createdSites.find((s) => s.domain === 'patient.northstar-demo.invalid')!;

    // Real encrypted Evidence manifests + real Merkle tree proofs for Acme & Northstar
    const createSeededEvidence = async (site: typeof acmePortal, label: string, payloadObj: Record<string, unknown>) => {
      const { canonical } = sha256CanonicalJson({ ...payloadObj, demoData: true });
      const key = `${site.orgId}/${site.id}/seed/${sha256Hex(label).slice(0, 10)}.json`;
      const stored = await storageService.putObject(key, Buffer.from(canonical, 'utf8'), 'application/json');
      return prisma.evidence.create({
        data: {
          organizationId: site.orgId,
          clientId: site.clientId,
          websiteId: site.id,
          evidenceType: 'SCAN_MANIFEST',
          title: `[DEMO] ${label}`,
          storageProvider: stored.storageProvider,
          storageKey: stored.storageKey,
          sha256Digest: stored.sha256Digest,
          fileSizeBytes: stored.fileSizeBytes,
          mimeType: 'application/json',
          retentionDays: 365,
          verificationStatus: 'PENDING_ANCHORING',
          isDemoData: true,
          metadata: { demo: true, note: 'Stored encrypted locally with genuine SHA-256 digest & Merkle proof.' },
        },
      });
    };

    const ev1 = await createSeededEvidence(acmePortal, 'Baseline Integrity Manifest — Acme Portal', {
      site: acmePortal.domain,
      scripts: ['/assets/bundle.js', '/assets/vendor.js'],
      csp: "default-src 'self'",
    });
    const ev2 = await createSeededEvidence(acmeMarketing, 'Integrity Scan Manifest — Acme Marketing', {
      site: acmeMarketing.domain,
      scripts: ['/assets/site.js'],
      csp: "default-src 'self'",
    });
    const ev3 = await createSeededEvidence(nsPatient, 'Baseline Integrity Manifest — Northstar Patient', {
      site: nsPatient.domain,
      scripts: ['/static/main.js'],
      hsts: 'max-age=31536000',
    });

    // Build real Merkle tree for Acme evidence batch (unanchored on-chain — honest PENDING state!)
    const acmeTree = buildEvidenceMerkleTree([ev1.sha256Digest, ev2.sha256Digest]);
    const acmeManifest = await prisma.evidenceManifest.create({
      data: {
        organizationId: acmeOrg.id,
        batchRef: 'DEMO-BATCH-ACME-001',
        canonicalPayload: { batchRef: 'DEMO-BATCH-ACME-001', merkleRoot: acmeTree.root, count: 2, demo: true },
        manifestHash: sha256Hex(acmeTree.root),
        merkleRoot: acmeTree.root,
        evidenceCount: 2,
        status: 'DISABLED',
      },
    });
    const acmeAnchor = await prisma.blockchainAnchor.create({
      data: {
        organizationId: acmeOrg.id,
        manifestId: acmeManifest.id,
        merkleRoot: acmeTree.root,
        batchRef: 'DEMO-BATCH-ACME-001',
        network: 'polygon-amoy',
        chainId: 80002,
        status: 'DISABLED',
        errorMessage: 'Polygon Amoy wallet not configured — Merkle proof verified locally.',
      },
    });
    await prisma.merkleProof.createMany({
      data: [ev1, ev2].map((ev, idx) => ({
        evidenceId: ev.id,
        manifestId: acmeManifest.id,
        anchorId: acmeAnchor.id,
        leafHash: acmeTree.leaves[idx]!,
        leafIndex: idx,
        proofJson: acmeTree.proofs[idx] as unknown as object,
        merkleRoot: acmeTree.root,
      })),
    });

    // Findings (clearly labeled DEMO DATA indicators)
    const finding1 = await prisma.finding.create({
      data: {
        organizationId: acmeOrg.id,
        websiteId: acmePortal.id,
        dedupKey: 'demo-finding-acme-script-1',
        affectedUrl: 'https://cdn-analytics.example-demo.invalid/tag.js',
        findingType: 'SCRIPT_ADDED',
        severity: 'HIGH',
        confidence: 'HIGH',
        title: '[DEMO] Unexpected external script observed on checkout',
        description: 'Sample finding showing how an unapproved external script is surfaced for human investigation (DEMO DATA).',
        currentValue: 'https://cdn-analytics.example-demo.invalid/tag.js',
        status: 'INVESTIGATING',
        evidenceId: ev1.id,
        isDemoData: true,
      },
    });

    await prisma.finding.create({
      data: {
        organizationId: acmeOrg.id,
        websiteId: acmePortal.id,
        dedupKey: 'demo-finding-acme-tls-1',
        affectedUrl: acmePortal.domain,
        findingType: 'TLS_EXPIRING_SOON',
        severity: 'MEDIUM',
        confidence: 'HIGH',
        title: '[DEMO] TLS certificate expires within 14 days',
        description: 'Certificate renewal indicator for human follow-up.',
        currentValue: '14 days remaining',
        status: 'NEW',
        isDemoData: true,
      },
    });

    const nsFinding = await prisma.finding.create({
      data: {
        organizationId: northstarOrg.id,
        websiteId: nsBooking.id,
        dedupKey: 'demo-finding-ns-outage-1',
        affectedUrl: 'https://booking.northstar-demo.invalid/',
        findingType: 'OUTAGE_CONFIRMED',
        severity: 'CRITICAL',
        confidence: 'HIGH',
        title: '[DEMO] Confirmed HTTP 503 outage on Lab Booking API',
        description: 'Two consecutive probe checks returned HTTP 503 Service Unavailable (DEMO DATA).',
        currentValue: 'HTTP 503',
        status: 'ACKNOWLEDGED',
        isDemoData: true,
      },
    });

    // Incidents
    const inc1 = await prisma.incident.create({
      data: {
        organizationId: acmeOrg.id,
        websiteId: acmePortal.id,
        title: '[DEMO] Investigate unapproved script tag on Acme Portal',
        description: 'Operator review required to confirm whether the observed script tag matches an approved marketing deployment.',
        severity: 'HIGH',
        status: 'INVESTIGATING',
        assignedToId: userIds['operator@launchpixel.demo'],
        createdById: userIds['admin@launchpixel.demo'],
        acknowledgedAt: new Date(Date.now() - 3 * 3600_000),
        isDemoData: true,
      },
    });
    await prisma.incidentFinding.create({ data: { incidentId: inc1.id, findingId: finding1.id } });
    await prisma.incidentNote.create({
      data: {
        organizationId: acmeOrg.id,
        incidentId: inc1.id,
        authorId: userIds['operator@launchpixel.demo']!,
        body: 'Contacted Acme frontend team to confirm whether this script was added in release v4.12 (DEMO NOTE).',
        isInternal: false,
      },
    });
    await prisma.incidentTimelineEvent.createMany({
      data: [
        {
          organizationId: acmeOrg.id,
          incidentId: inc1.id,
          actorId: userIds['admin@launchpixel.demo'],
          eventType: 'CREATED',
          summary: 'Incident opened from change-detection finding (DEMO DATA).',
        },
        {
          organizationId: acmeOrg.id,
          incidentId: inc1.id,
          actorId: userIds['operator@launchpixel.demo'],
          eventType: 'STATUS_INVESTIGATING',
          summary: 'Assigned to Maya Patel and moved to Investigating.',
        },
      ],
    });

    const inc2 = await prisma.incident.create({
      data: {
        organizationId: northstarOrg.id,
        websiteId: nsBooking.id,
        title: '[DEMO] Northstar Lab Booking API 503 outage',
        description: 'Confirmed availability outage affecting booking workflow (DEMO DATA — strictly isolated to Northstar tenant).',
        severity: 'CRITICAL',
        status: 'OPEN',
        assignedToId: userIds['operator@launchpixel.demo'],
        isDemoData: true,
      },
    });
    await prisma.incidentFinding.create({ data: { incidentId: inc2.id, findingId: nsFinding.id } });
    await prisma.incidentTimelineEvent.create({
      data: {
        organizationId: northstarOrg.id,
        incidentId: inc2.id,
        eventType: 'CREATED',
        summary: 'Opened automatically after confirmed HTTP 503 probe failure (DEMO DATA).',
      },
    });

    // Notifications
    await prisma.notification.createMany({
      data: [
        {
          organizationId: acmeOrg.id,
          type: 'SECURITY_CHANGE_ALERT',
          severity: 'HIGH',
          title: '[DEMO] External script detected on Acme Portal',
          message: 'Review finding in Security Centre to verify deployment approval.',
          relatedEntityType: 'FINDING',
          relatedEntityId: finding1.id,
        },
        {
          organizationId: northstarOrg.id,
          type: 'OUTAGE_ALERT',
          severity: 'CRITICAL',
          title: '[DEMO] Outage on Northstar Lab Booking API',
          message: 'Confirmed HTTP 503 from probe check.',
          relatedEntityType: 'INCIDENT',
          relatedEntityId: inc2.id,
        },
      ],
    });

    // Audit log seed entry
    await prisma.auditLog.create({
      data: {
        organizationId: agencyOrg.id,
        actorId: userIds['admin@launchpixel.demo'],
        actorEmail: 'admin@launchpixel.demo',
        action: 'SYSTEM_DEMO_SEEDED',
        entityType: 'Organization',
        entityId: agencyOrg.id,
        metadata: {
          demoData: true,
          note: 'Initial development demo data initialized. Never run seed in production.',
          evidenceCount: 3,
          northstarEvidenceId: ev3.id,
        },
      },
    });
  }

  console.log('[SENTINEL seed] Done! Demo credentials:');
  console.log('  Platform Admin : admin@launchpixel.demo / SentinelAdmin!2026');
  console.log('  Operator       : operator@launchpixel.demo / SentinelOps!2026');
  console.log('  Client Admin   : admin@acme.demo / AcmeAdmin!2026');
  console.log('  Client Viewer  : viewer@acme.demo / AcmeViewer!2026');
  console.log('  Tenant 2 Admin : admin@northstar.demo / Northstar!2026');
}

main()
  .catch((err) => {
    console.error('[SENTINEL seed] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
