import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";

import { db, schema } from "@/server/db/client";

/**
 * There is no authentication (ADR-0002): this is a single-user tool bound to
 * localhost. The context still resolves a concrete userId and every query still
 * filters by it, so adding real auth later means changing this function and
 * nothing else.
 */
export async function createContext() {
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .limit(1);

  return { db, userId: user?.id ?? null };
}

export type Context = Awaited<ReturnType<typeof createContext>>;

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        // Surfaced to the client so forms can show per-field messages.
        zodError:
          error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

/**
 * Requires the seeded user to exist. Not an auth check — a setup check: it
 * turns "database not seeded" into a clear message rather than a null crash.
 */
export const userProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.userId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "No user found. Run `pnpm db:seed` to initialise the database.",
    });
  }
  return next({ ctx: { ...ctx, userId: ctx.userId } });
});
