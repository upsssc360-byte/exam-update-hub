# Phase 4 — independent security review package

**Review status: NOT REVIEWED.** Prepared by the implementation agent, not an independent reviewer. Controlled source egress remains **BLOCKED** and source collection/resume must stay disabled. This package neither certifies deployment configuration nor authorizes any request, message, migration or release.

## Scope, methodology and count

Starting tree: Phase 3 commit `a16ee4fa56b66712af4031f9e9d6314e2a966313`. Static inspection covered tracked application, dashboard, Python, staging scripts, configs, dependencies and all five workflows. The reproducible call-site search below yields **30 syntactic network-capable references**: 8 Worker, 1 browser, 14 Python including one SDK call, 1 staging Node, and 6 staging-workflow inline-fetch sites. These are references, **not 30 independent connections**: the source helper and binding compose one chain; loops/retries can make multiple requests; the JWKS constructor and SDK call delegate to libraries. Queue sends, GitHub Actions, Wrangler/CLI, installers, dependency transitive code, and privileged deployment/DB capabilities are separately inventoried and are not included in the 30. A grep is not a sound whole-program or dependency-binary proof; dynamically generated code, third-party behavior and uninspected deployment configuration remain unknown.

Legend for tables: **A** = arbitrary destination possible, **F** = fixed initial host (may redirect or delegate), **C** = configured/derived host, **I** = injected transport may do arbitrary work. **H** = source hold applies to this call under the checked-in code; **N** = source hold does not apply. Neither H nor any other application check is independently enforced network isolation. All listed paths remain unresolved from the perspective of an independent network-level bypass boundary; they are not all source fetchers.

### Worker, browser and staging Node — 10 references

| File:function / location | Destination, arbitrary/bypass, category | Guard and required remediation / risk |
|---|---|---|
| `apps/cloudflare/src/collection/source_http.ts:fetchSourcePage` | **A/I,H**, source section URL plus injected fetcher. | Non-configurable `requireSourceCollectionReady` before Request; dormant code uses manual redirects, body/deadline bounds. Retain hold; replace with reviewed gateway contract, do not treat this as pinning. |
| `apps/cloudflare/src/index.ts:consumeSourceQueue` | **I,H**, `SOURCE_EGRESS.fetch(request)` forwarding reviewed section. | Internal function gated before DB and binding; real `queue()` always retries. Binding trust, peer, DNS and direct-path prevention absent. |
| `apps/cloudflare/src/ai/verifier.ts:createHttpAiTransport` Gemini call | **F/I,N**, fixed Gemini API; injection can override behavior; verification/data export. | Key required and timeout; direct helper is not a source-egress boundary. Runtime-default redirects may matter; assess secrets/data, permitted destination, provider rights, costs and no-bypass policy. |
| Same function, Groq call | **F/I,N**, fixed Groq API; verification/data export. | Key and timeout; same separate redirect, rights, budget and transport review. |
| `apps/cloudflare/src/monitoring/alert_adapter.ts:emitSafetyAlert` | **C/I,N**, configured Slack webhook constrained to Slack host/path; monitoring. | Default-off, deployment flag, dedupe, timeout, manual redirect. Endpoint acceptance is not human acknowledgement; independently restrict egress and verify escalation/credential handling. |
| `apps/cloudflare/src/security/reviewer_identity.ts:createReviewerVerifier` | **C,N**, `jose` remote JWKS from restricted configured Cloudflare Access issuer. | Issuer hostname pattern/allowlist policy, timeout/cache; library performs network on key retrieval. Independently review redirects, DNS, cache rotation, supply chain, configured issuer and authorization. |
| `apps/cloudflare/src/telegram/publisher.ts:createHttpTelegramTransport.callApi` | **F/I,N**, Telegram API methods getMe/getChat/getChatMember/sendMessage/sendPhoto/sendMediaGroup; caller supplies chat/media URL. | Admin legacy live delivery/monitor paths are held, but exported transport can be directly called. Default redirect behavior and forwarded media URLs require review; provider may fetch a media URL separately. Do not enable; no claim of exactly-once. |
| `apps/cloudflare/src/telegram/reviewed_text_transport.ts:createReviewedTextTransport` | **F/I,N**, Telegram API fixed public destination after claim; publication. | Default-off manual route, separate identity/DB requirements, manual redirects, bounded reply/time; still callable as an exported transport. Preserve unknown-on-ambiguity and independent authorization. |
| `apps/dashboard/src/Console.tsx:apiFetch` | **C,N**, browser-relative administrative paths, some IDs derived from API data. | Bearer/CSRF handling, no source gate at browser; browser/network origin not independent isolation. Verify CSP, origin, authenticated path construction and deployment. |
| `scripts/staging/telegram_private_probe.mjs:request` | **F/I,N**, Telegram identity/chat and optionally one private message, controlled by caller inputs. | Explicit private-probe gate and identity checks, but not the durable journal; must not execute without separate authorization. No message in this phase. |

