import { router } from "./init";
import { jobsRouter } from "./routers/jobs";
import { profileRouter } from "./routers/profile";

export const appRouter = router({
  jobs: jobsRouter,
  profile: profileRouter,
});

export type AppRouter = typeof appRouter;
