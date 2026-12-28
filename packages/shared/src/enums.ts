export const HEALTH_STATUSES = ['OPERATIONAL', 'DEGRADED', 'DOWN', 'UNKNOWN', 'MAINTENANCE'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'FAILED', 'EXPIRED', 'REVOKED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const CRITICALITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_STATUSES = ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'FALSE_POSITIVE'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'REOPENED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const SCAN_TYPES = ['AVAILABILITY', 'DNS', 'TLS', 'INTEGRITY', 'SEO'] as const;
export type ScanType = (typeof SCAN_TYPES)[number];

export const SCAN_STATUSES = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'SKIPPED_MAINTENANCE'] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

export const ANCHOR_STATUSES = ['PENDING', 'ANCHORED', 'FAILED', 'DISABLED'] as const;
export type AnchorStatus = (typeof ANCHOR_STATUSES)[number];

export const VERIFICATION_RESULT_STATUSES = [
  'VERIFIED',
  'HASH_MISMATCH',
  'PROOF_UNAVAILABLE',
  'PENDING_ANCHORING',
  'BLOCKCHAIN_UNAVAILABLE',
] as const;
export type VerificationResultStatus = (typeof VERIFICATION_RESULT_STATUSES)[number];

export const REPORT_TYPES = [
  'WEBSITE_HEALTH',
  'SECURITY_MONITORING',
  'INCIDENT',
  'WEBSITE_CHANGE',
  'PERFORMANCE',
  'ANALYTICS',
  'MONTHLY_CLIENT',
  'EVIDENCE_VERIFICATION',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_FORMATS = ['PDF', 'CSV'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const ENVIRONMENTS = ['PRODUCTION', 'STAGING', 'DEVELOPMENT', 'DEMO'] as const;
export type WebsiteEnvironment = (typeof ENVIRONMENTS)[number];

export const FINDING_TYPES = [
  'SCRIPT_ADDED',
  'SCRIPT_REMOVED',
  'SCRIPT_HASH_CHANGED',
  'RESOURCE_ADDED',
  'RESOURCE_REMOVED',
  'RESOURCE_MODIFIED',
  'REDIRECT_CHANGED',
  'HEADER_ADDED',
  'HEADER_REMOVED',
  'HEADER_CHANGED',
  'FINGERPRINT_CHANGED',
  'HTTPS_DOWNGRADE',
  'TLS_EXPIRING_SOON',
  'TLS_INVALID',
  'OUTAGE_CONFIRMED',
  'DNS_CHANGED',
  'SEO_ISSUE',
] as const;
export type FindingType = (typeof FINDING_TYPES)[number];
