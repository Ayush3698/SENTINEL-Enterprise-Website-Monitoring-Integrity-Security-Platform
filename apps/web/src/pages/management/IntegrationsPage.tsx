import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, LoadingState, PageHeader } from '@/components/ui/primitives';

export function IntegrationsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['integrations-status'],
    queryFn: () => apiFetch<any>('/settings/integrations'),
  });

  if (isLoading || !data) return <LoadingState />;

  const cards = [
    {
      title: 'Evidence Object Storage',
      configured: data.storage.configured,
      badge: data.storage.provider.toUpperCase(),
      detail: `Target: ${data.storage.bucket}. Evidence payloads are encrypted with AES-256-GCM at rest.`,
    },
    {
      title: 'Blockchain Evidence Registry',
      configured: data.blockchain.configured,
      badge: data.blockchain.network,
      detail: data.blockchain.note,
    },
    {
      title: 'PageSpeed Insights & CrUX',
      configured: data.pagespeed.configured,
      badge: 'v5 API',
      detail: data.pagespeed.note,
    },
    {
      title: 'Google Analytics 4 (GA4)',
      configured: data.ga4.configured,
      badge: 'OAuth Read-Only',
      detail: `Scopes: ${data.ga4.scopes.join(', ')}. Redirect: ${data.ga4.redirectUri}`,
    },
    {
      title: 'Google Search Console (GSC)',
      configured: data.gsc.configured,
      badge: 'OAuth Read-Only',
      detail: `Scopes: ${data.gsc.scopes.join(', ')}. Redirect: ${data.gsc.redirectUri}`,
    },
    {
      title: 'Email / SMTP Notifications',
      configured: data.smtp.configured,
      badge: data.smtp.enabled ? 'SMTP Enabled' : 'In-App Only',
      detail: data.smtp.configured ? `Sender: ${data.smtp.from}` : 'Configure SMTP_HOST, SMTP_USER, and SMTP_PASS to enable email delivery.',
    },
    {
      title: 'Outgoing Webhook Alerts',
      configured: Boolean(data.webhook?.configured),
      badge: data.webhook?.enabled ? 'Webhook Enabled' : 'Disabled',
      detail: data.webhook?.configured
        ? `Signed dispatch active (HMAC-SHA256: ${data.webhook.signingEnabled ? 'enabled' : 'unsigned'}).`
        : 'Configure WEBHOOK_ENABLED=true, WEBHOOK_URL, and optional WEBHOOK_SECRET for Slack, Teams, or custom HTTPS endpoints.',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Integrations"
        description="Configuration readiness for external APIs, object storage, email relays, webhooks, and EVM anchoring."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {cards.map((c) => (
          <Card key={c.title}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle>{c.title}</CardTitle>
                <Badge variant={c.configured ? 'ok' : 'slate'}>
                  {c.configured ? 'Connected' : 'Connection Required'}
                </Badge>
              </div>
              <CardDescription className="font-mono text-[13px]">{c.badge}</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-ink-secondary leading-relaxed">{c.detail}</CardContent>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <h3 className="text-[15px] font-semibold text-ink mb-3">Scanner Safety Policy Snapshot</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div>
            <span className="text-ink-muted block mb-1">Kill Switch</span>
            <Badge variant={data.scanner.killSwitchActive ? 'crit' : 'ok'}>
              {data.scanner.killSwitchActive ? 'ACTIVE' : 'Inactive'}
            </Badge>
          </div>
          <div>
            <span className="text-ink-muted block mb-1">Probe Region</span>
            <span className="font-mono text-ink">{data.scanner.probeRegion}</span>
          </div>
          <div>
            <span className="text-ink-muted block mb-1">Max Redirects / Pages</span>
            <span className="font-mono text-ink tabular-nums">{data.scanner.maxRedirects} / {data.scanner.maxPagesPerScan}</span>
          </div>
          <div>
            <span className="text-ink-muted block mb-1">HTTP Timeout</span>
            <span className="font-mono text-ink tabular-nums">{data.scanner.httpTimeoutMs} ms</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
