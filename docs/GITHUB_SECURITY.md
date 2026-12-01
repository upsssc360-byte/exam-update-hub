# GitHub security and repository environments

**Implemented:** read-only `contents` permissions in the existing workflows; action references pinned to upstream commit SHAs and Dependabot config in this branch. **Configured but not deployed:** CI checks; results require a pushed branch and GitHub Actions run. **Planned:** protected repository environments, required checks and deployment workflows. **Owner action:** inspect current settings, revoke compromised PAT and apply/review controls. Repository administration settings and revocation status were not verified.

## Findings from repository files

The three Phase 0 workflows declared `contents: read`, ran on push/PR, and did not deploy. They used movable tags. Phase 1 pins direct action references to full upstream commits resolved 2026-12-01; the action's transitive dependencies remain an independent risk. Dependabot proposes weekly npm, pip and Actions updates; enable alerts/security updates through Settings where available. Review lockfile changes, advisories, supported Node versions and permission requests. Never use `pull_request_target` to execute untrusted PR code with secrets; avoid secrets and write tokens in PR CI.

## Owner setup — not applied

1. Settings → Security → enable secret scanning and push protection where available, enable Dependabot alerts/security updates, review access and alerts. Confirm actual UI/plan availability.
2. Settings → Actions → General: set default workflow permissions to read-only; do not allow Actions to create/approve PRs unless separately justified. Restrict third-party actions where practical and require review of workflow changes. Configure fork PR approval rules.
3. Settings → Branches/rulesets: protect `main`, disallow force pushes and direct unreviewed changes; require PR review and passing **actual check names** after observing a successful run (`frontend-and-worker`, `validate`, `gitleaks` currently). Require conversation resolution where available. Ensure admins are covered if desired, and verify behavior.
4. Settings → Environments: create `development`, `staging`, `production` only when needed; restrict branches/tags; production requires owner review and no self-approval where supported. Verify protection and availability on the actual plan. Public-repo environments are available on current GitHub plans, but details/plan rules can change. A workflow referencing a nonexistent environment can implicitly create an unprotected environment; pre-create and verify rules before any deployment job.
5. Keep separate environment secrets and non-overlapping cloud roles. No production deployment workflow exists in Phase 1. Require owner-approved PR, CI, explicit environment approval and a rollback plan for any future release.

[GitHub environment documentation](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), checked 2026-12-01. These are recommendations, not claims that settings are enabled.
