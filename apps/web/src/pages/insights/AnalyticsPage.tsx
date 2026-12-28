import { useQuery } from '@tanstack/react-query';
import { Link2, BarChart3 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui/primitives';

export function AnalyticsPage({ portal = false }: { portal?: boolean }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['analytics-ga4'],
    queryFn: () => apiFetch<any>('/analytics'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Failed to load analytics'} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Google Analytics 4"
        description="Read-only OAuth integration displaying sessions, engaged sessions, users, conversions, and landing pages."
        badge={
          <Badge variant={data.config.configured ? 'ok' : 'slate'}>
            {data.config.configured ? 'OAuth Configured' : 'Connection Required'}
          </Badge>
        }
      />

      {!data.config.configured && (
        <Card className="p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-ink font-medium text-[15px]">
            <Link2 className="h-3.5 w-3.5 text-ink-muted" /> Google Analytics 4 OAuth Configuration Required
          </div>
          <p className="text-sm text-ink-secondary">{data.config.note}</p>
          <p className="text-[13px] font-mono text-ink-secondary">
            Required Scope: {data.config.scopes.join(', ')} · Redirect URI: {data.config.oauthRedirectUri}
          </p>
          <p className="text-[13px] text-ink-secondary">
            SENTINEL intentionally does not fabricate traffic metrics when GA4 credentials are absent.
          </p>
        </Card>
      )}

      {data.snapshots.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title={portal ? 'No GA4 telemetry connected yet' : 'No GA4 snapshots imported'}
          description="Once an authorized read-only Google OAuth connection is configured and synced, sessions, engagement, and channel breakdowns will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.snapshots.map((s: any) => (
            <Card key={s.id} className="p-4 text-sm space-y-2">
              <p className="font-semibold text-ink">{s.website?.name}</p>
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-ink-secondary block">Sessions</span><span className="text-xl font-semibold text-ok">{s.sessions}</span></div>
                <div><span className="text-ink-secondary block">Engaged</span><span className="text-xl font-semibold text-ink">{s.engagedSessions}</span></div>
                <div><span className="text-ink-secondary block">Users</span><span className="font-mono">{s.users}</span></div>
                <div><span className="text-ink-secondary block">Conversions</span><span className="font-mono">{s.conversions ?? '—'}</span></div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
