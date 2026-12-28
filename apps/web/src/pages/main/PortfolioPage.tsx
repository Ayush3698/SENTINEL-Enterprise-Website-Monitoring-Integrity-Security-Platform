import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { formatShortDate } from '@/lib/utils';
import { Badge, Card, DemoDataBadge, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '@/components/ui/primitives';
import { HealthBadge, VerificationBadge } from '@/components/ui/StatusBadges';

export function PortfolioPage() {
  const [filterHealth, setFilterHealth] = useState('');
  const [search, setSearch] = useState('');

  const { data: websites, isLoading, error, refetch } = useQuery({
    queryKey: ['websites'],
    queryFn: () => apiFetch<any[]>('/websites'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !websites) return <ErrorState message={(error as Error)?.message || 'Failed to load portfolio'} onRetry={() => void refetch()} />;

  const filtered = websites.filter((w) => {
    if (filterHealth && w.healthStatus !== filterHealth) return false;
    if (search && !`${w.name} ${w.domain} ${w.client?.name}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portfolio Health Grid"
        description="Complete client website matrix with criticality, ownership authorization, TLS horizon, and response posture."
        badge={websites.some((w) => w.isDemoData) ? <DemoDataBadge /> : undefined}
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <Input
          placeholder="Filter by website, domain, or client…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-xs"
        />
        <Select value={filterHealth} onChange={(e) => setFilterHealth(e.target.value)} className="sm:w-48">
          <option value="">All health statuses</option>
          <option value="OPERATIONAL">Operational</option>
          <option value="DEGRADED">Degraded</option>
          <option value="DOWN">Down</option>
          <option value="MAINTENANCE">Maintenance</option>
          <option value="UNKNOWN">Unknown</option>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={websites.length === 0 ? 'No websites in portfolio yet' : 'No websites match your filters'}
          description={
            websites.length === 0
              ? 'Create a Client Tenant and register your first authorized domain to start tracking portfolio health.'
              : 'Clear or adjust your search query or health status filter.'
          }
          action={
            websites.length === 0 ? (
              <Link
                to="/websites"
                className="inline-flex items-center h-9 px-4 rounded-md bg-accent-blue text-white text-sm font-semibold hover:bg-accent-blue-hover"
              >
                Register First Website
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((site) => (
            <Link key={site.id} to={`/websites/${site.id}`}>
              <Card className="p-5 h-full hover:border-line-strong transition-all space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-ink truncate">{site.name}</p>
                    <p className="text-sm font-mono text-ink-secondary truncate mt-0.5">{site.domain}</p>
                  </div>
                  <HealthBadge status={site.healthStatus} />
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="sky">{site.client?.name}</Badge>
                  <VerificationBadge status={site.verificationStatus} />
                  <Badge variant="slate">{site.criticality}</Badge>
                  {site.isDemoData && <DemoDataBadge />}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-navy-800/80 text-sm">
                  <div>
                    <p className="text-ink-muted text-xs uppercase">Latency</p>
                    <p className="font-mono text-ink">{site.lastResponseTimeMs ? `${site.lastResponseTimeMs} ms` : '—'}</p>
                  </div>
                  <div>
                    <p className="text-ink-muted text-xs uppercase">Findings</p>
                    <p className={site._count.findings > 0 ? 'font-semibold text-warn' : 'text-ink'}>
                      {site._count.findings} open
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted text-xs uppercase">TLS Expiry</p>
                    <p className="text-ink truncate">{formatShortDate(site.tlsExpiresAt)}</p>
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
