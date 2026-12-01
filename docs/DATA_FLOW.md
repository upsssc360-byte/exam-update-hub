# Data flow — planned

1. A scheduler identifies sources due for checking.
2. A source adapter fetches an allowlisted official URL within its terms and configured limits.
3. Normalize entries; record source, observation time, notice identity, version and evidence. Baseline existing notices without bulk publication.
4. Compare records and content hashes; detect additions and revisions.
5. Extract fields with evidence; mark absent or uncertain facts unknown.
6. Route risky or uncertain changes to an authorized reviewer.
7. Send approved payload via a rate-limited publishing queue. Record message IDs and handle ambiguous outcomes explicitly.
8. Temporarily retain objects, delete only under approved retention and verified delivery policy, retain minimum audit metadata.
9. Monitor stale sources, queue age, failures and missed digests. Reconcile after outages.

No part of this pipeline is active in Phase 0.
