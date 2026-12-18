import { z } from 'zod';
import { query } from '../config/database';

export const policySettingsSchema = z.object({
  low_risk_threshold_usd: z.number().positive().max(100000),
  medium_risk_threshold_usd: z.number().positive().max(1000000),
  duplicate_window_days: z.number().int().min(1).max(365),
  confidence_threshold: z.number().min(0).max(1),
  budget_warning_ratio: z.number().min(0.1).max(1),
  global_kill_switch: z.boolean(),
});

export type PolicySettings = z.infer<typeof policySettingsSchema>;

export const policyUpdateSchema = policySettingsSchema
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one policy setting must be provided',
  });

export const DEFAULT_POLICY_SETTINGS: PolicySettings = {
  low_risk_threshold_usd: 1000,
  medium_risk_threshold_usd: 10000,
  duplicate_window_days: 30,
  confidence_threshold: 0.75,
  budget_warning_ratio: 0.9,
  global_kill_switch: false,
};

export async function getPolicySettings(): Promise<PolicySettings> {
  try {
    const result = await query<{ key: string; value: unknown }>(
      'SELECT key, value FROM policy_settings'
    );

    const merged: Record<string, unknown> = { ...DEFAULT_POLICY_SETTINGS };
    for (const row of result.rows) {
      if (row.key in DEFAULT_POLICY_SETTINGS) {
        merged[row.key] = row.value;
      }
    }

    const parsed = policySettingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : DEFAULT_POLICY_SETTINGS;
  } catch {
    return DEFAULT_POLICY_SETTINGS;
  }
}

export async function updatePolicySettings(
  updates: Partial<PolicySettings>
): Promise<PolicySettings> {
  const current = await getPolicySettings();
  const nextCandidate = { ...current, ...updates };
  const validated = policySettingsSchema.parse(nextCandidate);

  if (validated.low_risk_threshold_usd >= validated.medium_risk_threshold_usd) {
    throw new Error('low_risk_threshold_usd must be strictly less than medium_risk_threshold_usd');
  }

  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) continue;
    await query(
      `INSERT INTO policy_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, JSON.stringify(value)]
    );
  }

  return validated;
}

export async function setGlobalKillSwitch(enabled: boolean): Promise<PolicySettings> {
  return updatePolicySettings({ global_kill_switch: enabled });
}

export async function isGlobalKillSwitchActive(): Promise<boolean> {
  const settings = await getPolicySettings();
  return settings.global_kill_switch;
}
