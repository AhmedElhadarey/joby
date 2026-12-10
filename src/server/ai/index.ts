import { env } from "@/server/env";

import { AnthropicProvider } from "./providers/anthropic";
import { ClaudeCliProvider } from "./providers/claude-cli";
import { FixtureAIProvider } from "./providers/fixture";
import { OpenCodeCliProvider } from "./providers/opencode-cli";
import type { AIProvider } from "./types";

export * from "./types";
export { FixtureAIProvider } from "./providers/fixture";

let cached: AIProvider | null = null;

/** The configured provider. One instance per process. */
export function getAIProvider(): AIProvider {
  if (cached) return cached;

  switch (env.AI_PROVIDER) {
    case "anthropic":
      // env.ts has already refused to start without the key.
      cached = new AnthropicProvider(env.AI_MODEL, env.ANTHROPIC_API_KEY!);
      break;
    case "fixture":
      cached = new FixtureAIProvider();
      break;
    case "opencode-cli":
      // env.ts has already refused to start with a bare model name.
      cached = new OpenCodeCliProvider(env.AI_MODEL);
      break;
    case "claude-cli":
    default:
      cached = new ClaudeCliProvider(env.AI_MODEL);
      break;
  }
  return cached;
}

/** Used by tests to install a fixture provider. */
export function setAIProvider(provider: AIProvider | null): void {
  cached = provider;
}
