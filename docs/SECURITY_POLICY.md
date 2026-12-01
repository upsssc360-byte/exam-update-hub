# Security and privacy

- Public Git is not a secret store. Keep tokens in provider-managed secret storage, never in code, issues, logs or screenshots. Use limited permissions and separate identities. Rotate leaked credentials and audit provider activity.
- Apply least privilege to bot admin, Drive and CI; use separate staging and production resources. No broad Drive or domain-wide delegation by default.
- Treat external pages, PDFs and model output as untrusted. Allowlist hosts, validate every redirect, restrict network access to prevent SSRF, and enforce file size/type and execution limits. Do not bypass CAPTCHA or site security.
- Secure admin authorization, webhook authenticity and auditing before enabling publishing. Avoid student passwords, OTPs and admit cards.
- Do not enable public links for private content or temporary credentials. Define retention and deletion before collecting personal data.
- Use dependency and secret scanning, reviews, signed-off deployments, rollback and incident response. CI logs must not reveal secrets. No scanner provides a complete guarantee.
- Copyright and publisher terms apply to news; do not distribute pages without appropriate rights.

Report privately as described in [SECURITY.md](../SECURITY.md). A dedicated security contact and incident runbook are Phase 1 tasks.
