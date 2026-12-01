# Disaster recovery — planned

**Implemented:** repository source/version control and documented proposals only. **Configured but not deployed:** none. **Planned:** independent backups, restore rehearsals, incident communication and recovery controls. **Owner action:** assign response owner, backup destination, retention and acceptable recovery objectives before any production use.

## Scenarios and response

- **Compromised credential:** pause affected work; revoke at issuer; preserve redacted audit evidence; rotate separately for each environment; verify old credential denied and replacement scoped. See [secrets response](SECRETS_MANAGEMENT.md).
- **Bad release:** stop publication, roll back to verified Worker version and verify; handle incompatible DB migrations separately. Never force-push over the approved history.
- **Cloud/Telegram outage or missed cron:** do not falsely report no new notices; record stale sources, retry with backoff and reconcile after recovery. Telegram delivery timeouts may be ambiguous; avoid blind duplicate sends and route to review.
- **Drive/R2 deletion or DB corruption:** suspend cleanup, identify exact scope, restore from a separate tested backup to isolated staging, verify checksum, version, permissions and retention; promote only after owner approval. Copies previously distributed cannot be recalled.
- **Unexpected charges or quota:** pause non-critical jobs, inspect account-wide costs and disable usage if safe; escalate to owner. Billing alerts are not a hard invoice cap.

## Future backup policy

Inventory Git, configuration, source metadata, approved resources, audit state and cryptographic/identity recovery separately. Backup credentials are stored in a secret manager, not backups in Git; encrypt and test restoration, restrict access, record retention and deletion, and use an independently administered destination. Time Travel or same-provider snapshots alone are not a complete disaster recovery plan. Define and measure recovery-point and recovery-time objectives; they are currently **not set or tested**. No backups or restore drills were created in Phase 1.
