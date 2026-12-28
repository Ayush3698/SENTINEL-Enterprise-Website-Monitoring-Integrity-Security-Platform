import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ExternalLink, Search } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatRelativeTime } from '@/lib/utils';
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
import { HealthBadge, VerificationBadge } from '@/components/ui/StatusBadges';

export function WebsitesPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState({
    clientId: '',
    name: '',
    domain: '',
    primaryUrl: '',
    hostingProvider: '',
    cmsPlatform: '',
    environment: 'PRODUCTION',
    criticality: 'MEDIUM',
    tags: '',
  });

  const { data: websites, isLoading, error, refetch } = useQuery({
    queryKey: ['websites', search, healthFilter],
    queryFn: () => {
      const p = new URLSearchParams();
      if (search) p.set('search', search);
      if (healthFilter) p.set('healthStatus', healthFilter);
      return apiFetch<any[]>(`/websites?${p.toString()}`);
    },
  });

  const { data: clients } = useQuery({
    queryKey: ['clients'],
    queryFn: () => apiFetch<any[]>('/clients'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/websites', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          domain: form.domain.trim(),
          primaryUrl: form.primaryUrl.trim(),
          hostingProvider: form.hostingProvider.trim() || null,
          cmsPlatform: form.cmsPlatform.trim() || null,
          environment: form.environment,
          criticality: form.criticality,
          clientId: form.clientId,
          tags: form.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: () => {
      toast('Website registered', {
        description: 'DNS TXT verification token generated. Recurring monitoring stays disabled until verified.',
        variant: 'success',
      });
      setModalOpen(false);
      setForm({
        clientId: '',
        name: '',
        domain: '',
        primaryUrl: '',
        hostingProvider: '',
        cmsPlatform: '',
        environment: 'PRODUCTION',
        criticality: 'MEDIUM',
        tags: '',
      });
      void qc.invalidateQueries({ queryKey: ['websites'] });
    },
    onError: (err) => {
      toast('Registration failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website Registry"
        description="Manage authorized domains, ownership verification status, hosting metadata, and monitoring schedules."
        actions={
          can('websites:write') && (
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" /> Register Website
            </Button>
          )
        }
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <Input placeholder="Search by name or domain…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={healthFilter} onChange={(e) => setHealthFilter(e.target.value)} className="sm:w-44">
          <option value="">All Statuses</option>
          <option value="OPERATIONAL">Operational</option>
          <option value="DEGRADED">Degraded</option>
          <option value="DOWN">Down</option>
          <option value="UNKNOWN">Unknown</option>
          <option value="MAINTENANCE">Maintenance</option>
        </Select>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
      ) : !websites || websites.length === 0 ? (
        <EmptyState
          title="No websites registered"
          description="Register a client website to generate a DNS TXT ownership verification token."
        />
      ) : (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Website</Th>
              <Th>Client</Th>
              <Th>Platform / Host</Th>
              <Th>Health</Th>
              <Th>Ownership</Th>
              <Th>Monitoring</Th>
              <Th>Last Check</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {websites.map((w) => (
              <tr key={w.id} className="hover:bg-navy-850/60 transition-colors">
                <Td>
                  <div className="flex items-center gap-2">
                    <Link to={`/websites/${w.id}`} className="font-medium text-ink hover:text-accent-blue">
                      {w.name}
                    </Link>
                    {w.isDemoData && <DemoDataBadge />}
                  </div>
                  <p className="text-sm font-mono text-ink-secondary">{w.domain}</p>
                </Td>
                <Td className="text-sm">{w.client?.name}</Td>
                <Td className="text-sm text-ink-secondary">
                  <div>{w.cmsPlatform || '—'}</div>
                  <div className="text-ink-muted">{w.hostingProvider || '—'}</div>
                </Td>
                <Td>
                  <HealthBadge status={w.healthStatus} />
                </Td>
                <Td>
                  <VerificationBadge status={w.verificationStatus} />
                </Td>
                <Td>
                  {w.monitoringEnabled ? (
                    <Badge variant="teal">Active ({w.monitoringConfig?.checkIntervalSec ?? 300}s)</Badge>
                  ) : (
                    <Badge variant="slate">Paused</Badge>
                  )}
                </Td>
                <Td className="text-sm text-ink-secondary">{formatRelativeTime(w.lastCheckAt)}</Td>
                <Td>
                  <Link
                    to={`/websites/${w.id}`}
                    className="inline-flex items-center gap-1 text-sm text-ok hover:text-accent-blue font-medium"
                  >
                    Inspect <ExternalLink className="h-3 w-3" />
                  </Link>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrapper>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Register New Website"
        description="Websites enter PENDING ownership verification. Recurring monitoring stays disabled until DNS TXT verification & scope approval."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1">
            <Label>Client Tenant *</Label>
            <Select required value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
              <option value="">Select client…</option>
              {(clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Website Name *</Label>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Acme Storefront" />
            </div>
            <div className="space-y-1">
              <Label>Domain *</Label>
              <Input required value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} placeholder="shop.example.com" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Primary URL *</Label>
            <Input required type="url" value={form.primaryUrl} onChange={(e) => setForm({ ...form, primaryUrl: e.target.value })} placeholder="https://shop.example.com/" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Hosting Provider</Label>
              <Input value={form.hostingProvider} onChange={(e) => setForm({ ...form, hostingProvider: e.target.value })} placeholder="AWS / Vercel / Cloudflare" />
            </div>
            <div className="space-y-1">
              <Label>CMS / Framework</Label>
              <Input value={form.cmsPlatform} onChange={(e) => setForm({ ...form, cmsPlatform: e.target.value })} placeholder="Next.js / WordPress" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Environment</Label>
              <Select value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })}>
                <option value="PRODUCTION">Production</option>
                <option value="STAGING">Staging</option>
                <option value="DEVELOPMENT">Development</option>
                <option value="DEMO">Demo</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Criticality</Label>
              <Select value={form.criticality} onChange={(e) => setForm({ ...form, criticality: e.target.value })}>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Tags (comma-separated)</Label>
            <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="ecommerce, checkout, priority" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Register & Generate DNS Token
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
