# Conservative publication recreation policy

Status: local engineering only; no staging or production authorization. Exactly-once Telegram delivery is not guaranteed. No human attestation is independent provider proof.

| Predecessor condition | New successor | Rationale |
|---|---|---|
| Pending, not cancelled (including expired/revoked review) | Forbidden | Re-review or cancel the existing pending intent; never duplicate it. |
| Pending and immutably cancelled before a claim, with no claim metadata | At most one successor after fresh exact-text review and independent signed confirmation | Database proves no application claim occurred before cancellation, assuming journal integrity. |
| Sending, stale, unknown, or human-attested not delivered | Forbidden | Network outcome could be ambiguous; an attestation is not provider proof. |
| Sent or human-attested delivered | Forbidden | Duplicate risk. |
| Rejected or failed after claim | Forbidden | Conservative hold pending separately approved retry policy and provider evidence. |
| Successor in any state | No further successor | No retry chains; investigate manually. |

Every proposal stores exact original hashes, destination, source, fresh reviewed text, reviewer, timestamp and evidence reference. A different signed operator must authorize creation within 24 hours. The parent is unchanged and remains cancelled; only one successor per parent may ever exist. Atomic DB constraints and a unique parent link fence races and alternate API calls. A successor is individually claimable once, uses the same 20-attempt-per-UTC-day global cap, and ambiguous outcomes become unknown, never retried. The sender and all routes remain off by default. No live test, infrastructure authorization, provider delivery or production release is implied.

An operator may invoke the existing default-off, authenticated manual-send endpoint with the successor ID. This is an operationally sensitive action and sends only if all gates and the fresh, unrevoked review still pass. The dashboard intentionally provides no live-send button. The source collector's deployed Worker entrypoints are hard-held irrespective of flags or bindings: merely having a service binding does not establish DNS pinning or safe outbound connections. Internal mocked queue tests do not override the deployment hold.
