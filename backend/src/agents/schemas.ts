import { z } from 'zod';
import { FINANCE_TOOL_ALLOWLIST } from '../tools/financeTools';

const nullableBoolean = z
  .boolean()
  .nullish()
  .transform((v) => Boolean(v));

const nullableStringList = z
  .array(z.string())
  .nullish()
  .transform((v) => v ?? []);

export const intakeOutputSchema = z.object({
  intent: z.enum(['pay_invoice', 'update_bank_details', 'void_payment', 'investigate', 'unknown']),
  invoiceNumbers: z
    .array(z.string().trim().min(1))
    .nullish()
    .transform((v) => v ?? []),
  vendorNames: z
    .array(z.string().trim().min(1))
    .nullish()
    .transform((v) => v ?? []),
  requestedAmount: z
    .preprocess(
      (v) => (v === null || v === undefined || v === '' || Number(v) <= 0 ? null : Number(v)),
      z.number().positive().nullable()
    )
    .optional(),
  currency: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim().length === 3 ? v.trim().toUpperCase() : null),
      z.string().length(3).nullable()
    )
    .optional(),
  requestedBankUpdate: nullableBoolean,
  ambiguityDetected: nullableBoolean,
  clarifyingQuestions: nullableStringList,
  confidence: z
    .coerce
    .number()
    .min(0)
    .max(1)
    .nullish()
    .transform((v) => v ?? 0.8),
});

export type IntakeOutput = z.infer<typeof intakeOutputSchema>;

export const planStepSchema = z.object({
  stepIndex: z
    .coerce
    .number()
    .int()
    .min(0)
    .nullish()
    .transform((v) => v ?? 0),
  description: z.string().trim().min(3).max(400),
  toolName: z
    .string()
    .trim()
    .refine((name) => FINANCE_TOOL_ALLOWLIST.has(name), {
      message: 'Tool is not in the Finance Ops allowlist',
    }),
  toolInput: z
    .record(z.unknown())
    .nullish()
    .transform((v) => v ?? {}),
});

export type PlanStep = z.infer<typeof planStepSchema>;

export const planOutputSchema = z.object({
  rationale: z.string().trim().min(3).max(1000),
  confidence: z
    .coerce
    .number()
    .min(0)
    .max(1)
    .nullish()
    .transform((v) => v ?? 0.85),
  steps: z.array(planStepSchema).min(1).max(12),
});

export type PlanOutput = z.infer<typeof planOutputSchema>;

export const observerOutputSchema = z.object({
  decision: z.enum(['continue', 'replan', 'escalate', 'ask_clarification', 'stop_safely']),
  reason: z.string().trim().min(3).max(1000),
  clarifyingQuestion: z.string().nullish(),
  revisedSteps: z.array(planStepSchema).max(10).nullish(),
});

export type ObserverOutput = z.infer<typeof observerOutputSchema>;

export const summaryOutputSchema = z.object({
  summaryText: z.string().trim().min(5).max(3000),
  completedOperations: nullableStringList,
  rejectedOperations: nullableStringList,
  blockedOperations: nullableStringList,
  pendingApprovals: nullableStringList,
  errors: nullableStringList,
  auditReferences: nullableStringList,
});

export type SummaryOutput = z.infer<typeof summaryOutputSchema>;
