import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, Archive } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DemoDataBadge,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
} from '@/components/ui/primitives';

export function ClientsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [open, setOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<any | null>(null);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    industry: '',
    primaryContactName: '',
    primaryContactEmail: '',
    notes: '',
  });

  const { data: clients, isLoading, error, refetch } = useQuery({
    queryKey: ['clients'],
    queryFn: () => apiFetch<any[]>('/clients?includeArchived=true'),
  });

  const createClient = useMutation({
    mutationFn: () =>
      apiFetch('/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          slug: form.slug.trim(),
          industry: form.industry.trim() || null,
          primaryContactName: form.primaryContactName.trim() || null,
          primaryContactEmail: form.primaryContactEmail.trim() || null,
          notes: form.notes.trim() || null,
        }),
      }),
    onSuccess: () => {
      toast('Client tenant created', { description: 'An isolated tenant organization was provisioned.', variant: 'success' });
      setOpen(false);
      setSlugTouched(false);
      setForm({ name: '', slug: '', industry: '', primaryContactName: '', primaryContactEmail: '', notes: '' });
      void qc.invalidateQueries({ queryKey: ['clients'] });
    },
    onError: (err) => toast('Failed to create client', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const toggleArchive = useMutation({
    mutationFn: ({ id, isArchived }: { id: string; isArchived: boolean }) =>
      apiFetch(`/clients/${id}`, { method: 'PATCH', body: JSON.stringify({ isArchived }) }),
    onSuccess: () => {
      toast('Client status updated', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['clients'] });
    },
  });

  if (isLoading) return <LoadingState />;
  if (error || !clients) return <ErrorState message={(error as Error)?.message || 'Unable to load clients'} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Client Tenants"
        description="Each client operates inside an isolated organization enforced at the API and PostgreSQL RLS layers."
        actions={
          can('clients:write') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" /> Add Client Tenant
            </Button>
          )
        }
      />

      {clients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No client tenants yet"
          description="Create your first real client tenant to provision an isolated organization for their websites, evidence, and reports."
          action={
            can('clients:write') ? (
              <Button onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4" /> Add First Client Tenant
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {clients.map((c) => (
            <Card key={c.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-lg bg-[rgba(63,185,121,0.10)] border border-[rgba(63,185,121,0.28)] flex items-center justify-center shrink-0">
                      <Building2 className="h-4 w-4 text-ok" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-ink truncate">{c.name}</h3>
                      <p className="text-[13px] font-mono text-ink-secondary truncate">{c.slug}</p>
                    </div>
                  </div>
                  {c.isArchived ? <Badge variant="slate">Archived</Badge> : c.isDemoData && <DemoDataBadge />}
                </div>
                <p className="text-sm text-ink-secondary">{c.industry || 'General Sector'}</p>
                <div className="text-sm text-ink-secondary space-y-0.5 pt-2 border-t border-navy-800/80">
                  <p>Contact: {c.primaryContactName || '—'}</p>
                  <p className="text-ink-secondary">{c.primaryContactEmail || '—'}</p>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-navy-800/80 text-sm">
                <span className="text-ink-secondary">
                  <strong className="text-ink">{c._count?.websites ?? 0}</strong> websites ·{' '}
                  <strong className="text-ink">{c._count?.reports ?? 0}</strong> reports
                </span>
                {can('clients:write') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setArchiveTarget(c)}
                  >
                    <Archive className="h-3.5 w-3.5" /> {c.isArchived ? 'Restore' : 'Archive'}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Create Client Tenant" description="Provisions a dedicated isolated tenant Organization.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createClient.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <Label>Client Name *</Label>
            <Input
              required
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                const autoSlug = name
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '');
                setForm({
                  ...form,
                  name,
                  slug: slugTouched ? form.slug : autoSlug,
                });
              }}
              placeholder="Apex Logistics"
            />
          </div>
          <div className="space-y-1">
            <Label>Tenant Slug *</Label>
            <Input
              required
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm({ ...form, slug: e.target.value });
              }}
              placeholder="apex-logistics"
            />
          </div>
          <div className="space-y-1">
            <Label>Industry</Label>
            <Input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Primary Contact</Label>
              <Input value={form.primaryContactName} onChange={(e) => setForm({ ...form, primaryContactName: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Contact Email</Label>
              <Input type="email" value={form.primaryContactEmail} onChange={(e) => setForm({ ...form, primaryContactEmail: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createClient.isPending}>Create Tenant</Button>
          </div>
        </form>
      </Modal>
      <ConfirmModal
        open={Boolean(archiveTarget)}
        title={archiveTarget?.isArchived ? 'Restore Client Tenant?' : 'Archive Client Tenant?'}
        description={
          archiveTarget?.isArchived
            ? `Restore "${archiveTarget?.name}" to the active client directory.`
            : `Archive "${archiveTarget?.name}"? Existing websites and evidence records are retained safely.`
        }
        confirmLabel={archiveTarget?.isArchived ? 'Restore' : 'Archive'}
        variant={archiveTarget?.isArchived ? 'default' : 'warning'}
        loading={toggleArchive.isPending}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) {
            toggleArchive.mutate({ id: archiveTarget.id, isArchived: !archiveTarget.isArchived });
            setArchiveTarget(null);
          }
        }}
      />
    </div>
  );
}
