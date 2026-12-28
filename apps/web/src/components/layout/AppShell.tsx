import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Blocks,
  Building2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FileText,
  Gauge,
  Globe,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
  Briefcase,
  AlertTriangle,
  KeyRound,
  LineChart,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/api';
import { cn, formatRelativeTime } from '@/lib/utils';
import { Badge } from '@/components/ui/primitives';

interface NavGroup {
  label: string;
  items: { label: string; to: string; icon: React.ComponentType<{ className?: string }> }[];
}

const AGENCY_NAV: NavGroup[] = [
  {
    label: 'Core',
    items: [
      { label: 'Overview', to: '/', icon: LayoutDashboard },
      { label: 'Websites', to: '/websites', icon: Globe },
      { label: 'Findings', to: '/findings', icon: AlertTriangle },
      { label: 'Incidents', to: '/incidents', icon: ShieldAlert },
      { label: 'Reports', to: '/reports', icon: FileText },
      { label: 'Integrations', to: '/integrations', icon: Link2 },
      { label: 'Settings', to: '/settings', icon: Settings },
    ],
  },
  {
    label: 'Operations',
    items: [
      { label: 'Portfolio', to: '/portfolio', icon: Briefcase },
      { label: 'Clients', to: '/clients', icon: Building2 },
      { label: 'Monitoring', to: '/monitoring', icon: Activity },
      { label: 'Security Centre', to: '/security', icon: ShieldCheck },
      { label: 'Evidence Vault', to: '/evidence', icon: FileCheck2 },
      { label: 'Blockchain', to: '/blockchain', icon: Blocks },
    ],
  },
  {
    label: 'Visibility',
    items: [
      { label: 'Performance', to: '/performance', icon: Gauge },
      { label: 'Analytics', to: '/analytics', icon: BarChart3 },
      { label: 'Search Console', to: '/search-console', icon: LineChart },
      { label: 'Technical SEO', to: '/seo', icon: Sparkles },
    ],
  },
  {
    label: 'Admin',
    items: [
      { label: 'Notifications', to: '/notifications', icon: Bell },
      { label: 'Users & Roles', to: '/users', icon: Users },
      { label: 'Audit Logs', to: '/audit', icon: History },
    ],
  },
];

