import { Download, FileText, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import {
  AuditEvent,
  AuditVerification,
  exportAuditCsvApi,
  listAuditApi,
  verifyAuditApi,
} from '../services/api';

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
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Immutable Audit Log
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            SHA-256 hash-chained append-only ledger of all agent and human decisions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerifyChain()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            {verifying ? 'Verifying...' : 'Verify Hash Chain'}
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {verification && (
        <div
          className={`rounded-xl p-4 border flex items-center gap-3 text-sm ${
            verification.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {verification.valid ? (
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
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

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, event type, or payload..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Event Type</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Run ID</th>
                <th className="px-4 py-3">SHA-256 Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {new Date(ev.ts).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                    {ev.event_type}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 mr-1.5">
                      {ev.actor_type}
                    </span>
                    <span className="font-mono">{ev.actor_id.slice(0, 12)}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">
                    {ev.run_id ? ev.run_id.slice(0, 8) : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-emerald-700">
                    {ev.hash.slice(0, 16)}…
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
