import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, AlertTriangle, FileCheck2, Blocks } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, DemoDataBadge, ErrorState, LoadingState, PageHeader } from '@/components/ui/primitives';
import { SeverityBadge, StatusBadge } from '@/components/ui/StatusBadges';

export function SecurityCentrePage() {
  const { data: findings, isLoading, error, refetch } = useQuery({
    queryKey: ['findings-centre'],
    queryFn: () => apiFetch<any[]>('/findings'),
  });
  const { data: incidents } = useQuery({
    queryKey: ['incidents-centre'],
    queryFn: () => apiFetch<any[]>('/incidents'),
  });
  const { data: evidence } = useQuery({
    queryKey: ['evidence-centre'],
    queryFn: () => apiFetch<any[]>('/evidence'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !findings) return <ErrorState message={(error as Error)?.message || 'Failed to load security centre'} onRetry={() => void refetch()} />;

  const openFindings = findings.filter((f) => ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'].includes(f.status));
  const critHigh = openFindings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security Centre"
        description="Central triage hub for page integrity changes, script inventory drift, header changes, and tamper-evident evidence."
        badge={findings.some((f) => f.isDemoData) ? <DemoDataBadge /> : undefined}
      />

      <div className="rounded-xl border border-[rgba(76,130,251,0.28)] bg-[rgba(76,130,251,0.08)] px-4 py-3 text-sm text-ink-secondary flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-accent-blue shrink-0" />
        <span>
          <strong>Analyst Guidance:</strong> All monitoring findings represent reviewable indicators for human investigation — not automatic proof of compromise or cyberattack.
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 text-warn" /> Open Findings</p>
          <p className="text-[30px] font-semibold text-ink mt-1">{openFindings.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary">Critical / High</p>
          <p className="text-[30px] font-semibold text-warn mt-1">{critHigh.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><FileCheck2 className="h-3.5 w-3.5 text-ok" /> Evidence Vault</p>
          <p className="text-[30px] font-semibold text-ink mt-1">{evidence?.length ?? 0}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-ink-secondary flex items-center gap-1.5"><Blocks className="h-3.5 w-3.5 text-accent-blue" /> Active Incidents</p>
          <p className="text-[30px] font-semibold text-ink mt-1">
            {(incidents ?? []).filter((i) => i.status !== 'RESOLVED').length}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Priority Change Indicators</CardTitle>
              <CardDescription>Highest severity unreviewed findings</CardDescription>
            </div>
            <Link to="/findings" className="text-sm text-ok hover:underline">Open Findings</Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {critHigh.length === 0 ? (
              <p className="text-sm text-ink-secondary py-8 text-center">No high/critical findings awaiting review.</p>
            ) : (
              critHigh.slice(0, 6).map((f) => (
                <div key={f.id} className="rounded-lg border border-navy-700/70 bg-navy-900/60 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={f.severity} />
                    <StatusBadge status={f.status} />
                  </div>
                  <p className="text-sm font-medium text-ink">{f.title}</p>
                  <p className="text-[13px] text-ink-secondary font-mono truncate">{f.affectedUrl}</p>
                  <div className="flex items-center justify-between text-[13px] text-ink-muted pt-1">
                    <span>{f.website.name}</span>
                    <span>Seen {f.occurrenceCount}×</span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Evidence & Verification</CardTitle>
              <CardDescription>Immutable scan manifests stored encrypted at rest</CardDescription>
            </div>
            <Link to="/blockchain" className="text-sm text-ok hover:underline">Verify Integrity</Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(evidence ?? []).slice(0, 6).map((ev) => (
              <Link
                key={ev.id}
                to={`/blockchain?evidenceId=${ev.id}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-navy-700/70 bg-navy-900/60 p-3 hover:border-line-strong"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink truncate">{ev.title}</p>
                  <p className="text-[13px] font-mono text-ok/90 truncate">{ev.sha256Digest.slice(0, 24)}…</p>
                </div>
                <Badge variant={ev.verificationStatus === 'VERIFIED' ? 'teal' : 'amber'}>{ev.verificationStatus}</Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
