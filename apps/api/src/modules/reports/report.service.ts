import PDFDocument from 'pdfkit';
import type { ReportFormat, ReportType } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { storageService } from '../../services/storage/storageService.js';
import { createNotification } from '../../services/notificationService.js';
import { Errors } from '../../lib/httpError.js';

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Protect against spreadsheet formula injection (CSV injection)
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function buildPdfBuffer(params: {
  title: string;
  type: ReportType;
  orgName: string;
  clientName?: string | null;
  websiteName?: string | null;
  domain?: string | null;
  periodStart: Date;
  periodEnd: Date;
  generatedAt: Date;
  hasDemoData: boolean;
  summaryRows: { label: string; value: string }[];
  sections: { heading: string; rows: string[] }[];
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header band
    doc.rect(0, 0, doc.page.width, 86).fill('#08111f');
    doc.fillColor('#2dd4bf').fontSize(10).font('Helvetica-Bold').text('LAUNCHPIXEL  |  SENTINEL PLATFORM', 48, 26);
    doc.fillColor('#f8fafc').fontSize(18).font('Helvetica-Bold').text(params.title, 48, 44, { width: 490 });

    if (params.hasDemoData) {
      doc.fillColor('#fb923c').fontSize(8).text('CONTAINS DEMO DATA — NOT LIVE PRODUCTION TELEMETRY', 48, 69);
    }

    doc.y = 108;
    doc.fillColor('#0f172a').fontSize(10).font('Helvetica');
    doc.text(`Organization: ${params.orgName}`);
    if (params.clientName) doc.text(`Client: ${params.clientName}`);
    if (params.websiteName) doc.text(`Website: ${params.websiteName} (${params.domain ?? ''})`);
    doc.text(`Report Type: ${params.type.replace(/_/g, ' ')}`);
    doc.text(`Reporting Period: ${params.periodStart.toISOString().slice(0, 10)} to ${params.periodEnd.toISOString().slice(0, 10)} UTC`);
    doc.text(`Generated At: ${params.generatedAt.toISOString()}`);

    doc.moveDown(1);
    doc.fillColor('#0f766e').fontSize(13).font('Helvetica-Bold').text('Executive Summary');
    doc.moveTo(48, doc.y + 2).lineTo(548, doc.y + 2).strokeColor('#cbd5e1').stroke();
    doc.moveDown(0.5);

    doc.fontSize(10).font('Helvetica').fillColor('#1e293b');
    for (const row of params.summaryRows) {
      doc.font('Helvetica-Bold').text(`${row.label}: `, { continued: true }).font('Helvetica').text(row.value);
    }

    for (const sec of params.sections) {
      doc.moveDown(1);
      if (doc.y > 700) doc.addPage();
      doc.fillColor('#0f766e').fontSize(12).font('Helvetica-Bold').text(sec.heading);
      doc.moveTo(48, doc.y + 2).lineTo(548, doc.y + 2).strokeColor('#cbd5e1').stroke();
      doc.moveDown(0.5);
      doc.fillColor('#334155').fontSize(9.5).font('Helvetica');
      if (sec.rows.length === 0) {
        doc.text('No records observed in the selected reporting period.');
      } else {
        for (const r of sec.rows.slice(0, 40)) {
          if (doc.y > 760) doc.addPage();
          doc.text(`• ${r}`);
        }
      }
    }

    doc.moveDown(1.5);
    doc.fillColor('#64748b').fontSize(8).font('Helvetica').text(
      'Disclaimer: SENTINEL monitoring findings and hash verifications are indicators for human investigation and do not constitute automatic proof of a cyberattack. Generated confidentially for authorized tenant recipients.'
    );

    doc.end();
  });
}

