# Scripts & Live Collectors

- `scripts/validate.py`, `scripts/validate_environments.py`, `scripts/validate_source_registry.py` — Offline static validation for YAML/JSON/JSONC schemas, Markdown links/anchors, Source Intelligence profiles, and secret patterns.
- `scripts/collectors/` — Live All-India official exam portal watchers (`UPPSC`, `UPSSSC`, `UPPRPB`, `UPSC`, `IBPS`, `RRB`, `NTA`, `EPFO`, `ESIC`, `India Post`, `FCI`, `ASRB`, `BPSC`, `BPSSC`, `CSBC`, `BSSC`, `BTSC`), court/SPA search tracker, Mode B 10-card PNG digest renderer (`Pillow`), Worker D1 ingestion client (`/api/admin/ingest`), and multipart Telegram dispatcher (`sendPhoto`, `sendDocument`, `sendMediaGroup`, `sendPoll`).

Install dependencies with `python -m pip install -r requirements-dev.txt`.
