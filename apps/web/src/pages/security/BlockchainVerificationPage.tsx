import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Blocks, CheckCircle2, ExternalLink, ShieldAlert, ShieldCheck, AlertTriangle } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDate, truncateHash } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingState,
  PageHeader,
  Select,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/StatusBadges';

export function BlockchainVerificationPage({ portal = false }: { portal?: boolean }) {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();

  const [selectedEvidenceId, setSelectedEvidenceId] = useState(params.get('evidenceId') || '');
  const [verificationResult, setVerificationResult] = useState<any | null>(null);

  const { data: status } = useQuery({
    queryKey: ['blockchain-status'],
    queryFn: () => apiFetch<any>('/blockchain/status'),
  });

  const { data: evidenceList, isLoading } = useQuery({
    queryKey: ['evidence-for-verify'],
    queryFn: () => apiFetch<any[]>('/evidence'),
  });

  const { data: anchors } = useQuery({
    queryKey: ['blockchain-anchors'],
    queryFn: () => apiFetch<any[]>('/blockchain/anchors'),
  });

  const verifyMutation = useMutation({
    mutationFn: (id: string) => apiFetch<any>(`/blockchain/verify/${id}`),
    onSuccess: (res) => setVerificationResult(res),
    onError: (err) => toast('Verification error', { description: err instanceof ApiError ? err.message : 'Failed', variant: 'error' }),
  });

  const anchorBatch = useMutation({
    mutationFn: (organizationId: string) =>
      apiFetch('/blockchain/anchor', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      }),
    onSuccess: (res: any) => {
      toast(res.anchoredOnChain ? 'Batch anchored on-chain' : 'Merkle manifest created locally', {
        description: res.reason || `Root: ${truncateHash(res.anchor.merkleRoot)}`,
        variant: res.anchoredOnChain ? 'success' : 'warning',
      });
      void qc.invalidateQueries({ queryKey: ['blockchain-anchors'] });
      void qc.invalidateQueries({ queryKey: ['evidence-for-verify'] });
    },
    onError: (err) => toast('Anchoring unavailable', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  useEffect(() => {
    if (params.get('evidenceId')) {
      const id = params.get('evidenceId')!;
      setSelectedEvidenceId(id);
      verifyMutation.mutate(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('evidenceId')]);

  if (isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Blockchain Evidence Verification"
        description="Recalculate SHA-256 digests, validate Merkle inclusion proofs, and inspect EVM testnet anchors (Polygon Amoy)."
        badge={
          status?.configured ? (
            <Badge variant="teal">Testnet Anchoring Ready</Badge>
          ) : (
            <Badge variant="amber">Local Merkle Mode (Credentials Pending)</Badge>
          )
        }
        actions={
          !portal && can('blockchain:anchor') && user && (
            <Button
              size="sm"
              loading={anchorBatch.isPending}
              onClick={() => {
                const orgId = evidenceList?.find((e) => e.id === selectedEvidenceId)?.organizationId ?? evidenceList?.[0]?.organizationId ?? user.organizationId;
                anchorBatch.mutate(orgId);
              }}
            >
              <Blocks className="h-3.5 w-3.5" /> Bundle & Anchor Pending Evidence
            </Button>
          )
        }
      />

      {status && (
        <Card className="p-4 border-[rgba(76,130,251,0.28)] bg-[rgba(76,130,251,0.08)] text-sm text-ink-secondary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Network:</strong> {status.network} (chainId {status.chainId}) · <strong>Contract:</strong>{' '}
              <span className="font-mono">{status.contractAddress || 'Not deployed / unconfigured'}</span>
            </div>
            <span className="text-ink-secondary/90">{status.note}</span>
          </div>
        </Card>
      )}

      {/* Interactive Verifier */}
      <Card>
        <CardHeader>
          <CardTitle>Live Integrity Verifier</CardTitle>
          <CardDescription>
            Reads the encrypted evidence artifact, recomputes SHA-256, checks the Merkle proof path, and compares against any anchored root.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <Select
              value={selectedEvidenceId}
              onChange={(e) => setSelectedEvidenceId(e.target.value)}
              className="flex-1"
            >
              <option value="">Select an evidence record to verify…</option>
              {(evidenceList ?? []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} ({e.website?.name})
                </option>
              ))}
            </Select>
            <Button
              disabled={!selectedEvidenceId}
              loading={verifyMutation.isPending}
              onClick={() => verifyMutation.mutate(selectedEvidenceId)}
            >
              <ShieldCheck className="h-4 w-4" /> Verify Integrity
            </Button>
          </div>

          {verificationResult && (
            <div className="rounded-xl border border-navy-600/80 bg-navy-950/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {verificationResult.status === 'VERIFIED' ? (
                    <CheckCircle2 className="h-6 w-6 text-ok" />
                  ) : verificationResult.status === 'HASH_MISMATCH' ? (
                    <ShieldAlert className="h-6 w-6 text-crit" />
                  ) : (
                    <AlertTriangle className="h-6 w-6 text-warn" />
                  )}
                  <div>
                    <p className="text-base font-semibold text-ink">Result: {verificationResult.status.replace(/_/g, ' ')}</p>
                    <p className="text-[13px] text-ink-secondary">{verificationResult.title}</p>
                  </div>
                </div>
                <StatusBadge status={verificationResult.status} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm font-mono">
                <div className="rounded-lg bg-navy-900 p-3 border border-navy-700/70">
                  <p className="text-xs uppercase text-ink-muted mb-1">Recorded SHA-256</p>
                  <p className="text-ink break-all">{verificationResult.recordedSha256}</p>
                </div>
                <div className="rounded-lg bg-navy-900 p-3 border border-navy-700/70">
                  <p className="text-xs uppercase text-ink-muted mb-1">
                    Recalculated SHA-256 (
                    {!verificationResult.recalculatedSha256
                      ? 'UNAVAILABLE'
                      : verificationResult.sha256Matches
                      ? 'MATCH'
                      : 'MISMATCH'}
                    )
                  </p>
                  <p
                    className={
                      !verificationResult.recalculatedSha256
                        ? 'text-warn break-all'
                        : verificationResult.sha256Matches
                        ? 'text-ok break-all'
                        : 'text-crit break-all'
                    }
                  >
                    {verificationResult.recalculatedSha256 || 'Unavailable'}
                  </p>
                </div>
              </div>

              {verificationResult.storageError && (
                <div className="rounded-lg border border-[rgba(210,153,34,0.28)] bg-[rgba(210,153,34,0.10)] p-3 text-sm text-warn">
                  Storage read warning: {verificationResult.storageError}
                </div>
              )}

              {verificationResult.merkleRoot && (
                <div className="rounded-lg bg-navy-900 p-3 border border-navy-700/70 text-sm font-mono space-y-1">
                  <p className="text-xs uppercase text-ink-muted">
                    Merkle Inclusion Proof ({verificationResult.merkleValid ? 'VALID' : 'INVALID'}) · Leaf #{verificationResult.leafIndex}
                  </p>
                  <p className="text-ink-secondary break-all">Root: {verificationResult.merkleRoot}</p>
                  <p className="text-ink-secondary">Proof Steps: {verificationResult.proofSteps?.length ?? 0}</p>
                  {verificationResult.verificationMode && (
                    <p className="text-ink-secondary">Mode: {verificationResult.verificationMode}</p>
                  )}
                </div>
              )}

              {verificationResult.onChainError && (
                <div className="rounded-lg border border-[rgba(210,153,34,0.28)] bg-[rgba(210,153,34,0.10)] p-3 text-sm text-warn">
                  {verificationResult.onChainError}
                </div>
              )}

              {verificationResult.anchor?.txHash && (
                <div className="flex items-center justify-between text-sm pt-1">
                  <span className="font-mono text-ink-secondary">Tx: {truncateHash(verificationResult.anchor.txHash, 14, 10)}</span>
                  <a
                    href={verificationResult.anchor.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-ok hover:underline"
                  >
                    View on Explorer <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              <p className="text-[13px] text-ink-muted border-t border-navy-800 pt-2">
                {verificationResult.disclaimer}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Anchors Ledger */}
      <Card>
        <CardHeader>
          <CardTitle>Merkle Manifest & Anchor Ledger</CardTitle>
          <CardDescription>Zero raw website content or personal data is ever placed on-chain — only canonical SHA-256 Merkle roots.</CardDescription>
        </CardHeader>
        <CardContent>
          <TableWrapper>
            <thead>
              <tr>
                <Th>Batch Ref</Th>
                <Th>Merkle Root</Th>
                <Th>Network</Th>
                <Th>Evidence Count</Th>
                <Th>Status</Th>
                <Th>Timestamp</Th>
              </tr>
            </thead>
            <tbody>
              {(anchors ?? []).length === 0 ? (
                <tr>
                  <Td colSpan={6} className="text-center text-sm text-ink-secondary py-8">No Merkle batches created yet.</Td>
                </tr>
              ) : (
                (anchors ?? []).map((a) => (
                  <tr key={a.id}>
                    <Td className="font-mono text-sm text-ink">{a.batchRef}</Td>
                    <Td className="font-mono text-sm text-ok">{truncateHash(a.merkleRoot, 10, 8)}</Td>
                    <Td className="text-sm">{a.network}</Td>
                    <Td className="text-sm">{a.manifest?.evidenceCount ?? a._count?.merkleProofs ?? 0}</Td>
                    <Td><StatusBadge status={a.status} /></Td>
                    <Td className="text-sm text-ink-secondary">{formatDate(a.anchoredAt || a.createdAt)}</Td>
                  </tr>
                ))
              )}
            </tbody>
          </TableWrapper>
        </CardContent>
      </Card>
    </div>
  );
}
