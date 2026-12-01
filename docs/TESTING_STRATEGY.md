# Testing strategy

Phase 0: unit-test health responses, typecheck strict TypeScript, build the landing page, validate example YAML/JSON and local Markdown file targets, lint Python validator, and scan for common credentials. Manually review responsive behavior when browser tooling is available. External links, visual accessibility and real integrations require separate validation.

Future phases: synthetic source fixtures, parsing/deduplication and change tests, contract tests, failure injection, rate-limit/retry, bounded load, permission isolation, human-review and recovery exercises. Avoid real student data and unlicensed PDFs in tests. CI must not deploy or access real services.
