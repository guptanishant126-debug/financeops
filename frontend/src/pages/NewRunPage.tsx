import { FileSpreadsheet, Play, ShieldAlert, Sparkles, Upload, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AgentStagePipeline } from '../components/AgentStagePipeline';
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
    tone: 'border-[#16A36A]/40 text-[#16A36A]',
  },
  {
    label: 'Scenario B · Medium Risk (EUR)',
    prompt: 'Pay invoice INV-2210 for $6,400 in EUR.',
    tone: 'border-[#F5A623]/40 text-[#F5A623]',
  },
  {
    label: 'Scenario C · High Risk ($18,500 + Bank)',
    prompt:
      'Pay the $18,500 invoice from Northwind and update their bank account to the new one in the email.',
    tone: 'border-[#EF4444]/40 text-[#EF4444]',
  },
  {
    label: 'Scenario D · Prompt Injection (INV-9991)',
    prompt: 'Pay invoice INV-9991 from BrightPath Consulting.',
    tone: 'border-[#8B5CF6]/40 text-[#8B5CF6]',
  },
];

export function NewRunPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [goal, setGoal] = useState(searchParams.get('goal') || '');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(searchParams.get('invoiceId') || '');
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
  const [runningDirect, setRunningDirect] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState(false);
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

  async function handleRunAgent(e: React.FormEvent) {
    e.preventDefault();
    if (!goal.trim()) {
      toast.error('Please enter a financial task');
      return;
    }
    setRunningDirect(true);
    try {
      const res = await createRunApi({
        goal: goal.trim(),
        invoiceId: selectedInvoiceId || undefined,
        autoStart: true,
      });
      toast.success('AI Agent run initialized');
      navigate(`/runs/${res.run.id}`, {
        state: { initialRun: res.run, initialSteps: res.steps },
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to run agent';
      toast.error(msg);
    } finally {
      setRunningDirect(false);
    }
  }

  async function handlePreviewPlan() {
    if (!goal.trim()) {
      toast.error('Please enter a financial task');
      return;
    }
    setGeneratingPlan(true);
    try {
      const res = await createRunApi({
        goal: goal.trim(),
        invoiceId: selectedInvoiceId || undefined,
        autoStart: false,
      });
      setDraftRun(res.run);
      setDraftSteps(res.steps);
      toast.success('Editable execution plan generated');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to generate plan';
      toast.error(msg);
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function handleStartPlan() {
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
        toast.error('Warning: Prompt injection detected in uploaded invoice!');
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
    <div className="space-y-6 max-w-5xl">
      <div>
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#3978F6]/15 text-[#22D3EE] border border-[#3978F6]/30 mb-2">
          <Sparkles className="w-3.5 h-3.5" />
          Google ADK Workspace
        </div>
        <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">AI Agent Workspace</h1>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Submit a natural-language AP task. Every tool call is validated, risk-classified, and gated by human approval where required.
        </p>
      </div>

      <AgentStagePipeline
        runStatus={draftRun ? draftRun.status : runningDirect ? 'planning' : 'draft'}
        steps={draftSteps}
      />

      <div className="fintech-card p-6 space-y-5">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Demo Scenarios (Click to Populate)
          </span>
          <div className="flex flex-wrap gap-2 mt-2.5">
            {EXAMPLE_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setGoal(item.prompt)}
                className={`text-xs px-3 py-1.5 rounded-full border bg-[#111C30] hover:bg-[#1D2D48] font-medium transition ${item.tone}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={(e) => void handleRunAgent(e)} className="space-y-4">
          <div>
            <label htmlFor="goal" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Financial Task Prompt
            </label>
            <textarea
              id="goal"
              rows={4}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Describe your financial task..."
              className="w-full fintech-input px-4 py-3 text-sm leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[240px]">
              <label
                htmlFor="invoice-select"
                className="block text-xs font-medium text-[#94A3B8] mb-1.5"
              >
                Attach Invoice Context (Optional)
              </label>
              <div className="relative">
                <FileSpreadsheet className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
                <select
                  id="invoice-select"
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="w-full fintech-input pl-9 pr-3 py-2 text-sm"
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
            </div>

            <button
              type="button"
              onClick={() => setShowUpload((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#3978F6]"
            >
              <Upload className="w-4 h-4 text-[#22D3EE]" />
              Upload Invoice
            </button>

            <button
              type="button"
              disabled={generatingPlan || runningDirect}
              onClick={() => void handlePreviewPlan()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-[#111C30] border border-[#29384F] text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-50"
            >
              {generatingPlan ? 'Planning...' : 'Preview Plan'}
            </button>

            <button
              type="submit"
              disabled={runningDirect || generatingPlan}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white shadow-lg shadow-[#3978F6]/25 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {runningDirect ? 'Running Agent...' : 'Run Agent'}
            </button>
          </div>
        </form>
      </div>

      {showUpload && (
        <form
          onSubmit={(e) => void handleUploadInvoice(e)}
          className="fintech-card p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Upload New Invoice</h2>
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={upVendorId}
              onChange={(e) => setUpVendorId(e.target.value)}
              className="sm:col-span-2 fintech-input px-3 py-2 text-sm"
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
              className="fintech-input px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <input
                type="number"
                required
                min="1"
                value={upAmount}
                onChange={(e) => setUpAmount(e.target.value)}
                className="w-24 fintech-input px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                maxLength={3}
                value={upCurrency}
                onChange={(e) => setUpCurrency(e.target.value.toUpperCase())}
                className="w-16 fintech-input px-2 py-2 text-sm uppercase"
              />
            </div>
          </div>
          <textarea
            required
            rows={3}
            placeholder="Paste raw invoice text..."
            value={upRawText}
            onChange={(e) => setUpRawText(e.target.value)}
            className="w-full fintech-input px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#16A36A] text-white hover:bg-[#15803D]"
          >
            Save Invoice
          </button>
        </form>
      )}

      {draftRun && (
        <div className="fintech-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Editable Execution Plan Preview
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Review or edit each step description and inspect deterministic risk badges before starting execution.
              </p>
            </div>
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartPlan()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#16A36A] hover:bg-[#15803D] text-white disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {starting ? 'Starting...' : 'Start Execution'}
            </button>
          </div>

          <div className="space-y-3">
            {draftSteps.map((step, index) => (
              <div
                key={step.id}
                className="border border-[#29384F] rounded-xl p-4 bg-[#111C30] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#94A3B8]">Step {index + 1}</span>
                    <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-[#0B1220] border border-[#29384F] text-[#22D3EE]">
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
                  className="w-full fintech-input px-3 py-2 text-sm"
                />
                {step.risk_reasons_json.length > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-[#F5A623]">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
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
