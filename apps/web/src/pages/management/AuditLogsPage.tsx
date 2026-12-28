import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Badge, ErrorState, Input, LoadingState, PageHeader, TableWrapper, Td, Th } from '@/components/ui/primitives';

export function AuditLogsPage() {
  const [action, setAction] = useState('');
  const [tab, setTab] = useState<'audit' | 'logins'>('audit');

  const { data: logs, isLoading, error, refetch } = useQuery({
    queryKey: ['audit-logs', action],
    queryFn: () => apiFetch<any[]>(`/audit${action ? `?action=${encodeURIComponent(action)}` : ''}`),
    enabled: tab === 'audit',
  });

  const { data: logins } = useQuery({
    queryKey: ['login-history'],
    queryFn: () => apiFetch<any[]>('/auth/login-history'),
    enabled: tab === 'logins',
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs & Login History"
        description="Immutable security-sensitive actions, evidence downloads, permission updates, and authentication history."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === 'audit' ? 'bg-[rgba(63,185,121,0.10)] text-ok border border-[rgba(63,185,121,0.28)]' : 'text-ink-secondary'}`}
          >
            Security Audit Trail
          </button>
          <button
            onClick={() => setTab('logins')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab === 'logins' ? 'bg-[rgba(63,185,121,0.10)] text-ok border border-[rgba(63,185,121,0.28)]' : 'text-ink-secondary'}`}
          >
            Login History
          </button>
        </div>
        {tab === 'audit' && (
          <Input placeholder="Filter action (e.g. REPORT, LOGIN)…" value={action} onChange={(e) => setAction(e.target.value)} className="w-64" />
        )}
      </div>

      {tab === 'audit' ? (
        isLoading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
        ) : (
          <TableWrapper>
            <thead>
              <tr>
                <Th>Timestamp</Th>
                <Th>Action</Th>
                <Th>Actor</Th>
                <Th>Entity</Th>
                <Th>Organization</Th>
                <Th>IP</Th>
              </tr>
            </thead>
            <tbody>
              {(logs ?? []).map((log) => (
                <tr key={log.id}>
                  <Td className="text-sm text-ink-secondary whitespace-nowrap">{formatDate(log.createdAt)}</Td>
                  <Td><Badge variant="sky">{log.action}</Badge></Td>
                  <Td className="text-sm font-mono text-ink">{log.actorEmail || 'SYSTEM'}</Td>
                  <Td className="text-sm text-ink-secondary">{log.entityType}</Td>
                  <Td className="text-sm text-ink-secondary">{log.organization?.name || 'Platform'}</Td>
                  <Td className="text-sm font-mono text-ink-muted">{log.ipAddress || '—'}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrapper>
        )
      ) : (
        <TableWrapper>
          <thead>
            <tr>
              <Th>Timestamp</Th>
              <Th>Email</Th>
              <Th>Result</Th>
              <Th>MFA</Th>
              <Th>Reason</Th>
              <Th>IP</Th>
            </tr>
          </thead>
          <tbody>
            {(logins ?? []).map((l) => (
              <tr key={l.id}>
                <Td className="text-sm text-ink-secondary">{formatDate(l.createdAt)}</Td>
                <Td className="text-sm font-mono text-ink">{l.email}</Td>
                <Td><Badge variant={l.success ? 'teal' : 'red'}>{l.success ? 'Success' : 'Failed'}</Badge></Td>
                <Td className="text-sm">{l.mfaUsed ? 'Yes' : 'No'}</Td>
                <Td className="text-sm text-ink-secondary">{l.failureReason || '—'}</Td>
                <Td className="text-sm font-mono text-ink-muted">{l.ipAddress || '—'}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrapper>
      )}
    </div>
  );
}
