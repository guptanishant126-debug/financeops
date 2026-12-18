import { z } from 'zod';
import { FINANCE_TOOL_ALLOWLIST } from '../tools/financeTools';

export const intakeOutputSchema = z.object({
  intent: z.enum(['pay_invoice', 'update_bank_details', 'void_payment', 'investigate', 'unknown']),
  invoiceNumbers: z.array(z.string().trim().min(1)).default([]),
  vendorNames: z.array(z.string().trim().min(1)).default([]),
  requestedAmount: z.number().positive().nullable().optional(),
  currency: z.string().trim().length(3).nullable().optional(),
  requestedBankUpdate: z.boolean().default(false),
  ambiguityDetected: z.boolean().default(false),
  clarifyingQuestions: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
});

export type IntakeOutput = z.infer<typeof intakeOutputSchema>;

export const planStepSchema = z.object({
  stepIndex: z.number().int().min(0),
  description: z.string().trim().min(3).max(400),
  toolName: z
    .string()
    .trim()
    .refine((name) => FINANCE_TOOL_ALLOWLIST.has(name), {
      message: 'Tool is not in the Finance Ops allowlist',
    }),
  toolInput: z.record(z.unknown()),
});

export type PlanStep = z.infer<typeof planStepSchema>;

export const planOutputSchema = z.object({
  rationale: z.string().trim().min(3).max(1000),
  confidence: z.number().min(0).max(1),
  steps: z.array(planStepSchema).min(1).max(12),
});

export type PlanOutput = z.infer<typeof planOutputSchema>;

export const observerOutputSchema = z.object({
  decision: z.enum(['continue', 'replan', 'escalate', 'ask_clarification', 'stop_safely']),
  reason: z.string().trim().min(3).max(1000),
  clarifyingQuestion: z.string().nullable().optional(),
  revisedSteps: z.array(planStepSchema).max(10).nullable().optional(),
});

export type ObserverOutput = z.infer<typeof observerOutputSchema>;

export const summaryOutputSchema = z.object({
  summaryText: z.string().trim().min(5).max(3000),
  completedOperations: z.array(z.string()),
  rejectedOperations: z.array(z.string()),
  blockedOperations: z.array(z.string()),
  pendingApprovals: z.array(z.string()),
  errors: z.array(z.string()),
  auditReferences: z.array(z.string()),
});

export type SummaryOutput = z.infer<typeof summaryOutputSchema>;
