import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Badge, DemoDataBadge, EmptyState, ErrorState, LoadingState, PageHeader, TableWrapper, Td, Th } from '@/components/ui/primitives';

function BoolIcon({ ok }: { ok: boolean }) {
  return ok ? <CheckCircle2 className="h-4 w-4 text-ok" /> : <XCircle className="h-4 w-4 text-warn" />;
}

export function TechnicalSeoPage() {
  const { data: snapshots, isLoading, error, refetch } = useQuery({
    queryKey: ['technical-seo'],
    queryFn: () => apiFetch<any[]>('/seo'),
  });

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Technical SEO Checks"
        description="MVP technical crawl checks: robots.txt, sitemap.xml, canonicals, indexability, HTTPS, metadata, and bounded broken-link detection."
        badge={snapshots?.some((s) => s.isDemoData) ? <DemoDataBadge /> : undefined}
      />

      {!snapshots || snapshots.length === 0 ? (
        <EmptyState title="No SEO checks recorded" description="Run an SEO Check from any verified Website detail page." />
      ) : (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Website</Th>
              <Th>HTTPS</Th>
              <Th>robots.txt</Th>
              <Th>Sitemap</Th>
              <Th>Indexable</Th>
              <Th>Broken Links</Th>
              <Th>Issues</Th>
              <Th>Captured</Th>
            </tr>
          </thead>
          <tbody>
            {snapshots.map((s) => (
              <tr key={s.id}>
                <Td>
                  <p className="text-sm font-medium text-ink">{s.website?.name}</p>
                  <p className="text-[13px] text-ink-secondary truncate max-w-xs">{s.pageTitle || 'Missing <title>'}</p>
                </Td>
                <Td><BoolIcon ok={s.httpsEnabled} /></Td>
                <Td><BoolIcon ok={s.robotsTxtOk} /></Td>
                <Td><BoolIcon ok={s.sitemapOk} /></Td>
                <Td><BoolIcon ok={s.indexable} /></Td>
                <Td className="font-mono text-sm">{Array.isArray(s.brokenLinks) ? s.brokenLinks.length : 0}</Td>
                <Td>
                  <Badge variant={Array.isArray(s.issues) && s.issues.length > 0 ? 'orange' : 'teal'}>
                    {Array.isArray(s.issues) ? s.issues.length : 0} issues
                  </Badge>
                </Td>
                <Td className="text-sm text-ink-secondary">{formatDate(s.capturedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrapper>
      )}
    </div>
  );
}
