# Risk labels for PRs

Every PR from a branch in this repo is classified from its diff, on every push:

- **`risk:low`**: a small change that tripped none of the rules below.
- **`risk:needs-review`**: at least one rule tripped, so look closely.

The label is a **hint to reviewers**. It does not approve, block or merge anything, and it does not waive review: that is up to the branch ruleset. The findings behind a label are in the summary of the PR's **Risk classifier** run. Nothing is commented on the PR.

## Files

| File                            | Purpose                                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `workflows/risk-classifier.yml` | Job **Risk classifier**: sets the label                                                                               |
| `workflows/quality-gates.yml`   | Jobs **Diff coverage** and **Duplication delta**, for every PR                                                        |
| `risk/policy.json`              | All tunable rules: categories, limits, red-flag patterns, trusted bots                                                |
| `scripts/risk/*.mjs`            | Dependency-free Node scripts; `risk.test.mjs` holds the unit tests (`node --test .github/scripts/risk/risk.test.mjs`) |
| `scripts/risk/package.json`     | Pins jscpd for **Duplication delta**. The scripts themselves need no install.                                         |
| `CODEOWNERS`                    | Sensitive paths that need a named owner                                                                               |
| `dependabot.yml`                | Weekly pnpm, Docker and jscpd update PRs                                                                              |

### Why it runs on `pull_request`

GitHub blocks `pull_request_target` on public repos by default, so the classifier uses plain `pull_request`. That has three consequences:

- **It runs the PR's own copy** of the workflow, scripts and policy, so a PR can change its own label. The change is visible in the diff, and any change under `.github/` is itself `risk:needs-review`. This is fine for a hint, but **do not make merging depend on the label or on this job's result**. A merge gate has to run trusted code from the default branch, for example through `workflow_run`.
- **Fork PRs are not labelled**, because GitHub gives them a read-only token. Treat them as `risk:needs-review`.
- **PRs with merge conflicts are not classified** until the conflict is resolved, because GitHub does not start `pull_request` workflows for them.

## How a PR is judged

A PR is `risk:needs-review` if **any** of the following is true. If none is, it is `risk:low`. All limits and patterns are in `risk/policy.json`.

### Needs review (any one of these)

1. **A changed file is not docs, tests, static assets or application source.** That means anything under `.github/`, build and dependency files (`package.json`, `pnpm-lock.yaml`, vite/svelte/tsconfig/eslint configs, Dockerfiles, scripts, `.env*`), server-side SvelteKit code (`+server`, `*.server`, hooks, `lib/server`), or any other path.
2. **Application source is too large.** More than `lowRiskMaxLines` changed lines (set in `policy.json`) across `src/**/*.{svelte,ts,js}`.
3. **The PR is too large overall.** More than `limits.maxChangedLines` changed lines (450 now) or `limits.maxFiles` files (10 now), counting every file except `pnpm-lock.yaml`.
4. **The PR is a draft.**
5. **A path looks sensitive.** Auth, token, session, crypto, consent and similar words in the name.
6. **Security red flags in added lines.** Raw HTML (`{@html}`, `innerHTML`), dynamic code, browser storage, new network calls, navigation/postMessage, env access, PHI/PII identifiers, lint/type suppressions, hardcoded secrets.
7. **Test hygiene problems.** Deleted, skipped or focused tests, new tests without assertions, or a net loss of assertions.

The one exception to rule 1 is a Dependabot **patch** bump that only changes version numbers in `package.json` and `pnpm-lock.yaml`, where every changed `package.json` version is one the PR title/body declares and the lockfile change introduces **no new package**.

### Low risk (everything else)

A `risk:low` PR changes only **docs, tests, plain CSS, raster images and small application source**, stays within both size limits, and trips none of the flags above.

### How lines are counted

"Changed lines" is additions plus deletions, per file, summed. The two limits count different sets of files:

- `limits.maxChangedLines` counts **every file** in the PR (except paths in `limits.ignoreForSize`, which holds `pnpm-lock.yaml`).
- `lowRiskMaxLines` counts **only files in that category**.

Example: 40 lines of source, 80 of tests and 20 of docs is 140 lines in total, under 450. The source is judged on its own 40 lines against `lowRiskMaxLines`.