export async function generateReportArtifact(input: {
  organizationId: string;
  generatedById: string;
  type: ReportType;
  format: ReportFormat;
  clientId?: string | null;
  websiteId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  title?: string;
  clientVisible: boolean;
}) {
  const org = await prisma.organization.findUnique({ where: { id: input.organizationId } });
  if (!org) throw Errors.notFound('Organization not found');

  const website = input.websiteId
    ? await prisma.website.findFirst({
        where: { id: input.websiteId, organizationId: input.organizationId, isDeleted: false },
      })
    : null;
  const client = input.clientId
    ? await prisma.client.findFirst({
        where: { id: input.clientId, organizationId: input.organizationId },
      })
    : null;

  const title = input.title || `${input.type.replace(/_/g, ' ')} Report${website ? ` — ${website.name}` : ''}`;

  const report = await prisma.report.create({
    data: {
      organizationId: input.organizationId,
      clientId: client?.id ?? website?.clientId ?? null,
      websiteId: website?.id ?? null,
      type: input.type,
      format: input.format,
      title,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      status: 'GENERATING',
      clientVisible: input.clientVisible,
      generatedById: input.generatedById,
    },
  });

  try {
    const scopeWhere = {
      organizationId: input.organizationId,
      ...(website ? { websiteId: website.id } : {}),
    };

    const [websites, scans, findings, incidents, evidence] = await Promise.all([
      prisma.website.findMany({
        where: {
          organizationId: input.organizationId,
          ...(website ? { id: website.id } : {}),
          isDeleted: false,
        },
        select: { id: true, name: true, domain: true, healthStatus: true, lastResponseTimeMs: true, isDemoData: true },
      }),
      prisma.scan.findMany({
        where: { ...scopeWhere, createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.finding.findMany({
        where: { ...scopeWhere, createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.incident.findMany({
        where: { ...scopeWhere, createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.evidence.findMany({
        where: { ...scopeWhere, createdAt: { gte: input.periodStart, lte: input.periodEnd } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const hasDemoData =
      websites.some((w) => w.isDemoData) ||
      findings.some((f) => f.isDemoData) ||
      incidents.some((i) => i.isDemoData);
    const completedScans = scans.filter((s) => s.status === 'COMPLETED').length;
    const avgLatency =
      scans.filter((s) => s.responseTimeMs !== null).length > 0
        ? Math.round(
            scans.reduce((acc, s) => acc + (s.responseTimeMs ?? 0), 0) /
              scans.filter((s) => s.responseTimeMs !== null).length
          )
        : 0;

    let buffer: Buffer;
    let contentType: string;
    let ext: string;

    if (input.format === 'CSV') {
      const lines: string[] = [
        ['Category', 'ID', 'Title/Target', 'Status/Health', 'Severity', 'Observed/Hash', 'Timestamp UTC', 'DemoData']
          .map(escapeCsvCell)
          .join(','),
      ];
      for (const w of websites) {
        lines.push(
          ['WEBSITE', w.id, `${w.name} (${w.domain})`, w.healthStatus, '-', `${w.lastResponseTimeMs ?? '-'} ms`, '', w.isDemoData]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      for (const f of findings) {
        lines.push(
          ['FINDING', f.id, f.title, f.status, f.severity, f.currentHash ?? f.affectedUrl, f.createdAt.toISOString(), f.isDemoData]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      for (const i of incidents) {
        lines.push(
          ['INCIDENT', i.id, i.title, i.status, i.severity, i.resolutionSummary ?? '', i.createdAt.toISOString(), i.isDemoData]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      for (const e of evidence) {
        lines.push(
          ['EVIDENCE', e.id, e.title, e.verificationStatus, '-', e.sha256Digest, e.createdAt.toISOString(), e.isDemoData]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      buffer = Buffer.from(lines.join('\n'), 'utf8');
      contentType = 'text/csv';
      ext = 'csv';
    } else {
      buffer = await buildPdfBuffer({
        title,
        type: input.type,
        orgName: org.name,
        clientName: client?.name,
        websiteName: website?.name,
        domain: website?.domain,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        generatedAt: new Date(),
        hasDemoData,
        summaryRows: [
          { label: 'Websites Covered', value: String(websites.length) },
          { label: 'Scans Executed', value: `${scans.length} (${completedScans} completed)` },
          { label: 'Average Response Time', value: `${avgLatency} ms` },
          { label: 'Findings Recorded', value: String(findings.length) },
          { label: 'Incidents Recorded', value: String(incidents.length) },
          { label: 'Evidence Artifacts', value: String(evidence.length) },
        ],
        sections: [
          {
            heading: 'Websites Health Snapshot',
            rows: websites.map(
              (w) => `${w.name} (${w.domain}) — ${w.healthStatus} | Avg/Last Latency: ${w.lastResponseTimeMs ?? 'N/A'} ms`
            ),
          },
          {
            heading: 'Security & Change Findings',
            rows: findings.map(
              (f) => `[${f.severity}] ${f.title} (${f.status}) — ${f.affectedUrl} | First: ${f.firstObservedAt.toISOString().slice(0, 16)}`
            ),
          },
          {
            heading: 'Incidents Timeline',
            rows: incidents.map(
              (i) => `[${i.severity}] ${i.title} — ${i.status} | Opened: ${i.createdAt.toISOString().slice(0, 16)}`
            ),
          },
          {
            heading: 'Evidence & Hash Verification',
            rows: evidence.map(
              (e) => `${e.title} — SHA-256: ${e.sha256Digest.slice(0, 20)}... | Status: ${e.verificationStatus}`
            ),
          },
        ],
      });
      contentType = 'application/pdf';
      ext = 'pdf';
    }

    const storageKey = `${input.organizationId}/reports/${report.id}.${ext}`;
    const stored = await storageService.putObject(storageKey, buffer, contentType);

    const updated = await prisma.report.update({
      where: { id: report.id },
      data: {
        status: 'READY',
        storageProvider: stored.storageProvider,
        storageKey: stored.storageKey,
        sha256Digest: stored.sha256Digest,
        fileSizeBytes: stored.fileSizeBytes,
        generatedAt: new Date(),
        isDemoData: hasDemoData,
      },
    });

    await createNotification({
      organizationId: input.organizationId,
      userId: input.generatedById,
      type: 'REPORT_READY',
      severity: 'INFO',
      title: `Report ready: ${title}`,
      message: `${input.format} report generated (${Math.round(stored.fileSizeBytes / 1024)} KB).`,
      relatedEntityType: 'REPORT',
      relatedEntityId: updated.id,
    });

    return updated;
  } catch (err) {
    await prisma.report.update({
      where: { id: report.id },
      data: { status: 'FAILED', errorMessage: (err as Error).message.slice(0, 500) },
    });
    throw err;
  }
}
