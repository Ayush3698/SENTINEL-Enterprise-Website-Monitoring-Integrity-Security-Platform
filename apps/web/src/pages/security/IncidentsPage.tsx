import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDate } from '@/lib/utils';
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
  Select,
  TableWrapper,
  Td,
  Textarea,
  Th,
} from '@/components/ui/primitives';
import { SeverityBadge, StatusBadge } from '@/components/ui/StatusBadges';

export function IncidentsPage({ portal = false }: { portal?: boolean }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ websiteId: '', title: '', description: '', severity: 'MEDIUM' });

  const { data: incidents, isLoading, error, refetch } = useQuery({
    queryKey: ['incidents', status, severity],
    queryFn: () => {
      const p = new URLSearchParams();
      if (status) p.set('status', status);
      if (severity) p.set('severity', severity);
      return apiFetch<any[]>(`/incidents?${p.toString()}`);
    },
  });

  const { data: websites } = useQuery({
    queryKey: ['websites-min'],
    queryFn: () => apiFetch<any[]>('/websites'),
    enabled: !portal && createOpen,
  });

  const createInc = useMutation({
    mutationFn: () => apiFetch('/incidents', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast('Incident created', { variant: 'success' });
      setCreateOpen(false);
      setForm({ websiteId: '', title: '', description: '', severity: 'MEDIUM' });
      void qc.invalidateQueries({ queryKey: ['incidents'] });
    },
    onError: (err) => toast('Failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incident Centre"
        description={portal ? 'Incident history and operator updates for your organization websites.' : 'Track outages, integrity investigations, assignments, timelines, and resolution records.'}
        actions={
          !portal && can('incidents:manage') && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Open Incident
            </Button>
          )
        }
      />

      <div className="flex flex-wrap gap-3">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="RESOLVED">Resolved</option>
          <option value="REOPENED">Reopened</option>
        </Select>
        <Select value={severity} onChange={(e) => setSeverity(e.target.value)} className="w-40">
          <option value="">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </Select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
      ) : !incidents || incidents.length === 0 ? (
        <EmptyState title="No incidents found" description="Incidents appear here when outages or investigations are logged." />
      ) : (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Severity</Th>
              <Th>Incident</Th>
              <Th>Website</Th>
              <Th>Status</Th>
              <Th>Assigned To</Th>
              <Th>Opened</Th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((inc) => (
              <tr key={inc.id} className="hover:bg-navy-850/60">
                <Td><SeverityBadge severity={inc.severity} /></Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <Link to={portal ? `/portal/incidents` : `/incidents/${inc.id}`} className="text-sm font-medium text-ink hover:text-accent-blue">
                      {inc.title}
                    </Link>
                    {inc.isDemoData && <DemoDataBadge />}
                  </div>
                  <p className="text-[13px] text-ink-secondary">
                    {inc._count?.findings ?? 0} linked finding(s) · {inc._count?.notes ?? 0} note(s)
                  </p>
                </Td>
                <Td className="text-sm">{inc.website?.name}</Td>
                <Td><StatusBadge status={inc.status} /></Td>
                <Td className="text-sm text-ink-secondary">{inc.assignedTo?.fullName || 'Unassigned'}</Td>
                <Td className="text-sm text-ink-secondary whitespace-nowrap">{formatDate(inc.createdAt)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrapper>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Open New Incident">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createInc.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <Label>Website *</Label>
            <Select required value={form.websiteId} onChange={(e) => setForm({ ...form, websiteId: e.target.value })}>
              <option value="">Select website…</option>
              {(websites ?? []).map((w) => (
                <option key={w.id} value={w.id}>{w.name} ({w.domain})</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Title *</Label>
            <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Checkout script anomaly review" />
          </div>
          <div className="space-y-1">
            <Label>Severity</Label>
            <Select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Description</Label>
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createInc.isPending}>Create Incident</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
