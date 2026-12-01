# ADR-0001: Hybrid Cloudflare and Python architecture

**Status:** Proposed; Phase 0 foundation only.

## Context
The product needs lightweight scheduled coordination and may later need demanding PDF, OCR or browser-based processing. Always-on servers add cost, while edge/serverless execution has resource and runtime constraints.

## Decision
Use TypeScript Cloudflare Workers for suitable event-driven coordination and APIs, with Cron, Queues, Workflows, D1 and R2 selected only when justified. Retain Python as an option for substantial document processing on a compatible separately operated compute runtime. Keep boundaries and job contracts explicit. Maintain a static React information page.

## Consequences
Free-tier-first avoids premature infrastructure spend, but external services, quotas, retries, latency, provider outages, budget controls and operational ownership still need design. A Python runtime is not yet provisioned. No technology promises 100% availability. Avoid unnecessary service splitting.

## Alternatives
A single VPS simplifies some tooling but requires ongoing host operations; Workers-only may not suit all processing; an all-Python stack may forgo desired edge integrations. Revisit after workload and reliability measurements.
