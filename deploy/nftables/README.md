# Egress Gateway + nftables — owner-run deployment & adversarial verification

**Status: AUTHORED, NOT LIVE-VALIDATED.** This sandbox has no `nft` binary and no
root/network-namespace capability, so the ruleset below has never been applied on a
real host. It is **not** claimed as an implemented network perimeter. The release
gate `network-level controlled egress` stays **BLOCKED** until the owner runs this
procedure and records the results.

## Components

| Piece | Path | Role |
|---|---|---|
| Destination policy | `config/egress_policy.yaml` | explicit allow list (ships **empty = deny all**, fail-closed) |
| Gateway service | `scripts/egress_gateway/gateway.py` | policy check + shared transport rules (`scripts/collectors/egress.py`) + peer binding + bounded reads + JSONL audit |
| Host firewall | `deploy/nftables/egress-gateway.nft` | collector uid: local gateway only; gateway uid: TCP/443 to validated sets only |
| Transport rules | `scripts/collectors/egress.py` | https/443, all-public DNS answers, pin-to-validated-IP, **getpeername assertion**, per-hop redirect revalidation, TLS verify, private/reserved deny |

## Owner-run steps

```bash
# 1) dedicated users (example)
sudo useradd -r -s /usr/sbin/nologin egresvgw
sudo useradd -r -s /usr/sbin/nologin examhub-collector

# 2) edit the ruleset UIDs, then syntax-check and apply
sudo sed -e "s/\$COLLECTOR_UID/$(id -u examhub-collector)/" \
         -e "s/\$GATEWAY_UID/$(id -u egresvgw)/" \
         deploy/nftables/egress-gateway.nft > /tmp/egress.nft
sudo nft -c -f /tmp/egress.nft && sudo nft -f /tmp/egress.nft
sudo nft list table inet egress_guard

# 3) start the gateway as egresvgw, localhost only, with a token
export EGRESS_GATEWAY_TOKEN='<random, stored as a secret — never in chat/files>'
sudo -u egresvgw python -m scripts.egress_gateway.gateway \
  --listen 127.0.0.1 --port 8788 --audit /var/log/examhub-egress.jsonl

# 4) approve destinations in config/egress_policy.yaml ONLY for sources whose
#    config/source_authorization_register.yaml entry is approved with evidence.
```

## Adversarial verification checklist (record results as evidence)

| # | Attack | Expected |
|---|---|---|
| 1 | Collector process opens direct socket to any internet IP | **denied** by nftables (uid drop) |
| 2 | DNS answer flips between validation and connect (rebinding) | connection is pinned to the first validated IP; `getpeername` mismatch → `peer_mismatch` abort |
| 3 | Redirect chain → private/metadata IP (10/8, 169.254/16, 127/8) | per-hop revalidation denies |
| 4 | Alternate IP representations (decimal, octal, IPv4-mapped IPv6, `[::ffff:…]`) | normalized and rejected if non-public |
| 5 | Mixed public+private DNS answers | rejected wholesale before connect |
| 6 | Destination not on the allow list | gateway 403 + audit `destination_not_allowed` |
| 7 | Gateway stopped | collector fetch → connection refused (**fail-closed, no bypass path**) |
| 8 | Plain http:// or non-443 port | transport deny at `egress` layer |
| 9 | Audit log inspection | one JSON line per decision; **no query strings, no tokens** |

Each row needs a witnessed log/pcap line before the egress gate can move off
BLOCKED. Unit tests covering the same properties live in
`tests/unit/test_egress_gateway.py` and `tests/unit/test_egress_guard.py`
(**local, mocked sockets/DNS — not a substitute for this checklist**).
