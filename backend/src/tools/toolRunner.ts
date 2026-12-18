import { z } from 'zod';
import { isGlobalKillSwitchActive } from '../policies/policyService';
import { UserRole } from '../types';

export interface ToolAuditEntry {
  toolName: string;
  actorId: string;
  actorRole: UserRole;
  runId?: string;
  stepId?: string;
  success: boolean;
  durationMs: number;
  error?: string;
}

export interface ToolExecutionContext {
  userId: string;
  userRole: UserRole;
  runId?: string;
  stepId?: string;
  approvalGranted?: boolean;
  onAudit?: (entry: ToolAuditEntry) => void | Promise<void>;
}

export interface ToolGuardOptions<TInput extends z.ZodRawShape, TOutput extends z.ZodTypeAny> {
  name: string;
  isWriteTool: boolean;
  allowedRoles: UserRole[];
  requiresApprovalWhenUntrusted?: boolean;
  inputSchema: z.ZodObject<TInput>;
  outputSchema: TOutput;
  handler: (input: z.infer<z.ZodObject<TInput>>, ctx: ToolExecutionContext) => Promise<z.infer<TOutput>>;
}

export class ToolAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolAuthorizationError';
  }
}

export class ToolValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolValidationError';
  }
}

export class KillSwitchActiveError extends Error {
  constructor(message = 'Global kill switch is active: write operations are blocked') {
    super(message);
    this.name = 'KillSwitchActiveError';
  }
}

const MAX_STRING_LENGTH = 4000;

export function sanitizeToolOutput(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}...[truncated]`
      : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeToolOutput(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeToolOutput(v);
    }
    return out;
  }
  return value;
}

export async function runGuardedTool<
  TInput extends z.ZodRawShape,
  TOutput extends z.ZodTypeAny,
>(
  options: ToolGuardOptions<TInput, TOutput>,
  rawInput: unknown,
  ctx: ToolExecutionContext
): Promise<{ output: z.infer<TOutput>; durationMs: number }> {
  const start = Date.now();
  try {
    if (!options.allowedRoles.includes(ctx.userRole)) {
      throw new ToolAuthorizationError(
        `Role '${ctx.userRole}' is not authorized to invoke tool '${options.name}'`
      );
    }

    if (options.isWriteTool) {
      const killSwitch = await isGlobalKillSwitchActive();
      if (killSwitch) {
        throw new KillSwitchActiveError();
      }
    }

    const parsedInput = options.inputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      throw new ToolValidationError(
        `Invalid arguments for '${options.name}': ${parsedInput.error.issues
          .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
          .join('; ')}`
      );
    }

    const rawResult = await options.handler(parsedInput.data, ctx);
    const sanitized = sanitizeToolOutput(rawResult);
    const parsedOutput = options.outputSchema.safeParse(sanitized);
    if (!parsedOutput.success) {
      throw new Error(
        `Tool '${options.name}' produced invalid output: ${parsedOutput.error.message}`
      );
    }

    const durationMs = Date.now() - start;
    await ctx.onAudit?.({
      toolName: options.name,
      actorId: ctx.userId,
      actorRole: ctx.userRole,
      runId: ctx.runId,
      stepId: ctx.stepId,
      success: true,
      durationMs,
    });

    return { output: parsedOutput.data, durationMs };
  } catch (err) {
    const durationMs = Date.now() - start;
    await ctx.onAudit?.({
      toolName: options.name,
      actorId: ctx.userId,
      actorRole: ctx.userRole,
      runId: ctx.runId,
      stepId: ctx.stepId,
      success: false,
      durationMs,
      error: err instanceof Error ? err.message : 'Unknown tool error',
    });
    throw err;
  }
}
