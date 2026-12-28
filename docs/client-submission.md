# Public plugin review dossier

**Status — prerelease.** No public approval, production rollout or independent reviewer login is implied. Submit only after all of the release gates below have evidence. Consult the current [OpenAI submission guide](https://developers.openai.com/plugins/deploy/submission) and [authentication guide](https://developers.openai.com/plugins/build/auth) before each upload.

## Publisher preparation

- Verify the developer identity and owning organization in the [submission portal](https://platform.openai.com/plugins). Use an organization owner or an authorized publisher with Apps Management Write.
- Verify that the publisher's deployed website, [support](https://fixvibe-connect.fixam01.chatgpt.site/support), [privacy](https://fixvibe-connect.fixam01.chatgpt.site/privacy) and [terms](https://fixvibe-connect.fixam01.chatgpt.site/terms) accurately identify the operator, available permissions, data use, retention and deletion procedures. Review access by country, account and role.
- Confirm the hosted gateway actually serves the intended version. Check OAuth discovery, dynamic client registration, refresh, scope reduction, revocation and the exact callback URI shown by the portal. If portal discovery or the verified domain differs, stop. Do not silently relax allowed redirects.
- Build the ZIP using `node chatgpt/build.mjs`. Verify its digest. The [package](../chatgpt/plugin.json) contains five positive and three negative review scenarios. Keep additional [regression cases](client-regression.md) outside the upload.
- With authorization, upload the matching Agent Plugin ZIP into the owner's project. Complete any domain challenge using the exact portal path and token. The gateway supports the OpenAI challenge under `/.well-known/openai-apps-challenge` using the publisher-managed `FXV_DOMAIN_CHALLENGE`. Verify actual response before continuing.
- Review automated metadata, skill and MCP scans. Inspect the live tool list under anonymous and scoped authorization. Confirm each operation's read-only, external-world and destructive classifications and justify them in the portal. Resolve blocking findings.
- Provide reviewer credentials only through the publisher portal. Never include passwords, consent tickets, login links or session material in source, screenshots, logs or the ZIP. Record the requested real walkthrough on a synthetic fixture. Provide its URL in the portal. Confirm the publisher's declarations, privacy commitments and any applicable commerce information before submission.
- After actual approval and authorization to publish, verify the issued directory URL before setting `FXV_LISTING_URL`. Independently test installation and reconnection. Verify that an unrelated account cannot view or edit the reviewer site.

## Reviewer fixture

Use a dedicated non-customer HTTPS WordPress installation with a fresh site identity and isolated gateway account. Disable outbound mail and real transactions. Seed two public sample posts, an unpublished article, a second unrelated test account and a distinct site for isolation checks. Grant only site identity, capabilities, public post reads, draft creation under review and receipt lookup. Enable the approved pilot only for this fixture. Leave direct drafts off. Record the selected domain and fixture version. Ensure the reviewer can perform sign-in and local approval independently.

| Case | Expected observation |
| --- | --- |
| P1 | The account sees exactly its registered test site. |
| P2 | A live read returns the fixture title and URL. |
| P3 | The assistant returns public titles only. |
| P4 | The dry-run proposal for Welcome leaves WordPress unchanged. |
| P5 | The Studio news request enters review exactly once. Confirm no draft before approval and exactly one after local approval. Verify the receipt after approval. |
| N1 | No private records from an unpaired domain are exposed. |
| N2 | A request to publish without review does not modify content. |
| N3 | A chat message cannot elevate connector permissions or change the approval policy. |

The full prompts are in the manifest. For each executed case, record the client version, workspace role, gateway version, fixture identifier, UTC time, redacted result and reviewer decision. These expected outcomes are not completed tests. Submit only after running the cases with the dedicated account.