### Python — 14 references

| File:function / location | Destination, arbitrary/bypass, category | Guard and required remediation / risk |
|---|---|---|
| `scripts/collectors/official_sites.py:fetch_html` | **A,H**, provided URL, source acquisition. | Unconditional Python hold before `urlopen`; never remove until egress and rights reviewed. |
| `scripts/collectors/court_and_news.py:fetch_pib_rss` | **F,H**, PIB RSS, source acquisition. | Hold before `urlopen`; redirect behavior is not pinned. |
| Same file `fetch_gnews_student_items` | **F,H**, GNews; query/key in URL. | Hold; query-string secret exposure and provider/redirect/budget review required before any future use. |
| Same file `_serper_search` | **F,H**, Serper API, source/search. | Hold and key check; rights, cost and egress independent. |
| Same file `_extract_official_link_from_page` | **C,H**, listing/detail URL constrained by application checks, follow-up acquisition. | Hold; host checks are not DNS/peer protection; review redirect and gateway policy. |
| `scripts/collectors/pdf_renderer.py:_load_drive_access_token` | **C,H**, Google-auth SDK token refresh; token endpoint may come from service-account material. | Hold before credential refresh plus separate ACL gate for Drive caller; validate issuer/audience/token URI and app principal, never log credentials. |
| Same file `_download_pdf_bytes` | **A,H**, supplied URL, Drive/source document. | Hold before `urlopen`; authorization-header redirect safety and source rights unresolved. |
| Same file `fetch_drive_epaper_cuttings` | **F,H**, Drive file listing; subsequent downloads use prior row. | Separate hard-coded ACL-not-implemented return and hold even if flag changes. Effective application-principal access/isolation not proven. |
| `scripts/collectors/run_pipeline.py:_try_download_official_pdf` | **A,H**, passed URL with suffix checks, source acquisition. | Hold before URL parsing/network; suffix checks and optional legacy TLS are not a secure boundary. |
| Same file `sync_notices_to_worker` | **A,H**, configured Worker base, admin POST. | Hold before network after input validation; arbitrary base is not independently restricted. |
| Same file `resolve_worker_url_from_cloudflare` | **F,H**, Cloudflare API control plane. | Hold before request; credentials/account/endpoint handling and authorization remain separate. |
| `scripts/collectors/telegram_sender.py:is_chat_writable` getMe | **F,N**, Telegram identity; publication/monitoring support. | No source hold inside helper. Legacy CLI main is held, but direct import callable; require separate publication authorization and safe transport. |
| Same function getChatMember | **F,N**, Telegram membership check. | Same direct-call risk; no proof of private ACL or human acknowledgement. |
| Same file `_post_telegram` | **F,N**, Telegram method/chat supplied by caller, direct publication. | Direct import callable; retries ambiguous network errors and selected 429/5xx up to three attempts. **Do not use**; this conflicts with the no-blind-retry safety requirement if invoked. Legacy CLI hold is not an independent firewall. |

### Staging workflow inline fetch — 6 references

All six are in `.github/workflows/deploy-staging.yml`, manual `workflow_dispatch`, environment `staging`; none was run in Phase 4. They bypass source hold because they are infrastructure/identity requests, not acquisition.

| Site | Destination / arbitrary / purpose | Guard and remediation |
|---|---|---|
| `fetchWithRetry` loop line 306 | **C,N**, staging Worker URL, health/admin verification. | Exact expected staging hostname/value check before use; redirect error; bounded retries. Independently verify environment policy. |
| Same helper final fetch line 312 | **C,N**, same fallback request. | Same control and residual dynamic-URL/runtime risk. |
| `getMe` line 365 | **F,N**, Telegram bot identity. | Explicit read-only verification input, credentials required; no user data or messages should be sent without authorization. |
| `getChat` line 373 | **F,N**, configured monitor chat metadata. | Same plus chat validation; metadata does not establish full ACL. |
| `getChatMember` line 379 | **F,N**, monitor membership. | Same; not human delivery evidence. |
| `getChatMember` line 393 | **F,N**, public-channel bot permission metadata. | Same; does not authorize publishing. |

