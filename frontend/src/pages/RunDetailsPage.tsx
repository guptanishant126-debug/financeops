import {
  AlertTriangle,
  Clock,
  OctagonX,
  Radio,
  RotateCcw,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AgentStagePipeline } from '../components/AgentStagePipeline';
import { ApprovalCard } from '../components/ApprovalCard';
import { ConfirmModal } from '../components/ConfirmModal';
import { LoadingSkeleton } from '../components/EmptyState';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';
import { useAuth } from '../context/AuthContext';
import {
  AgentRun,
  API_BASE_URL,
  ApprovalRecord,
  getRunDetailsApi,
  RunStep,
  startOrRerunApi,
  stopRunApi,
  undoStepApi,
} from '../services/api';

const REVERSIBLE_TOOLS = new Set([
  'schedule_payment',
  'send_vendor_notification',
  'update_vendor_bank_details',
]);

export function RunDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const initialState = (location.state as { initialRun?: AgentRun; initialSteps?: RunStep[] } | null) || null;
  const { user, token } = useAuth();

  const [run, setRun] = useState<AgentRun | null>(initialState?.initialRun ?? null);
  const [steps, setSteps] = useState<RunStep[]>(initialState?.initialSteps ?? []);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [loading, setLoading] = useState(!initialState?.initialRun);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [undoStepTarget, setUndoStepTarget] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const hasLoadedRunRef = useRef(Boolean(initialState?.initialRun));

  const fetchDetails = useCallback(
    async (retryOnTransient = true) => {
      if (!id) return;
      try {
        const data = await getRunDetailsApi(id);
        setRun(data.run);
        setSteps(data.steps);
        setApprovals(data.approvals);
        hasLoadedRunRef.current = true;
        setLoadError(null);
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        const isTransient = !status || status >= 500;
        if (retryOnTransient && isTransient && !hasLoadedRunRef.current) {
          await new Promise((r) => setTimeout(r, 1500));
          return fetchDetails(false);
        }
        const msg =
          (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Failed to load run details';
        if (!hasLoadedRunRef.current) {
          setLoadError(msg);
          toast.error(msg);
        }
      } finally {
        setLoading(false);
      }
    },
    [id]
  );

  useEffect(() => {
    void fetchDetails();
  }, [fetchDetails]);

  useEffect(() => {
    if (!run || (run.status !== 'running' && run.status !== 'planning')) return;
    const poller = setInterval(() => {
      void fetchDetails();
    }, 2000);
    return () => clearInterval(poller);
  }, [run, fetchDetails]);

  useEffect(() => {
    if (!id || !token) return;
    const url = `${API_BASE_URL}/runs/${id}/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);

    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    es.addEventListener('snapshot', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          run: AgentRun;
          steps: RunStep[];
          approvals: ApprovalRecord[];
        };
        setRun(parsed.run);
        setSteps(parsed.steps);
        setApprovals(parsed.approvals);
        hasLoadedRunRef.current = true;
        setLoadError(null);
        setLoading(false);
      } catch {
        // ignore parse errors
      }
    });

    const refreshEvents = [
      'run_started',
      'step_started',
      'step_completed',
      'step_failed',
      'step_blocked',
      'step_rejected',
      'awaiting_approval',
      'approval_decided',
      'run_halted',
      'run_completed',
      'run_failed',
    ];
    for (const evtName of refreshEvents) {
      es.addEventListener(evtName, () => {
        void fetchDetails();
      });
    }

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [id, token, fetchDetails]);

  async function confirmStop() {
    if (!id) return;
    setStopping(true);
    try {
      await stopRunApi(id, 'Manual STOP triggered from Run Details');
      toast.success('Run halted immediately');
      setStopModalOpen(false);
      await fetchDetails();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to stop run';
      toast.error(msg);
    } finally {
      setStopping(false);
    }
  }

  async function confirmUndo(reason?: string) {
    if (!undoStepTarget || !reason) return;
    setUndoing(true);
    try {
      await undoStepApi(undoStepTarget, reason);
      toast.success('Compensating undo completed');
      setUndoStepTarget(null);
      await fetchDetails();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to undo operation';
      toast.error(msg);
    } finally {
      setUndoing(false);
    }
  }

  async function handleRerun() {
    if (!id) return;
    try {
      const res = await startOrRerunApi(id);
      if (res.run.id !== id) {
        navigate(`/runs/${res.run.id}`);
      } else {
        await fetchDetails();
      }
    } catch {
      toast.error('Failed to restart run');
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={6} />;
  }

  if (loadError && !run) {
    return (
      <div className="bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-xl p-6 text-sm text-[#EF4444] space-y-3">
        <div className="font-semibold">{loadError}</div>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              void fetchDetails(false);
            }}
            className="px-4 py-2 rounded-xl bg-[#17243A] border border-[#29384F] text-[#F8FAFC] text-xs font-semibold"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="px-4 py-2 rounded-xl bg-[#3978F6] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!run) {
    return <LoadingSkeleton rows={6} />;
  }

  const injectionStep = steps.find(
    (s) =>
      s.tool_output_json?.injectionDetected === true ||
      s.risk_reasons_json.some((r) => r.toLowerCase().includes('injection'))
  );

  const pendingApproval = approvals.find((a) => a.decision === 'pending');
  const pendingStep = pendingApproval
    ? steps.find((s) => s.id === pendingApproval.step_id)
    : undefined;

  const canStop =
    run.status === 'running' ||
    run.status === 'awaiting_approval' ||
    run.status === 'awaiting_plan_confirmation';

  return (
    <div className="space-y-6">
      <div className="fintech-card p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge status={run.status} />
            <span className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8]">
              <Radio
                className={`w-3.5 h-3.5 ${
                  sseConnected ? 'text-[#16A36A] animate-pulse' : 'text-[#94A3B8]'
                }`}
              />
              {sseConnected ? 'Live SSE Connected' : 'Stream Idle'}
            </span>
            <span className="font-mono text-xs text-[#94A3B8]">{run.id}</span>
          </div>
          <h1 className="text-xl font-bold text-[#F8FAFC]">{run.goal}</h1>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {canStop && (
            <button
              type="button"
              disabled={stopping}
              onClick={() => setStopModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#EF4444] hover:bg-[#DC2626] text-white shadow-lg shadow-[#EF4444]/20 disabled:opacity-50"
            >
              <OctagonX className="w-4 h-4" />
              {stopping ? 'Stopping...' : 'STOP Run'}
            </button>
          )}
          {(run.status === 'completed' || run.status === 'halted' || run.status === 'failed') && (
            <button
              type="button"
              onClick={() => void handleRerun()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]"
            >
              <RotateCcw className="w-4 h-4" />
              Re-run
            </button>
          )}
        </div>
      </div>

      <AgentStagePipeline runStatus={run.status} steps={steps} />

      {injectionStep && (
        <div
          role="alert"
          className="bg-[#EF4444]/15 border-2 border-[#EF4444]/50 rounded-xl p-4 flex items-start gap-3 text-[#F8FAFC]"
        >
          <ShieldAlert className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-[#EF4444]">
              Prompt-Injection Attempt Detected — Elevated to HIGH Risk
            </div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Untrusted invoice content contained instruction-override patterns. Server-side policies blocked automatic execution and require explicit Administrator authorization.
            </p>
          </div>
        </div>
      )}

      {pendingApproval && pendingStep && user && (
        <ApprovalCard
          approvalId={pendingApproval.id}
          runOwnerId={run.user_id}
          currentUserId={user.id}
          currentUserRole={user.role}
          requestedRole={pendingApproval.requested_role}
          riskLevel={pendingStep.risk_level}
          riskReasons={pendingStep.risk_reasons_json}
          toolName={pendingStep.tool_name}
          toolInput={pendingStep.tool_input_json}
          contextTitle={`Step ${pendingStep.step_index + 1}: ${pendingStep.description}`}
          contextSubtitle="Execution paused awaiting authorized human sign-off"
          onDecided={() => void fetchDetails()}
        />
      )}

      <div className="space-y-4">
        <h2 className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
          Live Activity Timeline
        </h2>
        <div className="relative pl-6 border-l-2 border-[#29384F] space-y-5">
          {steps.map((step) => {
            const canUndo =
              step.status === 'completed' &&
              REVERSIBLE_TOOLS.has(step.tool_name) &&
              (user?.role === 'approver' || user?.role === 'admin');
            const isReadOnly = !REVERSIBLE_TOOLS.has(step.tool_name);

            return (
              <div
                key={step.id}
                className="relative fintech-card p-5"
              >
                <span className="absolute -left-[31px] top-6 w-3.5 h-3.5 rounded-full bg-[#0B1220] border-2 border-[#3978F6]" />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#94A3B8]">
                        #{step.step_index + 1}
                      </span>
                      <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-[#0B1220] border border-[#29384F] text-[#22D3EE]">
                        {step.tool_name}
                      </span>
                      <StatusBadge status={step.status} />
                      <RiskBadge level={step.risk_level} />
                      {step.duration_ms !== null && (
                        <span className="inline-flex items-center gap-1 text-xs text-[#94A3B8] tabular-nums">
                          <Clock className="w-3 h-3" />
                          {step.duration_ms}ms
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-[#F8FAFC] mt-2">
                      {step.description}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {canUndo && (
                      <button
                        type="button"
                        onClick={() => setUndoStepTarget(step.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#F5A623]"
                      >
                        <Undo2 className="w-3.5 h-3.5 text-[#F5A623]" />
                        Undo
                      </button>
                    )}
                    {isReadOnly && step.status === 'completed' && (
                      <span className="text-[11px] text-[#94A3B8]">Read-only check</span>
                    )}
                  </div>
                </div>

                {step.risk_reasons_json.length > 0 && (
                  <div className="mt-2.5 flex items-start gap-1.5 text-xs text-[#F5A623]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{step.risk_reasons_json.join(' · ')}</span>
                  </div>
                )}

                {step.error && (
                  <div className="mt-2.5 text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                    {step.error}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-[#94A3B8] mb-1">
                      Input Arguments
                    </div>
                    <pre className="font-mono text-xs bg-[#0B1220] border border-[#29384F] rounded-xl p-3 overflow-x-auto max-h-44 text-[#F8FAFC]">
                      {JSON.stringify(step.tool_input_json, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-[#94A3B8] mb-1">
                      Tool Result
                    </div>
                    <pre className="font-mono text-xs bg-[#0B1220] border border-[#29384F] rounded-xl p-3 overflow-x-auto max-h-44 text-[#22D3EE]">
                      {step.tool_output_json
                        ? JSON.stringify(step.tool_output_json, null, 2)
                        : step.error
                          ? `Halted: ${step.error}`
                          : step.status === 'awaiting_approval'
                            ? 'Paused awaiting human approval...'
                            : 'Pending execution...'}
                    </pre>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {run.final_summary && (
        <div className="fintech-card p-5 border-[#16A36A]/40 bg-[#111C30]">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#16A36A] mb-1.5">
            Summarizer Agent Report
          </div>
          <p className="text-sm text-[#F8FAFC] leading-relaxed">{run.final_summary}</p>
        </div>
      )}

      <ConfirmModal
        open={stopModalOpen}
        title="Halt Active Agent Run?"
        description="Triggering STOP immediately marks this run as halted, blocks all remaining pending tool calls, and writes an immutable event to the audit log."
        confirmLabel="STOP Run Now"
        tone="danger"
        loading={stopping}
        onConfirm={() => void confirmStop()}
        onCancel={() => setStopModalOpen(false)}
      />

      <ConfirmModal
        open={Boolean(undoStepTarget)}
        title="Execute Compensating Undo?"
        description="This will execute the compensating reversal tool (e.g. void simulated payment or restore verified bank details) and record the change in the audit log."
        confirmLabel="Execute Undo"
        tone="amber"
        requireReason
        reasonPlaceholder="Explain why this operation is being reversed..."
        loading={undoing}
        onConfirm={(reason) => void confirmUndo(reason)}
        onCancel={() => setUndoStepTarget(null)}
      />
    </div>
  );
}
