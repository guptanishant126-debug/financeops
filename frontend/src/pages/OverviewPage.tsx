import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingSkeleton } from '../components/EmptyState';
import {
  AgentRun,
  Budget,
  Invoice,
  listBudgetsApi,
  listInvoicesApi,
  listRunsApi,
  listVendorsApi,
  Vendor,
} from '../services/api';

export function OverviewPage() {
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [r, i, v, b] = await Promise.all([
          listRunsApi(),
          listInvoicesApi(),
          listVendorsApi(),
          listBudgetsApi(),
        ]);
        if (!active) return;
        setRuns(r.runs);
        setInvoices(i.invoices);
        setVendors(v.vendors);
        setBudgets(b.budgets);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <LoadingSkeleton rows={5} />;
  }

  const unpaidTotal = invoices
    .filter((i) => i.status === 'unpaid')
    .reduce((s, i) => s + i.amount, 0);
  const injectionCount = invoices.filter((i) => i.injectionDetected).length;
  const blockedVendors = vendors.filter((v) => v.status === 'blocked').length;
  const recentBankChanges = vendors.filter((v) => Boolean(v.last_bank_change_at)).length;
  const tightBudgets = budgets.filter(
    (b) => b.limit_amount > 0 && b.spent_amount / b.limit_amount >= 0.9
  ).length;

  return (
    <div className="space-y-6">
      <div className="fintech-card p-6 lg:p-8 bg-gradient-to-r from-[#111C30] via-[#17243A] to-[#111C30] flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#3978F6]/15 text-[#22D3EE] border border-[#3978F6]/30">
            <ShieldCheck className="w-3.5 h-3.5" />
            Executive Treasury & AI Safety Posture
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#F8FAFC] tracking-tight">
            Financial Operations Overview
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Monitor open payables, vendor verification posture, prompt-injection defenses, and AI workflow checkpoints from one command center.
          </p>
        </div>
        <Link
          to="/runs/new"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white shadow-lg shadow-[#3978F6]/25 transition"
        >
          <Sparkles className="w-4 h-4" />
          Launch AI Agent
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="fintech-card p-5 space-y-2">
          <div className="text-xs text-[#94A3B8] font-medium">Unpaid Payables Volume</div>
          <div className="text-2xl font-bold text-[#F8FAFC] tabular-nums">
            ${unpaidTotal.toLocaleString()}
          </div>
          <div className="text-xs text-[#22D3EE]">
            {invoices.filter((i) => i.status === 'unpaid').length} open invoices
          </div>
        </div>

        <div className="fintech-card p-5 space-y-2">
          <div className="text-xs text-[#94A3B8] font-medium">Security Threats Flagged</div>
          <div className="text-2xl font-bold text-[#EF4444] tabular-nums">
            {injectionCount + blockedVendors}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {injectionCount} prompt injections · {blockedVendors} blocked vendors
          </div>
        </div>

        <div className="fintech-card p-5 space-y-2">
          <div className="text-xs text-[#94A3B8] font-medium">Bank Change Alerts</div>
          <div className="text-2xl font-bold text-[#F5A623] tabular-nums">
            {recentBankChanges}
          </div>
          <div className="text-xs text-[#94A3B8]">Recent vendor bank modifications</div>
        </div>

        <div className="fintech-card p-5 space-y-2">
          <div className="text-xs text-[#94A3B8] font-medium">Tight Budgets (&gt;=90%)</div>
          <div className="text-2xl font-bold text-[#16A36A] tabular-nums">
            {tightBudgets} / {budgets.length}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {runs.filter((r) => r.status === 'completed').length} completed agent runs
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Link
          to="/invoices"
          className="fintech-card fintech-card-hover p-5 flex items-start justify-between gap-4"
        >
          <div className="space-y-1.5">
            <div className="p-2 w-fit rounded-lg bg-[#3978F6]/15 text-[#3978F6]">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Invoice Management</h2>
            <p className="text-xs text-[#94A3B8]">
              Inspect line items, scan for prompt injection, and trigger AI payment flows.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
        </Link>

        <Link
          to="/vendors"
          className="fintech-card fintech-card-hover p-5 flex items-start justify-between gap-4"
        >
          <div className="space-y-1.5">
            <div className="p-2 w-fit rounded-lg bg-[#22D3EE]/15 text-[#22D3EE]">
              <Building2 className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Vendor Directory</h2>
            <p className="text-xs text-[#94A3B8]">
              Review active, pending-review, and blocked vendors plus bank-change warnings.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
        </Link>

        <Link
          to="/dashboard"
          className="fintech-card fintech-card-hover p-5 flex items-start justify-between gap-4"
        >
          <div className="space-y-1.5">
            <div className="p-2 w-fit rounded-lg bg-[#8B5CF6]/15 text-[#8B5CF6]">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Operations Dashboard</h2>
            <p className="text-xs text-[#94A3B8]">
              Real-time KPIs, Recharts financial activity, and agent run timeline links.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
        </Link>
      </div>

      {injectionCount > 0 && (
        <div className="bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-[#EF4444] shrink-0" />
            <div className="text-xs text-[#F8FAFC]">
              <strong>{injectionCount} invoice(s)</strong> contain flagged prompt-injection text. Deterministic backend gates automatically elevate related runs to HIGH risk.
            </div>
          </div>
          <Link
            to="/invoices"
            className="text-xs font-semibold text-[#EF4444] hover:underline shrink-0 flex items-center gap-1"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Inspect
          </Link>
        </div>
      )}
    </div>
  );
}
