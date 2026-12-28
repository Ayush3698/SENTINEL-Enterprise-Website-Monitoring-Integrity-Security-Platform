import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDate, truncateHash } from '@/lib/utils';
import {
  Button,
  DemoDataBadge,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
  PaginationBar,
  Select,
  TableWrapper,
  Td,
  Textarea,
  Th,
} from '@/components/ui/primitives';
import { SeverityBadge, StatusBadge } from '@/components/ui/StatusBadges';

export function FindingsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [severity, setSeverity] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [selected, setSelected] = useState<any | null>(null);
  const [reviewStatus, setReviewStatus] = useState('ACKNOWLEDGED');
  const [reviewNotes, setReviewNotes] = useState('');

  const escalateToIncident = useMutation({
    mutationFn: (finding: any) =>
      apiFetch<any>('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          websiteId: finding.websiteId,
          title: `Investigate: ${finding.title}`,
          description: `${finding.description}\n\nAffected URL: ${finding.affectedUrl}`,
          severity: finding.severity,
          findingIds: [finding.id],
        }),
      }),
    onSuccess: (inc) => {
      toast('Incident created from finding', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['incidents'] });
      navigate(`/incidents/${inc.id}`);
    },
    onError: (err) =>
      toast('Failed to open incident', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const { data: findings, isLoading, error, refetch } = useQuery({
    queryKey: ['findings', severity, status, search],
    queryFn: () => {
      const p = new URLSearchParams();
      if (severity) p.set('severity', severity);
      if (status) p.set('status', status);
      if (search) p.set('search', search);
      return apiFetch<any[]>(`/findings?${p.toString()}`);
    },
  });

  const updateFinding = useMutation({
    mutationFn: () =>
      apiFetch(`/findings/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: reviewStatus, reviewNotes }),
      }),
    onSuccess: () => {
      toast('Finding updated', { variant: 'success' });
      setSelected(null);
      void qc.invalidateQueries({ queryKey: ['findings'] });
    },
    onError: (err) => toast('Update failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Findings & Change Indicators"
        description="Deduplicated script, header, redirect, TLS, and fingerprint indicators awaiting human operator review."
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <Input placeholder="Search title or affected URL…" value={search} onChange={(e) => setSearch(e.target.value)} className="sm:max-w-xs" />
        <Select value={severity} onChange={(e) => setSeverity(e.target.value)} className="sm:w-40">
          <option value="">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
          <option value="INFO">Info</option>
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:w-44">
          <option value="">All Review States</option>
          <option value="NEW">New</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="RESOLVED">Resolved</option>
          <option value="FALSE_POSITIVE">False Positive</option>
        </Select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
      ) : !findings || findings.length === 0 ? (
        <EmptyState title="No findings match filters" description="Change-detection findings will appear automatically after integrity scans detect drift." />
      ) : (
        <>
          <TableWrapper>
            <thead>
              <tr>
                <Th>Severity</Th>
                <Th>Finding</Th>
                <Th>Website</Th>
                <Th>Type</Th>
                <Th>Hashes</Th>
                <Th>Status</Th>
                <Th>Last Seen</Th>
                <Th>Review</Th>
              </tr>
            </thead>
            <tbody>
              {findings.slice((page - 1) * pageSize, page * pageSize).map((f) => (
                <tr key={f.id} className="hover:bg-navy-850/60">
                  <Td><SeverityBadge severity={f.severity} /></Td>
                  <Td>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium text-ink">{f.title}</span>
                      {f.isDemoData && <DemoDataBadge />}
                    </div>
                    <p className="text-[13px] font-mono text-ink-secondary truncate max-w-xs">{f.affectedUrl}</p>
                  </Td>
                  <Td className="text-sm">{f.website?.name}</Td>
                  <Td className="text-sm font-mono text-ink-secondary">{f.findingType}</Td>
                  <Td className="text-[13px] font-mono text-ink-secondary">
                    {f.previousHash || f.currentHash ? (
                      <div>
                        <div>prev: {truncateHash(f.previousHash, 6, 4)}</div>
                        <div className="text-ok">curr: {truncateHash(f.currentHash, 6, 4)}</div>
                      </div>
                    ) : (
                      '—'
                    )}
                  </Td>
                  <Td><StatusBadge status={f.status} /></Td>
                  <Td className="text-sm text-ink-secondary whitespace-nowrap">{formatDate(f.lastObservedAt)}</Td>
                  <Td>
                    <div className="flex items-center gap-1.5">
                      {can('findings:review') ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelected(f);
                            setReviewStatus(f.status);
                            setReviewNotes(f.reviewNotes || '');
                          }}
                        >
                          Review
                        </Button>
                      ) : (
                        <span className="text-sm text-ink-muted">Read-only</span>
                      )}
                      {can('incidents:manage') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Open incident linked to this finding"
                          onClick={() => escalateToIncident.mutate(f)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5 text-warn" />
                        </Button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrapper>
          <PaginationBar page={page} pageSize={pageSize} total={findings.length} onPageChange={setPage} />
        </>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title || 'Review Finding'}
        description={selected?.description}
      >
        {selected && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateFinding.mutate();
            }}
            className="space-y-4 text-sm"
          >
            <div className="rounded-lg bg-navy-950/80 border border-navy-700 p-3 space-y-1 font-mono text-[13px]">
              <div><span className="text-ink-muted">URL:</span> {selected.affectedUrl}</div>
              {selected.previousValue && <div><span className="text-ink-muted">Prev Value:</span> {selected.previousValue}</div>}
              {selected.currentValue && <div><span className="text-ink-muted">Curr Value:</span> <span className="text-warn">{selected.currentValue}</span></div>}
              <div><span className="text-ink-muted">Confidence:</span> {selected.confidence} · Seen {selected.occurrenceCount}×</div>
            </div>
            <div className="space-y-1">
              <Label>Review Workflow Status</Label>
              <Select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value)}>
                <option value="NEW">New</option>
                <option value="ACKNOWLEDGED">Acknowledged</option>
                <option value="INVESTIGATING">Investigating</option>
                <option value="RESOLVED">Resolved</option>
                <option value="FALSE_POSITIVE">False Positive</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Operator Notes</Label>
              <Textarea
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Document deployment verification or triage rationale…"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>Cancel</Button>
              <Button type="submit" loading={updateFinding.isPending}>Save Review</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
