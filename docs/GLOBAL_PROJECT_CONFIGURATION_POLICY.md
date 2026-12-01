# Global project configuration and source-intelligence policy

Applies to all future Exam Update Hub phases. The local-only registry and assessment helper are foundations, not live source monitoring or an integration.

## Configuration and fail-safe behavior

Review the [variable registry](ENVIRONMENT_VARIABLES.md), [setup guide](SECRETS_SETUP.md), GitHub environment secrets, Cloudflare runtime bindings, Drive ACLs, Telegram destinations and optional provider permissions before each relevant implementation. Production authorization and account separation remain independent gates. A missing enabled mandatory dependency must make its component `blocked` with the missing **name**, not its value; unrelated components remain available. A missing optional key disables only that component as `not_configured`, with a sanitized warning. A present value is at most `configured`, not proof of connection or health. Future runtime integration must implement/test warning and enforcement; the local `assessComponent` does not wire these behaviors into the Worker.

## Source onboarding and adapters

The [central registry](../config/source_registry/README.md) lists candidate central, UP, Bihar and future-state institutions; all are disabled and unverified. Individual official domains, navigation, sections, PDF links and social accounts require authoritative verification, access-terms review and recorded evidence before activation. Inspect actual pages, pagination and permitted document links rather than assuming homepage or invented selectors. Candidate name is not proof of ownership. A website structure change must degrade the adapter and require re-verification. Adapter interfaces cover HTML, PDF, RSS/feed, authorized API and browser, but no adapter implementation or polling exists. Browser use requires need, permission and cost approval.

Authorized X integration is optional; never bypass restrictions or scrape without permission. Future classifiers should select recruitment, application deadline, exam date/city, admit card, answer key, result, corrigendum and official clarifications, not every post. Verify ownership, prioritize official documentation and deduplicate across website, X and PDF. X provider activation requires separate authorization and budget approval.

## Editorial and evidence policy

Prioritize government recruitment, national policy, economy/banking, agriculture, environment, science, reports, education, exam-relevant national/international news and sports. Avoid irrelevant local crime, entertainment and repetitive low-value posts. Critical notices require human or otherwise approved verification; do not invent vacancies, dates or eligibility. Future publication must include event ID, official source, URL, publication date, discovery time, document URL where applicable, verification status, relevance category, deduplication key and audit record. Unknown fields remain unknown; require verification before publishing rather than invent them.

See [newspaper policy](NEWSPAPER_INTELLIGENCE.md) for rights and selection. No Telegram publication, Drive connection, scraping or source adapter is active here. ₹0 is a target, not a provider-enforced invoice cap. Set provider-level budgets where available and verify practical stop mechanisms before enabling optional integrations; no budget or alert is configured by this policy.
