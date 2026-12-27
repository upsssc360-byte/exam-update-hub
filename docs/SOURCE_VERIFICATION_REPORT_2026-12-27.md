# Source verification report (main @ 13adae2 + fix/production-hardening)

**Status: sources are NOT verified for production use.** Nothing in this repository is
enabled for collection or publication. This report separates what was checked from what
was not, and records what the owner must do next.

## 1. What the system currently does with the websites

| Question | Answer (evidence) |
|---|---|
| Which sources are enabled? | **None.** `enabled: true` appears 0 times across all source configs (`config/national_directory`, `config/source_intelligence`, `config/source_registry`, `config/source_expansion`). |
| Is any source rights-approved? | **No.** All 79 entries in `config/source_authorization_register.yaml` are `approval_status: unverified`. |
| Does the Python collector fetch any site? | **No, by design.** Collection hard-hold plus per-source authorization deny everything. The 229 Python tests use mocks/fixtures, not live sites. |
| Does the Worker poll any site? | **No.** Reviewed-source polling is default-off and no profile is enabled. |
| Is there any live source publishing? | Public posting only via the admin Telegram agent and manual workflows. **Fixed in this branch** to require `PUBLISH_PUBLIC_CHANNEL=true`. Live values of repository variables are unknown to this review. |

So the honest answer to "are all the sites working?" is: **no site is in active use by the
system, and therefore none is confirmed working for it.** Reachability and parsing are
separate questions, answered below.

## 2. Inventory (offline, reproducible)

`python scripts/source_inventory.py --write-doc` → `docs/SOURCE_INVENTORY.md`

- **225** unique configured URLs, **106** hosts.
- **0** URL hygiene failures (all https, no embedded credentials, no non-standard ports).
- **59 hosts have no authorization-register domain.** The code fail-closes for them, so they can never be collected until the owner documents rights and adds an approved entry. This is a real gap for the owner's rights work, not a bug in the gate.

## 3. Reachability evidence (two sources, both limited)

**a) Sandbox HEAD/GET probe (status-only, one request per URL, 10 s timeout):**

| Result | Count |
|---|---|
| 2xx/3xx | 103 |
| 4xx (404 ×20, 403 ×14) | 34 |
| 5xx | 1 |
| Network error (TLS handshake timeout / certificate failure from this sandbox) | 87 |

**This does not prove sites are broken.** Some homepages that return 404 here (`ugc.gov.in`) load correctly through an independent fetch, and many 403s look like WAF blocks of this sandbox IP. Treat the sandbox numbers as *unreliable in both directions* and do not use them to delete or change URLs.

**b) Independent page fetches (content loaded, read-only):**

| Site | Result | Observation |
|---|---|---|
| `uppsc.up.nic.in` | Live | Active notices with 2026–2027 dates. |
| `csbc.bihar.gov.in` | Live | Notices up to Oct 2026. The page links to a "newly developed website" at `csbc-bih.bihar.gov.in`, which is already in config. The owner should decide which is canonical. |
| `www.ugc.gov.in` | Live | Notices dated Dec 2026. |
| `upsssc.gov.in` | Inconclusive | Fetch tool returned HTTP 500. This site is referenced 11 times in config. |

## 4. What was fixed or added in this branch

- `scripts/source_inventory.py`: offline inventory + manual status-only probe (documented; no collection, no DB, no secrets).
- `tests/unit/test_source_inventory.py`: 10 offline tests (mocked network) for hygiene, register coverage, classification, probe fallback, and the rule that a probe never writes the inventory.
- `.github/workflows/source-link-check.yml`: **manual-only**, requires typing `status-only`, uploads probe JSON as an artifact. It has not been run (no token in this session).
- `docs/SOURCE_INVENTORY.md`: generated inventory.

No site URL was changed. Correcting URLs needs the owner's check against the official site, not a guess.

## 5. Test results (local)

- Python unit: **239/239** OK (includes the 10 new tests).
- `ruff check scripts`: only `EXE001` (executable bit lost in this sandbox; not a code finding).
- Validators (`validate.py`, `validate_environments.py`, `validate_source_registry.py`, `validate_national_directory.py`, `validate_portal_expansion.py`): all exit 0.
- Node suite: unchanged in this step (305/305 at the previous commit).

## 6. Not verified (owner / external gates)

1. **Rights for every source** (permission terms, owner, method, expiry) → register entry set to `approved`. Blocked: owner action.
2. **Canonical URL per authority** (e.g., `csbc.bihar.gov.in` vs `csbc-bih.bihar.gov.in`; `aai.aero` vs `aai.aero.in`; SSC/UPSC domain variants) → owner confirms from official sources.
3. **Real reachability from production egress** → run the manual `source-link-check` workflow (owner dispatch, type `status-only`) and review the artifact.
4. **Parser correctness on live HTML** → not tested. Parsers have only mock/fixture tests. Each source needs a recorded, rights-cleared sample before enablement.
5. **Register coverage for the 59 uncovered hosts** → owner adds entries (unverified placeholders are harmless but must not be approved without evidence).

## 7. Recommendation

Do not enable any source until items 1–4 have dated evidence for that source. Start with 1–3 official sources (for example UPPSC and CSBC, both verified reachable above) after rights are documented.
