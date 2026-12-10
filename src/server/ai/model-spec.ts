/**
 * The shape OpenCode's `-m` flag accepts: `provider/model`, optionally with a
 * `#variant` suffix. Kept in its own import-free module because the startup
 * guard in `env.ts` and the transport both need it, and neither should pull in
 * the other.
 *
 * This is intentionally stricter than OpenCode's own grammar in one place: no
 * whitespace and no quote characters, because the value is passed on a command
 * line and a shell is involved on Windows.
 */
const MODEL_SPEC = /^[^/#\s"']+\/[^#\s"']+(?:#[^#\s"']+)?$/;

export function isOpenCodeModelSpec(value: string): boolean {
  return MODEL_SPEC.test(value);
}
