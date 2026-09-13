import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Layer boundaries.
 *
 * This project is one Next.js app rather than a workspace of packages
 * (ADR-0004), so the separation a dependency graph would enforce is enforced
 * here instead. These rules are the boundary — if one fires, the import is
 * wrong. Do not disable them inline.
 */
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  {
    name: "jobhunter/ui-cannot-reach-into-data-or-models",
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/app/api/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/db/*", "@/server/db"],
              message:
                "UI must not touch data access directly. Go through a tRPC procedure in src/server/trpc/routers.",
            },
            {
              group: ["@/server/ai/*", "@/server/ai"],
              message:
                "UI must not call a model directly. Add a service and expose it through tRPC.",
            },
            {
              group: ["@/server/services/*", "@/server/matching/*"],
              message:
                "UI must not import server services. Go through a tRPC procedure.",
            },
            {
              group: ["@/server/env"],
              message:
                "Server environment must never reach the browser bundle.",
            },
          ],
        },
      ],
    },
  },

  {
    name: "jobhunter/server-is-not-a-react-app",
    files: ["src/server/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "react",
              message:
                "Server code must not depend on React. Keep rendering concerns in src/app and src/components.",
            },
            {
              name: "next/navigation",
              message: "Server code must not depend on Next's router.",
            },
          ],
          patterns: [
            {
              group: ["@/components/*", "@/app/*"],
              message:
                "Server code must not import UI. The dependency runs the other way.",
            },
          ],
        },
      ],
    },
  },

  {
    name: "jobhunter/matching-engine-stays-pure",
    files: ["src/server/matching/**/*.ts", "src/server/domain/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/db/*", "@/server/db", "drizzle-orm"],
              message:
                "The matching engine is pure functions over plain data so every rule is testable without a database. Map rows to domain views in src/server/db/repository.ts instead.",
            },
          ],
        },
      ],
    },
  },

  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "drizzle/**",
  ]),
]);

export default eslintConfig;
