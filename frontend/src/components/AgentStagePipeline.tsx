import { Check, Clock, Loader2, OctagonX } from 'lucide-react';
import { RunStep } from '../services/api';

export const AGENT_STAGES = [
  'Understanding Request',
  'Planning Tasks',
  'Checking Vendor',
  'Verifying Invoice',
  'Checking Budget',
  'Assessing Risk',
  'Waiting for Approval',
  'Execution',
  'Completed',
] as const;

type StageState = 'done' | 'active' | 'waiting' | 'halted' | 'pending';

function computeStageStates(runStatus: string, steps: RunStep[]): StageState[] {
  const hasSteps = steps.length > 0;
  const vendorDone = steps.some((s) => s.tool_name === 'lookup_vendor' && s.status === 'completed');
  const invoiceDone = steps.some((s) => s.tool_name === 'get_invoice' && s.status === 'completed');
  const budgetDone = steps.some((s) => s.tool_name === 'check_budget' && s.status === 'completed');
  const writeStep = steps.find((s) =>
    ['schedule_payment', 'update_vendor_bank_details', 'send_vendor_notification', 'void_payment'].includes(
      s.tool_name
    )
  );

  const isHalted = runStatus === 'halted' || runStatus === 'failed';
  const isCompleted = runStatus === 'completed';
  const isAwaitingApproval = runStatus === 'awaiting_approval';

  const states: StageState[] = AGENT_STAGES.map(() => 'pending');

  if (!hasSteps && runStatus === 'draft') {
    return states;
  }

  // 1. Understanding Request & 2. Planning Tasks
  states[0] = hasSteps || runStatus !== 'planning' ? 'done' : 'active';
  states[1] = hasSteps ? 'done' : runStatus === 'planning' ? 'active' : 'pending';

  if (runStatus === 'awaiting_plan_confirmation') {
    states[1] = 'waiting';
    return states;
  }

  // 3. Checking Vendor
  const vendorStep = steps.find((s) => s.tool_name === 'lookup_vendor');
  states[2] = vendorDone
    ? 'done'
    : vendorStep?.status === 'failed' || vendorStep?.status === 'blocked'
      ? 'halted'
      : vendorStep?.status === 'running'
        ? 'active'
        : isCompleted
          ? 'done'
          : 'pending';

  // 4. Verifying Invoice
  const invoiceStep = steps.find((s) => s.tool_name === 'get_invoice');
  states[3] = invoiceDone
    ? 'done'
    : invoiceStep?.status === 'failed' || invoiceStep?.status === 'blocked'
      ? 'halted'
      : invoiceStep?.status === 'running'
        ? 'active'
        : isCompleted
          ? 'done'
          : 'pending';

  // 5. Checking Budget
  const budgetStep = steps.find((s) => s.tool_name === 'check_budget');
  states[4] = budgetDone
    ? 'done'
    : budgetStep?.status === 'failed' || budgetStep?.status === 'blocked'
      ? 'halted'
      : budgetStep?.status === 'running'
        ? 'active'
        : isCompleted
          ? 'done'
          : 'pending';

  // 6. Assessing Risk
  const riskEvaluated = steps.some((s) => s.status !== 'pending');
  states[5] = isCompleted || isAwaitingApproval || riskEvaluated ? 'done' : 'pending';

  // 7. Waiting for Approval
  if (isAwaitingApproval) {
    states[6] = 'waiting';
  } else if (
    writeStep &&
    (writeStep.status === 'completed' || writeStep.status === 'approved' || writeStep.status === 'rejected')
  ) {
    states[6] = writeStep.status === 'rejected' ? 'halted' : 'done';
  } else if (isCompleted) {
    states[6] = 'done';
  }

  // 8. Execution
  if (writeStep?.status === 'running') {
    states[7] = 'active';
  } else if (writeStep?.status === 'completed' || isCompleted) {
    states[7] = 'done';
  } else if (isHalted) {
    states[7] = 'halted';
  }

  // 9. Completed
  if (isCompleted) {
    states[8] = 'done';
  } else if (isHalted) {
    states[8] = 'halted';
  }

  return states;
}

export function AgentStagePipeline({
  runStatus,
  steps,
}: {
  runStatus: string;
  steps: RunStep[];
}) {
  const states = computeStageStates(runStatus, steps);

  return (
    <div className="fintech-card p-5">
      <div className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-4">
        AI Agent Execution Pipeline
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5">
        {AGENT_STAGES.map((label, idx) => {
          const st = states[idx];
          const boxStyle =
            st === 'done'
              ? 'bg-[#16A36A]/15 border-[#16A36A]/45 text-[#F8FAFC]'
              : st === 'active'
                ? 'bg-[#3978F6]/20 border-[#3978F6] text-[#F8FAFC] shadow-md shadow-[#3978F6]/20'
                : st === 'waiting'
                  ? 'bg-[#F5A623]/15 border-[#F5A623] text-[#F8FAFC]'
                  : st === 'halted'
                    ? 'bg-[#EF4444]/15 border-[#EF4444]/50 text-[#EF4444]'
                    : 'bg-[#111C30] border-[#29384F] text-[#94A3B8]';

          return (
            <div
              key={label}
              className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-all ${boxStyle}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono opacity-75">0{idx + 1}</span>
                {st === 'done' && <Check className="w-3.5 h-3.5 text-[#16A36A]" />}
                {st === 'active' && <Loader2 className="w-3.5 h-3.5 text-[#22D3EE] animate-spin" />}
                {st === 'waiting' && <Clock className="w-3.5 h-3.5 text-[#F5A623] animate-pulse" />}
                {st === 'halted' && <OctagonX className="w-3.5 h-3.5 text-[#EF4444]" />}
              </div>
              <div className="text-[11px] font-semibold leading-tight">{label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
