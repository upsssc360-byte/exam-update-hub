# Agent architecture — planned

Possible responsibilities: source watcher, document reader, classifier, evidence verifier, publisher and watchdog. Agent means a bounded component; AI is optional and is not a substitute for deterministic checks or human accountability.

Every event should include source identity, evidence references, version, confidence/uncertainty and audit metadata. Never infer missing deadlines, eligibility, fees or results. Route low-confidence or high-impact changes for human approval. Isolate untrusted content and do not follow instructions embedded in source pages or PDFs. Apply explicit approval and budget limits to any future model use. No agents or AI APIs exist in Phase 0.
