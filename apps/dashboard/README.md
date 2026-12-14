# Exam Update Hub Dashboard & Operations Console

React + Vite + TypeScript frontend (`apps/dashboard/`) combining:

- **Public Overview:** Summary of the 14-agent platform, All-India exam coverage, Mode B digest, and direct navigation to the Operations Console.
- **Authenticated 13-Tab Operations Console (`src/Console.tsx`):** Connects via Bearer token (`ADMIN_API_TOKEN`) to the Worker `/api/admin/*` endpoints to manage the 14-agent registry, Master Orchestrator lifecycle, live collector/source status, approval queue, dry-run or live Telegram publishing (`@examupdatehub1`), job replays, delivery history, and sanitized audit logs.

Run locally from repo root: `npm run dev --workspace @exam-hub/dashboard` or build with `npm run build`.
