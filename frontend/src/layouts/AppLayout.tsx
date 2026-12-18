import {
  Bell,
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PieChart,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getPolicyApi, listPendingApprovalsApi, PendingApprovalItem } from '../services/api';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [killSwitchActive, setKillSwitchActive] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        const policyRes = await getPolicyApi();
        if (active) setKillSwitchActive(policyRes.policy.global_kill_switch);
        if (user?.role === 'approver' || user?.role === 'admin') {
          const appRes = await listPendingApprovalsApi();
          if (active) setPendingApprovals(appRes.approvals);
        }
      } catch {
        // Non-blocking status indicator
      }
    }
    void loadMeta();
    const timer = setInterval(() => void loadMeta(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user?.role]);

  const navItems = [
    { to: '/overview', label: 'Overview', icon: Compass, roles: ['requester', 'approver', 'admin'] },
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['requester', 'approver', 'admin'] },
    { to: '/runs/new', label: 'New Agent Run', icon: Sparkles, roles: ['requester', 'approver', 'admin'] },
    { to: '/invoices', label: 'Invoices', icon: FileSpreadsheet, roles: ['requester', 'approver', 'admin'] },
    { to: '/vendors', label: 'Vendors', icon: Building2, roles: ['requester', 'approver', 'admin'] },
    { to: '/budgets', label: 'Budgets', icon: PieChart, roles: ['requester', 'approver', 'admin'] },
    {
      to: '/approvals',
      label: 'Approvals',
      icon: CheckSquare,
      roles: ['approver', 'admin'],
      badge: pendingApprovals.length > 0 ? pendingApprovals.length : undefined,
    },
    { to: '/audit', label: 'Audit Logs', icon: FileText, roles: ['admin'] },
    { to: '/policy', label: 'Policy Settings', icon: Sliders, roles: ['admin'] },
    { to: '/users', label: 'User Management', icon: Users, roles: ['admin'] },
  ].filter((item) => user && item.roles.includes(user.role));

  function handleLogout() {
    logout();
    navigate('/login');
  }

  function handleGlobalSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    navigate(`/invoices?q=${encodeURIComponent(globalSearch.trim())}`);
    setGlobalSearch('');
  }

  const todayStr = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#0B1220]/75 backdrop-blur-sm z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen bg-[#111C30] border-r border-[#29384F] flex flex-col transition-all duration-200 ${
          collapsed ? 'lg:w-20' : 'lg:w-64'
        } w-64 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#29384F] shrink-0">
          <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#3978F6] to-[#22D3EE] flex items-center justify-center text-white shadow-lg shadow-[#3978F6]/20 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[#F8FAFC] truncate">
                  Finance Ops
                </div>
                <div className="text-[11px] text-[#22D3EE] font-medium truncate">
                  Guardian Control
                </div>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#17243A]"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>

          <button
            type="button"
            className="lg:hidden text-[#94A3B8] hover:text-[#F8FAFC]"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center ${
                    collapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-[#3978F6]/15 text-[#F8FAFC] border border-[#3978F6]/40 shadow-sm'
                      : 'text-[#94A3B8] hover:bg-[#17243A] hover:text-[#F8FAFC] border border-transparent'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#22D3EE]' : 'text-[#94A3B8]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.badge !== undefined && (
                      <span className="px-2 py-0.5 text-[11px] rounded-full bg-[#F5A623] text-[#0B1220] font-bold">
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#29384F] space-y-2.5 shrink-0">
          {!collapsed && (
            <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#0B1220] border border-[#29384F] text-[11px] text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#16A36A]" />
                JWT · Simulated Ledger
              </span>
            </div>
          )}

          {user && (
            <div className="bg-[#17243A] border border-[#29384F] rounded-xl p-3">
              {!collapsed ? (
                <>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#3978F6]/20 border border-[#3978F6]/40 flex items-center justify-center text-xs font-bold text-[#22D3EE] shrink-0">
                      {user.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                        {user.name}
                      </div>
                      <div className="text-[11px] text-[#94A3B8] truncate">{user.email}</div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-[#29384F]">
                    <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-[#0B1220] text-[#22D3EE] border border-[#29384F]">
                      {user.role}
                    </span>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#EF4444] transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Logout
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Logout"
                  className="w-full flex justify-center text-[#94A3B8] hover:text-[#EF4444]"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-[#111C30]/90 backdrop-blur-md border-b border-[#29384F] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#94A3B8] hover:bg-[#17243A] hover:text-[#F8FAFC]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden md:block">
              <div className="text-sm font-semibold text-[#F8FAFC]">
                Welcome back{user ? `, ${user.name.split(' ')[0]}` : ''}
              </div>
              <div className="text-[11px] text-[#94A3B8]">{todayStr}</div>
            </div>
          </div>

          <form onSubmit={handleGlobalSearch} className="hidden sm:flex flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search invoices, vendors, or IDs..."
              className="w-full fintech-input pl-9 pr-3 py-1.5 text-xs"
            />
          </form>

          <div className="flex items-center gap-2.5 relative">
            {killSwitchActive ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/40">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">KILL SWITCH ACTIVE</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#16A36A]/15 text-[#16A36A] border border-[#16A36A]/35">
                <span className="w-2 h-2 rounded-full bg-[#16A36A] animate-pulse" />
                <span className="hidden sm:inline">Policy Guard Active</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative p-2 rounded-lg bg-[#17243A] border border-[#29384F] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#3978F6]/50 transition"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {pendingApprovals.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F5A623] text-[#0B1220] text-[10px] font-bold flex items-center justify-center">
                  {pendingApprovals.length}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 bg-[#17243A] border border-[#29384F] rounded-xl shadow-2xl p-3 z-50">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#29384F]">
                  <span className="text-xs font-semibold text-[#F8FAFC]">
                    Approval Alerts ({pendingApprovals.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {pendingApprovals.length === 0 ? (
                  <p className="text-xs text-[#94A3B8] py-3 text-center">
                    No pending approvals right now.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {pendingApprovals.slice(0, 5).map((a) => (
                      <Link
                        key={a.id}
                        to={`/runs/${a.run_id}`}
                        onClick={() => setNotifOpen(false)}
                        className="block p-2.5 rounded-lg bg-[#111C30] border border-[#29384F] hover:border-[#3978F6]/50"
                      >
                        <div className="text-xs font-semibold text-[#F8FAFC] line-clamp-1">
                          {a.run_goal}
                        </div>
                        <div className="text-[11px] text-[#F5A623] mt-0.5">
                          {a.risk_level} risk · Requires {a.requested_role}
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {killSwitchActive && (
          <div className="bg-[#EF4444] text-white px-4 py-2 text-xs font-semibold text-center">
            GLOBAL KILL SWITCH ACTIVE — All financial write operations (payments, bank updates, notifications) are blocked.
          </div>
        )}

        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
