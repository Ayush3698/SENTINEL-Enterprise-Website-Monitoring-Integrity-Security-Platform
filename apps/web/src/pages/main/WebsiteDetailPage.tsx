import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { cn, formatDate, truncateHash } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmModal,
  DemoDataBadge,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';
import { HealthBadge, SeverityBadge, StatusBadge, VerificationBadge } from '@/components/ui/StatusBadges';

export function WebsiteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'overview' | 'scans' | 'findings' | 'evidence'>('overview');
  const [maintOpen, setMaintOpen] = useState(false);
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [baselineConfirmOpen, setBaselineConfirmOpen] = useState(false);
  const [maintForm, setMaintForm] = useState({ title: '', reason: '', startsAt: '', endsAt: '' });

  const { data: site, isLoading, error, refetch } = useQuery({
    queryKey: ['website', id],
    queryFn: () => apiFetch<any>(`/websites/${id}`),
    enabled: Boolean(id),
  });

  const isDemoTarget = site?.domain === '127.0.0.1:4100';

  const { data: demoState, refetch: refetchDemo } = useQuery({
    queryKey: ['demo-target-state'],
    queryFn: () => apiFetch<any>('/settings/demo-target/state'),
    enabled: Boolean(isDemoTarget),
  });

  const runAction = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      apiFetch(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
    onSuccess: (_data, vars) => {
      toast('Action completed', { description: `Executed ${vars.path}`, variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['website', id] });
      void refetchDemo();
    },
    onError: (err) => {
      toast('Action failed', {
        description: err instanceof ApiError ? err.message : 'Unable to execute action',
        variant: 'error',
      });
    },
  });

  const toggleMonitoring = useMutation({
    mutationFn: (monitoringEnabled: boolean) =>
      apiFetch(`/websites/${id}`, { method: 'PATCH', body: JSON.stringify({ monitoringEnabled }) }),
    onSuccess: (_d, enabled) => {
      toast(enabled ? 'Monitoring enabled' : 'Monitoring paused', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['website', id] });
    },
    onError: (err) =>
      toast('Unable to toggle monitoring', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const deleteSite = useMutation({
    mutationFn: () => apiFetch(`/websites/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('Website archived', { description: 'Soft-deleted honoring evidence retention.', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['websites'] });
      navigate('/websites');
    },
    onError: (err) =>
      toast('Delete blocked', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const addMaint = useMutation({
    mutationFn: () =>
      apiFetch(`/websites/${id}/maintenance`, {
        method: 'POST',
        body: JSON.stringify({
          title: maintForm.title,
          reason: maintForm.reason,
          startsAt: new Date(maintForm.startsAt).toISOString(),
          endsAt: new Date(maintForm.endsAt).toISOString(),
        }),
      }),
    onSuccess: () => {
      toast('Maintenance window scheduled', { variant: 'success' });
      setMaintOpen(false);
      void qc.invalidateQueries({ queryKey: ['website', id] });
    },
    onError: (err) => toast('Failed', { description: (err as Error).message, variant: 'error' }),
  });

  if (isLoading) return <LoadingState />;
  if (error || !site) return <ErrorState message={(error as Error)?.message || 'Website not found'} onRetry={() => void refetch()} />;

  const latestVerification = site.verifications?.[0];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-ink-muted">
        <Link to="/websites" className="hover:text-ink inline-flex items-center gap-1">
          <ArrowLeft className="h-3.5 w-3.5" /> Websites
        </Link>
      </div>

      <PageHeader
        title={site.name}
        description={`${site.primaryUrl} · ${site.client?.name}`}
        badge={
          <div className="flex items-center gap-1.5 flex-wrap">
            <HealthBadge status={site.healthStatus} />
            <VerificationBadge status={site.verificationStatus} />
            <Badge variant="slate">{site.environment}</Badge>
            <Badge variant="slate">{site.criticality}</Badge>
            {site.isDemoData && <DemoDataBadge />}
          </div>
        }
        actions={
          can('scans:trigger') && (
            <>
              <Button
                variant="secondary"
                size="sm"
                loading={runAction.isPending}
                onClick={() => runAction.mutate({ path: `/monitoring/websites/${site.id}/check-availability` })}
              >
                <Activity className="h-3.5 w-3.5" /> Run Health Check
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={runAction.isPending}
                onClick={() => runAction.mutate({ path: `/monitoring/websites/${site.id}/scan-integrity`, body: { isBaseline: false } })}
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Integrity Scan
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={runAction.isPending}
                onClick={() => runAction.mutate({ path: `/monitoring/websites/${site.id}/check-seo` })}
              >
                <Sparkles className="h-3.5 w-3.5" /> SEO Check
              </Button>
              {site.verificationStatus === 'VERIFIED' && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={runAction.isPending}
                  onClick={() => setBaselineConfirmOpen(true)}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Re-capture Baseline
                </Button>
              )}
              {can('monitoring:configure') && (
                <Button variant="outline" size="sm" onClick={() => setMaintOpen(true)}>
                  <Wrench className="h-3.5 w-3.5" /> Maintenance
                </Button>
              )}
              {can('websites:write') && site.verificationStatus === 'VERIFIED' && site.scopeApproved && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={toggleMonitoring.isPending}
                  onClick={() => toggleMonitoring.mutate(!site.monitoringEnabled)}
                >
                  {site.monitoringEnabled ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                  {site.monitoringEnabled ? 'Pause' : 'Resume'}
                </Button>
              )}
              {can('websites:delete') && (
                <Button variant="outline" size="sm" className="text-crit hover:bg-[rgba(229,83,75,0.10)]" onClick={() => setDeleteConfirmOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              )}
            </>
          )
        }
      />

      {/* Domain Ownership Verification Panel */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <KeyRound className="h-3.5 w-3.5 text-accent-blue shrink-0" />
              <h2 className="text-[15px] font-semibold text-ink">Domain Ownership Verification & Scope</h2>
              <VerificationBadge status={site.verificationStatus} />
              <Badge variant={site.scopeApproved ? 'ok' : 'warn'}>{site.scopeApproved ? 'Scope Approved' : 'Scope Pending'}</Badge>
            </div>
            {latestVerification ? (
              <div className="text-sm text-ink-secondary space-y-1">
                <p>
                  DNS TXT Record:{' '}
                  <code className="bg-chrome border border-line px-1.5 py-0.5 rounded font-mono text-ink">{latestVerification.dnsRecordName}</code>
                </p>
                <p className="break-all">
                  Required Value:{' '}
                  <code className="bg-chrome border border-line px-1.5 py-0.5 rounded font-mono text-ink">
                    {latestVerification.dnsRecordValue}
                  </code>
                </p>
                {latestVerification.lastError && <p className="text-warn text-[13px]">{latestVerification.lastError}</p>}
              </div>
            ) : (
              <p className="text-sm text-ink-muted">No DNS TXT challenge generated yet.</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {can('verification:manage') && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => runAction.mutate({ path: `/websites/${site.id}/verification/initiate` })}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> New Token
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => runAction.mutate({ path: `/websites/${site.id}/verification/check` })}
                >
                  Verify DNS TXT
                </Button>
                {site.verificationStatus === 'VERIFIED' && (
                  <Button variant="destructive" size="sm" onClick={() => setRevokeConfirmOpen(true)}>
                    Revoke
                  </Button>
                )}
              </>
            )}
            {can('scope:approve') && site.verificationStatus === 'VERIFIED' && !site.scopeApproved && (
              <Button size="sm" onClick={() => runAction.mutate({ path: `/websites/${site.id}/scope/approve` })}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve Scope
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Controlled Change-Detection Demo Panel (ONLY for local demo target fixture) */}
      {isDemoTarget && demoState?.available && can('scans:trigger') && (
        <Card className="p-4 border-[rgba(210,153,34,0.35)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <FlaskConical className="h-3.5 w-3.5 text-warn" />
                <h2 className="text-[15px] font-semibold text-ink">Controlled Test Fixture</h2>
                <Badge variant="warn">Mode: {demoState.mode}</Badge>
              </div>
              <p className="text-sm text-ink-secondary mt-1">
                Toggle the local fixture (<code className="font-mono">127.0.0.1:4100</code>) to verify baseline drift, script changes, header removals, and redirects.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['baseline', 'script-injected', 'header-removed', 'redirect-added', 'content-modified'].map((mode) => (
                <Button
                  key={mode}
                  size="sm"
                  variant={demoState.mode === mode ? 'default' : 'outline'}
                  onClick={() => runAction.mutate({ path: '/settings/demo-target/mode', body: { mode } })}
                >
                  {mode}
                </Button>
              ))}
              <Button
                size="sm"
                variant="warning"
                onClick={() => runAction.mutate({ path: `/monitoring/websites/${site.id}/scan-integrity`, body: { isBaseline: true } })}
              >
                Capture Baseline
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Horizontal Hairline Tabs */}
      <div className="flex gap-5 border-b border-line overflow-x-auto">
        {(['overview', 'scans', 'findings', 'evidence'] as const).map((t) => {
          const count = t === 'scans' ? site.scans.length : t === 'findings' ? site.findings.length : t === 'evidence' ? site.evidence.length : null;
          return (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'relative pb-2.5 text-[15px] font-medium capitalize transition-colors whitespace-nowrap flex items-center gap-1.5',
                tab === t ? 'text-ink' : 'text-ink-muted hover:text-ink-secondary'
              )}
            >
              {t}
              {count !== null && (
                <span className="font-mono text-[13px] text-ink-muted bg-hover px-1.5 py-0.2 rounded tabular-nums">
                  {count}
                </span>
              )}
              {tab === t && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-accent-blue" />}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <Card>
            <CardHeader>
              <CardTitle>Asset Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Domain</span><span className="font-mono text-ink">{site.domain}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Environment</span><span className="text-ink">{site.environment}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Criticality</span><span className="text-ink">{site.criticality}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Hosting</span><span className="text-ink">{site.hostingProvider || '—'}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">CMS / Stack</span><span className="text-ink">{site.cmsPlatform || '—'}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Baseline Scan</span><span className="font-mono text-ink">{site.baselineScanId ? truncateHash(site.baselineScanId, 8, 4) : 'Not set'}</span></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Latest Telemetry & TLS</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Last Check</span><span className="font-mono text-ink">{formatDate(site.lastCheckAt)}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">HTTP Status</span><span className="font-mono text-ink tabular-nums">{site.lastHttpStatus ?? '—'}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Response Time</span><span className="font-mono text-ink tabular-nums">{site.lastResponseTimeMs ? `${site.lastResponseTimeMs} ms` : '—'}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">TLS Issuer</span><span className="truncate max-w-[170px] text-ink">{site.tlsIssuer || '—'}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">TLS Expiry</span><span className="font-mono text-ink">{formatDate(site.tlsExpiresAt)}</span></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Monitoring Policy</CardTitle>
              <CardDescription>Enforced scan boundaries and intervals</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Check Interval</span><span className="font-mono text-ink tabular-nums">{site.monitoringConfig?.checkIntervalSec ?? 300}s</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Integrity Cadence</span><span className="font-mono text-ink tabular-nums">Every {site.monitoringConfig?.integrityIntervalHours ?? 24}h</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Max Pages / Scan</span><span className="font-mono text-ink tabular-nums">{site.monitoringConfig?.maxPagesPerScan ?? 5}</span></div>
              <div className="flex justify-between gap-2"><span className="text-ink-muted">Allowed Paths</span><span className="font-mono text-ink truncate max-w-[180px]">{(site.monitoringConfig?.allowedPaths ?? ['/']).join(', ')}</span></div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'scans' && (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Type</Th>
              <Th>Status</Th>
              <Th>HTTP</Th>
              <Th>Latency</Th>
              <Th>Fingerprint</Th>
              <Th>Probe</Th>
              <Th>Timestamp</Th>
            </tr>
          </thead>
          <tbody>
            {site.scans.length === 0 ? (
              <tr>
                <Td colSpan={7} className="text-center text-sm text-ink-muted py-8">
                  No scans recorded yet.
                </Td>
              </tr>
            ) : (
              site.scans.map((s: any) => (
                <tr key={s.id} className="hover:bg-hover/60">
                  <Td className="text-sm font-medium text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      {s.type} {s.isBaseline && <Badge variant="accent">BASELINE</Badge>}
                    </span>
                  </Td>
                  <Td><StatusBadge status={s.status} /></Td>
                  <Td className="font-mono text-sm text-ink-secondary tabular-nums">{s.httpStatus ?? '—'}</Td>
                  <Td className="font-mono text-sm text-ink-secondary tabular-nums">{s.responseTimeMs ? `${s.responseTimeMs} ms` : '—'}</Td>
                  <Td className="font-mono text-sm text-ink-muted">{truncateHash(s.htmlFingerprint)}</Td>
                  <Td className="font-mono text-sm text-ink-muted">{s.probeLocation}</Td>
                  <Td className="font-mono text-sm text-ink-muted tabular-nums">{formatDate(s.createdAt)}</Td>
                </tr>
              ))
            )}
          </tbody>
        </TableWrapper>
      )}

      {tab === 'findings' && (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Severity</Th>
              <Th>Title</Th>
              <Th>Type</Th>
              <Th>Status</Th>
              <Th>Count</Th>
              <Th>Last Observed</Th>
            </tr>
          </thead>
          <tbody>
            {site.findings.length === 0 ? (
              <tr>
                <Td colSpan={6} className="text-center text-sm text-ink-muted py-8">
                  No findings recorded for this website.
                </Td>
              </tr>
            ) : (
              site.findings.map((f: any) => (
                <tr key={f.id} className="hover:bg-hover/60">
                  <Td><SeverityBadge severity={f.severity} /></Td>
                  <Td className="text-sm">
                    <Link to="/findings" className="font-medium text-ink hover:text-accent-blue">{f.title}</Link>
                    <p className="text-ink-muted font-mono text-[13px] truncate max-w-xs">{f.affectedUrl}</p>
                  </Td>
                  <Td className="font-mono text-[13px] text-ink-secondary">{f.findingType}</Td>
                  <Td><StatusBadge status={f.status} /></Td>
                  <Td className="font-mono text-sm text-ink tabular-nums">{f.occurrenceCount}</Td>
                  <Td className="font-mono text-sm text-ink-muted tabular-nums">{formatDate(f.lastObservedAt)}</Td>
                </tr>
              ))
            )}
          </tbody>
        </TableWrapper>
      )}

      {tab === 'evidence' && (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Title</Th>
              <Th>SHA-256 Digest</Th>
              <Th>Status</Th>
              <Th>Created</Th>
              <Th>Verify</Th>
            </tr>
          </thead>
          <tbody>
            {site.evidence.length === 0 ? (
              <tr>
                <Td colSpan={5} className="text-center text-sm text-ink-muted py-8">
                  No evidence artifacts captured yet.
                </Td>
              </tr>
            ) : (
              site.evidence.map((ev: any) => (
                <tr key={ev.id} className="hover:bg-hover/60">
                  <Td className="text-sm font-medium text-ink">{ev.title}</Td>
                  <Td className="font-mono text-sm text-ink-secondary">{truncateHash(ev.sha256Digest, 12, 10)}</Td>
                  <Td><StatusBadge status={ev.verificationStatus} /></Td>
                  <Td className="font-mono text-sm text-ink-muted tabular-nums">{formatDate(ev.createdAt)}</Td>
                  <Td>
                    <Link to={`/blockchain?evidenceId=${ev.id}`} className="text-sm text-accent-blue hover:underline">
                      Verify Proof
                    </Link>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </TableWrapper>
      )}

      <Modal open={maintOpen} onClose={() => setMaintOpen(false)} title="Schedule Maintenance Window">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addMaint.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <Label>Title *</Label>
            <Input required value={maintForm.title} onChange={(e) => setMaintForm({ ...maintForm, title: e.target.value })} placeholder="Scheduled CMS upgrade" />
          </div>
          <div className="space-y-1">
            <Label>Reason</Label>
            <Input value={maintForm.reason} onChange={(e) => setMaintForm({ ...maintForm, reason: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Starts At *</Label>
              <Input type="datetime-local" required value={maintForm.startsAt} onChange={(e) => setMaintForm({ ...maintForm, startsAt: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Ends At *</Label>
              <Input type="datetime-local" required value={maintForm.endsAt} onChange={(e) => setMaintForm({ ...maintForm, endsAt: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMaintOpen(false)}>Cancel</Button>
            <Button type="submit" loading={addMaint.isPending}>Schedule</Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={revokeConfirmOpen}
        title="Revoke Domain Verification?"
        description={`Revoking ownership verification for ${site.domain} immediately disables recurring monitoring and removes scope approval. Re-verification via DNS TXT will be required to resume checks.`}
        confirmLabel="Revoke Verification"
        variant="destructive"
        loading={runAction.isPending}
        onCancel={() => setRevokeConfirmOpen(false)}
        onConfirm={() => {
          setRevokeConfirmOpen(false);
          runAction.mutate({ path: `/websites/${site.id}/verification/revoke` });
        }}
      />

      <ConfirmModal
        open={baselineConfirmOpen}
        title="Re-capture Baseline Scan?"
        description={`Capture a fresh Playwright integrity baseline for "${site.name}" (${site.domain}). Future drift checks will compare against this new snapshot instead of the previous baseline.`}
        confirmLabel="Capture New Baseline"
        variant="default"
        loading={runAction.isPending}
        onCancel={() => setBaselineConfirmOpen(false)}
        onConfirm={() => {
          setBaselineConfirmOpen(false);
          runAction.mutate({ path: `/monitoring/websites/${site.id}/scan-integrity`, body: { isBaseline: true } });
        }}
      />

      <ConfirmModal
        open={deleteConfirmOpen}
        title="Delete Website Record?"
        description={`Soft-delete "${site.name}" (${site.domain}) and pause monitoring. Evidence under LEGAL_HOLD will prevent deletion automatically.`}
        confirmLabel="Delete Website"
        variant="destructive"
        loading={deleteSite.isPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => deleteSite.mutate()}
      />
    </div>
  );
}
