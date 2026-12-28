import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/contexts/ToastContext';
import { formatDate } from '@/lib/utils';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, LoadingState, PageHeader } from '@/components/ui/primitives';
import { SeverityBadge } from '@/components/ui/StatusBadges';

export function NotificationsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications-page'],
    queryFn: () => apiFetch<{ items: any[]; unreadCount: number }>('/notifications'),
  });

  const { data: prefs } = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: () => apiFetch<any>('/notifications/preferences'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications-page'] });
      void qc.invalidateQueries({ queryKey: ['notifications-bell'] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => apiFetch('/notifications/mark-all-read', { method: 'POST' }),
    onSuccess: () => {
      toast('All notifications marked read', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['notifications-page'] });
      void qc.invalidateQueries({ queryKey: ['notifications-bell'] });
    },
  });

  const savePrefs = useMutation({
    mutationFn: (next: any) => apiFetch('/notifications/preferences', { method: 'PUT', body: JSON.stringify(next) }),
    onSuccess: () => {
      toast('Notification preferences saved', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['notification-prefs'] });
    },
  });

  if (isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Preferences"
        description="Deduplicated outage, TLS expiry, security change, assignment, and report alerts."
        actions={
          <Button variant="outline" size="sm" onClick={() => markAll.mutate()}>
            <CheckCheck className="h-3.5 w-3.5" /> Mark All Read
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-2.5">
          {!data?.items?.length ? (
            <EmptyState icon={Bell} title="No notifications" description="Alerts appear here when monitored thresholds trigger." />
          ) : (
            data.items.map((n) => (
              <Card key={n.id} className={`p-4 ${!n.isRead ? 'border-[rgba(63,185,121,0.28)] bg-[rgba(63,185,121,0.10)]' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <SeverityBadge severity={n.severity} />
                      <span className="text-sm font-semibold text-ink">{n.title}</span>
                    </div>
                    <p className="text-sm text-ink-secondary">{n.message}</p>
                    <p className="text-[13px] text-ink-muted">{formatDate(n.createdAt)}</p>
                  </div>
                  {!n.isRead && (
                    <Button size="sm" variant="ghost" onClick={() => markRead.mutate(n.id)}>
                      Mark Read
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Alert Preferences</CardTitle>
            <CardDescription>Configure delivery channels & thresholds</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {prefs &&
              [
                ['inAppEnabled', 'In-app notifications'],
                ['emailEnabled', 'Email notifications (requires SMTP)'],
                ['outageAlerts', 'Confirmed outage alerts'],
                ['tlsExpiryAlerts', 'TLS expiry warnings'],
                ['securityChangeAlerts', 'Security / script changes'],
                ['incidentAssignedAlerts', 'Incident assignments'],
                ['reportReadyAlerts', 'Report availability'],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-ink-secondary">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={(e) => savePrefs.mutate({ ...prefs, [key]: e.target.checked })}
                  />
                </label>
              ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
