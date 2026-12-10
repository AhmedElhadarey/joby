import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AIProviderError } from "../types";
import { OpenCodeCliProvider, parseOpenCodeStream } from "./opencode-cli";

/**
 * The happy-path fixture is a trimmed copy of a real `opencode run --format
 * json` stream, captured with the same agent file the provider writes. The
 * text arrives in two events so the ordered join is actually exercised, and
 * the token and cost figures are the ones the CLI reported. If OpenCode changes
 * the event shape, these assertions fail — which is the point.
 */
const REPLAY = fileURLToPath(
  new URL("./__fixtures__/replay.mjs", import.meta.url),
);
const MODEL = "opencode-go/deepseek-v4.1-flash";

const Answer = z.object({
  answer: z.string(),
  confidence: z.number(),
});

function providerFor(fixture: string, exitCode = 0): OpenCodeCliProvider {
  return new OpenCodeCliProvider(MODEL, process.execPath, [
    REPLAY,
    fileURLToPath(new URL(`./__fixtures__/${fixture}`, import.meta.url)),
    String(exitCode),
  ]);
}

function request() {
  return {
    operation: "replay_analysis",
    system: "Return the recorded object.",
    instruction: "Return a single JSON object.",
    schema: Answer,
  };
}

/** Returns the rejection instead of spawning the call twice for two asserts. */
async function errorFrom(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error("expected the provider call to reject");
}

describe("parseOpenCodeStream", () => {
  it("reads a non-zero cost and token counts from the terminal step event", () => {
    // The recorded call was free, so this synthetic event is what proves the
    // cost field is actually carried through rather than defaulting to 0.
    const result = parseOpenCodeStream(
      [
        '{"type":"text","part":{"type":"text","text":"{\\"ok\\":true}"}}',
        '{"type":"step_finish","part":{"type":"step-finish","reason":"stop","cost":0.0123,"tokens":{"input":12,"output":3}}}',
      ].join("\n"),
      0,
    );

    expect(result.text).toBe('{"ok":true}');
    expect(result.usage.inputTokens).toBe(12);
    expect(result.usage.outputTokens).toBe(3);
    expect(result.usage.costUsd).toBe(0.0123);
  });
});

describe("OpenCodeCliProvider", () => {
  it("returns validated data from a recorded stream, joining text parts and carrying tokens and cost", async () => {
    const result = await providerFor("opencode-run.jsonl").generateStructured(
      request(),
    );

    expect(result.data).toEqual({ answer: "replayed", confidence: 0.9 });
    expect(result.validationRetries).toBe(0);
    expect(result.usage.inputTokens).toBe(646);
    expect(result.usage.outputTokens).toBe(14);
    expect(result.usage.costUsd).toBe(0);
    expect(result.usage.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("raises on a malformed stream line, naming the operation and the fix", async () => {
    const error = await errorFrom(
      providerFor("opencode-malformed.jsonl").generateStructured(request()),
    );

    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.message).toContain('during "replay_analysis"');
    expect(error.message).toContain("malformed JSON line");
    expect(error.message).toContain("--format json");
  });

  it("raises when the CLI exits 0 without a text part", async () => {
    const error = await errorFrom(
      providerFor("opencode-no-text.jsonl").generateStructured(request()),
    );

    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.message).toContain('during "replay_analysis"');
    expect(error.message).toContain("without a text part");
    expect(error.message).toContain("AI_MODEL");
  });

  it("raises when the CLI exits non-zero, carrying the exit code", async () => {
    const error = await errorFrom(
      providerFor("opencode-run.jsonl", 7).generateStructured(request()),
    );

    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.message).toContain('during "replay_analysis"');
    expect(error.message).toContain("exited with code 7");
    expect(error.message).toContain("AI_MODEL");
  });

  it("kills the child and raises when the call exceeds its timeout", async () => {
    const provider = new OpenCodeCliProvider(
      MODEL,
      process.execPath,
      [fileURLToPath(new URL("./__fixtures__/hang.mjs", import.meta.url))],
      150,
    );

    const started = Date.now();
    const error = await errorFrom(provider.generateStructured(request()));

    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.message).toContain('during "replay_analysis"');
    expect(error.message).toContain("timed out after 150ms");
    // Generous: the point is that the call does not hang until the 420s default.
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  // The real command is opencode.cmd, which Node cannot spawn without a shell.
  // Linux CI still runs the replay path above; this one only exists on Windows.
  const itWin32 = process.platform === "win32" ? it : it.skip;

  itWin32("spawns a .cmd shim through the shell on win32", async () => {
    const result = await new OpenCodeCliProvider(
      MODEL,
      fileURLToPath(new URL("./__fixtures__/replay.cmd", import.meta.url)),
    ).generateStructured(request());

    expect(result.data).toEqual({ answer: "replayed", confidence: 0.9 });
    expect(result.usage.inputTokens).toBe(646);
    expect(result.usage.outputTokens).toBe(14);
  });
});
