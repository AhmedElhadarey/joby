import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BaseAIProvider, type CompletionResult } from "./base";

/**
 * Fixed because the throwaway directory makes a collision impossible. The id
 * is specific enough not to merge with a global agent of the same name.
 */
const AGENT_ID = "jobhunter-structured";

/**
 * The agent's Markdown body becomes its system prompt, replacing OpenCode's
 * own. Every tool is denied: the model is only ever reading application-owned
 * prompts and untrusted posting text, and must have no way to act on them.
 */
function renderAgentFile(system: string): string {
  return [
    "---",
    "description: JobHunter structured output",
    "mode: primary",
    "permissions:",
    '  - action: "*"',
    '    resource: "*"',
    "    effect: deny",
    "---",
    "",
    system,
    "",
  ].join("\n");
}

interface OpenCodeEvent {
  type?: string;
  part?: {
    text?: string;
    cost?: number;
    tokens?: {
      input?: number;
      output?: number;
    };
  };
}

/**
 * OpenCode emits one JSON object per line. Text parts are streamed separately
 * and must be concatenated in the order they arrive; the token and cost figures
 * live on the terminal `step_finish` event.
 */
export function parseOpenCodeStream(
  stdout: string,
  startedAt: number,
): CompletionResult {
  const text: string[] = [];
  let usage: CompletionResult["usage"] | null = null;

  for (const line of stdout.split(/\r?\n/)) {
    if (line.trim().length === 0) continue;

    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error(
        `opencode CLI returned a malformed JSON line: ${JSON.stringify(
          line.slice(0, 300),
        )}. Check that the installed opencode is current enough to support --format json.`,
      );
    }

    if (typeof value !== "object" || value === null) {
      throw new Error(
        `opencode CLI returned a non-event JSON line: ${JSON.stringify(
          line.slice(0, 300),
        )}. Check that the installed opencode is current enough to support --format json.`,
      );
    }
    const event = value as OpenCodeEvent;

    if (event.type === "text" && typeof event.part?.text === "string") {
      text.push(event.part.text);
    }

    if (event.type === "step_finish" && event.part?.tokens) {
      usage = {
        inputTokens: event.part.tokens.input,
        outputTokens: event.part.tokens.output,
        latencyMs: Date.now() - startedAt,
        costUsd: event.part.cost,
      };
    }
  }

  const response = text.join("");
  if (response.trim().length === 0) {
    throw new Error(
      "opencode CLI exited 0 without a text part. Check that AI_MODEL names a " +
        "model the opencode CLI can run, and that the installed opencode is current.",
    );
  }

  return {
    text: response,
    usage: usage ?? { latencyMs: Date.now() - startedAt },
  };
}

/**
 * cmd.exe needs its own quoting: Node joins the command and arguments without
 * escaping them when `shell: true` is set. On Windows `process.execPath` alone
 * contains a space ("C:\Program Files\nodejs\node.exe"), so this is not
 * theoretical.
 */
function quoteForWindowsShell(value: string): string {
  return /[\s"&|<>^()]/.test(value)
    ? `"${value.replace(/"/g, '\\"')}"`
    : value;
}

/**
 * On Windows the child is a shell grandchild, so killing `child.pid` alone
 * leaves the real CLI running. `/T` kills the tree.
 */
function killProcessTree(pid: number | undefined): void {
  if (pid === undefined) return;

  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    killer.on("error", () => {
      // Best effort. The timeout error is the signal the caller needs.
    });
    return;
  }

  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // The process may have exited between the timeout firing and the kill.
  }
}

/**
 * Shells out to the local `opencode` CLI in JSON mode, which authenticates with
 * whatever providers and credentials the developer has configured in OpenCode.
 *
 * DEVELOPMENT ONLY. One subprocess per call, no concurrency story, and it
 * cannot run in a container or on a host with no OpenCode login. `AnthropicProvider`
 * is the deployable transport.
 *
 * Each call gets a throwaway working directory holding one project-local agent
 * definition: its body is the system prompt (replacing OpenCode's base prompt,
 * which measured ~9k tokens of noise) and its permissions deny every tool. The
 * directory is outside the repo so no AGENTS.md or skills are discovered for
 * this project, and `--archived` keeps the session out of the user's history.
 */
