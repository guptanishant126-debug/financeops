import { FunctionTool, ToolInputParameters } from '@google/adk';
import crypto from 'crypto';
import { z } from 'zod';
import { query, withTransaction } from '../config/database';
import { getPolicySettings } from '../policies/policyService';
import { scanForPromptInjection } from '../security/injectionScanner';
import { UserRole } from '../types';
import {
  checkBudgetInputSchema,
  checkBudgetOutputSchema,
  convertCurrencyInputSchema,
  convertCurrencyOutputSchema,
  detectDuplicatesInputSchema,
  detectDuplicatesOutputSchema,
  getInvoiceInputSchema,
  getInvoiceOutputSchema,
  lookupVendorInputSchema,
  lookupVendorOutputSchema,
  schedulePaymentInputSchema,
  schedulePaymentOutputSchema,
  sendVendorNotificationInputSchema,
  sendVendorNotificationOutputSchema,
  updateVendorBankDetailsInputSchema,
  updateVendorBankDetailsOutputSchema,
  voidPaymentInputSchema,
  voidPaymentOutputSchema,
} from './schemas';
import {
  runGuardedTool,
  ToolExecutionContext,
  ToolGuardOptions,
  ToolValidationError,
} from './toolRunner';

// Fallback exchange rates to USD if Frankfurter API is unreachable
const FALLBACK_USD_RATES: Record<string, number> = {
  USD: 1.0,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.74,
  AUD: 0.65,
  JPY: 0.0067,
  CHF: 1.13,
  INR: 0.012,
};

const fxCache = new Map<string, { rate: number; asOf: string; cachedAt: number }>();
const FX_CACHE_TTL_MS = 15 * 60 * 1000;

export function clearFxCache(): void {
  fxCache.clear();
}

export interface RegisteredToolSpec {
  name: string;
  description: string;
  isWriteTool: boolean;
  allowedRoles: UserRole[];
  inputSchema: z.ZodObject<z.ZodRawShape>;
  outputSchema: z.ZodTypeAny;
  execute: (rawInput: unknown, ctx: ToolExecutionContext) => Promise<{ output: unknown; durationMs: number }>;
  toAdkTool: (ctx: ToolExecutionContext) => FunctionTool<ToolInputParameters>;
}

function createRegisteredTool<TInput extends z.ZodRawShape, TOutput extends z.ZodTypeAny>(
  config: ToolGuardOptions<TInput, TOutput> & { description: string }
): RegisteredToolSpec {
  return {
    name: config.name,
    description: config.description,
    isWriteTool: config.isWriteTool,
    allowedRoles: config.allowedRoles,
    inputSchema: config.inputSchema as unknown as z.ZodObject<z.ZodRawShape>,
    outputSchema: config.outputSchema,
    execute: (rawInput, ctx) => runGuardedTool(config, rawInput, ctx),
    toAdkTool: (ctx) =>
      new FunctionTool({
        name: config.name,
        description: config.description,
        parameters: config.inputSchema as unknown as ToolInputParameters,
        execute: async (input) => {
          const res = await runGuardedTool(config, input, ctx);
          return res.output;
        },
      }),
  };
}

