import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DemoDataBadge,
  ErrorState,
  LoadingState,
  PageHeader,
  Select,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';

export function PerformancePage() {
  const [sourceFilter, setSourceFilter] = useState('');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['performance', sourceFilter],
    queryFn: () => apiFetch<any>(`/performance${sourceFilter ? `?dataSource=${sourceFilter}` : ''}`),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState message={(error as Error)?.message || 'Failed to load performance'} onRetry={() => void refetch()} />;

  const snapshots = data.snapshots ?? [];
  const chartData = snapshots.slice(0, 12).map((s: any) => ({
    name: `${s.website?.name?.slice(0, 14)} (${s.dataSource})`,
    LCP: s.lcpMs,
    TTFB: s.ttfbMs,
    INP: s.inpMs,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Performance & Core Web Vitals"
        description="Explicitly separates real-user CrUX field telemetry from synthetic Lighthouse lab captures."
        badge={
          <div className="flex gap-2">
            <Badge variant={data.status.configured ? 'ok' : 'slate'}>
              {data.status.configured ? 'PSI API Connected' : 'API Key Required for Live Capture'}
            </Badge>
            {snapshots.some((s: any) => s.isDemoData) && <DemoDataBadge />}
          </div>
        }
        actions={
          <Select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="w-44">
            <option value="">All Sources</option>
            <option value="LAB">Synthetic LAB Only</option>
            <option value="FIELD">Real-User FIELD (CrUX)</option>
          </Select>
        }
      />

      {!data.status.configured && (
        <Card className="p-4 border-[rgba(210,153,34,0.28)] bg-[rgba(210,153,34,0.10)] text-sm text-warn">
          {data.status.note}
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Core Web Vitals Comparison (ms)</CardTitle>
          <CardDescription>LCP, TTFB, and INP grouped by website and measurement source</CardDescription>
        </CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1F242E" />
              <XAxis dataKey="name" stroke="#6B7585" fontSize={12} />
              <YAxis stroke="#6B7585" fontSize={12} />
              <Tooltip contentStyle={{ backgroundColor: '#161920', border: '1px solid #2B313D', borderRadius: 8, fontSize: 13 }} />
              <Legend wrapperStyle={{ fontSize: 13 }} />
              <Bar dataKey="LCP" name="LCP (ms)" fill="#3FB979" radius={[3, 3, 0, 0]} />
              <Bar dataKey="TTFB" name="TTFB (ms)" fill="#4C82FB" radius={[3, 3, 0, 0]} />
              <Bar dataKey="INP" name="INP (ms)" fill="#D29922" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <TableWrapper>
        <thead>
          <tr>
            <Th>Website</Th>
            <Th>Source</Th>
            <Th>Score</Th>
            <Th>LCP</Th>
            <Th>INP</Th>
            <Th>CLS</Th>
            <Th>TTFB</Th>
            <Th>Captured</Th>
          </tr>
        </thead>
        <tbody>
          {snapshots.map((s: any) => (
            <tr key={s.id}>
              <Td className="text-sm font-medium text-ink">{s.website?.name}</Td>
              <Td><Badge variant={s.dataSource === 'FIELD' ? 'teal' : 'sky'}>{s.dataSource}</Badge></Td>
              <Td className="font-mono text-sm">{s.performanceScore ?? '—'}</Td>
              <Td className="font-mono text-sm">{s.lcpMs ? `${Math.round(s.lcpMs)} ms` : '—'}</Td>
              <Td className="font-mono text-sm">{s.inpMs ? `${Math.round(s.inpMs)} ms` : '—'}</Td>
              <Td className="font-mono text-sm">{s.cls ?? '—'}</Td>
              <Td className="font-mono text-sm">{s.ttfbMs ? `${Math.round(s.ttfbMs)} ms` : '—'}</Td>
              <Td className="text-sm text-ink-secondary">{formatDate(s.capturedAt)}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>
    </div>
  );
}
