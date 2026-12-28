import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck, KeyRound, Settings } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, PageHeader } from '@/components/ui/primitives';

export function SettingsPage() {
  const { user, can, refreshUser } = useAuth();
  const { toast } = useToast();

  const { data: platformData } = useQuery({
    queryKey: ['platform-settings'],
    queryFn: () => apiFetch<any>('/settings/platform'),
    enabled: can('settings:manage'),
  });

  const [enrollment, setEnrollment] = useState<{ qrCodeDataUrl: string; manualEntryKey: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');

  const startEnroll = useMutation({
    mutationFn: () => apiFetch<any>('/auth/mfa/enroll', { method: 'POST' }),
    onSuccess: (data) => {
      setEnrollment(data);
      setBackupCodes(null);
    },
    onError: (err) => toast('Error', { description: (err as Error).message, variant: 'error' }),
  });

  const confirmEnable = useMutation({
    mutationFn: () => apiFetch<any>('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code: totpCode }) }),
    onSuccess: async (data) => {
      setBackupCodes(data.backupCodes);
      setEnrollment(null);
      setTotpCode('');
      await refreshUser();
      toast('MFA Enabled', { description: 'Save your single-use backup codes safely.', variant: 'success' });
    },
    onError: (err) => toast('Verification failed', { description: err instanceof ApiError ? err.message : 'Invalid code', variant: 'error' }),
  });

  const disableMfa = useMutation({
    mutationFn: () => apiFetch('/auth/mfa/disable', { method: 'POST', body: JSON.stringify({ password: disablePassword }) }),
    onSuccess: async () => {
      setDisablePassword('');
      await refreshUser();
      toast('MFA Disabled', { variant: 'warning' });
    },
    onError: (err) => toast('Failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Account & Security Settings"
        description="Manage your profile, TOTP multi-factor authentication, backup codes, and active organization context."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-ok" /> Profile & Session</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div><span className="text-ink-secondary block">Full Name</span><span className="text-base font-medium text-ink">{user?.fullName}</span></div>
          <div><span className="text-ink-secondary block">Email</span><span className="font-mono text-ink">{user?.email}</span></div>
          <div><span className="text-ink-secondary block">Role</span><Badge variant="teal">{user?.role}</Badge></div>
          <div><span className="text-ink-secondary block">Organization</span><span className="text-ink">{user?.organizationName}</span></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-ok" /> Multi-Factor Authentication (TOTP)</CardTitle>
              <CardDescription>Strongly recommended for all LaunchPixel administrators and operators.</CardDescription>
            </div>
            <Badge variant={user?.mfaEnabled ? 'teal' : 'amber'}>{user?.mfaEnabled ? 'MFA Enabled' : 'MFA Disabled'}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {backupCodes && (
            <div className="rounded-lg border border-[rgba(210,153,34,0.28)] bg-[rgba(210,153,34,0.10)] p-4 space-y-2 text-sm">
              <p className="font-semibold text-warn">Store these single-use backup codes securely (shown once):</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-ink">
                {backupCodes.map((c) => (
                  <code key={c} className="bg-navy-950 px-2 py-1 rounded text-center">{c}</code>
                ))}
              </div>
            </div>
          )}

          {!user?.mfaEnabled && !enrollment && (
            <Button onClick={() => startEnroll.mutate()} loading={startEnroll.isPending}>
              Set Up Authenticator App (TOTP)
            </Button>
          )}

          {enrollment && (
            <div className="flex flex-col sm:flex-row gap-5 items-start p-4 rounded-xl border border-navy-700 bg-navy-950/70">
              <img src={enrollment.qrCodeDataUrl} alt="TOTP QR Code" className="w-40 h-40 rounded-lg border border-white/10" />
              <div className="space-y-3 flex-1">
                <p className="text-sm text-ink-secondary">
                  Scan this QR code with Google Authenticator, 1Password, or Authy. Manual key:
                </p>
                <code className="block bg-navy-900 px-3 py-1.5 rounded font-mono text-sm text-ok break-all">
                  {enrollment.manualEntryKey}
                </code>
                <div className="flex gap-2">
                  <Input
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="6-digit code"
                    className="w-36 font-mono text-center"
                    maxLength={6}
                  />
                  <Button onClick={() => confirmEnable.mutate()} loading={confirmEnable.isPending}>
                    Verify & Enable
                  </Button>
                </div>
              </div>
            </div>
          )}

          {user?.mfaEnabled && (
            <div className="flex flex-col sm:flex-row gap-3 items-end pt-2 border-t border-navy-800">
              <div className="space-y-1 flex-1 max-w-xs">
                <Label>Confirm password to disable MFA</Label>
                <Input type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} />
              </div>
              <Button variant="destructive" onClick={() => disableMfa.mutate()} loading={disableMfa.isPending}>
                Disable MFA
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {can('settings:manage') && platformData?.runtimeDefaults && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Settings className="h-4 w-4 text-accent-blue" /> Platform Governance & Runtime Policy</CardTitle>
            <CardDescription>Active environment defaults enforced by the API and worker cluster</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-ink-secondary block">Evidence Retention Default</span>
              <span className="font-mono text-ink">{platformData.runtimeDefaults.evidenceDefaultRetentionDays} days</span>
            </div>
            <div>
              <span className="text-ink-secondary block">Scanner Kill Switch</span>
              <Badge variant={platformData.runtimeDefaults.scannerKillSwitch ? 'red' : 'teal'}>
                {platformData.runtimeDefaults.scannerKillSwitch ? 'ACTIVE (HALTED)' : 'Inactive (Ready)'}
              </Badge>
            </div>
            <div>
              <span className="text-ink-secondary block">Probe Region</span>
              <span className="font-mono text-ink">{platformData.runtimeDefaults.probeRegion}</span>
            </div>
            <div>
              <span className="text-ink-secondary block">Blockchain Network</span>
              <span className="font-mono text-ink">{platformData.runtimeDefaults.blockchainNetwork}</span>
            </div>
            <div>
              <span className="text-ink-secondary block">Blockchain Anchoring</span>
              <Badge variant={platformData.runtimeDefaults.blockchainEnabled ? 'teal' : 'amber'}>
                {platformData.runtimeDefaults.blockchainEnabled ? 'Enabled' : 'Local Merkle Mode'}
              </Badge>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