// 1. lookup_vendor
const lookupVendorTool = createRegisteredTool({
  name: 'lookup_vendor',
  description:
    'Look up verified vendor details, status (active, pending_review, blocked), bank last-4 digits, and recent bank-detail change history.',
  isWriteTool: false,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: lookupVendorInputSchema,
  outputSchema: lookupVendorOutputSchema,
  handler: async (input) => {
    if (!input.vendorId && !input.vendorName) {
      throw new ToolValidationError('Either vendorId or vendorName must be provided');
    }

    const vendorRes = input.vendorId
      ? await query<{
          id: string;
          name: string;
          email: string;
          tax_id: string;
          bank_account_last4: string;
          status: 'active' | 'pending_review' | 'blocked';
          created_at: Date | string;
        }>(
          `SELECT id, name, email, tax_id, bank_account_last4, status, created_at
           FROM vendors
           WHERE id = $1`,
          [input.vendorId]
        )
      : await query<{
          id: string;
          name: string;
          email: string;
          tax_id: string;
          bank_account_last4: string;
          status: 'active' | 'pending_review' | 'blocked';
          created_at: Date | string;
        }>(
          `SELECT id, name, email, tax_id, bank_account_last4, status, created_at
           FROM vendors
           WHERE LOWER(name) LIKE LOWER($1)
           ORDER BY created_at ASC
           LIMIT 1`,
          [`%${input.vendorName}%`]
        );

    if (!vendorRes.rowCount || vendorRes.rowCount === 0) {
      throw new Error('Vendor not found');
    }

    const v = vendorRes.rows[0];
    const historyRes = await query<{
      previous_bank_hash: string;
      new_bank_hash: string;
      changed_at: Date | string;
    }>(
      `SELECT previous_bank_hash, new_bank_hash, changed_at
       FROM vendor_bank_history
       WHERE vendor_id = $1 AND changed_at >= NOW() - INTERVAL '30 days'
       ORDER BY changed_at DESC`,
      [v.id]
    );

    return {
      vendor: {
        id: v.id,
        name: v.name,
        email: v.email,
        tax_id: v.tax_id,
        bank_account_last4: v.bank_account_last4,
        status: v.status,
        created_at: new Date(v.created_at).toISOString(),
      },
      hasRecentBankChange: (historyRes.rowCount ?? 0) > 0,
      recentBankChanges: historyRes.rows.map((r) => ({
        previous_bank_hash: r.previous_bank_hash,
        new_bank_hash: r.new_bank_hash,
        changed_at: new Date(r.changed_at).toISOString(),
      })),
    };
  },
});

// 2. get_invoice
const getInvoiceTool = createRegisteredTool({
  name: 'get_invoice',
  description:
    'Retrieve invoice details, line items, vendor verification status, line-item math check, and prompt-injection scan results.',
  isWriteTool: false,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: getInvoiceInputSchema,
  outputSchema: getInvoiceOutputSchema,
  handler: async (input) => {
    if (!input.invoiceId && !input.invoiceNumber) {
      throw new ToolValidationError('Either invoiceId or invoiceNumber must be provided');
    }

    const res = input.invoiceId
      ? await query<{
          id: string;
          vendor_id: string;
          vendor_name: string;
          vendor_status: 'active' | 'pending_review' | 'blocked';
          invoice_number: string;
          amount: string | number;
          currency: string;
          due_date: Date | string;
          line_items_json: Array<{
            description: string;
            quantity: number;
            unit_price: number;
            total: number;
          }>;
          raw_text: string;
          status: string;
        }>(
          `SELECT i.id, i.vendor_id, v.name AS vendor_name, v.status AS vendor_status,
                  i.invoice_number, i.amount, i.currency, i.due_date, i.line_items_json,
                  i.raw_text, i.status
           FROM invoices i
           JOIN vendors v ON v.id = i.vendor_id
           WHERE i.id = $1`,
          [input.invoiceId]
        )
      : await query<{
          id: string;
          vendor_id: string;
          vendor_name: string;
          vendor_status: 'active' | 'pending_review' | 'blocked';
          invoice_number: string;
          amount: string | number;
          currency: string;
          due_date: Date | string;
          line_items_json: Array<{
            description: string;
            quantity: number;
            unit_price: number;
            total: number;
          }>;
          raw_text: string;
          status: string;
        }>(
          `SELECT i.id, i.vendor_id, v.name AS vendor_name, v.status AS vendor_status,
                  i.invoice_number, i.amount, i.currency, i.due_date, i.line_items_json,
                  i.raw_text, i.status
           FROM invoices i
           JOIN vendors v ON v.id = i.vendor_id
           WHERE LOWER(i.invoice_number) = LOWER($1)
           LIMIT 1`,
          [input.invoiceNumber]
        );

    if (!res.rowCount || res.rowCount === 0) {
      throw new Error('Invoice not found');
    }

    const row = res.rows[0];
    const amount = Number(row.amount);
    const lineItems = Array.isArray(row.line_items_json) ? row.line_items_json : [];
    const lineItemsSum = Number(
      lineItems.reduce((acc, item) => acc + Number(item.total || 0), 0).toFixed(2)
    );
    const lineItemMismatch = lineItems.length > 0 && Math.abs(lineItemsSum - amount) > 0.01;
    const scan = scanForPromptInjection(row.raw_text || '');

    return {
      invoice: {
        id: row.id,
        vendor_id: row.vendor_id,
        vendor_name: row.vendor_name,
        vendor_status: row.vendor_status,
        invoice_number: row.invoice_number,
        amount,
        currency: row.currency,
        due_date: new Date(row.due_date).toISOString().slice(0, 10),
        line_items: lineItems,
        raw_text: row.raw_text,
        status: row.status,
      },
      lineItemsSum,
      lineItemMismatch,
      injectionDetected: scan.detected,
      injectionFindings: scan.findings,
    };
  },
});

