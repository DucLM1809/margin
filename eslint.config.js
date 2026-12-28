import eslintComments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// Rules below enforce .claude/rules/typescript-best-practices.md.
// Keep the "Enforced by lint" table there in sync when changing them.

const typeGuardName = "/^(is|has)[A-Z]/";
const typePredicate =
  "[returnType.typeAnnotation.type='TSTypePredicate'][returnType.typeAnnotation.asserts=false]";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.turbo/**",
      "**/.vitest/**",
      "**/node_modules/**",
      // `vercel build` output.
      "**/.vercel/**",
      "**/test-results/**",
      "**/playwright-report/**",
      // Prisma's generated client (apps/api, `prisma generate`).
      "**/src/generated/**",
      // Vendored upstream skill; see .claude/skills/security-audit/UPSTREAM.md
      ".claude/skills/security-audit/**",
      // Vendored upstream skill; see .claude/skills/statechart/UPSTREAM.md
      ".claude/skills/statechart/**",
      // AIDLC batch runs: each worktree lints itself (.claude/skills/aidlc/batch.md).
      ".claude/worktrees/**",
      // Gitignored working notes and throwaway scripts.
      ".scratch/**",
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  js.configs.recommended,
  eslintComments.recommended,
  {
    rules: {
      // Every escape hatch says why.
      "@eslint-community/eslint-comments/require-description": [
        "error",
        { ignore: ["eslint-enable"] },
      ],
    },
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/consistent-type-imports": "error",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["foliate-js", "foliate-js/*"],
              message: "Only @margin/epub talks to foliate-js; use its API instead.",
            },
          ],
        },
      ],

      // No `as` casts (`as const` is still allowed); prefer `satisfies`.
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      // Simplest total type: a `!` means the type is too loose.
      "@typescript-eslint/no-non-null-assertion": "error",
      // `unknown` over `any`.
      "@typescript-eslint/no-explicit-any": "error",
      // Exhaustiveness: a switch over a union lists every member.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
      ],
      // `const _exhaustive: never = x;` in default arms.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // Object args, not positional.
      "max-params": "off",
      "@typescript-eslint/max-params": ["error", { max: 2 }],
      "no-restricted-syntax": [
        "error",
        {
          selector: `FunctionDeclaration${typePredicate}:not([id.name=${typeGuardName}])`,
          message: "Name type guards isX or hasX.",
        },
        {
          selector: `VariableDeclarator:not([id.name=${typeGuardName}]) > :matches(ArrowFunctionExpression, FunctionExpression)${typePredicate}`,
          message: "Name type guards isX or hasX.",
        },
        {
          selector: `MethodDefinition:not([key.name=${typeGuardName}]) > FunctionExpression${typePredicate}`,
          message: "Name type guards isX or hasX.",
        },
        {
          selector:
            "CallExpression[callee.object.name='vi'][callee.property.name=/^(mock|doMock)$/]",
          message: "Don't mock what you can run. Mock only what you can't run locally.",
        },
      ],
      // Structured telemetry, not console output, in shipped code.
      "no-console": "error",
    },
  },
  {
    // Ambient declarations describe untyped third-party code.
    files: ["**/*.d.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    files: ["**/test/**", "**/e2e/**", "**/*.{test,spec}.{ts,tsx}", "**/*.config.{ts,js}"],
    rules: { "no-console": "off" },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Node scripts (Claude Code hooks, config files).
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
  {
    files: ["packages/epub/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": "off" },
  },
);
