import Anthropic from "@anthropic-ai/sdk";

import { BaseAIProvider, type CompletionResult } from "./base";

/**
 * The deployable transport. Requires an Anthropic Console API key — a Claude
 * subscription cannot authenticate this.
 */
export class AnthropicProvider extends BaseAIProvider {
  readonly name = "anthropic";
  private readonly client: Anthropic;

  constructor(
    readonly model: string,
    apiKey: string,
  ) {
    super();
    this.client = new Anthropic({ apiKey });
  }

  protected async complete(
    system: string,
    user: string,
  ): Promise<CompletionResult> {
    const started = Date.now();

    // Streamed because max_tokens is large enough to risk an HTTP timeout on a
    // non-streaming request.
    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 16_000,
      thinking: { type: "adaptive" },
      system,
      messages: [{ role: "user", content: user }],
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      throw new Error(
        "the model declined to produce a response for this content",
      );
    }

    const text = message.content
      .filter(
        (block): block is Anthropic.TextBlock => block.type === "text",
      )
      .map((block) => block.text)
      .join("");

    return {
      text,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        latencyMs: Date.now() - started,
      },
    };
  }
}
