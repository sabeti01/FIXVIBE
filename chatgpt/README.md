# FIXVIBE for ChatGPT and Codex

The Agent Plugin ZIP bundles a remote OAuth MCP connection, a setup skill, package metadata and a logo. Install the separate WordPress ZIP in WordPress. Building a ZIP does not publish an integration.

## Connect a test site

1. On a dedicated HTTPS WordPress installation, open **FIXVIBE**, inspect the destination account and installation path, then approve the selected tools. Verify your site appears in [FIXVIBE Connect](https://fixvibe-connect.fixam01.chatgpt.site/).
2. In [ChatGPT Plugins](https://chatgpt.com/plugins), choose the verified FIXVIBE listing if available to your account. Install it and complete connection. While public review is pending, the [custom MCP route](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) requires a suitable plan and workspace permission. Where available, choose **+ → Add custom MCP server**, use `https://fixvibe-connect.fixam01.chatgpt.site/api/mcp` and OAuth with dynamic client registration. If offered, a package upload may use the matching `FIXVIBE-ChatGPT-<version>.zip`. Verify the publisher and permission warnings.
3. Sign into the same gateway account, select the exact site and required tools, then approve. If scope changes or you add a second site, renew the client's authorization. A WordPress key alone cannot confer public v4 access.
4. Ask the assistant to verify the site using `connection_status` with `verify=true`, then confirm live title and address using `site_info`. For v4, check `capabilities` if authorized. If the hosted gateway lacks verification support, use basic status and a separate live read. Report only the tested permissions.

The [compatibility matrix](../docs/client-compatibility.md) explains platform limits. The [Codex helper](../codex/README.md) is a separate CLI fallback. Neither developer setup nor a private Sites link grants a public directory listing.

## اتصال در نسخهٔ وب

در پیشخوان وردپرس وارد FIXVIBE شوید و سایت و مجوزهای دلخواه را تأیید کنید. در بخش Plugins حساب ChatGPT، در صورت دسترسی، افزونهٔ رسمی را نصب و همان حساب را متصل کنید. تا پیش از انتشار عمومی، افزودن سرور سفارشی فقط برای حساب‌های واجد شرایط قابل استفاده است. روی افزودن سرور بزنید و نشانی بالا و OAuth را انتخاب کنید. اگر این گزینه در حساب شما موجود نیست، سیاست فضای کاری و شرایط حساب را بررسی کنید.

پس از اتصال، از دستیار بخواهید نام و نشانی سایت و دسترسی واقعی را بررسی کند. برای دسترسی جدید، مجوز همان حساب را تمدید کنید. هیچ رمز، توکن یا لینک ورود را در گفتگو قرار ندهید.

## Release preparation

Run `node chatgpt/build.mjs` after installing the locked dependencies. The builder checks package consistency and exits with a SHA-256 digest for `dist/FIXVIBE-ChatGPT-<version>.zip`. Local checks do not replace the OpenAI portal scan. The [submission dossier](../docs/client-submission.md) contains review requirements and remaining external steps. Additional QA prompts live in [client-regression.md](../docs/client-regression.md).
