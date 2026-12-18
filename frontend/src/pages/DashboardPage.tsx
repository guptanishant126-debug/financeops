import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  PlusCircle,
  ShieldBan,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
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
  listBudgetsApi,
  listPendingApprovalsApi,
  listRunsApi,
} from '../services/api';

export function DashboardPage() {
  const { user } = useAuth();
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [runsRes, budgetsRes] = await Promise.all([
          listRunsApi(),
          listBudgetsApi(),
        ]);
        if (!active) return;
        setRuns(runsRes.runs);
        setBudgets(budgetsRes.budgets);

        if (user?.role === 'approver' || user?.role === 'admin') {
          const appRes = await listPendingApprovalsApi();
          if (active) setPendingApprovalsCount(appRes.approvals.length);
        } else {
          setPendingApprovalsCount(
            runsRes.runs.filter((r) => r.status === 'awaiting_approval').length
          );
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
        <h1 className="text-2xl font-bold text-slate-900">Operations Dashboard</h1>
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  const completedCount = runs.filter((r) => r.status === 'completed').length;
  const haltedCount = runs.filter((r) => r.status === 'halted').length;
  const blockedCount = runs.filter((r) => r.max_risk === 'HIGH' && r.status !== 'completed').length;

  const riskChartData = [
    {
      name: 'LOW',
      count: runs.filter((r) => (r.max_risk || 'LOW') === 'LOW').length,
      color: '#10b981',
    },
    {
      name: 'MEDIUM',
      count: runs.filter((r) => r.max_risk === 'MEDIUM').length,
      color: '#f59e0b',
    },
    {
      name: 'HIGH',
      count: runs.filter((r) => r.max_risk === 'HIGH').length,
      color: '#f43f5e',
    },
  ];

  const kpis = [
    {
      label: 'Completed Runs',
      value: completedCount,
      icon: CheckCircle2,
      tone: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Pending Approvals',
      value: pendingApprovalsCount,
      icon: Clock,
      tone: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Halted Runs',
      value: haltedCount,
      icon: AlertOctagon,
      tone: 'text-rose-600 bg-rose-50',
    },
    {
      label: 'High-Risk Blocked / Paused',
      value: blockedCount,
      icon: ShieldBan,
      tone: 'text-slate-700 bg-slate-100',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Operations Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live overview of agent runs, human approval gates, and departmental budgets
          </p>
        </div>
        <Link
          to="/runs/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800"
        >
          <PlusCircle className="w-4 h-4" />
          New Payment Run
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex items-center justify-between"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {kpi.value}
                </div>
              </div>
              <div className={`p-3 rounded-xl ${kpi.tone}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Runs by Maximum Risk Level
          </h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={riskChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {riskChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Department Budget Telemetry
          </h2>
          <div className="space-y-4">
            {budgets.map((b) => {
              const pct = b.limit_amount > 0 ? Math.min(100, (b.spent_amount / b.limit_amount) * 100) : 0;
              const isTight = pct >= 90;
              return (
                <div key={b.id}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-800">
                      {b.department} · {b.category} ({b.period})
                    </span>
                    <span className="tabular-nums text-slate-600">
                      ${b.spent_amount.toLocaleString()} / ${b.limit_amount.toLocaleString()}{' '}
                      <strong className={isTight ? 'text-rose-600' : 'text-emerald-700'}>
                        (${b.remaining_amount.toLocaleString()} left)
                      </strong>
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isTight ? 'bg-rose-500' : 'bg-emerald-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Recent Agent Runs</h2>
          <span className="text-xs text-slate-500">{runs.length} total runs</span>
        </div>

        {runs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<PlusCircle className="w-5 h-5" />}
              title="No agent runs yet"
              description="Submit your first natural-language accounts-payable request to inspect planning, risk badges, and approval gates."
              action={
                <Link
                  to="/runs/new"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 text-white"
                >
                  Create First Run
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Goal</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Max Risk</th>
                  <th className="px-4 py-3">Steps</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runs.slice(0, 12).map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5 max-w-md">
                      <Link
                        to={`/runs/${run.id}`}
                        className="font-medium text-slate-900 hover:text-indigo-600 line-clamp-1"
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
                    <td className="px-4 py-3.5 tabular-nums text-slate-600">
                      {run.step_count ?? 0}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums">
                      {new Date(run.created_at).toLocaleString()}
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
