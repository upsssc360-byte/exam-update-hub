"""Standalone egress gateway package (Phase 19, controlled-egress layer 2).

The gateway is a separate process from the collectors. Host-level
nftables rules (``deploy/nftables/``) are meant to stop collector
processes from opening their own internet sockets, forcing all outbound
HTTP through this service, which then enforces:

1. an explicit destination allow list (``config/egress_policy.yaml``);
2. the shared transport rules of :mod:`scripts.collectors.egress`
   (https/443, validated public DNS answers, connection pinned to the
   validated IP, connected-peer assertion, per-hop redirect revalidation,
   TLS verification, private/reserved deny, fail closed);
3. bounded response sizes and an auditable JSONL decision log with no
   query strings or credentials.

Fail-closed everywhere: missing/malformed policy denies; gateway down
means collectors cannot reach the internet at all (connection refused).
"""