export class OpenCodeCliProvider extends BaseAIProvider {
  readonly name = "opencode-cli";

  constructor(
    readonly model: string,
    // The test seam: a replay script can stand in for the real binary. Extra
    // arguments are inserted before `run` so `process.execPath` can run it.
    private readonly command = "opencode",
    private readonly commandArgs: readonly string[] = [],
    // A full profile plus a long posting can take minutes. The ceiling is
    // generous so a slow-but-working call is never killed mid-flight.
    private readonly timeoutMs = 420_000,
  ) {
    super();
  }

  protected async complete(
    system: string,
    user: string,
  ): Promise<CompletionResult> {
    const started = Date.now();
    const directory = await mkdtemp(join(tmpdir(), "jobhunter-opencode-"));

    try {
      const agentsDirectory = join(directory, ".opencode", "agents");
      await mkdir(agentsDirectory, { recursive: true });
      await writeFile(
        join(agentsDirectory, `${AGENT_ID}.md`),
        renderAgentFile(system),
        "utf8",
      );

      const { code, signal, stdout, stderr } = await this.run(directory, user);

      if (code !== 0) {
        const outcome =
          code === null
            ? `was terminated by ${signal ?? "an unknown signal"}`
            : `exited with code ${code}`;
        throw new Error(
          `opencode CLI ${outcome}${
            stderr.trim() ? `: ${stderr.trim().slice(0, 500)}` : ""
          }. Check that AI_MODEL="${this.model}" names a model the opencode CLI ` +
            'can run (run "opencode models" to list them).',
        );
      }

      return parseOpenCodeStream(stdout, started);
    } finally {
      try {
        // On Windows the killed process can hold its cwd open for a moment;
        // retries turn a best-effort cleanup into a likely one.
        await rm(directory, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 100,
        });
      } catch {
        // A leftover temp directory must not turn a good call into a failure.
      }
    }
  }

  private run(
    cwd: string,
    user: string,
  ): Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
  }> {
    const windows = process.platform === "win32";
    const quote = (value: string) =>
      windows ? quoteForWindowsShell(value) : value;

    const args = [
      ...this.commandArgs,
      "run",
      // A private server per call, not the user's shared background service.
      // Measured ~1.5s extra, and worth it: without it the service owns the
      // work, so killing the client on timeout leaves the model call running,
      // and the throwaway directory stays locked after the file is removed.
      "--standalone",
      "--format",
      "json",
      "--agent",
      AGENT_ID,
      "--archived",
      "--auto",
      "-m",
      this.model,
    ].map(quote);

    return new Promise((resolve, reject) => {
      const child = spawn(quote(this.command), args, {
        cwd,
        // An npm-installed OpenCode is `opencode.cmd`, which Node cannot spawn
        // without a shell. This is the only platform that needs it.
        shell: windows,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let settled = false;
      let timedOut = false;

      const timeoutError = () =>
        new Error(
          `opencode CLI timed out after ${this.timeoutMs}ms. Check that ` +
            `AI_MODEL="${this.model}" names a reachable model, or raise the timeout.`,
        );

      let graceTimer: NodeJS.Timeout | undefined;
      const timer = setTimeout(() => {
        // `close` may already be queued for a process that just finished.
        if (settled || child.exitCode !== null) return;
        timedOut = true;
        killProcessTree(child.pid);

        // Reject on close so the caller's temp-directory cleanup runs after
        // the process has released its cwd (Windows will not remove it
        // otherwise). If the kill could not reach the tree, do not hang.
        graceTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(timeoutError());
        }, 2_000);
      }, this.timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.stdin.on("error", () => {
        // The child can exit before consuming the whole prompt; the exit code
        // is the meaningful failure, not the broken pipe.
      });

      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (graceTimer) clearTimeout(graceTimer);
        reject(
          new Error(
            `could not run the opencode CLI (${error.message}). Install OpenCode ` +
              'and put it on PATH, or set AI_PROVIDER="claude-cli".',
          ),
        );
      });

      child.on("close", (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (graceTimer) clearTimeout(graceTimer);

        if (timedOut) {
          reject(timeoutError());
          return;
        }
        resolve({ code, signal, stdout, stderr });
      });

      // The prompt goes on stdin: a CV can exceed the Windows command-line cap.
      child.stdin.write(user);
      child.stdin.end();
    });
  }
}
