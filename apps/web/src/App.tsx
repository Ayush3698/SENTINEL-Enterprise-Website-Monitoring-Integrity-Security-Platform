import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/ui/primitives';

import { LoginPage } from '@/pages/auth/LoginPage';
import { AcceptInvitePage, ForgotPasswordPage, ResetPasswordPage } from '@/pages/auth/AuthExtras';
import { OverviewPage } from '@/pages/main/OverviewPage';
import { PortfolioPage } from '@/pages/main/PortfolioPage';
import { WebsitesPage } from '@/pages/main/WebsitesPage';
import { WebsiteDetailPage } from '@/pages/main/WebsiteDetailPage';
import { ClientsPage } from '@/pages/main/ClientsPage';
import { MonitoringPage } from '@/pages/main/MonitoringPage';
import { SecurityCentrePage } from '@/pages/security/SecurityCentrePage';
import { FindingsPage } from '@/pages/security/FindingsPage';
import { IncidentsPage } from '@/pages/security/IncidentsPage';
import { IncidentDetailPage } from '@/pages/security/IncidentDetailPage';
import { EvidenceVaultPage } from '@/pages/security/EvidenceVaultPage';
import { BlockchainVerificationPage } from '@/pages/security/BlockchainVerificationPage';
import { PerformancePage } from '@/pages/insights/PerformancePage';
import { AnalyticsPage } from '@/pages/insights/AnalyticsPage';
import { SearchConsolePage } from '@/pages/insights/SearchConsolePage';
import { TechnicalSeoPage } from '@/pages/insights/TechnicalSeoPage';
import { ReportsPage } from '@/pages/management/ReportsPage';
import { NotificationsPage } from '@/pages/management/NotificationsPage';
import { UsersRolesPage } from '@/pages/management/UsersRolesPage';
import { IntegrationsPage } from '@/pages/management/IntegrationsPage';
import { AuditLogsPage } from '@/pages/management/AuditLogsPage';
import { SettingsPage } from '@/pages/management/SettingsPage';
import { ClientPortalOverviewPage, ClientWebsitesPage } from '@/pages/portal/ClientPortalPages';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children, agencyOnly = false }: { children: React.ReactNode; agencyOnly?: boolean }) {
  const { user, loading, isAgency } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center">
        <LoadingState label="Verifying session…" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (agencyOnly && !isAgency) return <Navigate to="/portal" replace />;
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Public auth routes */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />

              {/* Agency Command Centre (20 navigation routes) */}
              <Route path="/" element={<ProtectedRoute agencyOnly><OverviewPage /></ProtectedRoute>} />
              <Route path="/portfolio" element={<ProtectedRoute agencyOnly><PortfolioPage /></ProtectedRoute>} />
              <Route path="/websites" element={<ProtectedRoute agencyOnly><WebsitesPage /></ProtectedRoute>} />
              <Route path="/websites/:id" element={<ProtectedRoute agencyOnly><WebsiteDetailPage /></ProtectedRoute>} />
              <Route path="/clients" element={<ProtectedRoute agencyOnly><ClientsPage /></ProtectedRoute>} />
              <Route path="/monitoring" element={<ProtectedRoute agencyOnly><MonitoringPage /></ProtectedRoute>} />

              <Route path="/security" element={<ProtectedRoute agencyOnly><SecurityCentrePage /></ProtectedRoute>} />
              <Route path="/findings" element={<ProtectedRoute agencyOnly><FindingsPage /></ProtectedRoute>} />
              <Route path="/incidents" element={<ProtectedRoute agencyOnly><IncidentsPage /></ProtectedRoute>} />
              <Route path="/incidents/:id" element={<ProtectedRoute agencyOnly><IncidentDetailPage /></ProtectedRoute>} />
              <Route path="/evidence" element={<ProtectedRoute agencyOnly><EvidenceVaultPage /></ProtectedRoute>} />
              <Route path="/blockchain" element={<ProtectedRoute agencyOnly><BlockchainVerificationPage /></ProtectedRoute>} />

              <Route path="/performance" element={<ProtectedRoute agencyOnly><PerformancePage /></ProtectedRoute>} />
              <Route path="/analytics" element={<ProtectedRoute agencyOnly><AnalyticsPage /></ProtectedRoute>} />
              <Route path="/search-console" element={<ProtectedRoute agencyOnly><SearchConsolePage /></ProtectedRoute>} />
              <Route path="/seo" element={<ProtectedRoute agencyOnly><TechnicalSeoPage /></ProtectedRoute>} />

              <Route path="/reports" element={<ProtectedRoute agencyOnly><ReportsPage /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute agencyOnly><NotificationsPage /></ProtectedRoute>} />
              <Route path="/users" element={<ProtectedRoute agencyOnly><UsersRolesPage /></ProtectedRoute>} />
              <Route path="/integrations" element={<ProtectedRoute agencyOnly><IntegrationsPage /></ProtectedRoute>} />
              <Route path="/audit" element={<ProtectedRoute agencyOnly><AuditLogsPage /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute agencyOnly><SettingsPage /></ProtectedRoute>} />

              {/* Dedicated Client Portal (8 navigation routes) */}
              <Route path="/portal" element={<ProtectedRoute><ClientPortalOverviewPage /></ProtectedRoute>} />
              <Route path="/portal/websites" element={<ProtectedRoute><ClientWebsitesPage /></ProtectedRoute>} />
              <Route path="/portal/health" element={<ProtectedRoute><MonitoringPage portal /></ProtectedRoute>} />
              <Route path="/portal/incidents" element={<ProtectedRoute><IncidentsPage portal /></ProtectedRoute>} />
              <Route path="/portal/analytics" element={<ProtectedRoute><AnalyticsPage portal /></ProtectedRoute>} />
              <Route path="/portal/reports" element={<ProtectedRoute><ReportsPage portal /></ProtectedRoute>} />
              <Route path="/portal/verification" element={<ProtectedRoute><BlockchainVerificationPage portal /></ProtectedRoute>} />
              <Route path="/portal/account" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
