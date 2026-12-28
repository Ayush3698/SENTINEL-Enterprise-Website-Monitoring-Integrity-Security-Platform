import dns from 'node:dns/promises';
import { prisma } from '../../db/prisma.js';
import { randomHex } from '../../lib/crypto.js';
import { Errors } from '../../lib/httpError.js';
import { env } from '../../config/env.js';
import { isLocalTestWebsite } from '../../lib/ssrfGuard.js';

const VERIFICATION_TTL_DAYS = 14;

export function buildDnsRecordSpec(domain: string, token: string) {
  const hostOnly = domain.split(':')[0]!.toLowerCase();
  return {
    dnsRecordName: `_sentinel-verify.${hostOnly}`,
    dnsRecordValue: `sentinel-verify=${token}`,
  };
}

export async function initiateDomainVerification(websiteId: string) {
  const website = await prisma.website.findFirst({
    where: { id: websiteId, isDeleted: false },
  });
  if (!website) throw Errors.notFound('Website not found');

  const token = randomHex(20);
  const { dnsRecordName, dnsRecordValue } = buildDnsRecordSpec(website.domain, token);
  const expiresAt = new Date(Date.now() + VERIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000);

  // Expire any previous pending challenges for this website
  await prisma.domainVerification.updateMany({
    where: { websiteId: website.id, status: 'PENDING' },
    data: { status: 'EXPIRED' },
  });

  const verification = await prisma.domainVerification.create({
    data: {
      organizationId: website.organizationId,
      websiteId: website.id,
      method: 'DNS_TXT',
      token,
      dnsRecordName,
      dnsRecordValue,
      status: 'PENDING',
      expiresAt,
    },
  });

  await prisma.website.update({
    where: { id: website.id },
    data: { verificationStatus: 'PENDING', monitoringEnabled: false },
  });

  return verification;
}

export async function checkDomainVerification(
  websiteId: string,
  options: { resolveTxt?: (hostname: string) => Promise<string[][]> } = {}
) {
  const verification = await prisma.domainVerification.findFirst({
    where: { websiteId, status: { in: ['PENDING', 'FAILED'] } },
    orderBy: { createdAt: 'desc' },
    include: { website: true },
  });

  if (!verification) {
    throw Errors.notFound('No pending domain verification challenge found. Generate a token first.');
  }

  if (verification.expiresAt.getTime() < Date.now()) {
    const expired = await prisma.domainVerification.update({
      where: { id: verification.id },
      data: { status: 'EXPIRED', lastCheckedAt: new Date(), lastError: 'Verification token expired' },
    });
    await prisma.website.update({
      where: { id: websiteId },
      data: { verificationStatus: 'EXPIRED', monitoringEnabled: false },
    });
    return expired;
  }

  // TODO: RE-ENABLE BEFORE PRODUCTION — strictly scoped local dev bypass for configured local test target only (never real domains, never production).
  const isLocalBypass =
    env.NODE_ENV !== 'production' &&
    env.TEMP_LOCAL_TESTING_MODE &&
    isLocalTestWebsite(verification.website.domain, verification.website.primaryUrl);

  // Note: Localhost demo target cannot publish public DNS TXT records; NEVER weaken verification in production.
  const isDevDemo =
    env.NODE_ENV !== 'production' &&
    env.SCANNER_ALLOW_LOCAL_DEMO_TARGET &&
    verification.website.domain.toLowerCase() === env.SCANNER_DEMO_TARGET_HOST.toLowerCase();

  let observedValues: string[] = [];
  let matched = false;
  let lastError: string | null = null;
  let methodOverride: string | undefined;

  if (isLocalBypass) {
    matched = true;
    observedValues = ['LOCAL_TESTING_BYPASS'];
    methodOverride = 'LOCAL_DEV_BYPASS';
    lastError = null;
  } else if (isDevDemo && verification.website.isDemoData) {
    lastError =
      'Local demo target detected (cannot query public DNS). Use the explicit development-only "Approve Demo Fixture" action if needed; real domains require DNS TXT verification.';
  } else {
    const resolver = options.resolveTxt ?? ((host: string) => dns.resolveTxt(host));
    try {
      const records = await resolver(verification.dnsRecordName);
      observedValues = records.map((chunks) => chunks.join('').trim());
      matched = observedValues.includes(verification.dnsRecordValue);
      if (!matched) {
        lastError = `Expected TXT record "${verification.dnsRecordValue}" at ${verification.dnsRecordName}, but did not find an exact match.`;
      }
    } catch (err) {
      lastError = `DNS TXT lookup failed for ${verification.dnsRecordName}: ${(err as Error).message}`;
    }
  }

  const nextStatus = matched ? 'VERIFIED' : 'FAILED';
  const updated = await prisma.domainVerification.update({
    where: { id: verification.id },
    data: {
      status: nextStatus,
      ...(methodOverride ? { method: methodOverride } : {}),
      lastCheckedAt: new Date(),
      verifiedAt: matched ? new Date() : null,
      observedValues,
      lastError,
    },
  });

  await prisma.website.update({
    where: { id: websiteId },
    data: {
      verificationStatus: nextStatus,
      ...(matched ? {} : { monitoringEnabled: false }),
    },
  });

  return updated;
}

export async function revokeDomainVerification(websiteId: string) {
  const now = new Date();
  await prisma.domainVerification.updateMany({
    where: { websiteId, status: { in: ['PENDING', 'VERIFIED', 'FAILED'] } },
    data: { status: 'REVOKED', revokedAt: now },
  });

  return prisma.website.update({
    where: { id: websiteId },
    data: {
      verificationStatus: 'REVOKED',
      monitoringEnabled: false,
      scopeApproved: false,
    },
  });
}

export async function approveMonitoringScope(websiteId: string, approvedById: string) {
  const website = await prisma.website.findFirst({ where: { id: websiteId, isDeleted: false } });
  if (!website) throw Errors.notFound('Website not found');
  if (website.verificationStatus !== 'VERIFIED') {
    throw Errors.unverifiedDomain(
      'Cannot approve monitoring scope before domain ownership is VERIFIED.'
    );
  }
  return prisma.website.update({
    where: { id: websiteId },
    data: {
      scopeApproved: true,
      scopeApprovedAt: new Date(),
      scopeApprovedById: approvedById,
      monitoringEnabled: true,
    },
  });
}
