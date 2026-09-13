import type { z } from "zod";

import { buildPrompt, extractJson, repairInstruction } from "../prompt";
import {
  AIProviderError,
  AIValidationError,
  type AIProvider,
  type AIUsage,
  type StructuredRequest,
  type StructuredResult,
} from "../types";

export interface CompletionResult {
  text: string;
  usage: AIUsage;
}

/**
 * Shared retry-and-validate loop. Transports implement `complete` and inherit
 * the guarantee that a caller either gets schema-valid data or an exception —
 * never a partially-parsed object that quietly breaks something downstream.
 */
export abstract class BaseAIProvider implements AIProvider {
  abstract readonly name: string;
  abstract readonly model: string;

  protected abstract complete(
    system: string,
    user: string,
  ): Promise<CompletionResult>;

  async generateStructured<T>(
    request: StructuredRequest<T>,
  ): Promise<StructuredResult<T>> {
    const { system, user } = buildPrompt(request);
    const maxRetries = request.maxRetries ?? 1;

    let prompt = user;
    let validationRetries = 0;
    let lastRaw = "";
    let totalLatency = 0;
    let usage: AIUsage = { latencyMs: 0 };

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let completion: CompletionResult;
      try {
        completion = await this.complete(system, prompt);
      } catch (cause) {
        throw new AIProviderError(
          `${this.name} failed during "${request.operation}": ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
          request.operation,
          cause,
        );
      }

      lastRaw = completion.text;
      totalLatency += completion.usage.latencyMs;
      usage = { ...completion.usage, latencyMs: totalLatency };

      const parsed = this.validate(completion.text, request.schema);
      if (parsed.ok) {
        return {
          data: parsed.data,
          usage,
          validationRetries,
          cacheHit: false,
        };
      }

      validationRetries++;
      if (attempt === maxRetries) break;

      prompt = `${user}\n\n${
        parsed.zodError
          ? repairInstruction(parsed.zodError)
          : "Your previous response was not valid JSON. Return a single JSON object and nothing else."
      }`;
    }

    throw new AIValidationError(
      `${this.name} returned schema-invalid output for "${request.operation}" after ${validationRetries} attempt(s)`,
      request.operation,
      lastRaw.slice(0, 2000),
    );
  }

  private validate<T>(
    raw: string,
    schema: z.ZodType<T>,
  ):
    | { ok: true; data: T }
    | { ok: false; zodError?: z.ZodError } {
    let candidate: unknown;
    try {
      candidate = extractJson(raw);
    } catch {
      return { ok: false };
    }

    const result = schema.safeParse(candidate);
    if (result.success) return { ok: true, data: result.data };
    return { ok: false, zodError: result.error };
  }
}
