import { z } from 'zod';
import {
  CRITICALITIES,
  ENVIRONMENTS,
  FINDING_STATUSES,
  INCIDENT_STATUSES,
  REPORT_FORMATS,
  REPORT_TYPES,
  SEVERITIES,
} from './enums.js';
import { ROLES } from './roles.js';

export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128)
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .regex(/[^a-zA-Z0-9]/, 'Password must include a special character');

export const loginSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1).max(128),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.trim().toLowerCase()),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(256),
  password: passwordSchema,
});

export const inviteUserSchema = z.object({
  email: z.string().email().max(254).transform((v) => v.trim().toLowerCase()),
  fullName: z.string().min(2).max(120).trim(),
  role: z.enum([ROLES.PLATFORM_ADMIN, ROLES.OPERATOR, ROLES.CLIENT_ADMIN, ROLES.CLIENT_VIEWER]),
  organizationId: z.string().uuid(),
  clientId: z.string().uuid().optional().nullable(),
});

export const acceptInviteSchema = z.object({
  token: z.string().min(20).max(256),
  password: passwordSchema,
  fullName: z.string().min(2).max(120).trim().optional(),
});

export const createOrganizationSchema = z.object({
  name: z.string().min(2).max(120).trim(),
  slug: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
  type: z.enum(['AGENCY', 'CLIENT']).default('CLIENT'),
  contactEmail: z.string().email().optional().nullable(),
});

export const createClientSchema = z.object({
  organizationId: z.string().uuid().optional(),
  name: z.string().min(2).max(120).trim(),
  slug: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
  industry: z.string().max(80).trim().optional().nullable(),
  primaryContactName: z.string().max(120).trim().optional().nullable(),
  primaryContactEmail: z.string().email().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  notificationEmail: z.string().email().optional().nullable(),
});

export const updateClientSchema = createClientSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

const domainRegex = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{2,5})?$/i;

export const createWebsiteSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(2).max(120).trim(),
  domain: z
    .string()
    .min(3)
    .max(253)
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => domainRegex.test(v), 'Enter a valid hostname (e.g. example.com)'),
  primaryUrl: z.string().url().max(500),
  hostingProvider: z.string().max(120).trim().optional().nullable(),
  cmsPlatform: z.string().max(120).trim().optional().nullable(),
  environment: z.enum(ENVIRONMENTS).default('PRODUCTION'),
  criticality: z.enum(CRITICALITIES).default('MEDIUM'),
  tags: z.array(z.string().min(1).max(40).trim()).max(20).default([]),
  allowedPaths: z.array(z.string().min(1).max(200)).max(20).default(['/']),
  checkIntervalSec: z.number().int().min(60).max(86400).default(300),
  integrityIntervalHours: z.number().int().min(1).max(168).default(24),
  criticalEndpoints: z.array(z.string().max(300)).max(10).default([]),
  maxPagesPerScan: z.number().int().min(1).max(10).default(5),
});

export const updateWebsiteSchema = createWebsiteSchema.partial().extend({
  monitoringEnabled: z.boolean().optional(),
  scopeApproved: z.boolean().optional(),
  isDemoData: z.boolean().optional(),
});

export const updateFindingSchema = z.object({
  status: z.enum(FINDING_STATUSES),
  reviewNotes: z.string().max(2000).optional().nullable(),
});

export const createIncidentSchema = z.object({
  websiteId: z.string().uuid(),
  title: z.string().min(3).max(200).trim(),
  description: z.string().max(4000).optional().nullable(),
  severity: z.enum(SEVERITIES).default('MEDIUM'),
  assignedToId: z.string().uuid().optional().nullable(),
  findingIds: z.array(z.string().uuid()).max(50).optional(),
});

export const updateIncidentSchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(SEVERITIES).optional(),
  assignedToId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200).trim().optional(),
  description: z.string().max(4000).nullable().optional(),
  resolutionSummary: z.string().max(4000).nullable().optional(),
});

export const createIncidentNoteSchema = z.object({
  body: z.string().min(1).max(4000).trim(),
  isInternal: z.boolean().default(false),
});

export const createMaintenanceWindowSchema = z.object({
  websiteId: z.string().uuid(),
  title: z.string().min(3).max(160).trim(),
  reason: z.string().max(1000).optional().nullable(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});

export const generateReportSchema = z.object({
  type: z.enum(REPORT_TYPES),
  format: z.enum(REPORT_FORMATS).default('PDF'),
  clientId: z.string().uuid().optional().nullable(),
  websiteId: z.string().uuid().optional().nullable(),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  title: z.string().min(3).max(200).trim().optional(),
  clientVisible: z.boolean().default(false),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(200).optional(),
  sortBy: z.string().max(60).optional(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
