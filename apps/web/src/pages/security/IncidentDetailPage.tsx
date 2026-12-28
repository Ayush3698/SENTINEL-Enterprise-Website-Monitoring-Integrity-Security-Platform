import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MessageSquare, Clock } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDate } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DemoDataBadge,
  ErrorState,
  LoadingState,
  PageHeader,
  Textarea,
} from '@/components/ui/primitives';
import { SeverityBadge, StatusBadge } from '@/components/ui/StatusBadges';

export function IncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [noteBody, setNoteBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);

  const { data: incident, isLoading, error, refetch } = useQuery({
    queryKey: ['incident', id],
    queryFn: () => apiFetch<any>(`/incidents/${id}`),
    enabled: Boolean(id),
  });

  const transition = useMutation({
    mutationFn: (status: string) =>
      apiFetch(`/incidents/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      toast('Incident status updated', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['incident', id] });
    },
    onError: (err) => toast('Error', { description: err instanceof ApiError ? err.message : 'Failed', variant: 'error' }),
  });

  const addNote = useMutation({
    mutationFn: () =>
      apiFetch(`/incidents/${id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ body: noteBody, isInternal }),
      }),
    onSuccess: () => {
      setNoteBody('');
      toast('Note added', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['incident', id] });
    },
  });

  if (isLoading) return <LoadingState />;
  if (error || !incident) return <ErrorState message={(error as Error)?.message || 'Incident not found'} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <Link to="/incidents" className="text-sm text-ink-secondary hover:text-accent-blue inline-flex items-center gap-1">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Incidents
      </Link>

      <PageHeader
        title={incident.title}
        description={`${incident.website.name} (${incident.website.domain}) · Opened ${formatDate(incident.createdAt)}`}
        badge={
          <div className="flex gap-2">
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            {incident.isDemoData && <DemoDataBadge />}
          </div>
        }
        actions={
          can('incidents:manage') && (
            <>
              {incident.status === 'OPEN' && (
                <Button size="sm" variant="secondary" onClick={() => transition.mutate('ACKNOWLEDGED')}>
                  Acknowledge
                </Button>
              )}
              {['OPEN', 'ACKNOWLEDGED', 'REOPENED'].includes(incident.status) && (
                <Button size="sm" variant="secondary" onClick={() => transition.mutate('INVESTIGATING')}>
                  Investigate
                </Button>
              )}
              {incident.status !== 'RESOLVED' ? (
                <Button size="sm" onClick={() => transition.mutate('RESOLVED')}>
                  Resolve Incident
                </Button>
              ) : (
                <Button size="sm" variant="warning" onClick={() => transition.mutate('REOPENED')}>
                  Reopen
                </Button>
              )}
            </>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-5">
            <h3 className="text-base font-semibold text-ink mb-2">Description</h3>
            <p className="text-sm text-ink-secondary whitespace-pre-wrap">{incident.description || 'No description provided.'}</p>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-ok" /> Investigation Notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {incident.notes.length === 0 ? (
                <p className="text-sm text-ink-secondary">No notes yet.</p>
              ) : (
                incident.notes.map((n: any) => (
                  <div key={n.id} className="rounded-lg border border-navy-700 bg-navy-900/60 p-3 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">{n.author?.fullName}</span>
                      <div className="flex items-center gap-2">
                        {n.isInternal && <Badge variant="orange">Internal</Badge>}
                        <span className="text-[13px] text-ink-muted">{formatDate(n.createdAt)}</span>
                      </div>
                    </div>
                    <p className="text-ink-secondary whitespace-pre-wrap">{n.body}</p>
                  </div>
                ))
              )}

              {can('incidents:manage') && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addNote.mutate();
                  }}
                  className="space-y-2 pt-2 border-t border-navy-800"
                >
                  <Textarea required value={noteBody} onChange={(e) => setNoteBody(e.target.value)} placeholder="Add investigation observation…" />
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm text-ink-secondary">
                      <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                      Internal agency note (hidden from client portal)
                    </label>
                    <Button type="submit" size="sm" loading={addNote.isPending}>Add Note</Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Clock className="h-4 w-4 text-accent-blue" /> Incident Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {incident.timeline.map((ev: any) => (
                <div key={ev.id} className="border-l-2 border-[rgba(63,185,121,0.28)] pl-3 text-sm space-y-0.5">
                  <p className="text-ink">{ev.summary}</p>
                  <p className="text-[13px] text-ink-muted">{formatDate(ev.createdAt)}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Linked Findings ({incident.findings.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {incident.findings.map(({ finding }: any) => (
                <div key={finding.id} className="rounded border border-navy-700 p-2.5 text-sm space-y-1">
                  <SeverityBadge severity={finding.severity} />
                  <p className="font-medium text-ink">{finding.title}</p>
                  <p className="text-[13px] font-mono text-ink-secondary truncate">{finding.affectedUrl}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
