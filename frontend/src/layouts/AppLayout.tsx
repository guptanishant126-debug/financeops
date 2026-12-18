import {
  Activity,
  CheckSquare,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getPolicyApi, listPendingApprovalsApi } from '../services/api';

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [killSwitchActive, setKillSwitchActive] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        const policyRes = await getPolicyApi();
        if (active) setKillSwitchActive(policyRes.policy.global_kill_switch);
        if (user?.role === 'approver' || user?.role === 'admin') {
          const appRes = await listPendingApprovalsApi();
          if (active) setPendingCount(appRes.approvals.length);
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
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['requester', 'approver', 'admin'] },
    { to: '/runs/new', label: 'New Run', icon: PlusCircle, roles: ['requester', 'approver', 'admin'] },
    {
      to: '/approvals',
      label: 'Approvals Queue',
      icon: CheckSquare,
      roles: ['approver', 'admin'],
      badge: pendingCount > 0 ? pendingCount : undefined,
    },
    { to: '/audit', label: 'Audit Log', icon: FileText, roles: ['admin'] },
    { to: '/policy', label: 'Policy Settings', icon: Sliders, roles: ['admin'] },
    { to: '/users', label: 'User Management', icon: Users, roles: ['admin'] },
  ].filter((item) => user && item.roles.includes(user.role));

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-white">
                Finance Ops Guardian
              </div>
              <div className="text-[11px] text-slate-400">HITL Control Plane</div>
            </div>
          </div>
          <button
            type="button"
            className="lg:hidden text-slate-400 hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 text-slate-400" />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500 text-slate-950 font-semibold">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span>Simulated Ledger Only</span>
          </div>
          {user && (
            <div className="bg-slate-800/70 rounded-lg p-3">
              <div className="text-sm font-medium text-white truncate">{user.name}</div>
              <div className="text-xs text-slate-400 truncate">{user.email}</div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-slate-700 text-slate-200">
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label="Open navigation"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="text-xs text-slate-500 hidden sm:block">
            Google ADK Multi-Stage Agent · Deterministic Policy Enforcement
          </div>
          <div className="flex items-center gap-2">
            {killSwitchActive ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300">
                <ShieldAlert className="w-3.5 h-3.5" />
                KILL SWITCH ACTIVE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Policy Guard Active
              </span>
            )}
          </div>
        </header>

        {killSwitchActive && (
          <div className="bg-rose-600 text-white px-4 py-2 text-xs font-medium text-center">
            Global Kill Switch is ENABLED — all write operations (payments, bank changes, notifications) are blocked.
          </div>
        )}

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