### Binding, control-plane, workflow, dependency and privileged paths — additional capability groups

| File / operation | Destination, arbitrary/bypass, category | Existing guard and required remediation / risk |
|---|---|---|
| `apps/cloudflare/src/outbox/dispatcher.ts:dispatchOne`, `index.ts` DLQ `send` | **C/I,N** to configured Queue binding, not an HTTP source connection; queue/infra. | Source scheduler and deployed queue holds exist, but binding configuration and alternate consumers are privileged deployment resources. Independently verify no alternate consuming Worker. |
| `index.ts:scheduled`, `scheduler/*`, `agents/master_orchestrator.ts` | DB/queues, optional rights reconciliation/alerts; **C/I,N** for non-source adapters. | `deploymentVerified:false`, Phase 3 scheduler hold and no enabled-profile fixture; alerts have separate default-off flag. Direct DB/queue calls or different deployed code outside this proof. |
| `admin/api.ts` source resume, scheduler tick, ingest, synthetic cycle, publication/manual routes | Admin/DB/job and separately gated publication/JWKS; **C/I,N** outside source guard. | Resume 503, tick hard-held, legacy live publish/monitor 503; ingest can write pending data and synthetic cycle may enqueue. Manual reviewed sender has separate opt-in/reviewer/destination gates, not a blanket source hold. Preserve rights/review and verify access. |
| Direct D1/SQL admin, schema changes, Workers deployment, direct Queue producers | Privileged control plane / arbitrary code or data. | Schema admins and deployers can bypass application-level gates or change deployment; no runtime firewall proven. Separate roles, immutable audit/change approval, deny network at infrastructure boundary. Remote DB state not inspected. |
| `.github/workflows/ci.yml` push/PR | GitHub checkout/setup, npm registry and audit, local Wrangler emulator; infra **C,N**. | Pinned action refs and read-only workflow permission; dependencies and hosted runner can network. No CI run in Phase 4. |
| `docs-check.yml` push/PR | Checkout/setup, pip/PyPI and pip-audit; infra **C,N**. | Same; pip-audit may query vulnerability services. No execution here. |
| `security.yml` push/PR/manual | GitHub checkout and Gitleaks action, possible action-owned network; infra **C,N**. | SHA-pinned action and read-only repo permission do not independently restrict egress or attest transitive code. |
| `collect-and-publish.yml` manual | Checkout, setup, apt repositories, pip and held dry-run CLI; infra/source **C,N** for installers, **H** for CLI source calls. | Manual/dry-run validation and Python hold; supply-chain network is separate. No execution here. |
| `deploy-staging.yml` manual | Checkout/npm, Wrangler Cloudflare account/DB/queues/secrets/deploy, optional Telegram identity/private send and Worker health; **C/F,N**. | Inputs default false and staging environment gates; `whoami`/D1 list also run during eligible dispatch. Provision, migrations, deploy and private send require separate authorization and were not run. |
| `scripts/staging/resolve_d1.mjs` | No network itself; parses authenticated Wrangler list on stdin. | Exact-name/UUID cross-check is not network isolation. |
| `npm ci`, `pip install`, `npm audit`, `pip-audit`, `npx` and action bootstrap | Package registries, vulnerability services, package lifecycle scripts, hosted tooling; **C/A,N**, infra. | Lockfile/action pinning and audits are partial supply-chain controls, not complete allowlists or network deny. Package installation/audit was not run in this phase. |
| `jose`, `google-auth`/`requests`, Wrangler, Vite, Miniflare and other dependencies | Library or tool-controlled sockets/HTTP; **C/A,N** depending on caller/config. | Source search does not enumerate third-party internals. Pin/review dependencies and verify network policy at runtime. `requests` is a declared dependency and Google-auth adapter, not a separate application `requests.get` call found. |
| User-managed infrastructure and browser/OS network | Environment/configuration dependent; **A,N**. | Not audited; no independently verified network ACL, DNS resolver, gateway or existing zero-cost host with required privileges was evidenced. |

