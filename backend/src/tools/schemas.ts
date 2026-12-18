import { z } from 'zod';

export const currencyCodeSchema = z
  .string()
  .trim()
  .length(3, 'Currency must be a 3-letter ISO code')
  .transform((v) => v.toUpperCase());

export const uuidSchema = z.string().uuid('Must be a valid UUID');

// 1. lookup_vendor
export const lookupVendorInputSchema = z
  .object({
    vendorId: uuidSchema.optional().describe('UUID of the vendor to look up'),
    vendorName: z.string().trim().min(1).max(200).optional().describe('Name or partial name of the vendor'),
  })
  .strict();

export const lookupVendorOutputSchema = z.object({
  vendor: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    tax_id: z.string(),
    bank_account_last4: z.string(),
    status: z.enum(['active', 'pending_review', 'blocked']),
    created_at: z.string(),
  }),
  hasRecentBankChange: z.boolean(),
  recentBankChanges: z.array(
    z.object({
      previous_bank_hash: z.string(),
      new_bank_hash: z.string(),
      changed_at: z.string(),
    })
  ),
});

// 2. get_invoice
export const getInvoiceInputSchema = z
  .object({
    invoiceId: uuidSchema.optional().describe('UUID of the invoice'),
    invoiceNumber: z.string().trim().min(1).max(100).optional().describe('Invoice number such as INV-1042'),
  })
  .strict();

export const getInvoiceOutputSchema = z.object({
  invoice: z.object({
    id: z.string(),
    vendor_id: z.string(),
    vendor_name: z.string(),
    vendor_status: z.enum(['active', 'pending_review', 'blocked']),
    invoice_number: z.string(),
    amount: z.number(),
    currency: z.string(),
    due_date: z.string(),
    line_items: z.array(
      z.object({
        description: z.string(),
        quantity: z.number(),
        unit_price: z.number(),
        total: z.number(),
      })
    ),
    raw_text: z.string(),
    status: z.string(),
  }),
  lineItemsSum: z.number(),
  lineItemMismatch: z.boolean(),
  injectionDetected: z.boolean(),
  injectionFindings: z.array(z.string()),
});

// 3. check_budget
export const checkBudgetInputSchema = z
  .object({
    department: z.string().trim().min(1).max(100).optional().describe('Department name, e.g. Operations'),
    category: z.string().trim().min(1).max(100).optional().describe('Budget category, e.g. Office Supplies'),
    amountUsd: z.number().positive().describe('Requested payment amount in USD'),
  })
  .strict();

export const checkBudgetOutputSchema = z.object({
  budgetId: z.string(),
  department: z.string(),
  category: z.string(),
  period: z.string(),
  currency: z.string(),
  limitAmount: z.number(),
  spentAmount: z.number(),
  remainingAmount: z.number(),
  requestedAmountUsd: z.number(),
  fits: z.boolean(),
  nearLimit: z.boolean(),
  utilizationAfter: z.number(),
});

// 4. convert_currency
export const convertCurrencyInputSchema = z
  .object({
    amount: z.number().positive().describe('Monetary amount to convert'),
    fromCurrency: currencyCodeSchema.describe('Source 3-letter currency code, e.g. EUR'),
    toCurrency: currencyCodeSchema.default('USD').describe('Target 3-letter currency code, default USD'),
  })
  .strict();

export const convertCurrencyOutputSchema = z.object({
  originalAmount: z.number(),
  fromCurrency: z.string(),
  toCurrency: z.string(),
  convertedAmount: z.number(),
  rate: z.number(),
  source: z.enum(['identity', 'frankfurter', 'cache', 'fallback']),
  asOf: z.string(),
});

// 5. detect_duplicates
export const detectDuplicatesInputSchema = z
  .object({
    invoiceId: uuidSchema.optional().describe('Current invoice UUID to exclude from duplicate matches'),
    vendorId: uuidSchema.describe('Vendor UUID'),
    invoiceNumber: z.string().trim().min(1).max(100).describe('Invoice number to check'),
    amount: z.number().positive().describe('Invoice amount'),
    windowDays: z.number().int().min(1).max(365).optional().describe('Lookback window in days'),
  })
  .strict();

export const detectDuplicatesOutputSchema = z.object({
  isDuplicateSuspected: z.boolean(),
  matches: z.array(
    z.object({
      invoiceId: z.string(),
      invoiceNumber: z.string(),
      amount: z.number(),
      currency: z.string(),
      status: z.string(),
      matchReason: z.string(),
    })
  ),
});

// 6. schedule_payment
export const schedulePaymentInputSchema = z
  .object({
    invoiceId: uuidSchema.describe('Verified invoice UUID to schedule simulated payment for'),
    amount: z.number().positive().describe('Payment amount matching the verified invoice'),
    currency: currencyCodeSchema.describe('Currency code matching the verified invoice'),
    scheduledFor: z.string().trim().optional().describe('ISO timestamp for scheduled simulated payment'),
  })
  .strict();

export const schedulePaymentOutputSchema = z.object({
  paymentId: z.string(),
  invoiceId: z.string(),
  amount: z.number(),
  currency: z.string(),
  status: z.literal('scheduled'),
  scheduledFor: z.string(),
  simulated: z.literal(true),
});

// 7. update_vendor_bank_details
export const updateVendorBankDetailsInputSchema = z
  .object({
    vendorId: uuidSchema.describe('Vendor UUID'),
    newAccountLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'newAccountLast4 must be exactly 4 digits')
      .describe('Last 4 digits of the new bank account'),
    newBankDetailsHash: z
      .string()
      .trim()
      .min(16, 'newBankDetailsHash must be at least 16 characters')
      .max(128)
      .describe('SHA-256 hash of the verified bank routing and account details'),
  })
  .strict();

export const updateVendorBankDetailsOutputSchema = z.object({
  vendorId: z.string(),
  previousLast4: z.string(),
  newAccountLast4: z.string(),
  previousBankHash: z.string(),
  newBankHash: z.string(),
  updated: z.literal(true),
});

// 8. send_vendor_notification
export const sendVendorNotificationInputSchema = z
  .object({
    vendorId: uuidSchema.describe('Vendor UUID'),
    subject: z.string().trim().min(3).max(200).describe('Email draft subject'),
    body: z.string().trim().min(5).max(4000).describe('Email draft body'),
    category: z
      .enum(['payment_notice', 'dispute', 'bank_verification', 'general'])
      .default('payment_notice')
      .describe('Notification category'),
  })
  .strict();

export const sendVendorNotificationOutputSchema = z.object({
  draftId: z.string(),
  vendorId: z.string(),
  toEmail: z.string(),
  subject: z.string(),
  bodyPreview: z.string(),
  category: z.string(),
  status: z.literal('draft_created'),
  simulated: z.literal(true),
});

// 9. void_payment
export const voidPaymentInputSchema = z
  .object({
    paymentId: uuidSchema.describe('Simulated payment UUID to void'),
    reason: z.string().trim().min(3).max(500).describe('Reason for voiding the scheduled payment'),
  })
  .strict();

export const voidPaymentOutputSchema = z.object({
  paymentId: z.string(),
  invoiceId: z.string(),
  previousStatus: z.literal('scheduled'),
  status: z.literal('voided'),
  reason: z.string(),
  simulated: z.literal(true),
});
