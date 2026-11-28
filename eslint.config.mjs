import { ownershipRule } from "./scripts/import-boundaries/import-boundaries.mjs";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { ownership: { rules: { boundaries: ownershipRule } } },
    rules: { "ownership/boundaries": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Throwaway local scripts, not part of the application.
    "docs/reviews/reproductions/**/*.cjs",
  ]),
]);

export default eslintConfig;
