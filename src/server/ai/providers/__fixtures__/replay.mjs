// Replays a recorded OpenCode JSONL stream on stdout. The provider appends its
// own `run --format json ...` arguments, so only the first two are read:
//
//   node replay.mjs <fixture.jsonl> [exitCode]
//
// The real CLI reads the prompt from stdin; drain it so the writer never sees
// EPIPE when the replay finishes before consuming everything.
import { readFileSync } from "node:fs";

const [fixturePath, exitCodeArg] = process.argv.slice(2);

process.stdin.resume();
process.stdin.on("data", () => {});
process.stdin.on("end", () => {});

process.stdout.write(readFileSync(fixturePath, "utf8"));
process.exitCode = Number(exitCodeArg ?? "0");
