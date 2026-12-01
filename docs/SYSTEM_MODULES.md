# System modules

| Module | Future responsibility | Phase 0 status |
|---|---|---|
| Dashboard | Project information now; student UI may come later | Static informational page |
| Cloudflare | Health endpoint, future scheduling and orchestration | Health endpoint only |
| Monitoring | Source-specific fetch and change detection | Planned |
| Intelligence | Parsing, evidence-based classification and drafting | Planned |
| Notifications | Deduplication, review and delivery state | Planned |
| Telegram | Controlled publishing and admin actions | Planned |
| Storage | R2 and scoped Drive adapters with retention | Planned |
| Newspaper | Authorized inputs and original summaries | Planned |
| Agents | Specialized logical responsibilities | Planned |

Modules are boundaries, not pre-deployed microservices. Split them only when measured requirements justify it.
