import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Activity, FileText, Globe, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { formatDate } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, DemoDataBadge, ErrorState, LoadingState, PageHeader, TableWrapper, Td, Th } from '@/components/ui/primitives';
import { HealthBadge, SeverityBadge, StatusBadge, VerificationBadge } from '@/components/ui/StatusBadges';

export function ClientPortalOverviewPage() {
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['portal-overview'],
    queryFn: () => apiFetch<any>('/dashboard/overview'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Unable to load portal'} onRetry={() => void refetch()} />;

  const k = data.kpis;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user?.fullName}`}
        description={`Service health, security indicators, and approved reports for ${user?.organizationName}.`}
        badge={data.hasDemoData ? <DemoDataBadge /> : undefined}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><Globe className="h-3.5 w-3.5 text-accent-blue" /> My Websites</p>
          <p className="text-[30px] font-semibold text-ink mt-1">{k.totalWebsites}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><Activity className="h-3.5 w-3.5 text-ok" /> Operational</p>
          <p className="text-[30px] font-semibold text-ok mt-1">{k.onlineWebsites}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-warn" /> Open Incidents</p>
          <p className="text-[30px] font-semibold text-warn mt-1">{k.openIncidents}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><FileText className="h-3.5 w-3.5 text-accent-blue" /> Portfolio Uptime</p>
          <p className="text-[30px] font-semibold text-ink mt-1">{k.portfolioUptimePct}%</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Active Incidents</CardTitle>
              <CardDescription>Issues currently under LaunchPixel investigation</CardDescription>
            </div>
            <Link to="/portal/incidents" className="text-sm text-ok hover:underline">View all</Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.criticalIncidents.length === 0 ? (
              <p className="text-sm text-ink-secondary py-6 text-center">No active incidents for your organization.</p>
            ) : (
              data.criticalIncidents.map((inc: any) => (
                <div key={inc.id} className="rounded-lg border border-navy-700 p-3 text-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                  </div>
                  <p className="font-medium text-ink">{inc.title}</p>
                  <p className="text-ink-secondary">{inc.website.name}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Quick Links</CardTitle>
              <CardDescription>Approved client views & reports</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-sm">
            <Link to="/portal/websites" className="rounded-lg border border-navy-700 bg-navy-900/60 p-4 hover:border-line-strong">
              <p className="font-semibold text-ink">My Websites</p>
              <p className="text-ink-secondary mt-1">Status & verification</p>
            </Link>
            <Link to="/portal/health" className="rounded-lg border border-navy-700 bg-navy-900/60 p-4 hover:border-line-strong">
              <p className="font-semibold text-ink">Website Health</p>
              <p className="text-ink-secondary mt-1">Uptime & TLS dates</p>
            </Link>
            <Link to="/portal/reports" className="rounded-lg border border-navy-700 bg-navy-900/60 p-4 hover:border-line-strong">
              <p className="font-semibold text-ink">Approved Reports</p>
              <p className="text-ink-secondary mt-1">PDF & CSV downloads</p>
            </Link>
            <Link to="/portal/verification" className="rounded-lg border border-navy-700 bg-navy-900/60 p-4 hover:border-line-strong">
              <p className="font-semibold text-ink">Evidence Verification</p>
              <p className="text-ink-secondary mt-1">SHA-256 & Merkle checks</p>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function ClientWebsitesPage() {
  const { data: websites, isLoading, error, refetch } = useQuery({
    queryKey: ['portal-websites'],
    queryFn: () => apiFetch<any[]>('/websites'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !websites) return <ErrorState message={(error as Error)?.message || 'Error'} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="My Websites" description="Authorized websites managed for your organization." />
      <TableWrapper>
        <thead>
          <tr>
            <Th>Website</Th>
            <Th>Health</Th>
            <Th>Ownership</Th>
            <Th>Response Time</Th>
            <Th>TLS Expiry</Th>
            <Th>Last Check</Th>
          </tr>
        </thead>
        <tbody>
          {websites.map((w) => (
            <tr key={w.id}>
              <Td>
                <p className="text-sm font-medium text-ink">{w.name}</p>
                <p className="text-[13px] font-mono text-ink-secondary">{w.domain}</p>
              </Td>
              <Td><HealthBadge status={w.healthStatus} /></Td>
              <Td><VerificationBadge status={w.verificationStatus} /></Td>
              <Td className="font-mono text-sm">{w.lastResponseTimeMs ? `${w.lastResponseTimeMs} ms` : '—'}</Td>
              <Td className="text-sm text-ink-secondary">{formatDate(w.tlsExpiresAt)}</Td>
              <Td className="text-sm text-ink-secondary">{formatDate(w.lastCheckAt)}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>
    </div>
  );
}
