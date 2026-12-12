import { defineConfig } from "vite-plus";

const GENERATED = [
  "**/routeTree.gen.ts",
  "**/*.gen.ts",
  "**/.cloudflare/**",
  "**/migrations/**",
  "**/dist/**",
  "**/uniwind-types.d.ts",
];

export default defineConfig({
  // Tests resolve platform files like the web app: `.web.*` first.
  resolve: { extensions: [".web.tsx", ".web.ts", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"] },
  fmt: {
    ignorePatterns: [...GENERATED, "docs/**", "**/*.md"],
    printWidth: 120,
  },
  lint: {
    ignorePatterns: GENERATED,
    jsPlugins: [{ name: "react-doctor", specifier: "oxlint-plugin-react-doctor" }],
    options: { typeAware: true, typeCheck: true },
    rules: {
      // logEvent() in @duckbot/harness is the only sanctioned console sink (AGENTS.md "Privacy in Logs").
      "no-console": "error",
    },
    overrides: [
      {
        // Surfaces and shared UI never reach server-only code (docs/architecture/monorepo.md).
        files: ["packages/{ui,tokens,features,data,domain}/**", "apps/{desktop,mobile}/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                { group: ["@duckbot/harness", "@duckbot/harness/*"], message: "Only apps/web imports the harness." },
                { group: ["@duckbot/db", "@duckbot/db/*"], message: "Only apps/web and harness import db." },
                { group: ["cloudflare:*"], message: "Worker-only module." },
              ],
            },
          ],
        },
      },
      {
        files: ["**/*.test.ts", "**/*.test.tsx", "**/e2e/**", "**/scripts/**"],
        rules: { "no-console": "off" },
      },
    ],
  },
  test: {
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/e2e/**", "**/.cloudflare/**", "**/dist/**"],
  },
});
