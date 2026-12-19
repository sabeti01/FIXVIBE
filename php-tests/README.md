# Offline plugin acceptance

Run with Node 22.14 or newer after installing the development dependencies at the root of v31. Set WP_FIXTURE to an unpacked WordPress root containing the SQLite Database Integration plugin under wp-content/plugins/sqlite-database-integration. Use a fresh fixture with no customer content. The scripts use an in-memory WordPress installation with external HTTP disabled.

```sh
node php-tests/run.mjs
node php-tests/extensions.mjs polylang
node php-tests/extensions.mjs wordpress-seo
node php-tests/extensions.mjs woocommerce
```

For extension tests set WP_PACKAGES to a private fixture folder outside the package. For each requested slug supply its official WordPress.org ZIP as SLUG.zip and the files property of the official versioned package checksum JSON as SLUG.checksum.json. Retrieve them over HTTPS from downloads.wordpress.org/plugin/SLUG.VERSION.zip and downloads.wordpress.org/plugin-checksums/SLUG/VERSION.json. The script verifies every non-directory entry against the SHA-256 manifest and checks the file count before loading PHP.

Tested independently on WordPress 7.1.2 and PHP 8.3 WASM with SQLite. The versions were Polylang 3.9.3, wordpress-seo 29.1 and WooCommerce 11.4.1. Checks cover an English and French post association, saved title and description metadata, product price and inventory, a minimal order summary, and an internal order note with lost-response replay. WooCommerce emitted a database diagnostic during attribute taxonomy initialization under SQLite. The selected product and order assertions passed. Repeat with the target production database engine and extensions on a staging site before rollout. These tests do not certify rendered SEO tags, checkout, payments, emails, publicly reachable routing or external services.
