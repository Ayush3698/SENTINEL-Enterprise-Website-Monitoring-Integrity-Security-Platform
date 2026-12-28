import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Plus } from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/lib/api';
import { formatRelativeTime, formatShortDate } from '@/lib/utils';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DemoDataBadge,
  ErrorState,
  LoadingState,
  PageHeader,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';
import { HealthBadge, SeverityBadge, StatusBadge } from '@/components/ui/StatusBadges';

const TOOLTIP_STYLE = {
  backgroundColor: '#161920',
  border: '1px solid #2B313D',
  borderRadius: '6px',
  fontSize: '13px',
  color: '#E6EAF2',
  padding: '6px 10px',
};

const HEALTH_COLOR_MAP: Record<string, string> = {
  OPERATIONAL: '#3FB979',
  Operational: '#3FB979',
  DEGRADED: '#D29922',
  Degraded: '#D29922',
  DOWN: '#E5534B',
  Down: '#E5534B',
  MAINTENANCE: '#4C82FB',
  Maintenance: '#4C82FB',
  UNKNOWN: '#6B7585',
  Unknown: '#6B7585',
};

function Sparkline({ data, dataKey, stroke = '#4C82FB' }: { data: any[]; dataKey: string; stroke?: string }) {
  const valid = data.filter((d) => typeof d[dataKey] === 'number');
  if (valid.length < 2) {
    return <div className="h-7 w-20 rounded bg-chrome border border-line-subtle shrink-0" aria-hidden />;
  }
  return (
    <div className="h-7 w-20 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <Line type="monotone" dataKey={dataKey} stroke={stroke} strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  sparkData,
  sparkKey,
  sparkColor,
}: {
  label: string;
  value: string | number;
  sub: string;
  sparkData?: any[];
  sparkKey?: string;
  sparkColor?: string;
}) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-ink-muted uppercase tracking-wider">{label}</p>
      <div className="flex items-center justify-between gap-2 mt-1">
        <p className="text-[30px] font-semibold text-ink tracking-tight tabular-nums leading-tight">{value}</p>
        {sparkData && sparkKey && <Sparkline data={sparkData} dataKey={sparkKey} stroke={sparkColor} />}
      </div>
      <p className="text-sm text-ink-secondary mt-1.5 leading-snug">{sub}</p>
    </Card>
  );
}

