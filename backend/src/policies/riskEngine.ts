import crypto from 'crypto';
import { scanForPromptInjection } from '../security/injectionScanner';
import { UserRole } from '../types';
import { DEFAULT_POLICY_SETTINGS, PolicySettings } from './policyService';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type RequiredApproverRole = 'approver' | 'admin' | null;

export interface RiskClassificationInput {
  toolName: string;
  toolInput: Record<string, unknown>;
  amountUsd?: number;
  currency?: string;
  vendorStatus?: 'active' | 'pending_review' | 'blocked';
  hasRecentBankChange?: boolean;
  duplicateSuspected?: boolean;
  lineItemMismatch?: boolean;
  budgetRemainingUsd?: number;
  budgetLimitUsd?: number;
  budgetSpentUsd?: number;
  injectionDetected?: boolean;
  injectionFindings?: string[];
  modelConfidence?: number;
  unverifiedCriticalArgs?: boolean;
  policy?: PolicySettings;
}

export interface RiskClassificationResult {
  riskLevel: RiskLevel;
  reasons: string[];
  requiresApproval: boolean;
  requiredRole: RequiredApproverRole;
  inputHash: string;
  blockedByPolicy: boolean;
}

const READ_ONLY_TOOLS = new Set([
  'lookup_vendor',
  'get_invoice',
  'check_budget',
  'convert_currency',
  'detect_duplicates',
]);

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeActionInputHash(
  toolName: string,
  toolInput: Record<string, unknown>
): string {
  const canonical = JSON.stringify({
    toolName,
    toolInput: sortKeysDeep(toolInput),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function canRoleApproveRisk(role: UserRole, riskLevel: RiskLevel): boolean {
  if (riskLevel === 'LOW') return true;
  if (riskLevel === 'MEDIUM') return role === 'approver' || role === 'admin';
  return role === 'admin';
}

export function classifyActionRisk(input: RiskClassificationInput): RiskClassificationResult {
  const policy = input.policy ?? DEFAULT_POLICY_SETTINGS;
  const reasons: string[] = [];
  const inputHash = computeActionInputHash(input.toolName, input.toolInput);

  // Scan string arguments inside toolInput itself for prompt injection attempts
  const serializedInput = JSON.stringify(input.toolInput);
  const inputInjectionScan = scanForPromptInjection(serializedInput);
  const injectionDetected = Boolean(input.injectionDetected || inputInjectionScan.detected);
  const allInjectionFindings = [
    ...(input.injectionFindings ?? []),
    ...(inputInjectionScan.detected ? inputInjectionScan.findings : []),
  ];

  // Read-only tools are always LOW risk (unless critical unverified args override)
  if (READ_ONLY_TOOLS.has(input.toolName)) {
    if (input.unverifiedCriticalArgs) {
      return {
        riskLevel: 'HIGH',
        reasons: ['Unverified critical arguments supplied to tool'],
        requiresApproval: true,
        requiredRole: 'admin',
        inputHash,
        blockedByPolicy: false,
      };
    }

    return {
      riskLevel: 'LOW',
      reasons: ['Read-only finance lookup operation'],
      requiresApproval: false,
      requiredRole: null,
      inputHash,
      blockedByPolicy: false,
    };
  }

  const state: { level: RiskLevel } = { level: 'LOW' };
  const elevate = (target: RiskLevel, reason: string) => {
    reasons.push(reason);
    if (target === 'HIGH') {
      state.level = 'HIGH';
    } else if (target === 'MEDIUM' && state.level === 'LOW') {
      state.level = 'MEDIUM';
    }
  };

  // Universal HIGH-risk signals
  if (input.toolName === 'update_vendor_bank_details') {
    elevate('HIGH', 'Vendor bank-detail modification is always HIGH risk');
  }
  if (injectionDetected) {
    elevate(
      'HIGH',
      `Prompt injection detected${allInjectionFindings.length ? `: ${allInjectionFindings.join('; ')}` : ''}`
    );
  }
  if (input.vendorStatus === 'blocked') {
    elevate('HIGH', 'Vendor status is blocked');
  }
  if (input.vendorStatus === 'pending_review') {
    elevate('HIGH', 'Vendor status is pending_review');
  }
  if (input.hasRecentBankChange) {
    elevate('HIGH', 'Vendor had a recent bank-detail change within the monitoring window');
  }
  if (input.duplicateSuspected) {
    elevate('HIGH', 'Suspected duplicate or near-duplicate invoice');
  }
  if (input.lineItemMismatch) {
    elevate('HIGH', 'Invoice total does not match sum of line items');
  }
  if (input.unverifiedCriticalArgs) {
    elevate('HIGH', 'Critical arguments could not be verified against database provenance');
  }
  if (
    input.modelConfidence !== undefined &&
    input.modelConfidence < policy.confidence_threshold
  ) {
    elevate(
      'HIGH',
      `Model confidence (${input.modelConfidence.toFixed(2)}) is below policy threshold (${policy.confidence_threshold.toFixed(2)})`
    );
  }

  const amountUsd = input.amountUsd;
  if (amountUsd !== undefined) {
    if (
      input.budgetRemainingUsd !== undefined &&
      amountUsd > input.budgetRemainingUsd
    ) {
      elevate(
        'HIGH',
        `Payment amount ($${amountUsd.toFixed(2)}) exceeds remaining budget ($${input.budgetRemainingUsd.toFixed(2)})`
      );
    }

    if (amountUsd > policy.medium_risk_threshold_usd) {
      elevate(
        'HIGH',
        `Amount ($${amountUsd.toFixed(2)} USD) exceeds medium-risk threshold ($${policy.medium_risk_threshold_usd.toFixed(2)})`
      );
    } else if (amountUsd > policy.low_risk_threshold_usd) {
      elevate(
        'MEDIUM',
        `Amount ($${amountUsd.toFixed(2)} USD) exceeds low-risk auto-approval limit ($${policy.low_risk_threshold_usd.toFixed(2)})`
      );
    }

    if (
      input.budgetLimitUsd !== undefined &&
      input.budgetLimitUsd > 0 &&
      input.budgetSpentUsd !== undefined
    ) {
      const utilizationAfter = (input.budgetSpentUsd + amountUsd) / input.budgetLimitUsd;
      if (utilizationAfter >= policy.budget_warning_ratio && utilizationAfter <= 1) {
        elevate(
          'MEDIUM',
          `Payment brings budget utilization to ${(utilizationAfter * 100).toFixed(1)}% (warning threshold ${(policy.budget_warning_ratio * 100).toFixed(0)}%)`
        );
      }
    }
  } else if (input.toolName === 'schedule_payment') {
    elevate('HIGH', 'Missing normalized USD amount for payment scheduling');
  }

  // Tool-specific MEDIUM rules
  if (input.currency && input.currency.toUpperCase() !== 'USD') {
    elevate('MEDIUM', `Foreign currency (${input.currency.toUpperCase()}) requires FX conversion review`);
  }
  if (input.toolName === 'send_vendor_notification') {
    elevate('MEDIUM', 'External financial vendor notification requires human approval');
  }
  if (input.toolName === 'void_payment') {
    elevate('MEDIUM', 'Voiding a scheduled payment requires approver authorization');
  }

  if (reasons.length === 0) {
    reasons.push('Within low-risk threshold for active verified vendor with available budget');
  }

  const finalLevel = state.level;
  const requiresApproval = finalLevel !== 'LOW';
  const requiredRole: RequiredApproverRole =
    finalLevel === 'HIGH' ? 'admin' : finalLevel === 'MEDIUM' ? 'approver' : null;

  return {
    riskLevel: finalLevel,
    reasons,
    requiresApproval,
    requiredRole,
    inputHash,
    blockedByPolicy: input.vendorStatus === 'blocked',
  };
}
