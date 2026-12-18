import {
  Activity,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  FileSpreadsheet,
  PieChart,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';
import { useAuth } from '../context/AuthContext';
import {
  AgentRun,
  Budget,
  Invoice,
  listBudgetsApi,
  listInvoicesApi,
  listPendingApprovalsApi,
  listRunsApi,
  PendingApprovalItem,
} from '../services/api';

export function DashboardPage() {
  const { user } = useAuth();
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [runsRes, budgetsRes, invoicesRes] = await Promise.all([
          listRunsApi(),
          listBudgetsApi(),
          listInvoicesApi().catch(() => ({ invoices: [] as Invoice[] })),
        ]);
        if (!active) return;
        setRuns(runsRes.runs);
        setBudgets(budgetsRes.budgets);
        setInvoices(invoicesRes.invoices);

        if (user?.role === 'approver' || user?.role === 'admin') {
          const appRes = await listPendingApprovalsApi();
          if (active) setPendingApprovals(appRes.approvals);
        }
      } catch {
        if (active) setError('Unable to load dashboard telemetry from backend.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user?.role]);

  if (loading) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-[#F8FAFC]">Operations Dashboard</h1>
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-xl p-6 text-sm text-[#EF4444]">
        {error}
      </div>
    );
  }

  const totalInvoicesCount = invoices.length;
  const awaitingCount =
    user?.role === 'approver' || user?.role === 'admin'
      ? pendingApprovals.length
      : runs.filter((r) => r.status === 'awaiting_approval').length;

  const processedInvoices = invoices.filter(
    (inv) => inv.status === 'scheduled' || inv.status === 'paid'
  );
  const paymentsProcessedVolume = processedInvoices.reduce(
    (sum, inv) => sum + Number(inv.amount || 0),
    0
  );

  const totalLimit = budgets.reduce((s, b) => s + Number(b.limit_amount || 0), 0);
  const totalSpent = budgets.reduce((s, b) => s + Number(b.spent_amount || 0), 0);
  const budgetUtilizationPct =
    totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;

  const activeRunsCount = runs.filter((r) =>
    ['running', 'awaiting_approval', 'awaiting_plan_confirmation', 'planning'].includes(r.status)
  ).length;

  const riskChartData = [
    {
      name: 'LOW',
      count: runs.filter((r) => (r.max_risk || 'LOW') === 'LOW').length,
      color: '#16A36A',
    },
    {
      name: 'MEDIUM',
      count: runs.filter((r) => r.max_risk === 'MEDIUM').length,
      color: '#F5A623',
    },
    {
      name: 'HIGH',
      count: runs.filter((r) => r.max_risk === 'HIGH').length,
      color: '#EF4444',
    },
  ];

  const financialActivityData =
    invoices.length > 0
      ? invoices.slice(0, 8).map((inv) => ({
          name: inv.invoice_number,
          amount: Number(inv.amount || 0),
          status: inv.status,
        }))
      : budgets.map((b) => ({
          name: b.department,
          amount: Number(b.spent_amount || 0),
          status: b.period,
        }));

  const kpis = [
    {
      label: 'Total Invoices',
      value: String(totalInvoicesCount),
      sub: `${invoices.filter((i) => i.injectionDetected).length} injection flagged`,
      icon: FileSpreadsheet,
      accent: 'text-[#3978F6] bg-[#3978F6]/15 border-[#3978F6]/30',
      dot: 'bg-[#3978F6]',
    },
    {
      label: 'Pending Approvals',
      value: String(awaitingCount),
      sub: awaitingCount > 0 ? 'Requires human sign-off' : 'Queue clear',
      icon: Clock,
      accent: 'text-[#F5A623] bg-[#F5A623]/15 border-[#F5A623]/30',
      dot: awaitingCount > 0 ? 'bg-[#F5A623]' : 'bg-[#16A36A]',
    },
    {
      label: 'Payments Processed (Sim)',
      value: `$${paymentsProcessedVolume.toLocaleString()}`,
      sub: `${processedInvoices.length} scheduled / settled`,
      icon: DollarSign,
      accent: 'text-[#16A36A] bg-[#16A36A]/15 border-[#16A36A]/30',
      dot: 'bg-[#16A36A]',
    },
    {
      label: 'Budget Utilization',
      value: `${budgetUtilizationPct}%`,
      sub: `$${totalSpent.toLocaleString()} of $${totalLimit.toLocaleString()}`,
      icon: PieChart,
      accent: 'text-[#22D3EE] bg-[#22D3EE]/15 border-[#22D3EE]/30',
      dot: budgetUtilizationPct >= 85 ? 'bg-[#F5A623]' : 'bg-[#22D3EE]',
    },
    {
      label: 'Active Agent Runs',
      value: String(activeRunsCount),
      sub: `${runs.filter((r) => r.status === 'completed').length} completed total`,
      icon: Activity,
      accent: 'text-[#8B5CF6] bg-[#8B5CF6]/15 border-[#8B5CF6]/30',
      dot: activeRunsCount > 0 ? 'bg-[#8B5CF6]' : 'bg-[#94A3B8]',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">
            Operations Dashboard
          </h1>
          <p className="text-sm text-[#94A3B8] mt-0.5">
            Real-time accounts-payable telemetry, risk posture, and simulated ledger activity
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            to="/invoices"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#17243A] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]/60 transition"
          >
            <Building2 className="w-3.5 h-3.5 text-[#22D3EE]" />
            Invoices
          </Link>
          <Link
            to="/runs/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3978F6] text-white hover:bg-[#2563EB] shadow-lg shadow-[#3978F6]/20 transition"
          >
            <Sparkles className="w-4 h-4" />
            New Agent Run
          </Link>
        </div>
      </div>

      {/* 5 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="fintech-card fintech-card-hover p-5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#94A3B8]">{kpi.label}</span>
                <div className={`p-2 rounded-xl border ${kpi.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div>
                <div className="text-2xl font-bold text-[#F8FAFC] tabular-nums tracking-tight">
                  {kpi.value}
                </div>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[#94A3B8]">
                  <span className={`w-1.5 h-1.5 rounded-full ${kpi.dot}`} />
                  <span>{kpi.sub}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 fintech-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Financial Activity</h2>
              <p className="text-xs text-[#94A3B8]">
                Invoice and spending distribution across active records
              </p>
            </div>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#111C30] border border-[#29384F] text-[#22D3EE]">
              Live Database Records
            </span>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={financialActivityData}>
                <defs>
                  <linearGradient id="finBlueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3978F6" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#3978F6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#29384F" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#111C30',
                    borderColor: '#29384F',
                    borderRadius: '10px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="amount"
                  stroke="#22D3EE"
                  strokeWidth={2.5}
                  fill="url(#finBlueGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="fintech-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Risk Distribution</h2>
            <p className="text-xs text-[#94A3B8]">Agent runs by highest risk tier</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={riskChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#29384F" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#94A3B8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#94A3B8' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#111C30',
                    borderColor: '#29384F',
                    borderRadius: '10px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                  {riskChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Budgets + Pending Approval Requests + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="fintech-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Department Budgets</h2>
            <Link to="/budgets" className="text-xs text-[#3978F6] hover:underline">
              View all
            </Link>
          </div>
          <div className="space-y-4">
            {budgets.map((b) => {
              const pct =
                b.limit_amount > 0
                  ? Math.min(100, (b.spent_amount / b.limit_amount) * 100)
                  : 0;
              const isTight = pct >= 90;
              return (
                <div key={b.id}>
                  <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                    <span className="font-medium text-[#F8FAFC] truncate">
                      {b.department} · {b.category}
                    </span>
                    <span className="tabular-nums text-[#94A3B8] shrink-0">
                      ${b.spent_amount.toLocaleString()} / ${b.limit_amount.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#0B1220] overflow-hidden border border-[#29384F]">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isTight ? 'bg-[#EF4444]' : 'bg-[#16A36A]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="fintech-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Pending Approval Requests</h2>
            {(user?.role === 'approver' || user?.role === 'admin') && (
              <Link to="/approvals" className="text-xs text-[#3978F6] hover:underline">
                Open queue
              </Link>
            )}
          </div>
          {pendingApprovals.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#94A3B8]">
              <CheckCircle2 className="w-6 h-6 text-[#16A36A] mx-auto mb-2" />
              {user?.role === 'requester'
                ? `${runs.filter((r) => r.status === 'awaiting_approval').length} of your runs awaiting approval`
                : 'No pending approvals in queue'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingApprovals.slice(0, 4).map((a) => (
                <Link
                  key={a.id}
                  to={`/runs/${a.run_id}`}
                  className="block p-3 rounded-xl bg-[#111C30] border border-[#29384F] hover:border-[#F5A623]/60 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F8FAFC] line-clamp-1">
                      {a.run_goal}
                    </span>
                    <RiskBadge level={a.risk_level} />
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-1 flex items-center justify-between">
                    <span>{a.requester_name}</span>
                    <span className="font-mono">{a.tool_name}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="fintech-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Recent Transactions (Sim)</h2>
            <Link to="/invoices" className="text-xs text-[#3978F6] hover:underline">
              All invoices
            </Link>
          </div>
          {processedInvoices.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#94A3B8]">
              No scheduled or settled simulated payments yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {processedInvoices.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  className="p-3 rounded-xl bg-[#111C30] border border-[#29384F] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                      {inv.vendor_name || 'Vendor'} · {inv.invoice_number}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">Due {inv.due_date}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-[#16A36A] tabular-nums">
                      {inv.currency} {inv.amount.toLocaleString()}
                    </div>
                    <StatusBadge status={inv.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Agent Activity Table */}
      <div className="fintech-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#29384F] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Recent Agent Activity</h2>
            <p className="text-xs text-[#94A3B8]">Click any run to inspect its live timeline</p>
          </div>
          <span className="text-xs text-[#94A3B8] tabular-nums">{runs.length} total runs</span>
        </div>

        {runs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<ShieldAlert className="w-5 h-5" />}
              title="No agent runs yet"
              description="Submit your first natural-language AP request to view risk scoring, ADK execution steps, and approval gates."
              action={
                <Link
                  to="/runs/new"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3978F6] text-white"
                >
                  Launch First Run
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#111C30] text-[11px] uppercase tracking-wider text-[#94A3B8] border-b border-[#29384F]">
                <tr>
                  <th className="px-5 py-3">Goal</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Max Risk</th>
                  <th className="px-4 py-3">Steps</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#29384F]">
                {runs.slice(0, 12).map((run) => (
                  <tr key={run.id} className="hover:bg-[#111C30]/60 transition-colors">
                    <td className="px-5 py-3.5 max-w-md">
                      <Link
                        to={`/runs/${run.id}`}
                        className="font-medium text-[#F8FAFC] hover:text-[#22D3EE] line-clamp-1"
                      >
                        {run.goal}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <RiskBadge level={run.max_risk || 'LOW'} />
                    </td>
                    <td className="px-4 py-3.5 tabular-nums text-[#94A3B8]">
                      {run.step_count ?? 0}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#94A3B8] tabular-nums whitespace-nowrap">
                      {new Date(run.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        to={`/runs/${run.id}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#3978F6] hover:text-[#22D3EE]"
                      >
                        Open
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
