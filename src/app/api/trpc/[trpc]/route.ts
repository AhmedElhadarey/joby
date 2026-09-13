import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { createContext } from "@/server/trpc/init";
import { appRouter } from "@/server/trpc/root";

function handler(request: Request) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: request,
    router: appRouter,
    createContext,
    onError({ error, path }) {
      // Errors reach the client as messages; the stack stays server-side.
      console.error(`tRPC error on ${path ?? "<no path>"}:`, error.message);
    },
  });
}

export { handler as GET, handler as POST };
