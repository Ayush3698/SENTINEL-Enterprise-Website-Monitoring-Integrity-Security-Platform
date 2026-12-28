import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatDate } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmModal,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui/primitives';

export function UsersRolesPage() {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitePreview, setInvitePreview] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<any | null>(null);
  const [form, setForm] = useState({
    email: '',
    fullName: '',
    role: 'OPERATOR',
    organizationId: user?.organizationId || '',
  });

  const { data: users, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch<any[]>('/users'),
  });
  const { data: roles } = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<any[]>('/users/roles'),
  });
  const { data: orgs } = useQuery({
    queryKey: ['orgs'],
    queryFn: () => apiFetch<any[]>('/organizations'),
  });

  const invite = useMutation({
    mutationFn: () => apiFetch<any>('/users/invite', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: (res) => {
      toast('Invitation created', { description: `Invited ${res.email}`, variant: 'success' });
      setInvitePreview(res.invitePreviewUrl || null);
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast('Invite failed', { description: err instanceof ApiError ? err.message : 'Error', variant: 'error' }),
  });

  const toggleStatus = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      apiFetch(`/users/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => {
      toast('User status updated', { variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });

  if (isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Role-Based Access"
        description="Manage agency staff and tenant-scoped client memberships with RBAC enforcement."
        actions={
          (can('users:manage_all') || can('users:manage_tenant')) && (
            <Button onClick={() => { setInvitePreview(null); setInviteOpen(true); }}>
              <UserPlus className="h-4 w-4" /> Invite User
            </Button>
          )
        }
      />

      <TableWrapper>
        <thead>
          <tr>
            <Th>User</Th>
            <Th>Role</Th>
            <Th>Organization</Th>
            <Th>MFA</Th>
            <Th>Status</Th>
            <Th>Last Login</Th>
            {can('users:manage_all') && <Th>Actions</Th>}
          </tr>
        </thead>
        <tbody>
          {(users ?? []).map((u) => (
            <tr key={u.membershipId}>
              <Td>
                <p className="text-sm font-medium text-ink">{u.fullName}</p>
                <p className="text-[13px] font-mono text-ink-secondary">{u.email}</p>
              </Td>
              <Td><Badge variant={u.role === 'PLATFORM_ADMIN' ? 'teal' : 'sky'}>{u.role}</Badge></Td>
              <Td className="text-sm">{u.organization?.name}</Td>
              <Td>
                <Badge variant={u.mfaEnabled ? 'teal' : 'amber'}>
                  {u.mfaEnabled ? 'Enabled' : 'Not set'}
                </Badge>
              </Td>
              <Td><Badge variant={u.isActive ? 'teal' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge></Td>
              <Td className="text-sm text-ink-secondary">{formatDate(u.lastLoginAt)}</Td>
              {can('users:manage_all') && (
                <Td>
                  {u.userId !== user?.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setToggleTarget(u)}
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  )}
                </Td>
              )}
            </tr>
          ))}
        </tbody>
      </TableWrapper>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(roles ?? []).map((r) => (
          <Card key={r.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-ok" /> {r.name}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-ink-secondary">{r.description}</p>
              <div className="flex flex-wrap gap-1 pt-1">
                {r.permissions.slice(0, 14).map((p: string) => (
                  <Badge key={p} variant="slate">{p}</Badge>
                ))}
                {r.permissions.length > 14 && <Badge variant="default">+{r.permissions.length - 14} more</Badge>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite User">
        {invitePreview ? (
          <div className="space-y-3 text-sm">
            <p className="text-ok">Invitation generated! (In development without SMTP, copy the link below:)</p>
            <code className="block bg-navy-950 p-3 rounded border border-navy-700 font-mono break-all text-ok">
              {invitePreview}
            </code>
            <Button className="w-full" onClick={() => setInviteOpen(false)}>Done</Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              invite.mutate();
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Full Name *</Label>
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Email *</Label>
              <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Organization *</Label>
              <Select required value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
                {(orgs ?? []).map((o) => (
                  <option key={o.id} value={o.id}>{o.name} ({o.type})</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Role *</Label>
              <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="OPERATOR">Operator / Analyst</option>
                <option value="PLATFORM_ADMIN">Platform Admin</option>
                <option value="CLIENT_ADMIN">Client Admin</option>
                <option value="CLIENT_VIEWER">Client Viewer</option>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button>
              <Button type="submit" loading={invite.isPending}>Send Invite</Button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate User Account?' : 'Activate User Account?'}
        description={
          toggleTarget?.isActive
            ? `Deactivating ${toggleTarget?.email} immediately revokes all active refresh tokens and blocks future logins.`
            : `Re-enable access for ${toggleTarget?.email}?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.isActive ? 'destructive' : 'default'}
        loading={toggleStatus.isPending}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => {
          if (toggleTarget) {
            toggleStatus.mutate({ userId: toggleTarget.userId, isActive: !toggleTarget.isActive });
            setToggleTarget(null);
          }
        }}
      />
    </div>
  );
}
