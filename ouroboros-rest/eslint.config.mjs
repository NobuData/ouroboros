// @ts-check
import eslint from "@eslint/js";
import prettierRecommended from "eslint-plugin-prettier/recommended";
import globals from "globals";
import tseslint from "typescript-eslint";

import { ouroborosPlugin } from "./src/modules/vault/no-secret-logging.mjs";
import { noSecretResponses } from "./src/modules/internal/no-secret-responses.mjs";
import { noCaKeyEscape } from "./src/modules/farm/no-ca-key-escape.mjs";

/**
 * The plugin all three local rules are registered through, as `ouroboros/…`.
 *
 * Composed here rather than in any rule's own file because a flat config may define a plugin
 * name once: two config blocks each declaring `ouroboros` with a different object is an error,
 * not a merge. The vault's export is the base — it is where the plugin started (#222) — and
 * #224's and #250's rules are added to it.
 */
const ouroboros = {
  ...ouroborosPlugin,
  rules: {
    ...ouroborosPlugin.rules,
    "no-secret-in-internal-response": noSecretResponses,
    "no-ca-key-escape": noCaKeyEscape,
  },
};

/**
 * ESLint flat config for ouroboros-rest (docs/CONVENTIONS.md § 6).
 *
 * Two things about it are deliberate:
 *
 *   * The TypeScript rules are the *type-checked* set. The whole point of a strict
 *     `tsconfig` is that the types are trustworthy, and the rules that read them are
 *     the ones that catch a floating promise or an `any` leaking out of a library.
 *   * Prettier runs as a lint rule rather than as a second command. `docs/CONVENTIONS.md`
 *     § 3 lists formatting as something `yarn lint` covers, so a badly formatted file
 *     fails CI the same way a badly typed one does — there is no separate check to
 *     forget. `yarn format` is the fixer, not the gate.
 */
