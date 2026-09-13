import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import { BaseAIProvider, type CompletionResult } from "./base";

interface ClaudeCliEnvelope {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  duration_api_ms?: number;
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

/**
 * Shells out to the local `claude` CLI, which authenticates with the
 * developer's Claude subscription.
 *
 * DEVELOPMENT ONLY. A subscription authenticates a person at a terminal, not a
 * server process: this spawns one subprocess per call, has no concurrency
 * story, and cannot run in a container or on a host with no interactive login.
 * `AnthropicProvider` is the deployable transport.
 */
export class ClaudeCliProvider extends BaseAIProvider {
  readonly name = "claude-cli";

  constructor(
    readonly model: string,
    // A full CV analysis returns a large structured profile and measured around
    // two minutes on Opus. The ceiling is generous so a slow-but-working call is
    // never killed mid-flight, which would waste the whole run.
    private readonly timeoutMs = 420_000,
  ) {
    super();
  }

  protected complete(system: string, user: string): Promise<CompletionResult> {
    const args = [
      "-p",
      "--output-format",
      "json",
      "--model",
      this.model,
      "--system-prompt",
      system,
      // The model is reading untrusted job descriptions. Give it no way to act
      // on them: no shell, no code execution, no MCP servers, no file tools.
      "--restricted",
      "--strict-mcp-config",
      "--disallowedTools",
      "Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,NotebookEdit,Task",
    ];

    return new Promise((resolve, reject) => {
      const started = Date.now();
      const child = spawn("claude", args, {
        // Run outside the project so no CLAUDE.md or project settings are
        // discovered and silently prepended to every call.
        cwd: tmpdir(),
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill("SIGKILL");
        reject(new Error(`claude CLI timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `could not run the claude CLI (${error.message}). Install Claude Code, or set AI_PROVIDER="anthropic".`,
          ),
        );
      });

      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);

        if (code !== 0) {
          reject(
            new Error(
              `claude CLI exited with code ${code}: ${stderr.trim().slice(0, 500)}`,
            ),
          );
          return;
        }

        let envelope: ClaudeCliEnvelope;
        try {
          envelope = JSON.parse(stdout) as ClaudeCliEnvelope;
        } catch {
          reject(
            new Error(
              `claude CLI returned non-JSON output: ${stdout.slice(0, 300)}`,
            ),
          );
          return;
        }

        if (envelope.is_error || typeof envelope.result !== "string") {
          reject(
            new Error(
              `claude CLI reported an error (${envelope.subtype ?? "unknown"})`,
            ),
          );
          return;
        }

        resolve({
          text: envelope.result,
          usage: {
            inputTokens: envelope.usage?.input_tokens,
            outputTokens: envelope.usage?.output_tokens,
            latencyMs: envelope.duration_api_ms ?? Date.now() - started,
            costUsd: envelope.total_cost_usd,
          },
        });
      });

      child.stdin.write(user);
      child.stdin.end();
    });
  }
}
