import { createHash } from "node:crypto";

import { BaseAIProvider, type CompletionResult } from "./base";

/**
 * Serves recorded responses. Used by tests so the matching and analysis logic
 * can be asserted deterministically, with no network and no cost.
 *
 * This is a real transport, not a mock: it goes through the same prompt
 * assembly, JSON extraction and schema validation as the others, so a recorded
 * response that would fail validation in production fails here too.
 */
export class FixtureAIProvider extends BaseAIProvider {
  readonly name = "fixture";
  readonly model = "fixture";

  private readonly responses = new Map<string, string>();
  private fallback: string | null = null;
  readonly calls: Array<{ system: string; user: string }> = [];

  /** Registers a response keyed by a substring of the prompt. */
  on(promptContains: string, response: unknown): this {
    this.responses.set(
      promptContains,
      typeof response === "string" ? response : JSON.stringify(response),
    );
    return this;
  }

  /** Response used when no keyed entry matches. */
  always(response: unknown): this {
    this.fallback =
      typeof response === "string" ? response : JSON.stringify(response);
    return this;
  }

  protected complete(
    system: string,
    user: string,
  ): Promise<CompletionResult> {
    this.calls.push({ system, user });

    for (const [needle, response] of this.responses) {
      if (user.includes(needle)) {
        return Promise.resolve(this.toResult(response));
      }
    }

    if (this.fallback !== null) {
      return Promise.resolve(this.toResult(this.fallback));
    }

    const digest = createHash("sha256").update(user).digest("hex").slice(0, 12);
    return Promise.reject(
      new Error(
        `FixtureAIProvider has no response registered for this prompt (digest ${digest}). ` +
          `Register one with .on("<substring>", response) or .always(response).`,
      ),
    );
  }

  private toResult(text: string): CompletionResult {
    return {
      text,
      usage: { inputTokens: 0, outputTokens: 0, latencyMs: 0, costUsd: 0 },
    };
  }
}
