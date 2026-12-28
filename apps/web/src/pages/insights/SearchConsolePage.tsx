import { useQuery } from '@tanstack/react-query';
import { LineChart as LineIcon, Link2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui/primitives';

export function SearchConsolePage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['search-console'],
    queryFn: () => apiFetch<any>('/search-console'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Failed to load Search Console'} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Google Search Console"
        description="Organic clicks, impressions, CTR, average position, search queries, and sitemap health — kept distinct from GA4 periods."
        badge={
          <Badge variant={data.config.configured ? 'ok' : 'slate'}>
            {data.config.configured ? 'OAuth Configured' : 'Connection Required'}
          </Badge>
        }
      />

      {!data.config.configured && (
        <Card className="p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-ink font-medium text-[15px]">
            <Link2 className="h-3.5 w-3.5 text-ink-muted" /> Google Search Console OAuth Configuration Required
          </div>
          <p className="text-sm text-ink-secondary">{data.config.note}</p>
          <p className="text-[13px] font-mono text-ink-secondary">
            Required Scope: {data.config.scopes.join(', ')} · Redirect URI: {data.config.oauthRedirectUri}
          </p>
        </Card>
      )}

      {data.snapshots.length === 0 ? (
        <EmptyState
          icon={LineIcon}
          title="No Search Console snapshots available"
          description="Connect Google Search Console via read-only OAuth to display real query rankings, impressions, clicks, and CTR."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.snapshots.map((s: any) => (
            <Card key={s.id} className="p-4 space-y-2 text-sm">
              <p className="font-semibold text-ink">{s.website?.name}</p>
              <div className="grid grid-cols-4 gap-2">
                <div><span className="text-ink-secondary block">Clicks</span><span className="font-semibold text-ok">{s.clicks}</span></div>
                <div><span className="text-ink-secondary block">Impr.</span><span>{s.impressions}</span></div>
                <div><span className="text-ink-secondary block">CTR</span><span>{(s.ctr * 100).toFixed(2)}%</span></div>
                <div><span className="text-ink-secondary block">Avg Pos</span><span>{s.avgPosition.toFixed(1)}</span></div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
