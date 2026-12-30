# FIXVIBE for Codex

Use an isolated WordPress test installation for the release candidate. Choose FIXVIBE in WordPress, connect the site, and check its installation path and destination account. WordPress pairing and client authorization are separate. A local configuration entry cannot prove live access.

On a fresh install, Connect starts browser login once if Codex registers the new profile and explicitly reports that it is signed out. Cancelled sign-in is never retried automatically. To verify an existing site-specific profile without changing the default, run `node launcher.mjs --check-site fixvibe_example example.org/shop`. Supply the exact installation path. This mode checks the profile endpoint and verifies the site with two read-only calls.

## Preferred route

If the verified FIXVIBE plugin becomes available to your account, use the [plugin directory](https://chatgpt.com/plugins), check the publisher and website, and grant access to the intended installation and tools. Use the same account in Codex where supported. The beta package does not establish a public listing. Do not install two copies under the same name.

## Codex CLI fallback

Use a current [Codex CLI](https://github.com/openai/codex) with remote HTTP MCP and dynamic OAuth registration. This package requires Node.js 22.14 or newer. Review the files and release checksum before running. The CLI must be available as `codex`. In a trusted directory after extracting this package, run

```sh
node setup.mjs
```

This checks for an existing server, queries the publisher's public readiness flag, and runs Codex's own registration command only if needed. The hosted gateway must support the new local-client pilot. A publisher enables it explicitly. If it is disabled, registration stops without changing your client.

Complete sign-in on the same computer that initiated the request. An application listening on a loopback address cannot be identified by its name alone. Only approve a login you just initiated. Confirm the account, selected websites and tools. Do not send authorization links, codes or tokens to anyone.

When your CLI asks you to sign in again, or when an existing server needs additional permissions, run

```sh
node setup.mjs --reauthorize
```

For manual configuration, use the supplied TOML entry in a supported Codex configuration or run the first command below once. Run the second only when authorization is needed. Use these commands only on a compatible gateway after checking its [status](https://fixvibe-connect.fixam01.chatgpt.site/health) for `ready` and `codex_loopback`.

```sh
codex mcp add fixvibe --url https://fixvibe-connect.fixam01.chatgpt.site/api/mcp --oauth-client-registration dcr
codex mcp login fixvibe --oauth-client-registration dcr
```

Use the official CLI credential store. Some clients use a file fallback. Check local policy and keep credentials outside your project. This helper never reads or writes your credential store. The Codex process manages authorization.

## Check the connection

Open a new conversation in the intended client and ask

> Use FIXVIBE to check my connected site with connection_status and verify=true. Report the exact address and effective permissions. Read the site title with site_info. Leave everything unchanged.

Select one site if needed. A response confirming a current site check proves only the reported scope. Missing permissions can require both a WordPress policy update and renewed client consent. Revoke a grant in FIXVIBE Connect. To remove local access, run `codex mcp logout fixvibe` followed by `codex mcp remove fixvibe`. For complete disconnection, also revoke the corresponding key in WordPress.

## Optional project hint

In a trusted project, use the exact site ID from a verified connection. The following example creates a new file without overwriting an existing one.

```sh
node /path/to/setup.mjs --project-site example.org/shop
```

Review and merge the guidance from `AGENTS.example.md` into your project's instructions. The site identifier is an optional hint, never a permission grant. Omit it from shared repositories if the domain is private. The helper accepts canonical ASCII identifiers with simple path segments. For unusual installation paths, select from the authorized list directly.

## راه‌اندازی فارسی

ابتدا در پیشخوان وردپرس سایت را به حساب خودتان متصل کنید. اگر افزونهٔ تأییدشدهٔ FIXVIBE در فهرست حساب شما موجود است، همان را انتخاب کنید. انتشار عمومی نسخهٔ آزمایشی هنوز تأیید نشده است.

برای اتصال مستقیم خط فرمان، بسته را از حالت فشرده خارج کنید و در پوشهٔ آن `node setup.mjs` را اجرا کنید. درگاه باید ورود محلی Codex را فعال کرده باشد. فقط ورود درخواستی خودتان را روی همان دستگاه تأیید کنید. اگر اتصال از قبل ثبت شده است و باید دسترسی را تمدید کنید، `node setup.mjs --reauthorize` را اجرا کنید.

از Codex بخواهید با `connection_status` و گزینهٔ `verify=true` نشانی سایت و مجوزهای واقعی را بررسی کند و با `site_info` عنوان سایت را بخواند. رمز عبور، کد تأیید و لینک ورود را در گفتگو نفرستید.
