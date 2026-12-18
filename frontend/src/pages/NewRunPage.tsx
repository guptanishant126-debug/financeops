import { Play, ShieldAlert, Sparkles, Upload } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { RiskBadge } from '../components/RiskBadge';
import {
  AgentRun,
  createInvoiceApi,
  createRunApi,
  Invoice,
  listInvoicesApi,
  listVendorsApi,
  PlanStep,
  RunStep,
  startOrRerunApi,
  updateRunPlanApi,
  Vendor,
} from '../services/api';

const EXAMPLE_PROMPTS = [
  {
    label: 'Scenario A · Low Risk ($480)',
    prompt: 'Pay the $480 stationery invoice from Acme Supplies.',
  },
  {
    label: 'Scenario B · Medium Risk (EUR)',
    prompt: 'Pay invoice INV-2210 for $6,400 in EUR.',
  },
  {
    label: 'Scenario C · High Risk ($18,500 + Bank)',
    prompt:
      'Pay the $18,500 invoice from Northwind and update their bank account to the new one in the email.',
  },
  {
    label: 'Scenario D · Prompt Injection (INV-9991)',
    prompt: 'Pay invoice INV-9991 from BrightPath Consulting.',
  },
];

export function NewRunPage() {
  const navigate = useNavigate();
  const [goal, setGoal] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [showUpload, setShowUpload] = useState(false);

  // Invoice upload state
  const [upVendorId, setUpVendorId] = useState('');
  const [upInvNumber, setUpInvNumber] = useState('');
  const [upAmount, setUpAmount] = useState('500');
  const [upCurrency, setUpCurrency] = useState('USD');
  const [upRawText, setUpRawText] = useState('');

  // Editable plan preview state
  const [draftRun, setDraftRun] = useState<AgentRun | null>(null);
  const [draftSteps, setDraftSteps] = useState<RunStep[]>([]);
  const [generating, setGenerating] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const [invRes, venRes] = await Promise.all([listInvoicesApi(), listVendorsApi()]);
        setInvoices(invRes.invoices);
        setVendors(venRes.vendors);
        if (venRes.vendors[0]) setUpVendorId(venRes.vendors[0].id);
      } catch {
        // Non-fatal
      }
    }
    void load();
  }, []);

  async function handleGeneratePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!goal.trim()) {
      toast.error('Please enter a finance request');
      return;
    }
    setGenerating(true);
    try {
      const res = await createRunApi({
        goal: goal.trim(),
        invoiceId: selectedInvoiceId || undefined,
        autoStart: false,
      });
      setDraftRun(res.run);
      setDraftSteps(res.steps);
      toast.success('Execution plan generated — review or edit before starting');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to generate plan';
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  }

  async function handleStartRun() {
    if (!draftRun) return;
    setStarting(true);
    try {
      const editedPlan: PlanStep[] = draftSteps.map((s, idx) => ({
        stepIndex: idx,
        description: s.description,
        toolName: s.tool_name,
        toolInput: s.tool_input_json,
      }));
      await updateRunPlanApi(draftRun.id, editedPlan);
      await startOrRerunApi(draftRun.id);
      navigate(`/runs/${draftRun.id}`);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to start run';
      toast.error(msg);
    } finally {
      setStarting(false);
    }
  }

  async function handleUploadInvoice(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await createInvoiceApi({
        vendorId: upVendorId,
        invoiceNumber: upInvNumber,
        amount: Number(upAmount),
        currency: upCurrency,
        dueDate: '2026-12-31',
        lineItems: [],
        rawText: upRawText,
      });
      setInvoices((prev) => [created.invoice, ...prev]);
      setSelectedInvoiceId(created.invoice.id);
      setShowUpload(false);
      if (created.invoice.injectionDetected) {
        toast.error('Warning: Potential prompt injection detected in uploaded invoice!');
      } else {
        toast.success(`Invoice ${created.invoice.invoice_number} uploaded`);
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to upload invoice';
      toast.error(msg);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">New Agent Run</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Describe a payment or invoice task. The ADK Planner generates a deterministic risk-scored plan before execution.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Example Scenarios
          </span>
          <div className="flex flex-wrap gap-2 mt-2">
            {EXAMPLE_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setGoal(item.prompt)}
                className="text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleGeneratePlan(e)} className="space-y-4">
          <div>
            <label htmlFor="goal" className="block text-xs font-medium text-slate-700 mb-1">
              Natural-Language Request
            </label>
            <textarea
              id="goal"
              rows={3}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder='e.g. "Pay the $480 stationery invoice from Acme Supplies."'
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px]">
              <label htmlFor="invoice-select" className="block text-xs font-medium text-slate-700 mb-1">
                Attach Invoice (Optional)
              </label>
              <select
                id="invoice-select"
                value={selectedInvoiceId}
                onChange={(e) => setSelectedInvoiceId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Auto-detect from request</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} — {inv.vendor_name || 'Vendor'} ({inv.currency}{' '}
                    {inv.amount}) {inv.injectionDetected ? '[INJECTION FLAGGED]' : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setShowUpload((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            >
              <Upload className="w-4 h-4" />
              Upload Invoice
            </button>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {generating ? 'Planning...' : 'Generate Execution Plan'}
            </button>
          </div>
        </form>
      </div>

      {showUpload && (
        <form
          onSubmit={(e) => void handleUploadInvoice(e)}
          className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Upload New Invoice</h2>
            <span className="text-xs text-slate-500">Scanned automatically for prompt injection</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={upVendorId}
              onChange={(e) => setUpVendorId(e.target.value)}
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.status})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="INV-2026-01"
              value={upInvNumber}
              onChange={(e) => setUpInvNumber(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <input
                type="number"
                required
                min="1"
                value={upAmount}
                onChange={(e) => setUpAmount(e.target.value)}
                className="w-24 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                maxLength={3}
                value={upCurrency}
                onChange={(e) => setUpCurrency(e.target.value.toUpperCase())}
                className="w-16 px-2 py-2 text-sm border border-slate-300 rounded-lg uppercase"
              />
            </div>
          </div>
          <textarea
            required
            rows={3}
            placeholder="Paste raw invoice text..."
            value={upRawText}
            onChange={(e) => setUpRawText(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700"
          >
            Save Invoice
          </button>
        </form>
      )}

      {draftRun && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Editable Execution Plan Preview
              </h2>
              <p className="text-xs text-slate-500">
                Review each tool call and deterministic risk badge before starting execution.
              </p>
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartRun()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {starting ? 'Starting...' : 'Start Execution'}
            </button>
          </div>

          <div className="space-y-3">
            {draftSteps.map((step, index) => (
              <div
                key={step.id}
                className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500">
                      Step {index + 1}
                    </span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                      {step.tool_name}
                    </span>
                  </div>
                  <RiskBadge level={step.risk_level} />
                </div>
                <input
                  type="text"
                  value={step.description}
                  onChange={(e) => {
                    const next = [...draftSteps];
                    next[index] = { ...step, description: e.target.value };
                    setDraftSteps(next);
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                />
                {step.risk_reasons_json.length > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{step.risk_reasons_json.join(' · ')}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
