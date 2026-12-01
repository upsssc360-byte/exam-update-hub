# Secrets management and incident response

**Implemented:** repository exclusions, secret scanning workflow and example name validation. **Configured but not deployed:** empty examples; no secret stores. **Planned:** environment-specific provider secret stores and narrow identities. **Owner action:** revoke exposed PAT and confirm privately without sharing its value; review Telegram token exposure.

## Identity and storage

The previously shared GitHub PAT is **compromised until the owner confirms revocation**. Do not reuse it. Prefer GitHub App or fine-grained, short-lived, repository-scoped credentials over a classic broad PAT. Owner manages authentication using GitHub's own interface or a local credential manager, never by pasting secrets into chat, files, tickets, PRs or screenshots.

Future Worker runtime secrets go in Cloudflare environment-specific secrets; deployment identities belong to restricted GitHub environments and do not go into runtime Worker bindings. Use distinct values and provider identities per environment. Define only required secrets for each job, remove unused values, avoid broad Drive and organization privileges. Channel and folder IDs are sensitive operational identifiers but not equivalent to authentication credentials. Never put secrets in Wrangler `vars`.

Wrangler environment variables and bindings, including secrets, are non-inheritable; define them independently per environment. Avoid `.env` merging across environments: prefer separate `.dev.vars.<environment>` files in ignored local paths and disable dotenv fallback when appropriate. Verify the actual Wrangler behavior and permission boundaries before deployment. An environment-specific key name alone does not prove which credential it contains.

## Rotation / leak response

1. Immediately revoke/rotate the affected credential at its issuing provider; remove unnecessary permissions and sessions. A Git history rewrite alone does not revoke a token.
2. Pause affected automation and containment; inspect provider audit logs, repository access, actions runs and unusual charges without exposing credential values.
3. Create a replacement with least privilege in the provider's secure interface; independently update each affected environment. Do not use chat, CLI arguments or committed files.
4. Review redacted logs and leaked artifacts; delete exposed CI logs where appropriate and follow GitHub guidance for Git history cleanup if required. Alert owner privately.
5. Test access denial for the old credential and required access for the replacement; record time and scope, not values. Document incident and follow-up.

Routine rotation schedule and incident contacts need owner assignment before launch. Scanners can miss secrets; masking is not guaranteed for transformed values.

Reference: [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/), checked 2026-12-01.
