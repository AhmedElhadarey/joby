# One Next.js app with lint-enforced seams, not a pnpm monorepo

The spec proposed `apps/{web,worker}` plus eight packages. We build a single
Next.js app instead, with the same boundaries expressed as directories under
`src/server/` and enforced by a `no-restricted-imports` ESLint rule — UI cannot
reach into data access, and server code cannot import React.

## Consequences

A workspace whose packages all deploy together, to one machine, for one user
buys enforced boundaries at the cost of sixteen config files, build ordering,
and a rebuild whenever a shared type changes. A lint rule gives most of the
enforcement for none of that, and the layout promotes to real packages later by
moving files rather than rewriting logic.

The enforcement is genuinely weaker: a lint rule can be disabled inline, whereas
a dependency graph cannot be talked around. If this ever grows a second
deployable — the background worker is the obvious candidate — that is the moment
to revisit, not before.
