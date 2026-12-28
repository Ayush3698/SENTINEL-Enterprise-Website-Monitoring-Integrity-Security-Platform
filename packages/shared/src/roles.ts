export const ROLES = {
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  OPERATOR: 'OPERATOR',
  CLIENT_ADMIN: 'CLIENT_ADMIN',
  CLIENT_VIEWER: 'CLIENT_VIEWER',
} as const;

export type RoleName = (typeof ROLES)[keyof typeof ROLES];

export const AGENCY_ROLES: readonly RoleName[] = [ROLES.PLATFORM_ADMIN, ROLES.OPERATOR];
export const CLIENT_ROLES: readonly RoleName[] = [ROLES.CLIENT_ADMIN, ROLES.CLIENT_VIEWER];

export const PERMISSIONS = {
  // Organizations & Clients
  ORGS_MANAGE: 'orgs:manage',
  CLIENTS_READ: 'clients:read',
  CLIENTS_WRITE: 'clients:write',
  CLIENTS_ARCHIVE: 'clients:archive',
  // Websites & Verification
  WEBSITES_READ: 'websites:read',
  WEBSITES_WRITE: 'websites:write',
  WEBSITES_DELETE: 'websites:delete',
  VERIFICATION_MANAGE: 'verification:manage',
  SCOPE_APPROVE: 'scope:approve',
  // Monitoring & Scans
  MONITORING_READ: 'monitoring:read',
  MONITORING_CONFIGURE: 'monitoring:configure',
  SCANS_TRIGGER: 'scans:trigger',
  SCANS_READ: 'scans:read',
  // Findings & Incidents
  FINDINGS_READ: 'findings:read',
  FINDINGS_REVIEW: 'findings:review',
  INCIDENTS_READ: 'incidents:read',
  INCIDENTS_MANAGE: 'incidents:manage',
  // Evidence & Blockchain
  EVIDENCE_READ: 'evidence:read',
  EVIDENCE_CREATE: 'evidence:create',
  BLOCKCHAIN_READ: 'blockchain:read',
  BLOCKCHAIN_ANCHOR: 'blockchain:anchor',
  BLOCKCHAIN_SETTINGS: 'blockchain:settings',
  // Performance, Analytics, GSC, SEO
  PERFORMANCE_READ: 'performance:read',
  ANALYTICS_READ: 'analytics:read',
  INTEGRATIONS_MANAGE: 'integrations:manage',
  // Reports
  REPORTS_READ: 'reports:read',
  REPORTS_GENERATE: 'reports:generate',
  REPORTS_APPROVE: 'reports:approve',
  // Users, Audit, Settings
  USERS_READ: 'users:read',
  USERS_MANAGE_ALL: 'users:manage_all',
  USERS_MANAGE_TENANT: 'users:manage_tenant',
  AUDIT_READ_ALL: 'audit:read_all',
  AUDIT_READ_TENANT: 'audit:read_tenant',
  SETTINGS_MANAGE: 'settings:manage',
  RETENTION_MANAGE: 'retention:manage',
  SCANNER_KILL_SWITCH: 'scanner:kill_switch',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<RoleName, readonly PermissionKey[]> = {
  PLATFORM_ADMIN: Object.values(PERMISSIONS),
  OPERATOR: [
    PERMISSIONS.CLIENTS_READ,
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.SCANS_TRIGGER,
    PERMISSIONS.SCANS_READ,
    PERMISSIONS.FINDINGS_READ,
    PERMISSIONS.FINDINGS_REVIEW,
    PERMISSIONS.INCIDENTS_READ,
    PERMISSIONS.INCIDENTS_MANAGE,
    PERMISSIONS.EVIDENCE_READ,
    PERMISSIONS.EVIDENCE_CREATE,
    PERMISSIONS.BLOCKCHAIN_READ,
    PERMISSIONS.PERFORMANCE_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.REPORTS_GENERATE,
    PERMISSIONS.USERS_READ,
  ],
  CLIENT_ADMIN: [
    PERMISSIONS.CLIENTS_READ,
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.SCANS_READ,
    PERMISSIONS.FINDINGS_READ,
    PERMISSIONS.INCIDENTS_READ,
    PERMISSIONS.EVIDENCE_READ,
    PERMISSIONS.BLOCKCHAIN_READ,
    PERMISSIONS.PERFORMANCE_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_MANAGE_TENANT,
    PERMISSIONS.AUDIT_READ_TENANT,
  ],
  CLIENT_VIEWER: [
    PERMISSIONS.WEBSITES_READ,
    PERMISSIONS.MONITORING_READ,
    PERMISSIONS.FINDINGS_READ,
    PERMISSIONS.INCIDENTS_READ,
    PERMISSIONS.PERFORMANCE_READ,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.BLOCKCHAIN_READ,
  ],
};

export function hasPermission(role: RoleName, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function isAgencyRole(role: RoleName): boolean {
  return role === ROLES.PLATFORM_ADMIN || role === ROLES.OPERATOR;
}
