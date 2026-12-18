import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: 'danger' | 'amber' | 'blue';
  requireReason?: boolean;
  reasonPlaceholder?: string;
  loading?: boolean;
  onConfirm: (reason?: string) => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'danger',
  requireReason = false,
  reasonPlaceholder = 'Enter reason (minimum 3 characters)...',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const [reason, setReason] = useState('');

  if (!open) return null;

  const toneStyles = {
    danger: {
      iconBg: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/30',
      btn: 'bg-[#EF4444] hover:bg-[#DC2626] text-white',
    },
    amber: {
      iconBg: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
      btn: 'bg-[#F5A623] hover:bg-[#D97706] text-[#0B1220]',
    },
    blue: {
      iconBg: 'bg-[#3978F6]/15 text-[#3978F6] border-[#3978F6]/30',
      btn: 'bg-[#3978F6] hover:bg-[#2563EB] text-white',
    },
  }[tone];

  const canConfirm = !requireReason || reason.trim().length >= 3;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1220]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-[#17243A] border border-[#29384F] rounded-2xl shadow-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`p-2.5 rounded-xl border ${toneStyles.iconBg}`}>
              {tone === 'danger' ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F8FAFC]">{title}</h3>
              <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#94A3B8] hover:text-[#F8FAFC] p-1"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {requireReason && (
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Audit Reason (Required)
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="w-full fintech-input px-3 py-2 text-sm"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-[#111C30] text-[#94A3B8] border border-[#29384F] hover:text-[#F8FAFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || !canConfirm}
            onClick={() => void onConfirm(requireReason ? reason.trim() : undefined)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 ${toneStyles.btn}`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
