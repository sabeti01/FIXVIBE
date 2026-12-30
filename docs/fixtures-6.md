# Rebuild and verification on Windows x64

Stable native builds require a Windows SDK SignTool executable at FXV_SIGNTOOL, an already authorized CurrentUser certificate selected by its public thumbprint FXV_SIGN_CERT, and the trusted HTTPS timestamp service FXV_TIMESTAMP_URL. Keep private keys in the provider. The builder checks the signing tool, signs the fresh executable, checks the publisher and timestamp, then creates the ZIP and its checksum. A missing certificate stops a stable build. See [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool) and [Authenticode verification](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature).

Use a clean checkout and a disposable database. Run these commands from the product root. Supply the fixtures through process environment variables. No host paths or site data are bundled.

| Variable | Required input |
|---|---|
| WP_FIXTURE, FXV_TEST_WORDPRESS | Same clean WordPress directory without wp-config.php. Include SQLite Database Integration under wp-content/plugins with its db.copy |
| WP_PACKAGES | Official WooCommerce, Yoast, Rank Math and Polylang test packages with matching fixture checksums |
| ELEMENTOR_FIXTURE | Unpacked Elementor test tree |
| WP_PREVIOUS_ZIP, WP_ALPHA_ZIP | Local archives 3.3.0 and 4.0.0-alpha.1 |
| WP_BETA4_ZIP, WP_BETA5_ZIP, WP_51_ZIP | 4.0.0-beta.4, 5.0.0-beta.1 and 5.1.0-rc.1 |
| FXV_BETA_DIR | Prior test builds, including beta 5 central and private, RC3 version 5 WordPress and central ZIPs and RC2 version 6 central ZIP |
| FXV_CENTRAL_BASELINE | Compiled 3.3.0 central entry point |
| FXV_EDITOR_PHP | PHP-WASM version string such as 8.3 |
| FXV_LINT_PHP | PHP CLI executable with SQLite, sodium and ZIP |
| FXV_BUN | Bun 1.5.0 executable |
| FXV_TEST_PYTHON, CHROME, PLAYWRIGHT_BROWSERS_PATH | Python runtime, actual Chrome executable and local Playwright test browsers |

Run npm ci --ignore-scripts --no-audit --no-fund at the root and again with --prefix qa. Run node build.mjs then node tests/v6-setup.mjs ../inputs.json. This writes a new inventory or compares the existing one. Verify first-run hashes against an authorized reference. The inventory includes representative files for unpacked dependencies, not full directory digests. The test runner never requests database credentials. For the standalone editor test only, copy the clean tree to an empty temporary directory and copy the SQLite db.copy to wp-content/db.php. Never use an existing installation.

Run node --test --test-concurrency=1 tests/*.test.mjs and node --test qa/test/*.test.mjs. Run the central integration once normally and once with --upgrade5. Set FXV_TEST_PUBLIC_REVIEW=1 for the reviewed path. Set FXV_PHP_VOLUME=1 only in a dedicated central integration run to exercise 1000 distinct text saves. The test refreshes access without replaying writes. Use node tests/v6-load.mjs for the local concurrency steps and node tests/v6-stability.mjs for the paired comparison. All peers in those benchmarks are simulated. No live traffic is generated.

Release decisions use node tests/verify-stable.mjs ../matrix.json with limited, public or complete as the final argument. A candidate always fails the stable gate.
