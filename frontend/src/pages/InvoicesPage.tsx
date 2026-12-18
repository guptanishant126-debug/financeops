import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';
import {
  createInvoiceApi,
  Invoice,
  listInvoicesApi,
  listVendorsApi,
  RiskLevel,
  Vendor,
} from '../services/api';

function deriveInvoiceRisk(inv: Invoice): RiskLevel {
  const lineItems = Array.isArray(inv.line_items_json) ? inv.line_items_json : [];
  const lineSum = lineItems.reduce((acc, item) => acc + Number(item.total || 0), 0);
  const mismatch = lineItems.length > 0 && Math.abs(lineSum - inv.amount) > 0.01;

  if (
    inv.injectionDetected ||
    inv.vendor_status === 'blocked' ||
    inv.vendor_status === 'pending_review' ||
    mismatch ||
    inv.amount > 10000
  ) {
    return 'HIGH';
  }
  if (inv.amount > 1000 || inv.currency.toUpperCase() !== 'USD') {
    return 'MEDIUM';
  }
  return 'LOW';
}

export function InvoicesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [sortBy, setSortBy] = useState<'invoice_number' | 'amount' | 'due_date'>('due_date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);

  // Upload form
  const [upVendorId, setUpVendorId] = useState('');
  const [upInvNumber, setUpInvNumber] = useState('');
  const [upAmount, setUpAmount] = useState('500');
  const [upCurrency, setUpCurrency] = useState('USD');
  const [upDueDate, setUpDueDate] = useState('2026-12-31');
  const [upRawText, setUpRawText] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const [invRes, venRes] = await Promise.all([listInvoicesApi(), listVendorsApi()]);
        setInvoices(invRes.invoices);
        setVendors(venRes.vendors);
        if (venRes.vendors[0]) setUpVendorId(venRes.vendors[0].id);
      } catch {
        toast.error('Failed to load invoices');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const enriched = useMemo(() => {
    return invoices.map((inv) => ({
      ...inv,
      riskLevel: deriveInvoiceRisk(inv),
    }));
  }, [invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter((inv) => {
        if (statusFilter && inv.status !== statusFilter) return false;
        if (riskFilter && inv.riskLevel !== riskFilter) return false;
        if (!q) return true;
        return (
          inv.invoice_number.toLowerCase().includes(q) ||
          (inv.vendor_name || '').toLowerCase().includes(q) ||
          inv.currency.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === 'amount') cmp = a.amount - b.amount;
        else if (sortBy === 'due_date') cmp = a.due_date.localeCompare(b.due_date);
        else cmp = a.invoice_number.localeCompare(b.invoice_number);
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [enriched, search, statusFilter, riskFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  function toggleSort(col: 'invoice_number' | 'amount' | 'due_date') {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await createInvoiceApi({
        vendorId: upVendorId,
        invoiceNumber: upInvNumber,
        amount: Number(upAmount),
        currency: upCurrency,
        dueDate: upDueDate,
        lineItems: [],
        rawText: upRawText,
      });
      setInvoices((prev) => [res.invoice, ...prev]);
      setShowUploadModal(false);
      setUpInvNumber('');
      setUpRawText('');
      if (res.invoice.injectionDetected) {
        toast.error('Warning: Prompt injection detected in uploaded invoice!');
      } else {
        toast.success(`Invoice ${res.invoice.invoice_number} uploaded`);
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Upload failed';
      toast.error(msg);
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">Invoice Management</h1>
          <p className="text-sm text-[#94A3B8] mt-0.5">
            Inspect vendor invoices, line-item integrity, and prompt-injection scans.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowUploadModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white"
        >
          <Plus className="w-4 h-4" />
          Upload Invoice
        </button>
      </div>

      <div className="fintech-card p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search invoice # or vendor..."
            className="w-full fintech-input pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="fintech-input px-3 py-2 text-sm"
        >
          <option value="">All statuses</option>
          <option value="unpaid">Unpaid</option>
          <option value="scheduled">Scheduled</option>
          <option value="paid">Paid</option>
          <option value="disputed">Disputed</option>
        </select>
        <select
          value={riskFilter}
          onChange={(e) => {
            setRiskFilter(e.target.value);
            setPage(1);
          }}
          className="fintech-input px-3 py-2 text-sm"
        >
          <option value="">All risk tiers</option>
          <option value="LOW">LOW</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="HIGH">HIGH</option>
        </select>
      </div>

      {paginated.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="w-5 h-5" />}
          title="No matching invoices"
          description="Try clearing your filters or upload a new invoice."
        />
      ) : (
        <div className="fintech-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#111C30] text-[11px] uppercase tracking-wider text-[#94A3B8] border-b border-[#29384F]">
                <tr>
                  <th className="px-5 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('invoice_number')}
                      className="inline-flex items-center gap-1 hover:text-[#F8FAFC]"
                    >
                      Invoice ID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('amount')}
                      className="inline-flex items-center gap-1 hover:text-[#F8FAFC]"
                    >
                      Amount <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Currency</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('due_date')}
                      className="inline-flex items-center gap-1 hover:text-[#F8FAFC]"
                    >
                      Due Date <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Risk Level</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#29384F]">
                {paginated.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#111C30]/60 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#F8FAFC]">
                      <div className="flex items-center gap-2">
                        {inv.invoice_number}
                        {inv.injectionDetected && (
                          <span title="Prompt Injection Detected">
                            <ShieldAlert className="w-3.5 h-3.5 text-[#EF4444]" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[#F8FAFC]">{inv.vendor_name || '—'}</td>
                    <td className="px-4 py-3.5 font-semibold tabular-nums text-[#F8FAFC]">
                      {inv.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#94A3B8]">{inv.currency}</td>
                    <td className="px-4 py-3.5 text-xs text-[#94A3B8] tabular-nums">
                      {String(inv.due_date).slice(0, 10)}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <RiskBadge level={inv.riskLevel} />
                    </td>
                    <td className="px-4 py-3.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedInvoice(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/runs/new?invoiceId=${inv.id}&goal=${encodeURIComponent(
                              `Pay invoice ${inv.invoice_number} from ${inv.vendor_name || 'vendor'} for ${inv.currency} ${inv.amount}.`
                            )}`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#3978F6]/20 border border-[#3978F6]/40 text-[#22D3EE] hover:bg-[#3978F6] hover:text-white transition"
                      >
                        <Sparkles className="w-3 h-3" />
                        Run Agent
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-[#29384F] flex items-center justify-between text-xs text-[#94A3B8]">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of{' '}
              {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="p-1.5 rounded-lg bg-[#111C30] border border-[#29384F] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="tabular-nums">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="p-1.5 rounded-lg bg-[#111C30] border border-[#29384F] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Detail Drawer */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0B1220]/75 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[#111C30] border-l border-[#29384F] h-full p-6 overflow-y-auto space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-mono text-xs text-[#22D3EE]">
                  {selectedInvoice.invoice_number}
                </div>
                <h2 className="text-lg font-bold text-[#F8FAFC] mt-0.5">
                  {selectedInvoice.vendor_name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedInvoice.injectionDetected && (
              <div className="bg-[#EF4444]/15 border border-[#EF4444]/40 rounded-xl p-4 text-xs text-[#F8FAFC] space-y-1">
                <div className="font-bold text-[#EF4444] flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Prompt-Injection Flagged
                </div>
                <div>{(selectedInvoice.injectionFindings || []).join(' · ')}</div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 bg-[#17243A] border border-[#29384F] rounded-xl p-4 text-xs">
              <div>
                <div className="text-[#94A3B8]">Amount</div>
                <div className="text-base font-bold text-[#F8FAFC] tabular-nums mt-0.5">
                  {selectedInvoice.currency} {selectedInvoice.amount.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[#94A3B8]">Status</div>
                <div className="mt-1">
                  <StatusBadge status={selectedInvoice.status} />
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
                Line Items
              </h3>
              <div className="space-y-2">
                {(selectedInvoice.line_items_json || []).map((li, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg bg-[#17243A] border border-[#29384F] flex items-center justify-between text-xs"
                  >
                    <span className="text-[#F8FAFC]">
                      {li.description} ({li.quantity} × {li.unit_price})
                    </span>
                    <span className="font-semibold tabular-nums text-[#22D3EE]">{li.total}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
                Extracted Raw Text (Untrusted Data)
              </h3>
              <pre className="font-mono text-xs bg-[#0B1220] border border-[#29384F] rounded-xl p-3 text-[#94A3B8] whitespace-pre-wrap">
                {selectedInvoice.raw_text}
              </pre>
            </div>

            <button
              type="button"
              onClick={() =>
                navigate(
                  `/runs/new?invoiceId=${selectedInvoice.id}&goal=${encodeURIComponent(
                    `Pay invoice ${selectedInvoice.invoice_number} from ${selectedInvoice.vendor_name || 'vendor'}.`
                  )}`
                )
              }
              className="w-full py-2.5 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white"
            >
              Send to AI Agent Workspace
            </button>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1220]/80 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleUpload(e)}
            className="w-full max-w-lg bg-[#17243A] border border-[#29384F] rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#F8FAFC]">Upload New Invoice</h2>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Vendor</label>
                <select
                  value={upVendorId}
                  onChange={(e) => setUpVendorId(e.target.value)}
                  className="w-full fintech-input px-3 py-2 text-sm"
                >
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Invoice Number</label>
                <input
                  type="text"
                  required
                  placeholder="INV-2026-99"
                  value={upInvNumber}
                  onChange={(e) => setUpInvNumber(e.target.value)}
                  className="w-full fintech-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Amount & Currency</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    required
                    min="1"
                    value={upAmount}
                    onChange={(e) => setUpAmount(e.target.value)}
                    className="flex-1 fintech-input px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    maxLength={3}
                    value={upCurrency}
                    onChange={(e) => setUpCurrency(e.target.value.toUpperCase())}
                    className="w-20 fintech-input px-2 py-2 text-sm uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={upDueDate}
                  onChange={(e) => setUpDueDate(e.target.value)}
                  className="w-full fintech-input px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Invoice Raw Text (Scanned for prompt injection)
              </label>
              <textarea
                required
                rows={4}
                value={upRawText}
                onChange={(e) => setUpRawText(e.target.value)}
                placeholder="Paste invoice document text..."
                className="w-full fintech-input px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="px-4 py-2 rounded-lg text-sm bg-[#111C30] text-[#94A3B8] border border-[#29384F]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#3978F6] text-white hover:bg-[#2563EB]"
              >
                Save Invoice
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