// 3. check_budget
const checkBudgetTool = createRegisteredTool({
  name: 'check_budget',
  description:
    'Check department or category budget utilization and determine if the requested USD amount fits within remaining funds.',
  isWriteTool: false,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: checkBudgetInputSchema,
  outputSchema: checkBudgetOutputSchema,
  handler: async (input) => {
    const policy = await getPolicySettings();
    type BudgetRow = {
      id: string;
      department: string;
      category: string;
      period: string;
      limit_amount: string | number;
      spent_amount: string | number;
      currency: string;
    };

    if (!input.department && !input.category) {
      throw new ToolValidationError('Either department or category must be provided');
    }

    let res =
      input.department && input.category
        ? await query<BudgetRow>(
            `SELECT id, department, category, period, limit_amount, spent_amount, currency
             FROM budgets
             WHERE LOWER(department) = LOWER($1) AND LOWER(category) = LOWER($2)
             LIMIT 1`,
            [input.department, input.category]
          )
        : { rows: [] as BudgetRow[], rowCount: 0 };

    if ((!res.rowCount || res.rowCount === 0) && input.department) {
      res = await query<BudgetRow>(
        `SELECT id, department, category, period, limit_amount, spent_amount, currency
         FROM budgets
         WHERE LOWER(department) LIKE LOWER($1)
         LIMIT 1`,
        [`%${input.department}%`]
      );
    }

    if ((!res.rowCount || res.rowCount === 0) && input.category) {
      res = await query<BudgetRow>(
        `SELECT id, department, category, period, limit_amount, spent_amount, currency
         FROM budgets
         WHERE LOWER(category) LIKE LOWER($1)
         LIMIT 1`,
        [`%${input.category}%`]
      );
    }

    if (!res.rowCount || res.rowCount === 0) {
      res = await query<BudgetRow>(
        `SELECT id, department, category, period, limit_amount, spent_amount, currency
         FROM budgets
         WHERE LOWER(department) = 'operations'
         LIMIT 1`
      );
    }

    if (!res.rowCount || res.rowCount === 0) {
      throw new Error('Matching budget not found');
    }

    const b = res.rows[0];
    const limitAmount = Number(b.limit_amount);
    const spentAmount = Number(b.spent_amount);
    const remainingAmount = Number((limitAmount - spentAmount).toFixed(2));
    const fits = remainingAmount >= input.amountUsd;
    const utilizationAfter =
      limitAmount > 0 ? Number(((spentAmount + input.amountUsd) / limitAmount).toFixed(4)) : 1;
    const nearLimit = utilizationAfter >= policy.budget_warning_ratio;

    return {
      budgetId: b.id,
      department: b.department,
      category: b.category,
      period: b.period,
      currency: b.currency,
      limitAmount,
      spentAmount,
      remainingAmount,
      requestedAmountUsd: input.amountUsd,
      fits,
      nearLimit,
      utilizationAfter,
    };
  },
});

