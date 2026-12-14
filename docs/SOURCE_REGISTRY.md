# Source Registry — Phase 2B Priority Inventory

The Phase 2B structured source intelligence profiles are stored under `config/source_intelligence/` while preserving the Phase 2A inactive candidate inventory in [`config/source_registry/`](../config/source_registry/README.md).

## Registry Files

- [`config/source_intelligence/central.yaml`](../config/source_intelligence/central.yaml) — 15 priority Central & National recruitment bodies (`ssc`, `upsc`, `rrb`, `ibps`, `sbi_careers`, `nabard`, `fci`, `icar`, `asrb`, `iari`, `nta`, `epfo`, `esic`, `india_post`, `employment_news`)
- [`config/source_intelligence/uttar_pradesh.yaml`](../config/source_intelligence/uttar_pradesh.yaml) — 4 Uttar Pradesh authorities (`uppsc`, `upsssc`, `upprpb`, `up_police`)
- [`config/source_intelligence/bihar.yaml`](../config/source_intelligence/bihar.yaml) — 5 Bihar authorities (`bpsc`, `bpssc`, `csbc`, `bssc`, `btsc`)
- [`config/source_intelligence/other_states.yaml`](../config/source_intelligence/other_states.yaml) — 14 future-ready state PSCs (`mppsc`, `rpsc`, `ukpsc`, `hpsc`, `jpsc`, `cgpsc`, `opsc`, `gpsc`, `mpsc`, `wbpsc`, `tnpsc`, `kerala_psc`, `appsc`, `tspsc`), all marked `UNVERIFIED`

## Integrity Rules

1. Every URL must pass `isOfficialDomainUrl` against the source's `official_domain` or `allowed_subdomains`.
2. Any section without verified page inspection must stay `UNKNOWN` or `UNVERIFIED` with `url: null`.
3. External third-party sub-portals (such as `apply-bpssc.com` or `apply-csbc.com`) remain unverified until domain ownership is independently confirmed.
4. No source is enabled for live scheduled polling or Telegram publishing in Phase 2B.
