import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ShieldCheck, Lock } from 'lucide-react';
import { apiDownload, apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatBytes, formatDate, truncateHash } from '@/lib/utils';
import { Badge, Button, DemoDataBadge, EmptyState, ErrorState, LoadingState, PageHeader, PaginationBar, Select, TableWrapper, Td, Th } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/StatusBadges';

export function EvidenceVaultPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  const { data: items, isLoading, error, refetch } = useQuery({
    queryKey: ['evidence-vault', statusFilter],
    queryFn: () => apiFetch<any[]>(`/evidence${statusFilter ? `?verificationStatus=${statusFilter}` : ''}`),
  });

  const toggleHold = useMutation({
    mutationFn: ({ id, retentionStatus }: { id: string; retentionStatus: string }) =>
      apiFetch(`/evidence/${id}/retention`, { method: 'PATCH', body: JSON.stringify({ retentionStatus }) }),
    onSuccess: () => {
      toast('Retention status updated', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['evidence-vault'] });
    },
    onError: (err) => toast('Failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const handleDownload = async (ev: any) => {
    try {
      await apiDownload(`/evidence/${ev.id}/download`, `evidence-${ev.id.slice(0, 8)}.json`);
      toast('Evidence downloaded', { description: 'Decrypted & SHA-256 verified server-side.', variant: 'success' });
    } catch (err) {
      toast('Download failed', { description: (err as Error).message, variant: 'error' });
    }
  };

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evidence Vault"
        description="Private encrypted scan manifests and investigation artifacts with SHA-256 digests and retention governance."
        actions={
          <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="w-48">
            <option value="">All Verification States</option>
            <option value="PENDING_ANCHORING">Pending Anchoring</option>
            <option value="VERIFIED">Verified</option>
            <option value="HASH_MISMATCH">Hash Mismatch</option>
          </Select>
        }
      />

      {!items || items.length === 0 ? (
        <EmptyState title="Evidence Vault is empty" description="Run an integrity scan to capture an immutable, encrypted scan manifest." />
      ) : (
        <>
          <TableWrapper>
            <thead>
              <tr>
                <Th>Artifact</Th>
                <Th>Website</Th>
                <Th>SHA-256 Digest</Th>
                <Th>Storage / Size</Th>
                <Th>Retention</Th>
                <Th>Verification</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {items.slice((page - 1) * pageSize, page * pageSize).map((ev) => (
                <tr key={ev.id} className="hover:bg-navy-850/60">
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ink">{ev.title}</span>
                      {ev.isDemoData && <DemoDataBadge />}
                    </div>
                    <p className="text-[13px] text-ink-secondary">{ev.evidenceType} · {formatDate(ev.createdAt)}</p>
                  </Td>
                  <Td className="text-sm">{ev.website?.name}</Td>
                  <Td className="font-mono text-sm text-ok" title={ev.sha256Digest}>
                    {truncateHash(ev.sha256Digest, 10, 8)}
                  </Td>
                  <Td className="text-sm text-ink-secondary">
                    {ev.storageProvider.toUpperCase()} · {formatBytes(ev.fileSizeBytes)}
                  </Td>
                  <Td>
                    {can('retention:manage') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Toggle LEGAL_HOLD protection"
                        onClick={() =>
                          toggleHold.mutate({
                            id: ev.id,
                            retentionStatus: ev.retentionStatus === 'LEGAL_HOLD' ? 'ACTIVE' : 'LEGAL_HOLD',
                          })
                        }
                      >
                        <Lock className="h-3 w-3" /> {ev.retentionStatus}
                      </Button>
                    ) : (
                      <Badge variant="slate">{ev.retentionStatus}</Badge>
                    )}
                  </Td>
                  <Td><StatusBadge status={ev.verificationStatus} /></Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => void handleDownload(ev)}>
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Link
                        to={`/blockchain?evidenceId=${ev.id}`}
                        className="inline-flex items-center gap-1 text-sm text-ok hover:underline"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Verify
                      </Link>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrapper>
          <PaginationBar page={page} pageSize={pageSize} total={items.length} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
