import { AlertOctagon, AlertTriangle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import { RiskLevel } from '../services/api';

export function RiskBadge({ level }: { level: RiskLevel }) {
  if (level === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/35">
        <ShieldAlert className="w-3.5 h-3.5" />
        HIGH
      </span>
    );
  }
  if (level === 'MEDIUM') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/35">
        <AlertTriangle className="w-3.5 h-3.5" />
        MEDIUM
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#16A36A]/15 text-[#16A36A] border border-[#16A36A]/35">
      <CheckCircle2 className="w-3.5 h-3.5" />
      LOW
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    completed: 'bg-[#16A36A]/15 text-[#16A36A] border-[#16A36A]/35',
    paid: 'bg-[#16A36A]/15 text-[#16A36A] border-[#16A36A]/35',
    active: 'bg-[#16A36A]/15 text-[#16A36A] border-[#16A36A]/35',
    approved: 'bg-[#16A36A]/15 text-[#16A36A] border-[#16A36A]/35',
    scheduled: 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/35',
    running: 'bg-[#3978F6]/15 text-[#3978F6] border-[#3978F6]/40',
    awaiting_approval: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/35',
    pending_review: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/35',
    unpaid: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/35',
    awaiting_plan_confirmation: 'bg-[#8B5CF6]/15 text-[#8B5CF6] border-[#8B5CF6]/35',
    halted: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35',
    blocked: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35',
    rejected: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35',
    failed: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35',
    disputed: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35',
    undone: 'bg-slate-500/20 text-[#94A3B8] border-[#29384F]',
    void: 'bg-slate-500/20 text-[#94A3B8] border-[#29384F]',
    unverified: 'bg-slate-500/20 text-[#94A3B8] border-[#29384F]',
    pending: 'bg-[#111C30] text-[#94A3B8] border-[#29384F]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize ${
        styles[status] || 'bg-[#111C30] text-[#94A3B8] border-[#29384F]'
      }`}
    >
      {(status === 'halted' || status === 'blocked') && <AlertOctagon className="w-3 h-3" />}
      {(status === 'awaiting_approval' || status === 'running') && <Clock className="w-3 h-3" />}
      {status.replace(/_/g, ' ')}
    </span>
  );
}
