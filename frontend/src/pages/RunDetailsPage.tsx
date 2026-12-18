import {
  AlertTriangle,
  Clock,
  OctagonX,
  Radio,
  RotateCcw,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate, useParams } from 'react-router-dom';
import { ApprovalCard } from '../components/ApprovalCard';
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
  const { user, token } = useAuth();

  const [run, setRun] = useState<AgentRun | null>(null);
  const [steps, setSteps] = useState<RunStep[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [undoingStepId, setUndoingStepId] = useState<string | null>(null);

  const fetchDetails = useCallback(async () => {
    if (!id) return;
    try {
      const data = await getRunDetailsApi(id);
      setRun(data.run);
      setSteps(data.steps);
      setApprovals(data.approvals);
      setLoadError(null);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to load run details';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchDetails();
  }, [fetchDetails]);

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

  async function handleStop() {
    if (!id) return;
    setStopping(true);
    try {
      await stopRunApi(id, 'Manual STOP triggered from Run Details');
      toast.success('Run halted immediately');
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

  async function handleUndo(stepId: string) {
    const reason = window.prompt('Enter reason for compensating undo action:');
    if (!reason || reason.trim().length < 3) return;
    setUndoingStepId(stepId);
    try {
      await undoStepApi(stepId, reason.trim());
      toast.success('Compensating undo completed');
      await fetchDetails();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to undo operation';
      toast.error(msg);
    } finally {
      setUndoingStepId(null);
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

  if (loadError || !run) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-sm text-rose-800 space-y-3">
        <div className="font-semibold">{loadError || 'Run not found'}</div>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
        >
          Back to Dashboard
        </button>
      </div>
    );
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
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge status={run.status} />
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <Radio
                className={`w-3.5 h-3.5 ${sseConnected ? 'text-emerald-500' : 'text-slate-400'}`}
              />
              {sseConnected ? 'Live SSE Stream' : 'Stream Idle'}
            </span>
            <span className="font-mono text-xs text-slate-400">{run.id}</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">{run.goal}</h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {canStop && (
            <button
              type="button"
              disabled={stopping}
              onClick={() => void handleStop()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <OctagonX className="w-4 h-4" />
              {stopping ? 'Stopping...' : 'STOP Run'}
            </button>
          )}
          {(run.status === 'completed' || run.status === 'halted' || run.status === 'failed') && (
            <button
              type="button"
              onClick={() => void handleRerun()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            >
              <RotateCcw className="w-4 h-4" />
              Re-run
            </button>
          )}
        </div>
      </div>

      {injectionStep && (
        <div
          role="alert"
          className="bg-rose-50 border-2 border-rose-300 rounded-xl p-4 flex items-start gap-3 text-rose-900"
        >
          <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold">
              Prompt-Injection Attempt Detected — Elevated to HIGH Risk
            </div>
            <p className="text-xs mt-1">
              Untrusted invoice text contained instruction-override patterns. Server-side deterministic
              policies blocked automatic execution and require explicit Administrator authorization.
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
          contextSubtitle="Agent execution paused awaiting authorized human decision"
          onDecided={() => void fetchDetails()}
        />
      )}

      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 uppercase tracking-wider">
          Execution Timeline
        </h2>
        <div className="relative pl-6 border-l-2 border-slate-200 space-y-5">
          {steps.map((step) => {
            const canUndo =
              step.status === 'completed' &&
              REVERSIBLE_TOOLS.has(step.tool_name) &&
              (user?.role === 'approver' || user?.role === 'admin');
            const isReadOnly = !REVERSIBLE_TOOLS.has(step.tool_name);

            return (
              <div
                key={step.id}
                className="relative bg-white border border-slate-200 rounded-xl p-5 shadow-sm"
              >
                <span className="absolute -left-[31px] top-6 w-3.5 h-3.5 rounded-full bg-white border-2 border-slate-400" />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-400">
                        #{step.step_index + 1}
                      </span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                        {step.tool_name}
                      </span>
                      <StatusBadge status={step.status} />
                      <RiskBadge level={step.risk_level} />
                      {step.duration_ms !== null && (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {step.duration_ms}ms
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1.5">
                      {step.description}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {canUndo && (
                      <button
                        type="button"
                        disabled={undoingStepId === step.id}
                        onClick={() => void handleUndo(step.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        Undo
                      </button>
                    )}
                    {isReadOnly && step.status === 'completed' && (
                      <span className="text-[11px] text-slate-400">Read-only (no undo needed)</span>
                    )}
                  </div>
                </div>

                {step.risk_reasons_json.length > 0 && (
                  <div className="mt-2.5 flex items-start gap-1.5 text-xs text-slate-600">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{step.risk_reasons_json.join(' · ')}</span>
                  </div>
                )}

                {step.error && (
                  <div className="mt-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {step.error}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-slate-500 mb-1">
                      Input Arguments
                    </div>
                    <pre className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5 overflow-x-auto max-h-40">
                      {JSON.stringify(step.tool_input_json, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-slate-500 mb-1">
                      Tool Output
                    </div>
                    <pre className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5 overflow-x-auto max-h-40">
                      {step.tool_output_json
                        ? JSON.stringify(step.tool_output_json, null, 2)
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
        <div className="bg-slate-900 text-slate-100 rounded-xl p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1">
            Summarizer Agent Report
          </div>
          <p className="text-sm leading-relaxed">{run.final_summary}</p>
        </div>
      )}
    </div>
  );
}
