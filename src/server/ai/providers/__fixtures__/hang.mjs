// Never exits. Used to prove the timeout kills the child instead of leaving a
// hung OpenCode call alive.
process.stdin.resume();
process.stdin.on("data", () => {});
setInterval(() => {}, 1_000);