export default tseslint.config(
  // Build output and coverage reports are generated: linting them reports on code
  // nobody wrote and nobody can fix.
  { ignores: ["dist/**", "coverage/**"] },

  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  prettierRecommended,

  {
    languageOptions: {
      // Node for the application, Jest for the spec files beside it. Neither adds a
      // browser global — nothing in this module runs in one.
      globals: { ...globals.node, ...globals.jest },
      parserOptions: {
        // Resolves each file through the tsconfig that actually owns it, so the
        // type-aware rules above see the same types `yarn typecheck` does.
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    rules: {
      // A leading underscore is how this codebase says "this parameter is part of the
      // signature and deliberately unread" — a framework callback that only wants its
      // second argument, or a table-driven test whose first column is the case name.
      // `tsconfig.json`'s noUnusedParameters already reads it that way; this is the same
      // rule for the linter, so the two do not disagree about the same file.
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },

  {
    // Issue #28's acceptance criterion, as a rule rather than as a review habit: every
    // consumer reads configuration through the typed AppConfigService, and nothing
    // outside src/modules/config/ names an environment variable at all. A module that
    // reaches for process.env directly gets an unvalidated string, skips the redaction
    // rules, and moves the failure from boot to the first request that needed the value.
    //
    // Five kinds of file are exempt and all of them are boundaries rather than
    // exceptions: src/main.ts is the process entry point, which is *where* the environment
    // is read, and its spec is what proves it reads the real one. The integration suites
    // (#30) are the third — they are handed a database by whoever runs them, exactly as
    // the process is handed one by its operator, and there is nothing typed to read it
    // through before an application has been built around it. src/testing/ (#37) is the
    // fourth, and it is the same boundary seen from the other side: it is the thing that
    // *does* the handing, so `OURO_DATABASE_URL` is its output rather than its input.
    //
    // The fifth is src/auth/auth.config.ts (#700), and it is the first one for the same
    // reason src/main.ts is: it is a *second* process entry point. `@better-auth/cli` runs
    // it with no application anywhere, so there is no AppConfigService to read through —
    // it validates the environment itself, through the same `loadConfiguration` main.ts
    // uses, and hands the result to the same factory the application does.
    files: ["src/**/*.ts"],
    ignores: [
      "src/main.ts",
      "src/main.spec.ts",
      // The deployment preflight (#1611) is a second process entry point, and reads the
      // environment the same way main.ts does — through loadConfiguration.
      "src/preflight/preflight.ts",
      "src/auth/auth.config.ts",
      "src/auth/auth.config.spec.ts",
      "src/modules/config/**/*.ts",
      "src/testing/**/*.ts",
      "src/**/*.integration-spec.ts",
    ],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message:
            "Read configuration through AppConfigService (src/modules/config). " +
            "Only src/main.ts touches process.env — see issue #28.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "node:process",
              importNames: ["env"],
              message:
                "Read configuration through AppConfigService (src/modules/config) — issue #28.",
            },
            {
              name: "process",
              importNames: ["env"],
              message:
                "Read configuration through AppConfigService (src/modules/config) — issue #28.",
            },
          ],
        },
      ],
    },
  },

  {
    // Issue #222's last acceptance criterion, as a rule rather than as reviewer vigilance:
    // decrypted material lives only in request scope and never reaches a log. The rule
    // reports any identifier naming secret material — `secret`, `plaintext`, `dek`, `kek`,
    // `credential`, `password`, `master`, `material` — inside a call to a log sink. It is
    // deliberately loud rather than clever; `src/modules/vault/no-secret-logging.mjs` argues
    // why a name-based rule is the honest shape and why there is no allow-list.
    //
    // Applied to the whole service rather than to `src/modules/vault/` alone, because the
    // vault is where plaintext is *produced* and the modules that will consume it — AD.2's
    // credential lifecycle (#223), the provider adapters (#217/#218/#220) — are where it
    // would actually be logged. A rule scoped to the producer would be a rule that never
    // fired on the mistake it exists to catch.
    //
    // `src/modules/config/` is the one exemption, and it is the same shape as the
    // `process.env` exemption above: that directory names secrets *because* it is what
    // redacts them, so `SECRET_VARIABLES` and `redactDatabaseUrl` are the rule working
    // correctly and reporting the file that implements it.
    files: ["src/**/*.ts"],
    ignores: ["src/modules/config/**/*.ts"],
    plugins: { ouroboros },
    rules: { "ouroboros/no-secret-logging": "error" },
  },

  {
    // Issue #224's last acceptance criterion, as a rule rather than as reviewer vigilance:
    // *no other internal endpoint returns secret material*. Decision P3 says a worker never
    // holds a provider credential — a cloud provider is reached through the invocation proxy
    // and a lease carries an address — and this refuses the field that would make that false.
    //
    // Scoped to `src/modules/internal/`, which is the whole of the engine-facing surface: the
    // two `/internal` controllers live there, `internal.module.spec.ts` asserts that they are
    // the only two, and a rule applied to the rest of the service would fire on every
    // legitimate mention of a key in the vault. `src/modules/internal/no-secret-responses.mjs`
    // argues why its word list differs from the logging rule's, and why `key` is denied here
    // and not there.
    //
    // The rule's own spec is exempt: it drives ESLint's `RuleTester` over source strings that
    // *contain* the mistake, which is the rule working rather than the file being wrong.
    //
    // CL.1's research tool surface (#614) is engine-facing too, and lives beside its SPI rather
    // than in `internal/`: its controller, its request DTO and the invoker that builds its answer
    // are held to the same rule, so no tool setting or credential can reach the engine.
    files: [
      "src/modules/internal/**/*.ts",
      "src/modules/research/tools/tools.internal.*.ts",
      "src/modules/research/tools/research-tool.invoker.ts",
    ],
    //
    // One shipped exemption, and it is the design of DH.2 (#1303): `harness.credential.ts` is
    // the one file that names a credential the internal surface hands out on purpose — the
    // run-scoped harness token. It is not a provider credential: it opens no key, names no
    // provider, buys one alias for one stage of one run for two hours, and is useless outside
    // the internal network. The rest of `internal/harness/` stays under the rule, which is
    // why the token is minted and shaped in this file alone and every other file holds only
    // its digest or the ids it is bound to.
    ignores: [
      "src/modules/internal/no-secret-responses.spec.ts",
      "src/modules/research/tools/*.spec.ts",
      "src/modules/internal/harness/harness.credential.ts",
    ],
    plugins: { ouroboros },
    rules: { "ouroboros/no-secret-in-internal-response": "error" },
  },

  {
    // Issue #250's fourth acceptance criterion, as a rule rather than as reviewer vigilance:
    // *the CA private key never leaves the vault service*. The rule reports any identifier
    // naming CA key material — a name whose words include `key` beside `sealed`, `private`,
    // `ca`, `authority` or `signing`, or `pkcs8` — **anywhere in the file**, which is blunter
    // than the logging rule on purpose; `src/modules/farm/no-ca-key-escape.mjs` argues why the
    // property being protected is an architecture rather than a habit.
    //
    // Two exemptions in the shipped code, and they are the whole design:
    //
    //   * `farm.authority.ts` is the one service allowed to unwrap the key. Making it singular
    //     is what the rule is for.
    //   * `farm/x509/` takes a `KeyObject` as a parameter and imports nothing from this
    //     service — no repository, no DTO, no resource — so there is no path from it to a
    //     response. Its own header is where that is argued.
    //
    // Test support is exempt as well, and for a different reason rather than a weaker one: a
    // suite that could not generate an authority could not test one, and `farm.authority.spec.ts`
    // asserts the zeroization directly — which means naming the buffer the key was in. None of
    // these files ship (`tsconfig.build.json` excludes them), so none of them is a path a key
    // could take out of the process, which is the property the rule protects. It is the same
    // exemption `no-secret-responses.spec.ts` has, widened to the fixture the suites share.
    files: ["src/modules/farm/**/*.ts"],
    ignores: [
      "src/modules/farm/farm.authority.ts",
      "src/modules/farm/x509/**/*.ts",
      "src/modules/farm/**/*.spec.ts",
      "src/modules/farm/**/*.integration-spec.ts",
      "src/modules/farm/**/*.fixture.ts",
      "src/modules/farm/no-ca-key-escape.d.ts",
    ],
    plugins: { ouroboros },
    rules: { "ouroboros/no-ca-key-escape": "error" },
  },

  {
    // `unbound-method` is about a method that has been separated from its object and will
    // therefore be called with the wrong `this`. In a spec, `expect(repository.list)` does
    // exactly that separation and never calls anything — it hands Jest the mock so it can be
    // asked what it was called with — so every occurrence in a test file is a false positive.
    // This is the disable typescript-eslint's own documentation recommends for the case; the
    // alternative is `eslint-plugin-jest`'s rule, which is the same exemption plus a
    // dependency.
    //
    // Narrowed to the two suffixes that *are* tests, so a `this`-losing bug in application
    // code is still an error.
    files: ["**/*.spec.ts", "**/*.integration-spec.ts"],
    rules: {
      "@typescript-eslint/unbound-method": "off",
    },
  },

  {
    // U.2's fourth acceptance criterion (#166), as a rule as well as a test: the code view's
    // parser reads a workflow file as syntax and never runs it (decision C2).
    // `code.parser.static.spec.ts` scans the parser's whole module graph for every way back in;
    // these two rules refuse the two most obvious ones at lint time, in every file of the code
    // projection.
    files: ["src/modules/workflows/code.*.ts"],
    rules: { "no-eval": "error", "no-new-func": "error" },
  },

  {
    // This file, the two jest configs and `jest.esm-transform.cjs` are configuration, not
    // application code: they are outside `tsconfig.json`'s `include`, so the type-aware
    // rules have no program to read them against. They are still linted and still
    // formatted — only the rules that need types are dropped.
    files: ["**/*.mjs", "**/*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },

  {
    // `require` is what a `.cjs` file is for. Jest loads a transform synchronously, so
    // `jest.esm-transform.cjs` cannot be an ES module and cannot import one — which is
    // the same constraint the file exists to work around, seen from the other side.
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
