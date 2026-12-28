-- ============================================================================
-- SENTINEL PostgreSQL Row-Level Security (RLS) Defence-in-Depth Policies
-- ============================================================================
-- When the API executes inside `withTenantContext({ organizationId, bypassRls })`,
-- PostgreSQL sets transaction-local variables:
--   sentinel.current_org_id = '<uuid>'
--   sentinel.bypass_rls     = 'true' | 'false'
--
-- Note: In production, connect the application using a NON-SUPERUSER role
-- WITHOUT BYPASSRLS so PostgreSQL strictly enforces these policies even if a
-- developer accidentally omits a WHERE clause!
-- ============================================================================

CREATE OR REPLACE FUNCTION sentinel_tenant_allowed(row_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    current_setting('sentinel.bypass_rls', true) = 'true'
    OR (
      NULLIF(current_setting('sentinel.current_org_id', true), '') IS NOT NULL
      AND row_org_id = NULLIF(current_setting('sentinel.current_org_id', true), '')::uuid
    );
$$;

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'Client',
    'Website',
    'DomainVerification',
    'MonitoringConfiguration',
    'MaintenanceWindow',
    'Scan',
    'ScanObservation',
    'ResourceInventory',
    'Finding',
    'Incident',
    'IncidentNote',
    'IncidentTimelineEvent',
    'Evidence',
    'EvidenceManifest',
    'BlockchainAnchor',
    'AnalyticsConnection',
    'AnalyticsSnapshot',
    'SearchConsoleSnapshot',
    'PerformanceSnapshot',
    'SeoCheckSnapshot',
    'Notification',
    'NotificationPreference',
    'Report',
    'ReportDownload'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sentinel_tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY sentinel_tenant_isolation ON %I USING (sentinel_tenant_allowed("organizationId")) WITH CHECK (sentinel_tenant_allowed("organizationId"));',
      tbl
    );
  END LOOP;
END $$;
