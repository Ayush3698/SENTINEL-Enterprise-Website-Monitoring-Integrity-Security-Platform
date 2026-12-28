import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Server, ShieldOff, Layers } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  LoadingState,
  PageHeader,
  PaginationBar,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';
import { HealthBadge, StatusBadge, VerificationBadge } from '@/components/ui/StatusBadges';

export function MonitoringPage({ portal = false }: { portal?: boolean }) {
  const [scanPage, setScanPage] = useState(1);
  const pageSize = 12;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['monitoring-overview'],
    queryFn: () => apiFetch<any>('/monitoring/overview'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Failed to load monitoring'} onRetry={() => void refetch()} />;

  const scans: any[] = data.recentScans ?? [];
  const pagedScans = scans.slice((scanPage - 1) * pageSize, scanPage * pageSize);

  return (
    <div className="space-y-6">
      <PageHeader
        title={portal ? 'Website Health' : 'Availability & Monitoring Engine'}
        description={`Probe region: ${data.probeLocation}. Outages require a secondary confirmation check before alerting.`}
        badge={
          data.scannerKillSwitch ? (
            <Badge variant="red"><ShieldOff className="h-3 w-3" /> Kill Switch ACTIVE</Badge>
          ) : (
            <Badge variant="teal"><Server className="h-3 w-3" /> Probe Ready</Badge>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card>
          <CardHeader>
            <CardTitle>Monitored Targets</CardTitle>
            <CardDescription>Only verified and scope-approved websites enter recurring schedules</CardDescription>
          </CardHeader>
          <CardContent>
            <TableWrapper>
              <thead>
                <tr>
                  <Th>Website</Th>
                  <Th>Status</Th>
                  <Th>Ownership</Th>
                  <Th>Latency</Th>
                </tr>
              </thead>
              <tbody>
                {data.websites.map((w: any) => (
                  <tr key={w.id}>
                    <Td>
                      {portal ? (
                        <span className="text-sm font-medium text-ink">{w.name}</span>
                      ) : (
                        <Link to={`/websites/${w.id}`} className="text-sm font-medium text-ink hover:text-accent-blue">
                          {w.name}
                        </Link>
                      )}
                      <p className="text-[13px] font-mono text-ink-secondary">{w.domain}</p>
                    </Td>
                    <Td><HealthBadge status={w.healthStatus} /></Td>
                    <Td><VerificationBadge status={w.verificationStatus} /></Td>
                    <Td className="font-mono text-sm">{w.lastResponseTimeMs ? `${w.lastResponseTimeMs} ms` : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrapper>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Active & Upcoming Maintenance Windows</CardTitle>
            <CardDescription>Suppresses false outage alerts during planned changes</CardDescription>
          </CardHeader>
          <CardContent>
            {data.activeMaintenance.length === 0 ? (
              <p className="text-sm text-ink-secondary py-8 text-center">No active maintenance windows scheduled.</p>
            ) : (
              <div className="space-y-2">
                {data.activeMaintenance.map((m: any) => (
                  <div key={m.id} className="rounded-lg border border-navy-700 p-3 text-sm">
                    <p className="font-medium text-ink">{m.title}</p>
                    <p className="text-ink-secondary">{m.website.name} · {formatDate(m.startsAt)} → {formatDate(m.endsAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Scan History</CardTitle>
          <CardDescription>Latest availability, DNS, TLS, integrity, and SEO executions</CardDescription>
        </CardHeader>
        <CardContent>
          <TableWrapper>
            <thead>
              <tr>
                <Th>Website</Th>
                <Th>Scan Type</Th>
                <Th>Status</Th>
                <Th>HTTP</Th>
                <Th>Latency</Th>
                <Th>Probe Location</Th>
                <Th>Completed</Th>
              </tr>
            </thead>
            <tbody>
              {pagedScans.map((s: any) => (
                <tr key={s.id}>
                  <Td className="text-sm font-medium text-ink">{s.website.name}</Td>
                  <Td className="text-sm">{s.type}</Td>
                  <Td><StatusBadge status={s.status} /></Td>
                  <Td className="font-mono text-sm">{s.httpStatus ?? '—'}</Td>
                  <Td className="font-mono text-sm">{s.responseTimeMs ? `${s.responseTimeMs} ms` : '—'}</Td>
                  <Td className="text-sm text-ink-secondary">{s.probeLocation}</Td>
                  <Td className="text-sm text-ink-secondary">{formatDate(s.createdAt)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrapper>
          <PaginationBar page={scanPage} pageSize={pageSize} total={scans.length} onPageChange={setScanPage} />
        </CardContent>
      </Card>

      {!portal && Array.isArray(data.backgroundJobs) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-accent-blue" /> BullMQ Background Worker Telemetry
            </CardTitle>
            <CardDescription>Recent Redis-scheduled monitoring, integrity, SEO, and anchoring jobs</CardDescription>
          </CardHeader>
          <CardContent>
            {data.backgroundJobs.length === 0 ? (
              <p className="text-sm text-ink-secondary py-6 text-center">No background jobs recorded yet.</p>
            ) : (
              <TableWrapper>
                <thead>
                  <tr>
                    <Th>Queue</Th>
                    <Th>Job Type</Th>
                    <Th>Status</Th>
                    <Th>Attempts</Th>
                    <Th>Error</Th>
                    <Th>Recorded</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.backgroundJobs.slice(0, 15).map((j: any) => (
                    <tr key={j.id}>
                      <Td className="font-mono text-sm text-ink-secondary">{j.queueName}</Td>
                      <Td className="text-sm text-ink">{j.jobType}</Td>
                      <Td><StatusBadge status={j.status} /></Td>
                      <Td className="font-mono text-sm">{j.attempts}</Td>
                      <Td className="text-sm text-crit truncate max-w-xs">{j.errorMessage || '—'}</Td>
                      <Td className="text-sm text-ink-secondary">{formatDate(j.createdAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrapper>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