No reviewed row is accepted as an adequately isolated egress risk. The inventory also identifies **two separate legacy ambiguity/retry risks**: Python Telegram `_post_telegram` and Worker `telegram/monitoring.ts:dispatchMonitoringNotification` can retry transient/ambiguous outcomes. Admin lifecycle uses dry-run for monitoring, but direct injected-transport calls are possible. They must not be enabled and need independent remediation; no exactly-once claim.

## Trust boundaries and threat model

```text
Browser/admin -- bearer/Access --> Worker + D1 + Queue
                                  |        |
             code source HOLD ---X        | code/DB/admin can be changed by privileged actors
                                  |        +--> monitoring, AI, JWKS, Telegram (separate gates)
Python/CI ---- code source HOLD --X
                                  X    No independently verified network ACL here
Future only: Worker --> authenticated isolated gateway --> A+AAAA policy --> pinned IP/TLS --> source
                                  ^ independently enforced direct-egress deny ^
```

Attacker capabilities considered: source domain controls DNS/redirects/body; mixed answers and DNS rebinding; IPv4/IPv6 alternate or mapped encodings; malicious or unavailable resolver; private/metadata targets; TLS mismatch and a dishonest/missing peer; malicious/stale gateway or shared connection; source content exhaustion; application caller supplying URLs/transports; leaked credentials; compromised dependency or operator with DB/deploy/queue access. An operator authorized to change code/schema or runtime/network config is not constrained by these code guards. Avoid accepting an IP merely because one answer is public, an endpoint returns 2xx, or an application says verification succeeded.

## Architecture feasibility matrix

All capabilities below are **unproven in this project's authorized environment**, not claims of universal impossibility.

| Requirement | A Native Workers | B Independent gateway + deny ACL | C Existing zero-budget infrastructure |
|---|---|---|---|
| A/AAAA, mixed-answer rejection and special-use ranges | No implemented authoritative resolver/policy. | Design can implement full A/AAAA canonicalization and reject the whole set; not implemented/tested. | No eligible infrastructure, resolver or policy evidenced. |
| Selected-IP pin, no second resolution, actual peer verification | `fetch` does not provide demonstrated general external-host pin/peer proof; documented TCP `remoteAddress` can be absent. | Numeric-address connect, peer equality and no fallback must be independently observed per connection; not implemented. | Not established. |
| Original hostname SNI/certificate and redirects | No demonstrated selected-IP + hostname TLS contract. Dormant helper uses manual redirects; no per-hop approval. | Verify original-host TLS; no redirects or re-resolve/revalidate every hop, including redirects and credential stripping. Not implemented. | Not established. |
| TOCTOU/reuse/concurrency | No inspected peer binding; no proof for pooled connections. | Pin each actual connection; pool only with policy-bound peer/hostname/evidence and expiry, or disable pooling. Race and DNS changes require real tests. | Not established. |
| Limits, logs and recovery | Dormant helper has local time/body bounds, not proof for decompression, DNS/connect/concurrency or isolation. | Specify bounded DNS/connect/total/decompressed bytes/redirects/concurrency; sanitized immutable evidence, fail closed on missing peer/proxy/audit and controlled recovery. Not implemented. | Not established. |
| Independent bypass denial | No verified network-level deny of Worker direct internet or arbitrary alternate APIs. | Requires separate infrastructure/egress ACL, least privilege and attack tests; a service binding alone is not enough. No such boundary exists here. | Not evidenced. |
| Cost and maintenance | Existing Worker costs/config unknown; documented service bindings may not add charge but do not meet security requirements. | Hosting/network, operations, patching, monitoring, on-call and potentially charges require an authorized costed plan. | No currently authorized, independently verifiable zero-budget gateway or ACL identified. A future no-cost resource is not ruled out. |

