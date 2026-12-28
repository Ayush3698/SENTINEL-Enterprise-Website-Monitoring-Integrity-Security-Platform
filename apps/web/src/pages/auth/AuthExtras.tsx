import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { Button, Card, Input, Label } from '@/components/ui/primitives';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setDone(res.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950  flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 space-y-4">
        <div className="flex items-center gap-2 text-ok">
          <ShieldCheck className="h-5 w-5" />
          <span className="font-bold tracking-wider">SENTINEL</span>
        </div>
        <h1 className="text-xl font-semibold text-ink">Reset your password</h1>
        {done ? (
          <div className="rounded-md border border-[rgba(63,185,121,0.28)] bg-[rgba(63,185,121,0.10)] p-3 text-sm text-ok">{done}</div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Account email</Label>
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              Request Reset Link
            </Button>
          </form>
        )}
        <Link to="/login" className="block text-center text-sm text-ok hover:underline">
          Back to sign in
        </Link>
      </Card>
    </div>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      setStatus('Password updated successfully. You may now sign in.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password');
    }
  };

  return (
    <div className="min-h-screen bg-navy-950  flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 space-y-4">
        <h1 className="text-xl font-semibold text-ink">Set a new password</h1>
        {status && <div className="rounded border border-[rgba(63,185,121,0.28)] bg-[rgba(63,185,121,0.10)] p-3 text-sm text-ok">{status}</div>}
        {error && <div className="rounded border border-[rgba(229,83,75,0.28)] bg-[rgba(229,83,75,0.10)] p-3 text-sm text-crit">{error}</div>}
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1">
            <Label>Reset token</Label>
            <Input required value={token} onChange={(e) => setToken(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>New password (12+ chars, upper, lower, digit, symbol)</Label>
            <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <Button type="submit" className="w-full">
            Update Password
          </Button>
        </form>
        <Link to="/login" className="block text-center text-sm text-ok hover:underline">
          Back to sign in
        </Link>
      </Card>
    </div>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/auth/accept-invite', {
        method: 'POST',
        body: JSON.stringify({ token, fullName: fullName || undefined, password }),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to accept invitation');
    }
  };

  return (
    <div className="min-h-screen bg-navy-950  flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 space-y-4">
        <h1 className="text-xl font-semibold text-ink">Accept SENTINEL Invitation</h1>
        {done ? (
          <div className="space-y-3">
            <p className="text-sm text-ok bg-[rgba(63,185,121,0.10)] border border-[rgba(63,185,121,0.28)] p-3 rounded">
              Your account is activated! Sign in with your email and new password.
            </p>
            <Link to="/login" className="block text-center text-base text-ok hover:underline">
              Proceed to Login
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {error && <p className="text-sm text-crit bg-[rgba(229,83,75,0.10)] border border-[rgba(229,83,75,0.28)] p-2.5 rounded">{error}</p>}
            <div className="space-y-1">
              <Label>Invitation Token</Label>
              <Input required value={token} onChange={(e) => setToken(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Optional override" />
            </div>
            <div className="space-y-1">
              <Label>Create Password (12+ chars, upper, lower, digit, symbol)</Label>
              <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button type="submit" className="w-full">
              Activate Account
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
