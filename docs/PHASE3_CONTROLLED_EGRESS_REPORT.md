# Phase 3 — controlled source egress security report

## Decision and scope

**NO-GO: controlled egress is not proven. Source collection and resume must remain disabled.** No proxy, network ACL, deployment or live source retrieval was created. This phase adds local code-level deny guards and offline tests, not an enforceable network isolation boundary. The checkpoint is for independent examination; it is not independent review or release authorization.

Starting commit `ebab677b81c8fe50d471549f9f914ca3a58cbc44` and its full-history bundle were verified before work. The Phase 2 historical results are retained in `PHASE2_GATE_MATRIX.md`.

## Platform capabilities: documented versus actually verified

| Requirement | Finding |
|---|---|
| A and AAAA lookup; validate all answers | No resolver and public-address policy was implemented in this repository. No actual A/AAAA validation was performed. |
| Select and connect to validated IP | Current Worker source transport delegates to a binding `fetch()`. A binding name supplies no evidence of pinning. Cloudflare's [Request API](https://developers.cloudflare.com/workers/runtime-apis/request/) says `resolveOverride` targets an alternate hostname and is restricted to the Worker's own zone; it is not a demonstrated general external source IP pin. Its [known issues](https://developers.cloudflare.com/workers/platform/known-issues/) document that Worker fetch subrequests cannot directly use IP addresses. |
| Connected peer | [Workers TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) document a `remoteAddress` that may not always be set and list connection restrictions, including Cloudflare IP ranges. The documented socket options shown there do not establish in this project a validated-IP connection with independently verified original-host TLS identity and always-present peer evidence. This is absence of sufficient proof, not a claim that all Workers techniques are impossible. |
| TLS / redirects | HTTPS origin authentication is not tested against a selected address. The [Fetch API](https://developers.cloudflare.com/workers/runtime-apis/fetch/) documents `manual` redirect behavior; the dormant helper uses it, but this is not redirect-by-redirect validation or peer proof. No source request is allowed by the Phase 3 guards. |
| Bypass resistance | [Service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) allow calls to another Worker, not a general proof that the caller cannot make other subrequests. [VPC Service bindings](https://developers.cloudflare.com/workers-vpc/api/) route to a configured private service, but their existence here, ACLs, gateway and enforcement are not demonstrated. Code guards are not a firewall. |
| Actual runtime behavior | One local Miniflare/workerd test bundles the real helper and confirms the deny guard runs before an injected transport. It does not create a network connection and establishes neither Cloudflare production behavior nor IP/TLS/peer security. |

## Architecture selection and trust boundary

Option A, native Workers: **not established**. Ordinary `fetch` and a service-binding assertion are inadequate. The documented socket surface has not been shown to meet every acceptance condition together.

Option B, separately controlled gateway: **not implemented**. A future authorized design needs an authenticated, independently operated gateway with complete A/AAAA validation, rejection of every special-use/mixed answer, pin-to-validated-IP without a second resolution, connected-peer evidence, original-hostname SNI and certificate verification, per-hop redirect policy, bounded DNS/connect/response/decompression/time/concurrency, auditable sanitized records and deny-by-default network controls. Direct Worker/infrastructure egress must be prevented independently, not just by a convention. Redirects may instead be denied entirely if the accepted contract requires no redirected connections. Its design, cost, infrastructure and failure behavior require independent review.

Option C: **formal NO-GO**. No existing, authorized, verified zero-budget infrastructure or independent network boundary has been demonstrated. This does not assert that a free solution is impossible in principle. Do not commission, purchase, deploy or enable one without separate authorization.

```text
External callers --> Worker endpoints (queue/scheduler/admin hard-held)
                              |
                      local code deny gate
                              X    source fetch/poll/binding
                   no collection enabled

Future only (not implemented or approved):
Worker --> authenticated gateway --> DNS A+AAAA policy --> pinned IP/TLS --> source
           ^ independent ACL denies direct/bypass and private destinations ^
```

Threats include attacker-controlled DNS, mixed answers, rebinding and redirect targets; internal/metadata access; invalid TLS/peer evidence; compromised or bypassed application transport; malicious gateway; concurrency, connection reuse and TOCTOU; resource exhaustion; and privileged code/schema/deployment changes. A code author able to modify the Worker or bypass the code gate remains outside this local guard's protection.

## Entry points and bypass inventory

- **Worker queue:** deployed `queue()` retries all messages; Phase 3 also adds the non-configurable deny gate to the exported internal `consumeSourceQueue`, before DB access or calling `SOURCE_EGRESS.fetch`. No flag or binding overrides it.
- **Direct Worker helpers:** `pollReviewedSource` and `fetchSourcePage` were directly callable with arbitrary injected fetchers even though the deployed queue was held. Both now deny before DB, Request construction or caller transport. This closes these identified local callable paths while this code remains unchanged; it is not a platform network ACL.
- **Worker schedulers:** deployed `scheduled()` hardcodes `deploymentVerified: false`. Direct `handleScheduledTick`, `scheduleReviewedSourcePolls`, and `runBoundedSchedulerCycle` now fail closed even if the input flags say verified. Existing exported fixture pipelines can insert profiles using `profile.enabled`; they now deny enabled-profile calls before DB writes. Disabled synthetic fixtures remain possible. Other direct database writes by privileged code remain possible.
- **Admin:** source resume returns 503; pause/degrade only disable. Admin tick lacks source-enable flags, replay is 503. Synthetic-cycle uses a disabled profile but can enqueue fixture jobs; the real queue and polling hold prevent fetching. Dashboard Resume remains disabled. No claim is made about uninspected deployed state or privileged direct D1 access.
- **Python official/news/PDF:** `run_pipeline.main` blocks even dry-run before collection. `official_sites.fetch_html`, PIB/GNews/Serper and page follow-up helpers, official PDF and Drive PDF downloads use the existing unconditional `network_hold`. Phase 3 also blocks Drive token refresh and Drive list after the separate ACL hold, even if its implementation flag is set; direct Worker-ingest sync and Cloudflare URL discovery are now held before HTTP. Tests using patched hold exercise historical fixture behavior only.
- **Workflow:** the legacy `collect-and-publish.yml` is manual, dry-run-only and invokes the held Python main; setup/install steps may access package infrastructure but are not source collection. Other staging workflows perform non-source GitHub/Cloudflare/Telegram identity operations only when independently invoked and configured; none was invoked here.
- **Residual bypass surface:** Python `telegram_sender.py` contains separate direct `urlopen` helpers; Worker Telegram/Slack adapters, other Worker `fetch` uses, npm/pip and the runtime itself have network capabilities. The now-held Python sync/Cloudflare helpers and dormant source helper still contain network code behind code guards. A privileged caller can invoke unrelated APIs, monkey-patch code, supply a direct fetch elsewhere, or modify/deploy code. There is no independent network policy that makes all direct fetches impossible. No claim that every program or deployed resource is blocked is justified.

Source rights and review requirements are separate, mandatory gates; Phase 3 does not modify migration 0017, approvals, source rights or publication controls.

## Adversarial results

| Case | Exact result and level |
|---|---|
| Direct source fetch, malformed URLs, public-looking URL, loopback, private, metadata, IPv6 loopback/link-local/multicast, mapped IPv6, integer/hex-like IPv4 | **PASS for deny-before-transport only:** offline unit test supplies URLs and verifies the actual guard throws and injected transport is never invoked. It does not validate IP classification. |
| Worker internal/deployed queue, 12 concurrent messages each, all flags and malicious binding supplied | **PASS for local hold:** 24 retries, zero acks, zero binding or queue calls, using offline unit mocks. Not a network concurrency/reuse test. |
| Direct poll, direct schedulers, enabled fixture pipeline, admin resume and deployed scheduled handler | **PASS for local hold:** unmocked guard blocks before DB/transport; admin resume 503; no fetch/queue calls. Tests use fake DB/transport. |
| Legacy Python CLI modes/dry-run, network helpers, Drive token/ACL switch, sync and discovery | **PASS for local hold:** offline patched-urlopen tests observe no HTTP. No real Python egress test. |
| Existing redirect, body size and deadline tests | **PASS as historical mocked-transport behavioral tests only.** These tests explicitly mock the new hold to exercise dormant code; they do not validate redirected peer, real network size enforcement or safe activation. |
| Local workerd helper | **PASS for deny-before-injected-transport** in local Miniflare/workerd; no network. |
| DNS rebinding, mixed A/AAAA, DNS changes, per-hop redirect validation, multiple hops to private/metadata | **NOT TESTED on an actual boundary:** no resolver or gateway exists; pre-transport denial tests do not prove DNS or redirect security. |
| TLS hostname mismatch, actual selected/connected IP equality, missing/mismatched peer evidence | **NOT TESTED:** no pinned transport or peer evidence exists. |
| Real proxy timeout/failure, real oversized or stalled bodies, socket concurrency and connection reuse | **NOT TESTED:** no proxy or real adversarial source endpoint exists. |
| Independently reviewed staging security tests | **NOT TESTED:** no independently authorized staging environment or reviewer. |

No network-level adversarial tests were presented as mocks or inferred from a 2xx response. No live source, Telegram or Slack request was made in this phase.

## Local verification and limitations

- Node 22 `npm run check`: typecheck, 244 Vitest tests / 28 files, dashboard build passed. Eight new tests are 7 offline deny tests plus one local workerd deny test.
- Python 3.12 full unit discovery: 77 passed. Ruff, project/environment/source validators, dependency audits, local D1 0001–0017, integrity and foreign-key checks passed; see final checkpoint report for exact bundle identity.
- Existing source-poll, source-http, orchestration and Python transport behavior assertions are retained but explicitly patch/mock the new code hold in order to exercise dormant logic. They cannot establish that production can safely collect. The new hold tests run without that mock.
- Tests do not simulate network capability merely by calling denied helpers. The unchanged runtime may have network access through other APIs, and prior deployment configuration remains unverified.
- Code-level deny is deliberately non-configurable. Removing or mocking it in production is a security change, not configuration. The source collection hold remains in addition to independent source-rights and publication gates.

## Required independent review before any acceptance

An independent reviewer must inspect the actual source code, destination policy, complete DNS answers and canonicalization, socket selection and peer evidence, TLS hostname and trust handling, redirect-by-redirect enforcement, body/decompression/time/concurrency limits, audit evidence and network isolation in the actual proposed deployment. They must witness real isolated adversarial DNS rebinding, mixed A/AAAA, mapped IPv6, redirect and peer/TLS mismatch tests and direct-path bypass attempts. The reviewer must be separate from the implementer, and evidence must identify exact deployed versions and configuration. Source rights, private staging authorization and any production decision remain separate gates.