export function OverviewPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard-overview'],
    queryFn: () => apiFetch<any>('/dashboard/overview'),
  });

  const { data: websites } = useQuery({
    queryKey: ['websites'],
    queryFn: () => apiFetch<any[]>('/websites'),
  });

  if (isLoading) return <LoadingState label="Loading portfolio overview…" />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Failed to load overview'} onRetry={() => void refetch()} />;

  const k = data.kpis;
  const trends: any[] = data.trends ?? [];
  const healthDist = (data.healthDistribution ?? []).map((entry: any) => ({
    ...entry,
    color: HEALTH_COLOR_MAP[entry.name] ?? '#6B7585',
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Overview"
        description="Availability, latency, integrity findings, and SSL status across managed websites."
        badge={data.hasDemoData ? <DemoDataBadge /> : undefined}
        actions={
          <Link
            to="/websites"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-accent-blue text-white text-sm font-medium hover:bg-accent-blue-hover"
          >
            <Plus className="h-3.5 w-3.5" /> Register Website
          </Link>
        }
      />

      {/* Clean 4-column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Monitored Sites"
          value={k.totalWebsites}
          sub={`${k.verifiedWebsites} verified · ${k.onlineWebsites} online · ${k.downWebsites} down`}
          sparkData={trends}
          sparkKey="uptimePct"
          sparkColor="#3FB979"
        />
        <KpiCard
          label="Avg Latency"
          value={`${k.avgResponseTimeMs} ms`}
          sub={`${k.degradedWebsites} degraded · ${k.maintenanceWebsites} maintenance`}
          sparkData={trends}
          sparkKey="avgLatencyMs"
          sparkColor="#4C82FB"
        />
        <KpiCard
          label="Portfolio Uptime"
          value={`${k.portfolioUptimePct}%`}
          sub="14-day observed availability"
          sparkData={trends}
          sparkKey="uptimePct"
          sparkColor="#3FB979"
        />
        <KpiCard
          label="Open Findings / SSL"
          value={`${k.securityReviewWebsites} / ${k.tlsExpiringSoon}`}
          sub={`${k.openIncidents} open incidents · ${k.criticalAlerts} critical`}
          sparkData={trends}
          sparkKey="avgLatencyMs"
          sparkColor={k.openIncidents > 0 || k.tlsExpiringSoon > 0 ? '#D29922' : '#6B7585'}
        />
      </div>

      {/* First-run clean workspace banner (shown ONLY when 0 websites exist) */}
      {k.totalWebsites === 0 && (
        <Card className="p-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-ink">Workspace ready for onboarding</h2>
              <p className="text-sm text-ink-secondary max-w-2xl">
                No websites or scan records exist yet. Start by creating a client tenant, registering an authorized domain, verifying DNS TXT ownership, and approving the monitoring scope.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Link
                to="/clients"
                className="inline-flex items-center h-8 px-3 rounded-md border border-line-strong bg-hover text-sm font-medium text-ink hover:bg-[#232833]"
              >
                1. Add Client Tenant
              </Link>
              <Link
                to="/websites"
                className="inline-flex items-center h-8 px-3 rounded-md bg-accent-blue text-white text-sm font-medium hover:bg-accent-blue-hover"
              >
                2. Register Website
              </Link>
            </div>
          </div>
        </Card>
      )}

      {/* Latency Chart + Health Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Response Latency (14 Days)</CardTitle>
              <CardDescription>Daily average observed HTTP response time in milliseconds</CardDescription>
            </div>
            <span className="text-[13px] font-mono text-ink-muted tabular-nums">ms</span>
          </CardHeader>
          <CardContent className="h-60">
            {trends.every((t: any) => t.avgLatencyMs === null) ? (
              <div className="h-full flex items-center justify-center text-sm text-ink-muted border border-dashed border-line-strong rounded-md">
                No latency samples recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trends}>
                  <CartesianGrid vertical={false} stroke="#1F242E" />
                  <XAxis dataKey="date" stroke="#6B7585" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis stroke="#6B7585" tickLine={false} axisLine={false} fontSize={12} width={44} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Line
                    type="monotone"
                    dataKey="avgLatencyMs"
                    name="Latency (ms)"
                    stroke="#4C82FB"
                    strokeWidth={1.75}
                    dot={false}
                    activeDot={{ r: 3.5, fill: '#4C82FB', stroke: '#161920', strokeWidth: 2 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Health Distribution</CardTitle>
            <CardDescription>Current status across registered websites</CardDescription>
          </CardHeader>
          <CardContent className="h-60 flex flex-col">
            {healthDist.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-sm text-ink-muted border border-dashed border-line-strong rounded-md px-4 text-center">
                No websites registered yet.
              </div>
            ) : (
              <>
                <div className="flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={healthDist} dataKey="value" nameKey="name" innerRadius={50} outerRadius={72} paddingAngle={2}>
                        {healthDist.map((entry: any) => (
                          <Cell key={entry.name} fill={entry.color} stroke="#161920" strokeWidth={2} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2">
                  {healthDist.map((d: any) => (
                    <div key={d.name} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-1.5 text-ink-secondary truncate">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                        {d.name}
                      </span>
                      <span className="font-mono text-ink tabular-nums">{d.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dense Monitored Websites Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle>Monitored Websites</CardTitle>
            <CardDescription>Real-time snapshot from PostgreSQL and latest scheduled scans</CardDescription>
          </div>
          <Link to="/websites" className="text-sm text-accent-blue hover:underline shrink-0">
            View registry
          </Link>
        </CardHeader>
        <CardContent className="px-0 pb-0 pt-0">
          {!websites || websites.length === 0 ? (
            <p className="text-sm text-ink-muted py-10 text-center border-t border-line-subtle">
              No monitored websites yet.
            </p>
          ) : (
            <div className="border-t border-line">
              <TableWrapper>
                <thead>
                  <tr>
                    <Th>Name / URL</Th>
                    <Th>Status</Th>
                    <Th>Latency</Th>
                    <Th>SSL Expiry</Th>
                    <Th>Findings</Th>
                    <Th>Monitoring</Th>
                    <Th>Last Checked</Th>
                  </tr>
                </thead>
                <tbody>
                  {websites.slice(0, 12).map((w) => {
                    const statusLabel = w.lastHttpStatus
                      ? `${w.lastHttpStatus} ${w.lastHttpStatus >= 200 && w.lastHttpStatus < 300 ? 'OK' : w.healthStatus}`
                      : undefined;
                    return (
                      <tr key={w.id} className="hover:bg-hover/60 transition-colors">
                        <Td>
                          <Link to={`/websites/${w.id}`} className="font-medium text-ink hover:text-accent-blue inline-flex items-center gap-1.5">
                            {w.name}
                            <ExternalLink className="h-3 w-3 text-ink-muted" />
                          </Link>
                          <p className="text-[13px] font-mono text-ink-muted truncate max-w-[260px]">{w.primaryUrl}</p>
                        </Td>
                        <Td>
                          <HealthBadge status={w.healthStatus} label={statusLabel} />
                        </Td>
                        <Td className="font-mono text-sm text-ink-secondary tabular-nums">
                          {w.lastResponseTimeMs ? `${w.lastResponseTimeMs} ms` : '—'}
                        </Td>
                        <Td className="font-mono text-sm text-ink-secondary tabular-nums">
                          {formatShortDate(w.tlsExpiresAt)}
                        </Td>
                        <Td className="font-mono text-sm tabular-nums">
                          {w._count?.findings > 0 ? (
                            <Badge variant="warn">{w._count.findings} open</Badge>
                          ) : (
                            <span className="text-ink-muted">0</span>
                          )}
                        </Td>
                        <Td>
                          <Badge variant={w.monitoringEnabled ? 'ok' : 'slate'}>
                            {w.monitoringEnabled ? `${w.monitoringConfig?.checkIntervalSec ?? 300}s` : 'Paused'}
                          </Badge>
                        </Td>
                        <Td className="font-mono text-sm text-ink-muted tabular-nums">
                          {formatRelativeTime(w.lastCheckAt)}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrapper>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Secondary Operational Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Open Incidents</CardTitle>
              <CardDescription>Active investigations requiring triage</CardDescription>
            </div>
            <Link to="/incidents" className="text-sm text-accent-blue hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.criticalIncidents.length === 0 ? (
              <p className="text-sm text-ink-muted py-6 text-center border border-dashed border-line-strong rounded-md">
                No open incidents.
              </p>
            ) : (
              data.criticalIncidents.map((inc: any) => (
                <Link
                  key={inc.id}
                  to={`/incidents/${inc.id}`}
                  className="flex items-center justify-between gap-3 rounded-md border border-line bg-chrome px-3 py-2.5 hover:bg-hover transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{inc.title}</p>
                    <p className="text-[13px] text-ink-muted mt-0.5">
                      {inc.website.name} · <span className="font-mono">{formatRelativeTime(inc.createdAt)}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Latest findings, evidence records, and incident events</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentActivity.length === 0 ? (
              <p className="text-sm text-ink-muted py-6 text-center border border-dashed border-line-strong rounded-md">
                No recent activity.
              </p>
            ) : (
              data.recentActivity.slice(0, 6).map((act: any) => (
                <div key={`${act.kind}-${act.id}`} className="flex items-center justify-between gap-3 border-b border-line-subtle pb-2 last:border-0 last:pb-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant={act.kind === 'INCIDENT' ? 'warn' : 'accent'}>{act.kind}</Badge>
                    <p className="text-sm text-ink truncate">{act.title}</p>
                  </div>
                  <span className="text-[13px] font-mono text-ink-muted shrink-0">{formatRelativeTime(act.timestamp)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