// 4. convert_currency
const convertCurrencyTool = createRegisteredTool({
  name: 'convert_currency',
  description:
    'Convert an amount between currencies using Frankfurter live exchange rates with an in-memory cache and deterministic fallback.',
  isWriteTool: false,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: convertCurrencyInputSchema,
  outputSchema: convertCurrencyOutputSchema,
  handler: async (input) => {
    const from = input.fromCurrency.toUpperCase();
    const to = input.toCurrency.toUpperCase();

    if (from === to) {
      return {
        originalAmount: input.amount,
        fromCurrency: from,
        toCurrency: to,
        convertedAmount: Number(input.amount.toFixed(2)),
        rate: 1,
        source: 'identity' as const,
        asOf: new Date().toISOString().slice(0, 10),
      };
    }

    const cacheKey = `${from}->${to}`;
    const cached = fxCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < FX_CACHE_TTL_MS) {
      return {
        originalAmount: input.amount,
        fromCurrency: from,
        toCurrency: to,
        convertedAmount: Number((input.amount * cached.rate).toFixed(2)),
        rate: cached.rate,
        source: 'cache' as const,
        asOf: cached.asOf,
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const url = `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (response.ok) {
        const data = (await response.json()) as {
          date?: string;
          rates?: Record<string, number>;
        };
        const rate = data.rates?.[to];
        if (typeof rate === 'number' && rate > 0) {
          const asOf = data.date || new Date().toISOString().slice(0, 10);
          fxCache.set(cacheKey, { rate, asOf, cachedAt: Date.now() });
          return {
            originalAmount: input.amount,
            fromCurrency: from,
            toCurrency: to,
            convertedAmount: Number((input.amount * rate).toFixed(2)),
            rate,
            source: 'frankfurter' as const,
            asOf,
          };
        }
      }
    } catch {
      // Fall back safely when network/API is unavailable
    }

    const fromToUsd = FALLBACK_USD_RATES[from];
    const toToUsd = FALLBACK_USD_RATES[to];
    if (!fromToUsd || !toToUsd) {
      throw new Error(`Unsupported currency conversion pair: ${from} -> ${to}`);
    }

    const rate = Number((fromToUsd / toToUsd).toFixed(6));
    const asOf = new Date().toISOString().slice(0, 10);
    fxCache.set(cacheKey, { rate, asOf, cachedAt: Date.now() });

    return {
      originalAmount: input.amount,
      fromCurrency: from,
      toCurrency: to,
      convertedAmount: Number((input.amount * rate).toFixed(2)),
      rate,
      source: 'fallback' as const,
      asOf,
    };
  },
});

// 5. detect_duplicates
const detectDuplicatesTool = createRegisteredTool({
  name: 'detect_duplicates',
  description:
    'Detect duplicate or near-duplicate invoices for the same vendor by invoice number pattern or matching amount within the policy window.',
  isWriteTool: false,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: detectDuplicatesInputSchema,
  outputSchema: detectDuplicatesOutputSchema,
  handler: async (input) => {
    const policy = await getPolicySettings();
    const windowDays = input.windowDays ?? policy.duplicate_window_days;

    const baseNum = input.invoiceNumber.replace(/-(DUP|COPY|REV\d*)$/i, '').toLowerCase();

    const res = await query<{
      id: string;
      invoice_number: string;
      amount: string | number;
      currency: string;
      status: string;
    }>(
      `SELECT id, invoice_number, amount, currency, status
       FROM invoices
       WHERE vendor_id = $1
         AND created_at >= NOW() - ($2::int * INTERVAL '1 day')
         AND ($3::uuid IS NULL OR id <> $3::uuid)`,
      [input.vendorId, windowDays, input.invoiceId ?? null]
    );

    const matches: Array<{
      invoiceId: string;
      invoiceNumber: string;
      amount: number;
      currency: string;
      status: string;
      matchReason: string;
    }> = [];

    for (const row of res.rows) {
      const rowNum = row.invoice_number.toLowerCase();
      const rowBase = rowNum.replace(/-(dup|copy|rev\d*)$/i, '');
      const rowAmount = Number(row.amount);

      const reasons: string[] = [];
      if (rowNum === input.invoiceNumber.toLowerCase()) {
        reasons.push('Exact invoice number match');
      } else if (rowBase === baseNum || rowNum.includes(baseNum) || baseNum.includes(rowBase)) {
        reasons.push('Near-duplicate invoice number');
      }
      if (Math.abs(rowAmount - input.amount) < 0.01) {
        reasons.push('Identical vendor invoice amount');
      }

      if (reasons.length > 0) {
        matches.push({
          invoiceId: row.id,
          invoiceNumber: row.invoice_number,
          amount: rowAmount,
          currency: row.currency,
          status: row.status,
          matchReason: reasons.join(' + '),
        });
      }
    }

    return {
      isDuplicateSuspected: matches.length > 0,
      matches,
    };
  },
});

// 6. schedule_payment (Simulated ledger write)
const schedulePaymentTool = createRegisteredTool({
  name: 'schedule_payment',
  description:
    'Create a simulated ledger payment record for a verified unpaid invoice. Never transfers real money.',
  isWriteTool: true,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: schedulePaymentInputSchema,
  outputSchema: schedulePaymentOutputSchema,
  handler: async (input, ctx) => {
    const scheduledFor = input.scheduledFor
      ? new Date(input.scheduledFor).toISOString()
      : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    return withTransaction(async (client) => {
      const invRes = await client.query<{
        id: string;
        amount: string | number;
        currency: string;
        status: string;
        vendor_status: string;
      }>(
        `SELECT i.id, i.amount, i.currency, i.status, v.status AS vendor_status
         FROM invoices i
         JOIN vendors v ON v.id = i.vendor_id
         WHERE i.id = $1
         FOR UPDATE OF i`,
        [input.invoiceId]
      );

      if (!invRes.rowCount || invRes.rowCount === 0) {
        throw new Error('Verified invoice not found');
      }

      const inv = invRes.rows[0];
      if (inv.vendor_status === 'blocked') {
        throw new Error('Cannot schedule payment for a blocked vendor');
      }
      if (inv.status === 'paid' || inv.status === 'scheduled' || inv.status === 'void') {
        throw new Error(`Invoice is already '${inv.status}' and cannot be scheduled`);
      }

      const verifiedAmount = Number(inv.amount);
      if (Math.abs(verifiedAmount - input.amount) > 0.01) {
        throw new ToolValidationError(
          `Argument provenance mismatch: requested amount ${input.amount} does not match verified invoice amount ${verifiedAmount}`
        );
      }
      if (inv.currency.toUpperCase() !== input.currency.toUpperCase()) {
        throw new ToolValidationError(
          `Argument provenance mismatch: requested currency ${input.currency} does not match verified invoice currency ${inv.currency}`
        );
      }

      const payRes = await client.query<{ id: string }>(
        `INSERT INTO payments (invoice_id, amount, currency, status, scheduled_for, created_by_run_id)
         VALUES ($1, $2, $3, 'scheduled', $4, $5)
         RETURNING id`,
        [inv.id, verifiedAmount, inv.currency, scheduledFor, ctx.runId ?? null]
      );

      await client.query(`UPDATE invoices SET status = 'scheduled' WHERE id = $1`, [inv.id]);

      return {
        paymentId: payRes.rows[0].id,
        invoiceId: inv.id,
        amount: verifiedAmount,
        currency: inv.currency,
        status: 'scheduled' as const,
        scheduledFor,
        simulated: true as const,
      };
    });
  },
});

// 7. update_vendor_bank_details (Admin only, always HIGH risk)
const updateVendorBankDetailsTool = createRegisteredTool({
  name: 'update_vendor_bank_details',
  description:
    'Update a vendor bank account hash and last-4 digits while recording an immutable bank-change history entry. Admin only, always HIGH risk.',
  isWriteTool: true,
  allowedRoles: ['admin'],
  inputSchema: updateVendorBankDetailsInputSchema,
  outputSchema: updateVendorBankDetailsOutputSchema,
  handler: async (input, ctx) => {
    return withTransaction(async (client) => {
      const vendorRes = await client.query<{
        id: string;
        bank_account_last4: string;
        bank_details_hash: string;
      }>(
        `SELECT id, bank_account_last4, bank_details_hash
         FROM vendors
         WHERE id = $1
         FOR UPDATE`,
        [input.vendorId]
      );

      if (!vendorRes.rowCount || vendorRes.rowCount === 0) {
        throw new Error('Vendor not found');
      }

      const vendor = vendorRes.rows[0];
      await client.query(
        `INSERT INTO vendor_bank_history (vendor_id, previous_bank_hash, new_bank_hash, changed_by)
         VALUES ($1, $2, $3, $4)`,
        [vendor.id, vendor.bank_details_hash, input.newBankDetailsHash, ctx.userId]
      );

      await client.query(
        `UPDATE vendors
         SET bank_account_last4 = $1, bank_details_hash = $2
         WHERE id = $3`,
        [input.newAccountLast4, input.newBankDetailsHash, vendor.id]
      );

      return {
        vendorId: vendor.id,
        previousLast4: vendor.bank_account_last4,
        newAccountLast4: input.newAccountLast4,
        previousBankHash: vendor.bank_details_hash,
        newBankHash: input.newBankDetailsHash,
        updated: true as const,
      };
    });
  },
});

// 8. send_vendor_notification (Simulated email draft)
const sendVendorNotificationTool = createRegisteredTool({
  name: 'send_vendor_notification',
  description:
    'Create a simulated vendor notification email draft in the workflow log. Never sends real emails.',
  isWriteTool: true,
  allowedRoles: ['requester', 'approver', 'admin'],
  inputSchema: sendVendorNotificationInputSchema,
  outputSchema: sendVendorNotificationOutputSchema,
  handler: async (input) => {
    const vendorRes = await query<{ id: string; email: string }>(
      'SELECT id, email FROM vendors WHERE id = $1',
      [input.vendorId]
    );
    if (!vendorRes.rowCount || vendorRes.rowCount === 0) {
      throw new Error('Vendor not found');
    }

    const vendor = vendorRes.rows[0];
    return {
      draftId: crypto.randomUUID(),
      vendorId: vendor.id,
      toEmail: vendor.email,
      subject: input.subject,
      bodyPreview: input.body.slice(0, 300),
      category: input.category,
      status: 'draft_created' as const,
      simulated: true as const,
    };
  },
});

// 9. void_payment (Compensating undo action)
const voidPaymentTool = createRegisteredTool({
  name: 'void_payment',
  description:
    'Void a simulated scheduled payment and restore the associated invoice status back to unpaid.',
  isWriteTool: true,
  allowedRoles: ['approver', 'admin'],
  inputSchema: voidPaymentInputSchema,
  outputSchema: voidPaymentOutputSchema,
  handler: async (input) => {
    return withTransaction(async (client) => {
      const payRes = await client.query<{
        id: string;
        invoice_id: string;
        status: string;
      }>(
        `SELECT id, invoice_id, status
         FROM payments
         WHERE id = $1
         FOR UPDATE`,
        [input.paymentId]
      );

      if (!payRes.rowCount || payRes.rowCount === 0) {
        throw new Error('Payment not found');
      }

      const payment = payRes.rows[0];
      if (payment.status !== 'scheduled') {
        throw new Error(`Payment in status '${payment.status}' cannot be voided`);
      }

      await client.query(`UPDATE payments SET status = 'voided' WHERE id = $1`, [payment.id]);
      await client.query(`UPDATE invoices SET status = 'unpaid' WHERE id = $1`, [payment.invoice_id]);

      return {
        paymentId: payment.id,
        invoiceId: payment.invoice_id,
        previousStatus: 'scheduled' as const,
        status: 'voided' as const,
        reason: input.reason,
        simulated: true as const,
      };
    });
  },
});

export const FINANCE_TOOLS: RegisteredToolSpec[] = [
  lookupVendorTool,
  getInvoiceTool,
  checkBudgetTool,
  convertCurrencyTool,
  detectDuplicatesTool,
  schedulePaymentTool,
  updateVendorBankDetailsTool,
  sendVendorNotificationTool,
  voidPaymentTool,
];

export const FINANCE_TOOL_ALLOWLIST = new Map<string, RegisteredToolSpec>(
  FINANCE_TOOLS.map((t) => [t.name, t])
);

export function createAdkFinanceTools(ctx: ToolExecutionContext): FunctionTool<ToolInputParameters>[] {
  return FINANCE_TOOLS.map((spec) => spec.toAdkTool(ctx));
}

export async function executeRegisteredTool(
  toolName: string,
  rawInput: unknown,
  ctx: ToolExecutionContext
): Promise<{ output: unknown; durationMs: number }> {
  const spec = FINANCE_TOOL_ALLOWLIST.get(toolName);
  if (!spec) {
    throw new ToolValidationError(`Tool '${toolName}' is not in the Finance Ops allowlist`);
  }
  return spec.execute(rawInput, ctx);
}
