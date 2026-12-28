import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilePlus2, Eye, EyeOff } from 'lucide-react';
import { apiDownload, apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatBytes, formatDate } from '@/lib/utils';
import {
  Badge,
  Button,
  DemoDataBadge,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/StatusBadges';

export function ReportsPage({ portal = false }: { portal?: boolean }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const now = new Date();
  const thirtyAgo = new Date(Date.now() - 30 * 86400 * 1000);
  const [form, setForm] = useState({
    type: 'MONTHLY_CLIENT',
    format: 'PDF',
    websiteId: '',
    organizationId: '',
    title: '',
    periodStart: thirtyAgo.toISOString().slice(0, 10),
    periodEnd: now.toISOString().slice(0, 10),
    clientVisible: true,
  });

  const { data: reports, isLoading, error, refetch } = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiFetch<any[]>('/reports'),
  });

  const { data: websites } = useQuery({
    queryKey: ['websites-reports'],
    queryFn: () => apiFetch<any[]>('/websites'),
    enabled: !portal && open,
  });

  const gen = useMutation({
    mutationFn: () => {
      const selectedSite = websites?.find((w) => w.id === form.websiteId);
      return apiFetch('/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          type: form.type,
          format: form.format,
          websiteId: form.websiteId || null,
          organizationId: selectedSite?.organizationId || undefined,
          title: form.title || undefined,
          periodStart: new Date(`${form.periodStart}T00:00:00.000Z`).toISOString(),
          periodEnd: new Date(`${form.periodEnd}T23:59:59.999Z`).toISOString(),
          clientVisible: form.clientVisible,
        }),
      });
    },
    onSuccess: () => {
      toast('Report generated', { description: 'Encrypted artifact stored with SHA-256 checksum.', variant: 'success' });
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err) => toast('Generation failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const toggleVis = useMutation({
    mutationFn: ({ id, clientVisible }: { id: string; clientVisible: boolean }) =>
      apiFetch(`/reports/${id}/visibility`, { method: 'PATCH', body: JSON.stringify({ clientVisible }) }),
    onSuccess: () => {
      toast('Visibility updated', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['reports'] });
    },
  });

  const download = async (r: any) => {
    try {
      await apiDownload(`/reports/${r.id}/download`, `sentinel-${r.type.toLowerCase()}.${r.format.toLowerCase()}`);
      toast('Report download logged', { variant: 'success' });
    } catch (err) {
      toast('Download failed', { description: (err as Error).message, variant: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Exports"
        description={portal ? 'Approved PDF and CSV reports available for your organization.' : 'Generate LaunchPixel-branded PDF and CSV exports with tenant-scoped audited downloads.'}
        actions={
          !portal && can('reports:generate') && (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 className="h-4 w-4" /> Generate Report
            </Button>
          )
        }
      />

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
      ) : !reports || reports.length === 0 ? (
        <EmptyState title="No reports generated yet" description="Generate a PDF or CSV report for any client website or reporting period." />
      ) : (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Title</Th>
              <Th>Type / Format</Th>
              <Th>Scope</Th>
              <Th>Size</Th>
              <Th>Status</Th>
              {!portal && <Th>Client Access</Th>}
              <Th>Generated</Th>
              <Th>Download</Th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <Td>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink">{r.title}</span>
                    {r.isDemoData && <DemoDataBadge />}
                  </div>
                </Td>
                <Td className="text-sm">
                  <Badge variant="sky">{r.format}</Badge> <span className="text-ink-secondary">{r.type.replace(/_/g, ' ')}</span>
                </Td>
                <Td className="text-sm text-ink-secondary">{r.website?.name || r.client?.name || 'Organization'}</Td>
                <Td className="text-sm font-mono text-ink-secondary">{formatBytes(r.fileSizeBytes)}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                {!portal && (
                  <Td>
                    {can('reports:approve') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleVis.mutate({ id: r.id, clientVisible: !r.clientVisible })}
                      >
                        {r.clientVisible ? <Eye className="h-3.5 w-3.5 text-ok" /> : <EyeOff className="h-3.5 w-3.5 text-ink-muted" />}
                        {r.clientVisible ? 'Visible' : 'Internal'}
                      </Button>
                    ) : (
                      <Badge variant={r.clientVisible ? 'teal' : 'slate'}>{r.clientVisible ? 'Visible' : 'Internal'}</Badge>
                    )}
                  </Td>
                )}
                <Td className="text-sm text-ink-secondary">{formatDate(r.generatedAt || r.createdAt)}</Td>
                <Td>
                  <Button size="sm" variant="outline" disabled={r.status !== 'READY'} onClick={() => void download(r)}>
                    <Download className="h-3.5 w-3.5" /> {r.format}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrapper>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Generate Branded Report">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            gen.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Report Type</Label>
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="WEBSITE_HEALTH">Website Health</option>
                <option value="SECURITY_MONITORING">Security Monitoring</option>
                <option value="INCIDENT">Incident Report</option>
                <option value="WEBSITE_CHANGE">Website Change</option>
                <option value="PERFORMANCE">Performance</option>
                <option value="ANALYTICS">Analytics</option>
                <option value="MONTHLY_CLIENT">Monthly Client</option>
                <option value="EVIDENCE_VERIFICATION">Evidence Verification</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Format</Label>
              <Select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
                <option value="PDF">PDF Document</option>
                <option value="CSV">CSV Export (formula-safe)</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Website Scope (optional)</Label>
            <Select value={form.websiteId} onChange={(e) => setForm({ ...form, websiteId: e.target.value })}>
              <option value="">All websites in organization</option>
              {(websites ?? []).map((w) => (
                <option key={w.id} value={w.id}>{w.name} ({w.client?.name})</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Custom Title (optional)</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Monthly Operations Summary" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Period Start</Label>
              <Input type="date" required value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Period End</Label>
              <Input type="date" required value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-secondary">
            <input type="checkbox" checked={form.clientVisible} onChange={(e) => setForm({ ...form, clientVisible: e.target.checked })} />
            Approve immediately for Client Portal download
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={gen.isPending}>Generate Artifact</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