const CLIENT_NAV: NavGroup[] = [
  {
    label: 'Client Portal',
    items: [
      { label: 'Overview', to: '/portal', icon: LayoutDashboard },
      { label: 'My Websites', to: '/portal/websites', icon: Globe },
      { label: 'Website Health', to: '/portal/health', icon: Activity },
      { label: 'Incidents', to: '/portal/incidents', icon: ShieldAlert },
      { label: 'Analytics', to: '/portal/analytics', icon: BarChart3 },
      { label: 'Reports', to: '/portal/reports', icon: FileText },
      { label: 'Verification', to: '/portal/verification', icon: Blocks },
      { label: 'Account', to: '/portal/account', icon: KeyRound },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, isAgency, can, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const isPortalView = !isAgency || location.pathname.startsWith('/portal');
  const navGroups = isPortalView ? CLIENT_NAV : AGENCY_NAV;

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: notifData } = useQuery({
    queryKey: ['notifications-bell'],
    queryFn: () => apiFetch<{ items: any[]; unreadCount: number }>('/notifications'),
    refetchInterval: 30_000,
  });

  const { data: overviewMeta } = useQuery({
    queryKey: ['dashboard-overview'],
    queryFn: () => apiFetch<any>('/dashboard/overview'),
    enabled: isAgency && !isPortalView,
    refetchInterval: 60_000,
  });

  const { data: searchResults } = useQuery({
    queryKey: ['global-search', searchTerm],
    queryFn: () => apiFetch<any>(`/settings/search?q=${encodeURIComponent(searchTerm)}`),
    enabled: searchTerm.trim().length >= 2 && searchOpen,
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/notifications/mark-all-read', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications-bell'] }),
  });

  const pathParts = location.pathname.split('/').filter(Boolean);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  // Real database-backed global status indicator in topbar
  const kpis = overviewMeta?.kpis;
  const statusInfo = (() => {
    if (!kpis || kpis.totalWebsites === 0) return null;
    if (kpis.downWebsites > 0) return { dot: '#E5534B', label: `${kpis.downWebsites} down` };
    if (kpis.degradedWebsites > 0) return { dot: '#D29922', label: `${kpis.degradedWebsites} degraded` };
    return { dot: '#3FB979', label: 'All systems operational' };
  })();

  const renderNav = (compact = false) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
      {navGroups.map((group) => (
        <div key={group.label}>
          {!compact && (
            <p className="px-2.5 mb-1 text-xs font-medium tracking-wider text-ink-muted uppercase">
              {group.label}
            </p>
          )}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/' || item.to === '/portal'}
                  title={compact ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[15px] font-medium transition-colors',
                      isActive
                        ? 'bg-hover text-ink'
                        : 'text-ink-secondary hover:bg-hover/60 hover:text-ink',
                      compact && 'justify-center px-0'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-accent-blue" />
                      )}
                      <Icon className={cn('h-3.5 w-3.5 shrink-0', isActive ? 'text-accent-blue' : 'text-ink-muted')} />
                      {!compact && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-ink">
      {/* Desktop Sidebar (220px slim matte chrome) */}
      <aside
        className={cn(
          'hidden lg:flex flex-col border-r border-line bg-chrome transition-all duration-150 shrink-0',
          collapsed ? 'w-[60px]' : 'w-[220px]'
        )}
      >
        <div className="flex h-[52px] items-center justify-between px-3 border-b border-line shrink-0">
          <Link to={isAgency ? '/' : '/portal'} className="flex items-center gap-2 min-w-0">
            <div className="h-6 w-6 rounded-[5px] bg-surface border border-line-strong flex items-center justify-center shrink-0">
              <ShieldCheck className="h-3.5 w-3.5 text-accent-blue" />
            </div>
            {!collapsed && (
              <div className="min-w-0 flex items-baseline gap-1.5">
                <p className="text-[15px] font-semibold tracking-tight text-ink">Sentinel</p>
                <p className="text-xs text-ink-muted truncate">LaunchPixel</p>
              </div>
            )}
          </Link>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="text-ink-muted hover:text-ink p-1 rounded hover:bg-hover"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
          </button>
        </div>

        {renderNav(collapsed)}

        {/* Footer */}
        <div className="border-t border-line p-2.5 space-y-2 shrink-0">
          {isAgency && !collapsed && (
            <Link
              to={location.pathname.startsWith('/portal') ? '/' : '/portal'}
              className="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-line bg-surface text-sm text-ink-secondary hover:bg-hover hover:text-ink transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <UserCheck className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                {location.pathname.startsWith('/portal') ? 'Agency Workspace' : 'Client Portal'}
              </span>
              <ChevronRight className="h-3 w-3 shrink-0" />
            </Link>
          )}
          <div className={cn('flex items-center gap-2 px-1.5 py-1', collapsed && 'justify-center px-0')}>
            <div className="h-6 w-6 rounded-[5px] bg-hover border border-line-strong flex items-center justify-center text-xs font-semibold text-ink shrink-0">
              {user?.fullName?.charAt(0).toUpperCase() ?? 'U'}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink truncate leading-none">{user?.fullName}</p>
                <p className="text-xs text-ink-muted truncate mt-0.5">{user?.organizationName || user?.role?.replace(/_/g, ' ')}</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex flex-col w-64 max-w-[85vw] bg-chrome border-r border-line h-full z-10">
            <div className="flex h-[52px] items-center justify-between px-3.5 border-b border-line">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-[5px] bg-surface border border-line-strong flex items-center justify-center">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent-blue" />
                </div>
                <p className="text-[15px] font-semibold tracking-tight text-ink">Sentinel</p>
              </div>
              <button onClick={() => setMobileOpen(false)} className="text-ink-muted hover:text-ink p-1" aria-label="Close navigation">
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNav(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Matte Topbar (52px) */}
        <header className="h-[52px] border-b border-line bg-chrome flex items-center justify-between gap-3 px-4 lg:px-6 shrink-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden text-ink-secondary hover:text-ink p-1.5 rounded-md hover:bg-hover"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Breadcrumbs */}
            <div className="hidden md:flex items-center gap-1.5 text-sm text-ink-muted min-w-0">
              <Link to={isAgency ? '/' : '/portal'} className="hover:text-ink font-medium">
                Sentinel
              </Link>
              {pathParts.length === 0 && (
                <>
                  <span>/</span>
                  <span className="text-ink font-medium">Overview</span>
                </>
              )}
              {pathParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  <span>/</span>
                  <span className={cn('capitalize truncate max-w-[160px]', idx === pathParts.length - 1 ? 'text-ink font-medium' : '')}>
                    {part.length > 24 ? `${part.slice(0, 8)}…` : part.replace(/-/g, ' ')}
                  </span>
                </React.Fragment>
              ))}
            </div>

            {/* Compact Real-Data Status Indicator */}
            {statusInfo && (
              <div className="hidden xl:flex items-center gap-1.5 pl-3 ml-1 border-l border-line text-sm text-ink-secondary">
                <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: statusInfo.dot }} />
                <span className="whitespace-nowrap">{statusInfo.label}</span>
              </div>
            )}
          </div>

          {/* Search & Actions */}
          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                placeholder="Search sites, incidents…"
                className="h-8 w-52 lg:w-64 rounded-md border border-line-strong bg-input-bg pl-8 pr-11 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent-blue"
              />
              <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden sm:inline-flex items-center rounded border border-line-strong bg-surface px-1 py-0.2 text-[11px] font-mono text-ink-muted">
                ⌘K
              </kbd>
              {searchOpen && searchTerm.trim().length >= 2 && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-lg border border-line bg-surface p-2 z-50">
                  {!searchResults ? (
                    <p className="text-sm text-ink-muted p-3">Searching…</p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                      {searchResults.websites?.length > 0 && (
                        <div>
                          <p className="px-2 py-1 text-xs font-medium text-ink-muted uppercase">Websites</p>
                          {searchResults.websites.map((w: any) => (
                            <Link
                              key={w.id}
                              to={isAgency ? `/websites/${w.id}` : '/portal/websites'}
                              className="flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-hover text-sm"
                            >
                              <span className="truncate font-medium text-ink">{w.name}</span>
                              <span className="text-ink-muted font-mono text-xs">{w.domain}</span>
                            </Link>
                          ))}
                        </div>
                      )}
                      {searchResults.incidents?.length > 0 && (
                        <div>
                          <p className="px-2 py-1 text-xs font-medium text-ink-muted uppercase">Incidents</p>
                          {searchResults.incidents.map((i: any) => (
                            <Link
                              key={i.id}
                              to={isAgency ? `/incidents/${i.id}` : '/portal/incidents'}
                              className="block px-2 py-1.5 rounded-md hover:bg-hover text-sm text-ink truncate"
                            >
                              {i.title}
                            </Link>
                          ))}
                        </div>
                      )}
                      {searchResults.websites?.length === 0 &&
                        searchResults.incidents?.length === 0 &&
                        searchResults.clients?.length === 0 &&
                        searchResults.findings?.length === 0 && (
                          <p className="text-sm text-ink-muted p-3 text-center">No matching records found.</p>
                        )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {isAgency && !isPortalView && can('websites:write') && (
              <Link
                to="/websites"
                className="hidden md:inline-flex items-center gap-1 h-8 px-3 rounded-md bg-accent-blue text-white text-sm font-medium hover:bg-accent-blue-hover whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" /> Add Website
              </Link>
            )}

            {/* Notifications Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative h-8 w-8 flex items-center justify-center rounded-md border border-line bg-surface text-ink-secondary hover:text-ink hover:bg-hover"
                aria-label="Notifications"
              >
                <Bell className="h-3.5 w-3.5" />
                {(notifData?.unreadCount ?? 0) > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-crit text-white text-[11px] font-semibold tabular-nums flex items-center justify-center">
                    {notifData!.unreadCount > 9 ? '9+' : notifData!.unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-1.5 w-80 sm:w-96 rounded-lg border border-line bg-surface z-50">
                  <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-line">
                    <span className="text-sm font-semibold text-ink">Notifications</span>
                    <button
                      onClick={() => markAllRead.mutate()}
                      className="text-xs text-accent-blue hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-line-subtle">
                    {(notifData?.items ?? []).length === 0 ? (
                      <p className="text-sm text-ink-muted p-6 text-center">No unread notifications.</p>
                    ) : (
                      notifData!.items.slice(0, 6).map((n: any) => (
                        <div key={n.id} className={cn('px-3.5 py-2.5 text-sm', !n.isRead && 'bg-[rgba(76,130,251,0.06)]')}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-ink truncate">{n.title}</span>
                            <span className="text-xs text-ink-muted font-mono shrink-0">{formatRelativeTime(n.createdAt)}</span>
                          </div>
                          <p className="text-ink-secondary mt-0.5 line-clamp-2">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="px-3.5 py-2 border-t border-line text-center">
                    <Link
                      to={isAgency ? '/notifications' : '/portal/account'}
                      onClick={() => setNotifOpen(false)}
                      className="text-sm text-accent-blue hover:underline"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* User Menu */}
            <div className="relative">
              <button
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 h-8 rounded-md border border-line bg-surface pl-1.5 pr-2.5 hover:bg-hover"
              >
                <div className="h-5 w-5 rounded-[4px] bg-hover border border-line-strong flex items-center justify-center text-ink text-xs font-semibold">
                  {user?.fullName?.charAt(0).toUpperCase() ?? 'U'}
                </div>
                <span className="hidden md:block text-sm font-medium text-ink leading-none">{user?.fullName}</span>
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-lg border border-line bg-surface p-1.5 z-50">
                  <div className="px-2.5 py-2 border-b border-line mb-1">
                    <p className="text-sm font-semibold text-ink truncate">{user?.fullName}</p>
                    <p className="text-[13px] text-ink-muted font-mono truncate">{user?.email}</p>
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                      <Badge variant="default">{user?.role?.replace(/_/g, ' ')}</Badge>
                    </div>
                  </div>
                  <Link
                    to={isAgency ? '/settings' : '/portal/account'}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm text-ink-secondary hover:bg-hover hover:text-ink"
                  >
                    <Settings className="h-3.5 w-3.5" /> Account & MFA
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm text-crit hover:bg-[rgba(229,83,75,0.10)]"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable page body */}
        <main className="flex-1 overflow-y-auto bg-canvas">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">{children}</div>
        </main>
      </div>
    </div>
  );
}
