# No authentication; single seeded user, localhost only

This is a personal tool run by one person on one machine, so it ships with no
login, no signup and no auth library — the server binds to localhost and every
request resolves to a single user row seeded at migration time. The spec called
for Better Auth with email/password and Google; that was written for a
multi-tenant product, and this is not one.

## Consequences

Every table that holds candidate data still carries its `userId` foreign key and
every query still filters on it. That costs nothing today and means adding real
auth later is wiring rather than a schema migration.

The safety of this decision is entirely conditional on the deployment shape. An
app with no auth holding a CV, salary expectations and application history is
fine on `127.0.0.1` and is **not** fine on a LAN, a tunnel or a VPS. If this is
ever exposed to a network, a gate must exist before that happens, not after —
see the security note in the README.
