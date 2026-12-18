import { AlertTriangle, PieChart } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { Budget, listBudgetsApi } from '../services/api';

export function BudgetsPage() {
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const res = await listBudgetsApi();
        setBudgets(res.budgets);
      } catch {
        toast.error('Failed to load budgets');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  if (loading) {
    return <LoadingSkeleton rows={4} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">Department Budgets</h1>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Real-time spending ceilings enforced deterministically before payment scheduling.
        </p>
      </div>

      {budgets.length === 0 ? (
        <EmptyState
          icon={<PieChart className="w-5 h-5" />}
          title="No budgets configured"
          description="Department budgets will appear once seeded."
        />
      ) : (
        <>
          <div className="fintech-card p-5">
            <h2 className="text-sm font-semibold text-[#F8FAFC] mb-4">
              Spent vs Remaining Allocation (USD)
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={budgets}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#29384F" />
                  <XAxis dataKey="department" tick={{ fontSize: 12, fill: '#94A3B8' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#94A3B8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111C30',
                      borderColor: '#29384F',
                      borderRadius: '10px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Legend />
                  <Bar dataKey="spent_amount" name="Spent" stackId="a" fill="#3978F6" />
                  <Bar
                    dataKey="remaining_amount"
                    name="Remaining"
                    stackId="a"
                    fill="#16A36A"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {budgets.map((b) => {
              const pct =
                b.limit_amount > 0
                  ? Math.min(100, Math.round((b.spent_amount / b.limit_amount) * 100))
                  : 0;
              const isTight = pct >= 90;
              return (
                <div key={b.id} className="fintech-card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#22D3EE] font-semibold">{b.period}</div>
                      <h3 className="text-base font-bold text-[#F8FAFC] mt-0.5">
                        {b.department} · {b.category}
                      </h3>
                    </div>
                    {isTight && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/35">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Near Limit ({pct}%)
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between text-xs text-[#94A3B8]">
                    <span>Spent: ${b.spent_amount.toLocaleString()}</span>
                    <span className="text-sm font-bold text-[#16A36A] tabular-nums">
                      ${b.remaining_amount.toLocaleString()} left
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-[#0B1220] border border-[#29384F] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isTight ? 'bg-[#EF4444]' : 'bg-[#3978F6]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
