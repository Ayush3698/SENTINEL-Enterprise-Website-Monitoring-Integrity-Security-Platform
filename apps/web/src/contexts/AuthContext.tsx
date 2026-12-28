import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setAuthTokens } from '@/lib/api';
import type { RoleName } from '@sentinel/shared';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: RoleName;
  permissions?: readonly string[];
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationType: 'AGENCY' | 'CLIENT';
  clientId: string | null;
  mfaEnabled: boolean;
  isAgency?: boolean;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  isAgency: boolean;
  refreshUser: () => Promise<void>;
  setSessionUser: (user: SessionUser | null, accessToken?: string | null, csrfToken?: string | null) => void;
  logout: () => Promise<void>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiFetch<SessionUser>('/auth/me');
      setUser(me);
    } catch {
      setUser(null);
      setAuthTokens(null, null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const setSessionUser = useCallback(
    (u: SessionUser | null, accessToken?: string | null, csrfToken?: string | null) => {
      if (accessToken !== undefined) setAuthTokens(accessToken, csrfToken);
      setUser(u);
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    setAuthTokens(null, null);
    setUser(null);
  }, []);

  const isAgency = user?.role === 'PLATFORM_ADMIN' || user?.role === 'OPERATOR';

  const can = useCallback(
    (permission: string) => {
      if (!user) return false;
      if (user.role === 'PLATFORM_ADMIN') return true;
      return user.permissions?.includes(permission) ?? false;
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, isAgency, refreshUser, setSessionUser, logout, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
