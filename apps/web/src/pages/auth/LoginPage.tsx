import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, KeyRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, ApiError } from '@/lib/api';
import { Button, Card, Input, Label } from '@/components/ui/primitives';

export function LoginPage() {
  const { setSessionUser, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<any>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (data.mfaRequired) {
        setMfaChallengeToken(data.challengeToken);
        return;
      }
      setSessionUser(data.user, data.accessToken, data.csrfToken);
      await refreshUser();
      navigate(data.user.role === 'PLATFORM_ADMIN' || data.user.role === 'OPERATOR' ? '/' : '/portal');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<any>('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeToken: mfaChallengeToken, code: totpCode }),
      });
      setSessionUser(data.user, data.accessToken, data.csrfToken);
      await refreshUser();
      navigate(data.user.role === 'PLATFORM_ADMIN' || data.user.role === 'OPERATOR' ? '/' : '/portal');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid MFA code');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <div className="h-9 w-9 rounded-md bg-surface border border-line-strong flex items-center justify-center">
            <ShieldCheck className="h-4.5 w-4.5 text-accent-blue" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Sign in to Sentinel</h1>
            <p className="text-sm text-ink-muted mt-0.5">Website Operations, Security & Visibility</p>
          </div>
        </div>

        <Card className="p-5">
          {!mfaChallengeToken ? (
            <form onSubmit={handleLogin} className="space-y-3.5">
              {error && (
                <div className="rounded-md border border-[rgba(229,83,75,0.28)] bg-[rgba(229,83,75,0.10)] px-3 py-2 text-sm text-crit">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Link to="/forgot-password" className="text-[13px] text-accent-blue hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
              </div>

              <Button type="submit" className="w-full mt-1" loading={loading}>
                Continue
              </Button>
            </form>
          ) : (
            <form onSubmit={handleMfaVerify} className="space-y-3.5">
              <div>
                <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-accent-blue" /> Two-factor verification
                </h2>
                <p className="text-sm text-ink-secondary mt-1">
                  Enter the 6-digit code from your authenticator app or a backup code.
                </p>
              </div>
              {error && (
                <div className="rounded-md border border-[rgba(229,83,75,0.28)] bg-[rgba(229,83,75,0.10)] px-3 py-2 text-sm text-crit">
                  {error}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="totp">Verification code</Label>
                <Input
                  id="totp"
                  required
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456 or ABCD-EF01"
                  className="font-mono tracking-widest text-center text-base"
                />
              </div>
              <Button type="submit" className="w-full" loading={loading}>
                Verify & continue
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setMfaChallengeToken(null)}>
                Back to sign in
              </Button>
            </form>
          )}
        </Card>

        <p className="text-center text-[13px] text-ink-muted">
          First-time setup: run <code className="font-mono text-ink-secondary">npm run admin:bootstrap</code> to create the initial administrator.
        </p>
      </div>
    </div>
  );
}
