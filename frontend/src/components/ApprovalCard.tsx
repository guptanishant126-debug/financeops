import { Check, Edit3, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { decideApprovalApi, UserRole } from '../services/api';
import { RiskBadge } from './RiskBadge';

interface ApprovalCardProps {
  approvalId: string;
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
  onDecided: () => void;
}

export function ApprovalCard({
  approvalId,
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
  onDecided,
}: ApprovalCardProps) {
  const [comment, setComment] = useState('');
  const [editing, setEditing] = useState(false);
  const [editedJson, setEditedJson] = useState(() => JSON.stringify(toolInput, null, 2));
  const [submitting, setSubmitting] = useState(false);

  const isSelfRun = runOwnerId === currentUserId;
  const hasRolePermission =
    riskLevel === 'HIGH'
      ? currentUserRole === 'admin'
      : currentUserRole === 'approver' || currentUserRole === 'admin';
  const canAct = !isSelfRun && hasRolePermission;

  async function submitDecision(decision: 'approved' | 'rejected' | 'edited_approved') {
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

  return (
    <div className="bg-white border-2 border-amber-300 rounded-xl p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <RiskBadge level={riskLevel} />
            <span className="text-xs font-medium text-slate-500">
              Requires <strong className="text-slate-800">{requestedRole}</strong> approval
            </span>
          </div>
          {contextTitle && (
            <h3 className="text-base font-semibold text-slate-900 mt-2">{contextTitle}</h3>
          )}
          {contextSubtitle && (
            <p className="text-xs text-slate-500 mt-0.5">{contextSubtitle}</p>
          )}
        </div>
        <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-slate-100 text-slate-800">
          {toolName}
        </span>
      </div>

      {riskReasons.length > 0 && (
        <ul className="mt-3 space-y-1 bg-amber-50/70 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
          {riskReasons.map((reason, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-medium text-slate-600">Proposed Tool Input</span>
          {canAct && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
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
            className="w-full font-mono text-xs bg-slate-900 text-slate-100 rounded-lg p-3 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        ) : (
          <pre className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto text-slate-800">
            {JSON.stringify(toolInput, null, 2)}
          </pre>
        )}
      </div>

      {isSelfRun && (
        <div className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          Separation of duties: You cannot approve or reject your own run.
        </div>
      )}
      {!isSelfRun && !hasRolePermission && (
        <div className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          Your role ({currentUserRole}) cannot decide {riskLevel}-risk approvals. An{' '}
          <strong>{requestedRole}</strong> is required.
        </div>
      )}

      {canAct && (
        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Decision note (required when rejecting)..."
            className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          <div className="flex flex-wrap gap-2">
            {editing ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitDecision('edited_approved')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                Save Edit & Approve
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitDecision('approved')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                Approve
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitDecision('rejected')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
              Reject
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
