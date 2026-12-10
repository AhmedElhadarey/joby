import { describe, expect, it } from "vitest";

import { parseEnv } from "./env";

/**
 * The OpenCode CLI takes one `-m provider/model#variant` string. A bare model
 * name fails inside the subprocess, halfway through a run, so the shape is
 * checked at startup instead. `parseEnv` is pure, so these never touch
 * process.env or the module's evaluated singleton.
 */
describe("parseEnv", () => {
  it("keeps claude-cli as the default provider", () => {
    expect(parseEnv({}).AI_PROVIDER).toBe("claude-cli");
  });

  it("accepts provider/model for opencode-cli", () => {
    const parsed = parseEnv({
      AI_PROVIDER: "opencode-cli",
      AI_MODEL: "opencode-go/deepseek-v4.1-flash",
    });

    expect(parsed.AI_MODEL).toBe("opencode-go/deepseek-v4.1-flash");
  });

  it("accepts an optional #variant suffix", () => {
    expect(
      parseEnv({
        AI_PROVIDER: "opencode-cli",
        AI_MODEL: "opencode-go/deepseek-v4.1-flash#high",
      }).AI_MODEL,
    ).toBe("opencode-go/deepseek-v4.1-flash#high");
  });

  it("accepts a nested model path, as OpenCode itself does", () => {
    expect(
      parseEnv({
        AI_PROVIDER: "opencode-cli",
        AI_MODEL: "openrouter/anthropic/claude-sonnet-4",
      }).AI_MODEL,
    ).toBe("openrouter/anthropic/claude-sonnet-4");
  });

  it("refuses a bare model name for opencode-cli, naming the fix", () => {
    expect(() =>
      parseEnv({ AI_PROVIDER: "opencode-cli", AI_MODEL: "claude-opus-5" }),
    ).toThrow(/AI_MODEL/);
    expect(() =>
      parseEnv({ AI_PROVIDER: "opencode-cli", AI_MODEL: "claude-opus-5" }),
    ).toThrow(/provider\/model/);
  });

  it("refuses whitespace in the model spec", () => {
    expect(() =>
      parseEnv({ AI_PROVIDER: "opencode-cli", AI_MODEL: "openai/gpt 5" }),
    ).toThrow(/whitespace or quotes/);
  });

  it("refuses quotes in the model spec", () => {
    expect(() =>
      parseEnv({ AI_PROVIDER: "opencode-cli", AI_MODEL: 'openai/"gpt-5"' }),
    ).toThrow(/whitespace or quotes/);
  });

  it("leaves claude-cli's bare model names alone", () => {
    expect(
      parseEnv({ AI_PROVIDER: "claude-cli", AI_MODEL: "claude-opus-5" })
        .AI_MODEL,
    ).toBe("claude-opus-5");
  });

  it("still refuses anthropic without an API key", () => {
    expect(() => parseEnv({ AI_PROVIDER: "anthropic" })).toThrow(
      /ANTHROPIC_API_KEY/,
    );
  });
});
