import {
  Gemini,
  InMemorySessionService,
  LlmAgent,
  Runner,
  stringifyContent,
} from '@google/adk';
import crypto from 'crypto';
import { z } from 'zod';
import { env } from '../config/env';

export interface StructuredAgentInvocation<T> {
  agentName: string;
  description: string;
  instruction: string;
  prompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  fallback?: () => T;
}

export interface LlmTextGenerator {
  generateText(params: {
    agentName: string;
    description: string;
    instruction: string;
    prompt: string;
  }): Promise<string>;
}

const TRANSIENT_ERROR_PATTERNS = [
  /503/,
  /502/,
  /504/,
  /temporarily unavailable/i,
  /timeout/i,
  /econnreset/i,
  /etimedout/i,
];

const QUOTA_OR_RATE_LIMIT_PATTERNS = [
  /429/,
  /resource_exhausted/i,
  /quota/i,
  /rate limit/i,
];

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return QUOTA_OR_RATE_LIMIT_PATTERNS.some((p) => p.test(msg));
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return TRANSIENT_ERROR_PATTERNS.some((p) => p.test(msg));
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 150;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientError(err)) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function extractJsonPayload(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonCandidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  return JSON.parse(jsonCandidate);
}

/**
 * Default generator powered by official Google ADK `LlmAgent` + `Runner` + `Gemini`.
 */
export class AdkGeminiTextGenerator implements LlmTextGenerator {
  private readonly sessionService = new InMemorySessionService();

  async generateText(params: {
    agentName: string;
    description: string;
    instruction: string;
    prompt: string;
  }): Promise<string> {
    if (!env.GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const model = new Gemini({
      model: env.GEMINI_MODEL || 'gemini-2.5-flash',
      apiKey: env.GEMINI_API_KEY,
    });

    const agent = new LlmAgent({
      name: params.agentName,
      model,
      description: params.description,
      instruction: params.instruction,
      disallowTransferToParent: true,
      disallowTransferToPeers: true,
    });

    const runner = new Runner({
      appName: 'finance_ops_guardian',
      agent,
      sessionService: this.sessionService,
      autoCreateSession: true,
    });

    const userId = 'system_orchestrator';
    const sessionId = `sess_${crypto.randomUUID()}`;

    let finalText = '';
    try {
      for await (const event of runner.runAsync({
        userId,
        sessionId,
        newMessage: {
          role: 'user',
          parts: [{ text: params.prompt }],
        },
      })) {
        if (event.errorCode || event.errorMessage) {
          throw new Error(
            `ADK model error (${event.errorCode ?? 'unknown'}): ${event.errorMessage ?? 'unknown error'}`
          );
        }
        const text = stringifyContent(event);
        if (text && (!event.author || event.author === params.agentName)) {
          finalText = text;
        }
      }
    } finally {
      await runner.close();
    }

    if (!finalText) {
      throw new Error(`ADK agent '${params.agentName}' returned an empty response`);
    }
    return finalText;
  }
}

export class OfflineModeError extends Error {
  constructor() {
    super('Offline fallback generator active');
    this.name = 'OfflineModeError';
  }
}

export class OfflineFallbackGenerator implements LlmTextGenerator {
  async generateText(): Promise<string> {
    throw new OfflineModeError();
  }
}

/**
 * Runs an ADK agent expecting Zod-validated JSON output:
 * - Retries temporary failures up to 3 times with exponential backoff.
 * - If model output fails JSON/Zod validation, retries once with validation feedback.
 * - Falls back safely only if explicitly provided (e.g. when GEMINI_API_KEY is absent in offline/test mode).
 */
export async function runStructuredAdkAgent<T>(
  generator: LlmTextGenerator,
  invocation: StructuredAgentInvocation<T>
): Promise<T> {
  const invokeOnce = async (promptText: string): Promise<string> =>
    retryWithBackoff(
      () =>
        generator.generateText({
          agentName: invocation.agentName,
          description: invocation.description,
          instruction: invocation.instruction,
          prompt: promptText,
        }),
      { maxAttempts: 3, baseDelayMs: 100 }
    );

  let rawResponse: string;
  try {
    rawResponse = await invokeOnce(invocation.prompt);
  } catch (err) {
    if (
      invocation.fallback &&
      (!env.GEMINI_API_KEY ||
        err instanceof OfflineModeError ||
        isQuotaOrRateLimitError(err) ||
        isTransientError(err))
    ) {
      console.warn(
        `[adkRunner] '${invocation.agentName}' falling back deterministically: ${
          err instanceof Error ? err.message.slice(0, 140) : 'unavailable'
        }`
      );
      return invocation.fallback();
    }
    throw err;
  }

  const validateRaw = (raw: string): { ok: true; data: T } | { ok: false; feedback: string } => {
    try {
      const parsedJson = extractJsonPayload(raw);
      const checked = invocation.schema.safeParse(parsedJson);
      if (checked.success) {
        return { ok: true, data: checked.data };
      }
      const issues = checked.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; ');
      return { ok: false, feedback: `Schema validation failed: ${issues}` };
    } catch (e) {
      return {
        ok: false,
        feedback: `Invalid JSON: ${e instanceof Error ? e.message : 'parse error'}`,
      };
    }
  };

  const firstAttempt = validateRaw(rawResponse);
  if (firstAttempt.ok) {
    return firstAttempt.data;
  }

  // Retry once with validation feedback (Section 11)
  const feedbackPrompt = `${invocation.prompt}\n\nPrevious output was invalid (${firstAttempt.feedback}). Respond ONLY with valid JSON matching the required schema.`;
  const secondRaw = await invokeOnce(feedbackPrompt);
  const secondAttempt = validateRaw(secondRaw);
  if (secondAttempt.ok) {
    return secondAttempt.data;
  }

  throw new Error(
    `Agent '${invocation.agentName}' failed schema validation after retry: ${secondAttempt.feedback}`
  );
}