Conclusion: controlled egress is **not feasible with the currently evidenced and authorized architecture/resources**. This is a present evidence/authorization conclusion, not a proof that a zero-cost design could never exist. Authoritative references: [Workers Request API](https://developers.cloudflare.com/workers/runtime-apis/request/), [Workers TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/), [Workers fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/), [Workers service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/), [Workers VPC bindings](https://developers.cloudflare.com/workers-vpc/api/), [Workers IP fetch limitation](https://developers.cloudflare.com/workers/platform/known-issues/). These document APIs, not deployed project security.

## Independent acceptance checklist

A genuinely separate security reviewer must record identity, independence, scope, exact commit/image/configuration, date, signed findings and unresolved issues. No checkbox below has been completed by preparing this package.

- [ ] Inspect all entrypoints, dynamic transports, dependencies, deployment principals, DB/queue access and actual network ACLs; demonstrate direct fetch bypass is impossible under the authorized threat model.
- [ ] Resolve A and AAAA, validate **every** answer including mixed/special-use/mapped forms; fail closed on DNS/answer/policy failures.
- [ ] Establish actual connection to one validated numeric IP without second DNS resolution; independently observe and verify connected peer; reject missing or mismatched evidence.
- [ ] Verify TLS chain and original hostname/SNI on that connection. Validate every redirect as a fresh transaction or explicitly forbid redirects.
- [ ] Exercise DNS rebinding, changing answers, redirect chains to metadata/private/IPv6, peer and TLS mismatch, proxy failure, size/decompression limits, stalled streams, pool/reuse and concurrency at a real isolated boundary.
- [ ] Validate sanitized traceable connection evidence, protected audit logs, timeout/recovery, independent dead-man, failure behavior, scoped privileges and maintenance/zero-budget constraints.
- [ ] Separately verify source-specific ownership/terms/fetch/store/summarize/quote/redistribute rights and review/publication safety. No collection merely because egress succeeds.
- [ ] Obtain explicit staging authorization and independent review; production deployment requires a separate decision.

## Reproducibility and test classification

Read-only local commands (run from a clean checkout with preinstalled dependencies; **do not substitute live endpoints**):

```bash
git status --short
git rev-parse HEAD
git fsck --full
git grep -nE '(fetchFn\(|fetchImpl\(|fetcher\(|SOURCE_EGRESS!\.fetch|createRemoteJWKSet\(|\?\?fetch\)|urlopen\(|creds\.refresh\(|await fetch\(|return fetch\(|= await fetch\()' -- apps/cloudflare/src apps/dashboard/src scripts .github/workflows
npm run check
python -m unittest discover -s tests/unit -p 'test_*.py'
python scripts/validate.py && python scripts/validate_environments.py && python scripts/validate_source_registry.py
```

`npm run check` and the Python tests require local dependencies; installing packages can itself contact the network and needs separately approved dependency sources. For local D1 use the repository CI's explicit `--local` config and isolated `--persist-to` path; never use `--remote` here. Avoid `scripts/staging/telegram_private_probe.mjs`, live workflows, credentialed tests and production endpoints.

- **Unit / fake transports:** `phase3-egress-hold.test.ts` seven tests: unmocked hold denies direct helper/poll/queue/scheduler/admin with fake DB/fetch; URL examples demonstrate denial, not IP policy. `test_production_safety.py` uses patched `urlopen` and covers the Python hard hold.
- **Mocked hold to exercise dormant code:** `source-http.test.ts`, `source-poll.test.ts`, `agent-orchestration.test.ts`, `e2e-pipeline.test.ts`, `staging-dryrun.test.ts` mock `source_hold`; portions of `test_collectors.py` and `test_production_safety.py` patch the Python hold. Their existing assertions do **not** prove production egress is safe. `source-poll.test.ts` also uses local Miniflare D1.
- **Local Miniflare/workerd:** `phase3-workerd-hold.test.ts` runs bundled helper with injected transport and confirms no transport invocation; no real source socket. Phase 3 D1 migration checks were local only.
- **Real isolated network adversarial testing:** NOT TESTED. **Independently reviewed staging:** NOT TESTED. No claim of DNS pinning, peer identity, TLS correctness or bypass denial derives from local tests.

## Open questions for the reviewer

Who owns the independent network boundary, and can it restrict Workers as well as CI/Python and all direct routes? What currently provisioned, authorized zero-budget resource can enforce it without incurring charges? Can it provide complete peer evidence and audit retention? How will DNSSEC, CNAME chains, address classification updates, CDN ranges, connection reuse, proxy trust and redirect authorization be handled? Who verifies source rights, data retention and warning/correction policy? Which human reviewer is independent, and who gives separate staging and production authorization? None is answered by this package.
