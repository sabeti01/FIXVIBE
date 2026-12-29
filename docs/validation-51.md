# FIXVIBE 5.1.0-rc.1 staging checks

See [the PHP draft guide](php-drafts-51.md) for scope and operator steps. Results here concern disposable fixtures. They do not certify a production site, guarantee arbitrary PHP will run, or establish that an OAuth client suppresses its own prompts.

## Private draft workflow

- The native PHP CLI editor fixture with a disposable SQLite database performed 1,000 consecutive text saves after administrator logout. It verified that the original file remained unchanged and the draft was absent from autoloaded options. It also checked another key, expiry, policy changes, role reset, revocation, contention, original-file drift and a separate approval requirement on live edits.
- The WordPress integration fixture used the distribution ZIP, a compiled private Worker and real plugin admin forms. It exercised a single opt-in, exact replacement, whole-file updates, stale hashes, replay, a syntax error, escaped source display, 24 consecutive changes, simultaneous edits to the original, stale release forms and a two-file approval. It also verified another save after publication, explicit revocation, theme rollback and the global pause control.
- An early fault-injection test tried to remove PHP from WordPress's editable extension list. Core restores the default extensions. The corrected test raises a fixture exception while WordPress opens the second file. It verifies that the partial clone is removed, the original remains active, the draft is retained and a subsequent approved publication succeeds.
- The public catalog receives no PHP drafting or publication operation. Private discovery includes the five relevant tools in workflow, design and full. Authentication, ownership, WordPress capabilities and the site policy are checked independently.

## Reproduction

Run `node build.mjs` before the integration tests. Use the disposable fixtures described in [the operator guide](php-drafts-51.md). For the focused path set FXV_EDITOR_PHP to 8.0, 8.1 or 8.3 and run `node tests/wordpress.mjs --php-only`. The normal `node tests/wordpress.mjs` run includes the same workflow and the older private integration scenarios.

The local runs also covered 86 Node tests, six QA tests, 39 Python tests, PHP lint, editor rollback, upgrades, WordPress plugin fixtures, browser flows, Codex test accounts and the Windows x64 launcher with a simulated CLI. The 960-second elapsed-time scenario and the separate 1,000-write public workflow test exercise ordinary post drafts. The continuous PHP test checks 1,000 saves in the editor fixture.

## Interpretation

The private PHP workflow passed on PHP 8.0, 8.1 and 8.3. The local HTTPS and Codex integration completed 57 verified HTTPS requests. The isolated private transport benchmark succeeded in 420 of 420 comparable runs. The median across warm scenarios fell from 22.30 ms on the 3.0 reference to 13.87 ms on this build (37.8%). A separate run during concurrent integration tests measured 28.25 ms and 20.26 ms (28.28%). The 30% timing target was sensitive to machine load.

The PHP preview shows text. Publication uses WordPress's inactive theme editor and a theme switch. Runtime errors, database side effects and theme-specific settings still require staging and independent recovery. The test suite does not publish to GitHub, install a plugin on a customer site, sign the Windows launcher or test a production ChatGPT account.

[Private gateway benchmark](../reports/benchmark.fa.md) and [public transport measurements](v4-benchmark.json) use simulated WordPress responses. They exclude model time, the public internet, real PHP execution and human review.

