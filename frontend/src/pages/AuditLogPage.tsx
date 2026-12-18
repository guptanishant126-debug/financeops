import { Download, FileText, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { RiskBadge } from '../components/RiskBadge';
import {
  AuditEvent,
  AuditVerification,
  exportAuditCsvApi,
  listAuditApi,
  RiskLevel,
  verifyAuditApi,
} from '../services/api';

function deriveAuditRisk(ev: AuditEvent): RiskLevel {
  if (
    ev.event_type === 'malicious_invoice_uploaded' ||
    ev.event_type === 'kill_switch_toggled' ||
    ev.event_type === 'run_halted'
  ) {
    return 'HIGH';
  }
  if (
    ev.event_type === 'approval_decided' ||
    ev.event_type === 'step_undone' ||
    ev.event_type === 'policy_updated' ||
    ev.event_type === 'tool_failed'
  ) {
    return 'MEDIUM';
  }
  return 'LOW';
}

function summarizeAuditResult(ev: AuditEvent): string {
  const payload = ev.payload_json || {};
  if (typeof payload.decision === 'string') return `Decision: ${payload.decision}`;
  if (typeof payload.error === 'string') return payload.error;
  if (payload.injectionDetected === true) return 'Injection flagged';
  if (payload.success === true) return 'Executed cleanly';
  if (typeof payload.enabled === 'boolean') {
    return payload.enabled ? 'Kill switch enabled' : 'Kill switch disabled';
  }
  return 'Recorded';
}

export function AuditLogPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [verification, setVerification] = useState<AuditVerification | null>(null);
  const [search, setSearch] = useState('');
  const [eventType, setEventType] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);

  const loadAudit = useCallback(async () => {
    try {
      const res = await listAuditApi({
        search: search.trim() || undefined,
        eventType: eventType || undefined,
      });
      setEvents(res.events);
    } catch {
      toast.error('Failed to load audit log');
    } finally {
      setLoading(false);
    }
  }, [search, eventType]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  async function handleVerifyChain() {
    setVerifying(true);
    try {
      const result = await verifyAuditApi();
      setVerification(result);
      if (result.valid) {
        toast.success(`Hash chain verified (${result.totalEntries} entries intact)`);
      } else {
        toast.error(`Tampering detected at entry ${result.brokenAtId}`);
      }
    } catch {
      toast.error('Verification request failed');
    } finally {
      setVerifying(false);
    }
  }

  async function handleExportCsv() {
    try {
      const blob = await exportAuditCsvApi({
        eventType: eventType || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'finance-ops-audit-log.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('CSV export failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">
            Immutable Audit Logs
          </h1>
          <p className="text-sm text-[#94A3B8] mt-0.5">
            SHA-256 hash-chained append-only ledger of all agent, user, and policy events.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerifyChain()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {verifying ? 'Verifying...' : 'Verify Hash Chain'}
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-[#17243A] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]"
          >
            <Download className="w-4 h-4 text-[#22D3EE]" />
            Export CSV
          </button>
        </div>
      </div>

      {verification && (
        <div
          className={`rounded-xl p-4 border flex items-center gap-3 text-sm ${
            verification.valid
              ? 'bg-[#16A36A]/15 border-[#16A36A]/40 text-[#F8FAFC]'
              : 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
          }`}
        >
          {verification.valid ? (
            <ShieldCheck className="w-5 h-5 text-[#16A36A] shrink-0" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-[#EF4444] shrink-0" />
          )}
          <div>
            {verification.valid ? (
              <span>
                <strong>Chain Integrity Verified:</strong> All{' '}
                <strong>{verification.totalEntries}</strong> audit entries match their SHA-256
                previous-hash chain.
              </span>
            ) : (
              <span>
                <strong>Integrity Failure:</strong> {verification.reason}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="fintech-card p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, event type, or payload..."
            className="w-full fintech-input pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          className="fintech-input px-3 py-2 text-sm"
        >
          <option value="">All event types</option>
          <option value="run_created">run_created</option>
          <option value="tool_executed">tool_executed</option>
          <option value="tool_failed">tool_failed</option>
          <option value="approval_decided">approval_decided</option>
          <option value="run_halted">run_halted</option>
          <option value="step_undone">step_undone</option>
          <option value="policy_updated">policy_updated</option>
          <option value="kill_switch_toggled">kill_switch_toggled</option>
          <option value="malicious_invoice_uploaded">malicious_invoice_uploaded</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="No audit events match"
          description="Try clearing your search filters or execute an agent run to generate audit trail entries."
        />
      ) : (
        <div className="fintech-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#111C30] text-[11px] uppercase tracking-wider text-[#94A3B8] border-b border-[#29384F]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">User / Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Agent Run ID</th>
                <th className="px-4 py-3">Risk Level</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3">Hash Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#29384F]">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#111C30]/60 transition-colors">
                  <td className="px-4 py-3 text-xs text-[#94A3B8] tabular-nums whitespace-nowrap">
                    {new Date(ev.ts).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#F8FAFC]">
                    <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#0B1220] border border-[#29384F] text-[#22D3EE] mr-1.5">
                      {ev.actor_type}
                    </span>
                    <span className="font-mono">{ev.actor_id.slice(0, 12)}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#F8FAFC]">
                    {ev.event_type}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {ev.run_id ? (
                      <Link to={`/runs/${ev.run_id}`} className="text-[#3978F6] hover:underline">
                        {ev.run_id.slice(0, 8)}…
                      </Link>
                    ) : (
                      <span className="text-[#94A3B8]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <RiskBadge level={deriveAuditRisk(ev)} />
                  </td>
                  <td className="px-4 py-3 text-xs text-[#94A3B8] max-w-xs truncate">
                    {summarizeAuditResult(ev)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#16A36A] whitespace-nowrap">
                    {ev.hash.slice(0, 12)}… · Chained
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
