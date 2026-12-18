import { Power, Save, ShieldAlert } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { LoadingSkeleton } from '../components/EmptyState';
import {
  getPolicyApi,
  PolicySettings,
  toggleKillSwitchApi,
  updatePolicyApi,
} from '../services/api';

export function PolicySettingsPage() {
  const [policy, setPolicy] = useState<PolicySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [killConfirmOpen, setKillConfirmOpen] = useState(false);
  const [togglingKill, setTogglingKill] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const res = await getPolicyApi();
        setPolicy(res.policy);
      } catch {
        toast.error('Failed to load policy settings');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!policy) return;
    setSaving(true);
    try {
      const res = await updatePolicyApi({
        low_risk_threshold_usd: Number(policy.low_risk_threshold_usd),
        medium_risk_threshold_usd: Number(policy.medium_risk_threshold_usd),
        duplicate_window_days: Number(policy.duplicate_window_days),
        confidence_threshold: Number(policy.confidence_threshold),
        budget_warning_ratio: Number(policy.budget_warning_ratio),
      });
      setPolicy(res.policy);
      toast.success('Policy thresholds updated');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to save policy settings';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleKillSwitchToggle() {
    if (!policy) return;
    setTogglingKill(true);
    try {
      const res = await toggleKillSwitchApi(!policy.global_kill_switch);
      setPolicy(res.policy);
      setKillConfirmOpen(false);
      toast.success(res.message);
    } catch {
      toast.error('Failed to toggle global kill switch');
    } finally {
      setTogglingKill(false);
    }
  }

  if (loading || !policy) {
    return <LoadingSkeleton rows={4} />;
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">Policy Settings</h1>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Configure deterministic risk thresholds and emergency write-operation controls.
        </p>
      </div>

      <div
        className={`rounded-2xl border-2 p-6 flex flex-wrap items-center justify-between gap-4 ${
          policy.global_kill_switch
            ? 'bg-[#EF4444]/15 border-[#EF4444]/60'
            : 'bg-[#17243A] border-[#29384F]'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`p-2.5 rounded-xl ${
              policy.global_kill_switch
                ? 'bg-[#EF4444] text-white'
                : 'bg-[#111C30] text-[#94A3B8] border border-[#29384F]'
            }`}
          >
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Global Kill Switch</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5 max-w-lg">
              When active, all write operations (payments, bank-detail modifications, notifications, and compensating voids) are blocked immediately while read-only lookups remain available.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setKillConfirmOpen(true)}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold ${
            policy.global_kill_switch
              ? 'bg-[#16A36A] hover:bg-[#15803D] text-white'
              : 'bg-[#EF4444] hover:bg-[#DC2626] text-white'
          }`}
        >
          <Power className="w-4 h-4" />
          {policy.global_kill_switch ? 'Disable Kill Switch' : 'Enable Kill Switch'}
        </button>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="fintech-card p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Low-Risk Threshold (USD)
            </label>
            <input
              type="number"
              min="1"
              value={policy.low_risk_threshold_usd}
              onChange={(e) =>
                setPolicy({ ...policy, low_risk_threshold_usd: Number(e.target.value) })
              }
              className="w-full fintech-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Medium-Risk Threshold (USD)
            </label>
            <input
              type="number"
              min="2"
              value={policy.medium_risk_threshold_usd}
              onChange={(e) =>
                setPolicy({ ...policy, medium_risk_threshold_usd: Number(e.target.value) })
              }
              className="w-full fintech-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Duplicate Detection Window (Days)
            </label>
            <input
              type="number"
              min="1"
              max="365"
              value={policy.duplicate_window_days}
              onChange={(e) =>
                setPolicy({ ...policy, duplicate_window_days: Number(e.target.value) })
              }
              className="w-full fintech-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Minimum Model Confidence (0–1)
            </label>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={policy.confidence_threshold}
              onChange={(e) =>
                setPolicy({ ...policy, confidence_threshold: Number(e.target.value) })
              }
              className="w-full fintech-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Budget Warning Ratio (0.1–1.0)
            </label>
            <input
              type="number"
              step="0.05"
              min="0.1"
              max="1"
              value={policy.budget_warning_ratio}
              onChange={(e) =>
                setPolicy({ ...policy, budget_warning_ratio: Number(e.target.value) })
              }
              className="w-full fintech-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Policy Thresholds'}
        </button>
      </form>

      <ConfirmModal
        open={killConfirmOpen}
        title={
          policy.global_kill_switch
            ? 'Disable Global Kill Switch?'
            : 'Activate Global Kill Switch?'
        }
        description={
          policy.global_kill_switch
            ? 'Disabling the kill switch restores normal policy-gated write execution.'
            : 'Activating the kill switch immediately blocks ALL financial write operations across the entire platform.'
        }
        confirmLabel={policy.global_kill_switch ? 'Disable Kill Switch' : 'Enable Kill Switch'}
        tone={policy.global_kill_switch ? 'blue' : 'danger'}
        loading={togglingKill}
        onConfirm={() => void handleKillSwitchToggle()}
        onCancel={() => setKillConfirmOpen(false)}
      />
    </div>
  );
}
