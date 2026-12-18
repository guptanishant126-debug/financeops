import { ArrowUpRight, Check, Edit3, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { decideApprovalApi, UserRole } from '../services/api';
import { ConfirmModal } from './ConfirmModal';
import { RiskBadge } from './RiskBadge';

interface ApprovalCardProps {
  approvalId: string;
  runId?: string;
  runOwnerId: string;
  currentUserId: string;
  currentUserRole: UserRole;
  requestedRole: 'approver' | 'admin';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  riskReasons: string[];
  toolName: string;
  toolInput: Record<string, unknown>;
  contextTitle?: string;
  contextSubtitle?: string;
  requesterName?: string;
  submittedAt?: string;
  onDecided: () => void;
}

export function ApprovalCard({
  approvalId,
  runId,
  runOwnerId,
  currentUserId,
  currentUserRole,
  requestedRole,
  riskLevel,
  riskReasons,
  toolName,
  toolInput,
  contextTitle,
  contextSubtitle,
  requesterName,
  submittedAt,
  onDecided,
}: ApprovalCardProps) {
  const [comment, setComment] = useState('');
  const [editing, setEditing] = useState(false);
  const [editedJson, setEditedJson] = useState(() => JSON.stringify(toolInput, null, 2));
  const [submitting, setSubmitting] = useState(false);
  const [highRiskConfirmOpen, setHighRiskConfirmOpen] = useState<'approved' | 'edited_approved' | null>(
    null
  );

  const isSelfRun = runOwnerId === currentUserId;
  const hasRolePermission =
    riskLevel === 'HIGH'
      ? currentUserRole === 'admin'
      : currentUserRole === 'approver' || currentUserRole === 'admin';
  const canAct = !isSelfRun && hasRolePermission;

  const amountVal =
    typeof toolInput.amount === 'number'
      ? `${String(toolInput.currency || 'USD')} ${toolInput.amount.toLocaleString()}`
      : typeof toolInput.amountUsd === 'number'
        ? `USD ${toolInput.amountUsd.toLocaleString()}`
        : null;

  const invoiceIdVal =
    typeof toolInput.invoiceId === 'string' ? `${toolInput.invoiceId.slice(0, 8)}…` : null;

  async function executeDecision(decision: 'approved' | 'rejected' | 'edited_approved') {
    if (decision === 'rejected' && !comment.trim()) {
      toast.error('Please enter a comment explaining the rejection');
      return;
    }

    let parsedEdited: Record<string, unknown> | undefined;
    if (decision === 'edited_approved') {
      try {
        parsedEdited = JSON.parse(editedJson) as Record<string, unknown>;
      } catch {
        toast.error('Edited input must be valid JSON');
        return;
      }
    }

    setSubmitting(true);
    try {
      await decideApprovalApi(approvalId, {
        decision,
        comment: comment.trim() || undefined,
        editedInput: parsedEdited,
      });
      toast.success(
        decision === 'rejected'
          ? 'Operation rejected and halted safely'
          : 'Approval recorded; resuming agent run'
      );
      setHighRiskConfirmOpen(null);
      onDecided();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to submit decision';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function handleApproveClick(decision: 'approved' | 'edited_approved') {
    if (riskLevel === 'HIGH') {
      setHighRiskConfirmOpen(decision);
      return;
    }
    void executeDecision(decision);
  }

  return (
    <div
      className={`rounded-2xl p-5 bg-[#17243A] border-2 shadow-lg transition ${
        riskLevel === 'HIGH' ? 'border-[#EF4444]/70' : 'border-[#F5A623]/60'
      }`}
    >
      {riskLevel === 'HIGH' && (
        <div className="mb-4 px-3.5 py-2 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 flex items-center gap-2 text-xs font-bold text-[#EF4444]">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          HIGH-RISK ACTION WARNING — Administrator Sign-Off Required
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge level={riskLevel} />
            <span className="text-xs text-[#94A3B8]">
              Requires <strong className="text-[#F8FAFC] uppercase">{requestedRole}</strong>
            </span>
            {amountVal && (
              <span className="text-xs font-bold text-[#22D3EE] bg-[#0B1220] border border-[#29384F] px-2.5 py-0.5 rounded-full tabular-nums">
                {amountVal}
              </span>
            )}
            {invoiceIdVal && (
              <span className="font-mono text-[11px] text-[#94A3B8]">Inv {invoiceIdVal}</span>
            )}
          </div>
          {contextTitle && (
            <h3 className="text-base font-semibold text-[#F8FAFC] mt-2">{contextTitle}</h3>
          )}
          {contextSubtitle && (
            <p className="text-xs text-[#94A3B8] mt-0.5">{contextSubtitle}</p>
          )}
          {(requesterName || submittedAt) && (
            <div className="text-[11px] text-[#94A3B8] mt-1">
              {requesterName && <span>Requester: {requesterName}</span>}
              {requesterName && submittedAt && <span> · </span>}
              {submittedAt && <span>Submitted {new Date(submittedAt).toLocaleString()}</span>}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs px-2.5 py-1 rounded-lg bg-[#0B1220] border border-[#29384F] text-[#22D3EE]">
            {toolName}
          </span>
          {runId && (
            <Link
              to={`/runs/${runId}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]"
            >
              View Details
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {riskReasons.length > 0 && (
        <ul className="mt-3 space-y-1.5 bg-[#111C30] border border-[#29384F] rounded-xl p-3 text-xs text-[#F5A623]">
          {riskReasons.map((reason, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-medium text-[#94A3B8]">Proposed Tool Input</span>
          {canAct && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#3978F6] hover:text-[#22D3EE]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {editing ? 'Cancel Edit' : 'Edit Parameters'}
            </button>
          )}
        </div>
        {editing ? (
          <textarea
            value={editedJson}
            onChange={(e) => setEditedJson(e.target.value)}
            rows={5}
            aria-label="Edited tool input JSON"
            className="w-full font-mono text-xs bg-[#0B1220] text-[#F8FAFC] rounded-xl p-3 border border-[#3978F6] focus:outline-none"
          />
        ) : (
          <pre className="font-mono text-xs bg-[#0B1220] border border-[#29384F] rounded-xl p-3 overflow-x-auto text-[#F8FAFC]">
            {JSON.stringify(toolInput, null, 2)}
          </pre>
        )}
      </div>

      {isSelfRun && (
        <div className="mt-3 text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-3 py-2">
          Separation of duties: You cannot approve or reject your own run.
        </div>
      )}
      {!isSelfRun && !hasRolePermission && (
        <div className="mt-3 text-xs text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-3 py-2">
          Your role ({currentUserRole}) cannot decide {riskLevel}-risk approvals. An{' '}
          <strong className="uppercase">{requestedRole}</strong> is required.
        </div>
      )}

      {canAct && (
        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Decision comment (required when rejecting)..."
            className="w-full fintech-input px-3.5 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-2.5">
            {editing ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleApproveClick('edited_approved')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#8B5CF6] hover:bg-[#7C3AED] text-white disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                Save Edit & Approve
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleApproveClick('approved')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#16A36A] hover:bg-[#15803D] text-white disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                Approve
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void executeDecision('rejected')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#EF4444] hover:bg-[#DC2626] text-white disabled:opacity-50"
            >
              <X className="w-4 h-4" />
              Reject
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={highRiskConfirmOpen !== null}
        title="Confirm HIGH-Risk Authorization"
        description={`You are about to authorize a HIGH-risk operation (${toolName}). Confirm only if you have independently verified the vendor, invoice, and risk warnings.`}
        confirmLabel="Authorize HIGH-Risk Action"
        tone="danger"
        loading={submitting}
        onConfirm={() => {
          if (highRiskConfirmOpen) void executeDecision(highRiskConfirmOpen);
        }}
        onCancel={() => setHighRiskConfirmOpen(null)}
      />
    </div>
  );
}
