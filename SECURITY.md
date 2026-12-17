# Security policy

Do not report vulnerabilities, credentials or student data in public issues. Contact the project owner privately through the channel or a contact method published by the owner; a dedicated security contact is not yet configured. Never paste credentials in an issue or pull request.

If a token is exposed, revoke or rotate it at the provider, audit recent activity and replace any dependent secrets. Do not commit `.env`, private keys or credential files. Public repository visibility does not make private deployments safe. See [security policy](docs/SECURITY_POLICY.md).

The current branch is under a [production safety hold](docs/PRODUCTION_SAFETY_HOLD.md). See the [security findings register](docs/SECURITY_FINDINGS.md) for known open gates; a local test is not independent live security verification.