Keep `lowRiskMaxLines` below `maxChangedLines`. If it is higher, the overall limit always trips first and `lowRiskMaxLines` has no effect.

The classifier runs when a PR is opened, pushed to, reopened, edited (which includes changing its base branch), or moved in or out of draft. It recomputes from scratch and
**replaces** the label, so a PR that starts as docs-only and later touches auth code flips to `risk:needs-review`.

A reviewer can correct a label by hand. The correction stays until one of those events runs the classifier again.

A renamed file is judged by both its old and new paths, so moving a file into a lenient location (such as `tests/`) cannot shed the rules of where it came from. Renaming a test file to a path that no longer runs as a test counts as a deleted test.

## Tuning

Compare the labels with what reviewers actually found, and adjust `risk/policy.json`. Red-flag patterns and the path words (`token`, `session`, `role`) are deliberately broad, so expect some false positives.

## Repository settings

1. **Branch ruleset** for the default branch: require at least 1 approval and review from Code Owners. The label does not enforce review, so without these a `risk:needs-review` PR can merge unreviewed.
   Do not make `Risk classifier` a required check: it is skipped on fork PRs and does not run on PRs with merge conflicts.
2. **Code security**: enable secret scanning with push protection and the dependency graph. CodeQL is optional and off by default (see below).

## Verify on the first real PRs

1. **Dependabot PRs.** Dependabot runs get a read-only token by default; the job's `permissions` block should raise it. Confirm the first Dependabot PR gets its label.
2. **Vitest coverage flags.** `Diff coverage` runs `pnpm run test:vitest --coverage.enabled=true --coverage.reporter=lcov ...`, using `@vitest/coverage-v8` (pinned to the same version as `vitest`; bump them together). Run locally, this produces `coverage/lcov.info`.
3. **Missing coverage data.** `vite.config.ts` sets `test.coverage.include` so untested files appear in lcov at 0% instead of being absent, and `coverage.failOnMissingFile` is `true`, so a changed source file with no lcov entry fails the job. If a legitimately uncoverable file trips it (for example a type-only module), add it to `coverage.exclude` in `risk/policy.json` and in `vite.config.ts`.
4. **Duplicate work.** `Diff coverage` installs dependencies and runs vitest again beside `tests.yml`. If CI minutes matter, add the coverage flags to the existing `vitest` job and upload `lcov.info` instead.
5. **Duplication baseline.** `Duplication delta` fails only on clones that `origin/<base>` does not have (`--baseline-from-ref`). Confirm the first runs pass on PRs that add no source, and that jscpd reads `.svelte` files; if the numbers look empty, restrict the pattern to `ts,js`. Tune `--min-lines`/`--min-tokens` or allow a few new clones (`--fail-on-new-clones N`) in `quality-gates.yml` if it is too strict.

## Not included, and why

- **A merge gate or auto-merge.** The label is only a hint. See "Why it runs on `pull_request`" for what a gate would need.
- **Mutation testing (Stryker)** needs configuration inside the project, so it cannot be added from workflow files alone. It is the best next gate for catching tests that pass but prove nothing.
- **Dependency-review and gitleaks/trufflehog actions**: left out to avoid pinning more third-party actions. GitHub-native secret scanning covers secrets without them.
- **CodeQL / SAST**: off by default. It is free on public repos but needs a paid GitHub Code Security license on private ones. See below to turn it on.
- **Complexity thresholds and static analysis beyond ESLint (already in `lint`)**: adding them as gates would fail on existing findings. Add them with a baseline first.

## Enabling CodeQL (optional)

CodeQL adds whole-codebase security analysis (XSS, injection, path traversal, and so on). It is free on public repos; private repos need GitHub Code Security.

1. In Settings → Code security → Code scanning, choose **CodeQL analysis → Set up → Default**, language `javascript-typescript`.
   Default setup and an advanced `codeql.yml` workflow conflict, so use one or the other.
2. Open a PR and confirm the check is named exactly `Analyze (javascript-typescript)`.
3. Observe for a couple of weeks. If it is noisy, fix or dismiss existing alerts first so it only flags new ones.
4. Add `Analyze (javascript-typescript)` to the branch ruleset's required status checks. **Do this only after step 2**: requiring a check that never reports blocks every PR.

To turn it off, remove `Analyze (javascript-typescript)` from the required checks first, then disable code scanning.
