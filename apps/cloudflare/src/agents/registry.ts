/**
 * Phase 4 — Central 14-Agent Registry & Persistent D1 State Management.
 * Every agent carries explicit dependencies, inputs, outputs, health, and counters.
 */

import type { AtomicDatabase } from '../outbox/create';
import type { DbStatement } from '../repositories/jobs';

export type AgentId =
  | 'agent_01_architect'
  | 'agent_02_source_intel'
  | 'agent_03_extraction'
  | 'agent_04_classification'
  | 'agent_05_ai_verification'
  | 'agent_06_social_media'
  | 'agent_07_telegram_publisher'
  | 'agent_08_telegram_designer'
  | 'agent_09_approval_admin'
  | 'agent_10_scheduler'
  | 'agent_11_dashboard'
  | 'agent_12_security'
  | 'agent_13_testing'
  | 'agent_14_devops';

export type AgentHealthStatus = 'HEALTHY' | 'DEGRADED' | 'BLOCKED' | 'DISABLED' | 'NOT_IMPLEMENTED' | 'UNKNOWN';
export type AgentExecutionStatus = 'IDLE' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'BLOCKED' | 'SKIPPED';

export interface AgentDefinition {
  readonly agent_id: AgentId;
  readonly agent_name: string;
  readonly role: string;
  readonly defaultEnabled: boolean;
  readonly dependencies: readonly AgentId[];
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
}

export interface AgentRegistryRecord {
  readonly agent_id: AgentId;
  readonly agent_name: string;
  readonly role: string;
  readonly enabled: boolean;
  readonly health_status: AgentHealthStatus;
  readonly execution_status: AgentExecutionStatus;
  readonly last_started_at: string | null;
  readonly last_completed_at: string | null;
  readonly last_error: string | null;
  readonly last_result: string | null;
  readonly execution_count: number;
  readonly success_count: number;
  readonly failure_count: number;
  readonly dependencies: readonly AgentId[];
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
}

export const ALL_14_AGENTS: readonly AgentDefinition[] = [
  {
    agent_id: 'agent_01_architect',
    agent_name: 'Architect & Master Orchestrator',
    role: 'Controls execution order, dependencies, locks, retries, and pipeline health',
    defaultEnabled: true,
    dependencies: [],
    inputs: ['orchestrator_state', 'agent_registry'],
    outputs: ['cycle_execution_report', 'orchestrator_state'],
  },
  {
    agent_id: 'agent_02_source_intel',
    agent_name: 'Government Source Intelligence',
    role: 'Maintains verified official institution profiles, section URLs, and drift states',
    defaultEnabled: true,
    dependencies: ['agent_10_scheduler'],
    inputs: ['source_profiles'],
    outputs: ['verified_source_targets'],
  },
  {
    agent_id: 'agent_03_extraction',
    agent_name: 'Website & Document Extraction',
    role: 'Extracts official HTML notices and Worker-safe PDF metadata/text',
    defaultEnabled: true,
    dependencies: ['agent_02_source_intel'],
    inputs: ['html_fixture_or_fetch', 'pdf_bytes'],
    outputs: ['parsed_candidates', 'pdf_metadata', 'source_snapshots'],
  },
  {
    agent_id: 'agent_04_classification',
    agent_name: 'Exam Update Classification & Deduplication',
    role: 'Classifies updates across categories and deduplicates HTML/PDF/corrigenda',
    defaultEnabled: true,
    dependencies: ['agent_03_extraction'],
    inputs: ['parsed_candidates', 'exam_updates'],
    outputs: ['normalized_exam_updates', 'deduplication_outcomes'],
  },
  {
    agent_id: 'agent_05_ai_verification',
    agent_name: 'AI Verification & Fact Checking',
    role: 'Verifies dates, vacancies, eligibility, and official domains against source evidence',
    defaultEnabled: true,
    dependencies: ['agent_04_classification'],
    inputs: ['normalized_exam_updates', 'source_text'],
    outputs: ['ai_verification_assessments'],
  },
  {
    agent_id: 'agent_06_social_media',
    agent_name: 'Social Media Intelligence',
    role: 'Monitors authorized official X accounts only when compliant API access is configured',
    defaultEnabled: false,
    dependencies: ['agent_12_security'],
    inputs: ['x_api_bearer_token'],
    outputs: ['classified_social_alerts'],
  },
  {
    agent_id: 'agent_07_telegram_publisher',
    agent_name: 'Telegram Publishing',
    role: 'Validates permissions, enforces caps/duplicates, and sends dry-run or live Telegram posts',
    defaultEnabled: true,
    dependencies: ['agent_08_telegram_designer', 'agent_09_approval_admin'],
    inputs: ['rendered_telegram_html', 'approvals'],
    outputs: ['deliveries', 'telegram_delivery_attempts'],
  },
  {
    agent_id: 'agent_08_telegram_designer',
    agent_name: 'Telegram Content Designer',
    role: 'Formats Hindi-first student templates and monitoring notifications within 4096 chars',
    defaultEnabled: true,
    dependencies: ['agent_05_ai_verification'],
    inputs: ['normalized_exam_updates', 'ai_verification_assessments'],
    outputs: ['rendered_telegram_html'],
  },
  {
    agent_id: 'agent_09_approval_admin',
    agent_name: 'Human Approval & Admin Control',
    role: 'Routes critical notices to human approval and blocks unauthorized publication',
    defaultEnabled: true,
    dependencies: ['agent_05_ai_verification'],
    inputs: ['normalized_exam_updates', 'approvals'],
    outputs: ['approval_decisions'],
  },
  {
    agent_id: 'agent_10_scheduler',
    agent_name: 'Scheduler & Execution Manager',
    role: 'Enforces bounded polling, overlap locks, lease recovery, and outbox dispatch',
    defaultEnabled: true,
    dependencies: ['agent_01_architect', 'agent_12_security'],
    inputs: ['scheduler_runs', 'outbox_events'],
    outputs: ['enqueued_jobs', 'recovered_leases'],
  },
  {
    agent_id: 'agent_11_dashboard',
    agent_name: 'Dashboard & Frontend',
    role: 'Surfaces real-time agent status, approvals, jobs, deliveries, and errors via Admin API',
    defaultEnabled: true,
    dependencies: ['agent_07_telegram_publisher'],
    inputs: ['d1_operational_tables'],
    outputs: ['admin_overview_snapshot'],
  },
  {
    agent_id: 'agent_12_security',
    agent_name: 'Security & Compliance',
    role: 'Audits secret configuration without leaking values and enforces approval/rights gates',
    defaultEnabled: true,
    dependencies: [],
    inputs: ['runtime_env_bindings'],
    outputs: ['security_posture_report'],
  },
  {
    agent_id: 'agent_13_testing',
    agent_name: 'Testing & Reliability',
    role: 'Runs pipeline reconciliation, dry-run integrity checks, and failure recovery verification',
    defaultEnabled: true,
    dependencies: ['agent_07_telegram_publisher'],
    inputs: ['jobs', 'outbox_events', 'deliveries'],
    outputs: ['reconciliation_report'],
  },
  {
    agent_id: 'agent_14_devops',
    agent_name: 'DevOps & Release Manager',
    role: 'Reports environment separation, migration readiness, and deployment/rollback health',
    defaultEnabled: true,
    dependencies: ['agent_12_security'],
    inputs: ['runtime_env_bindings', 'd1_migrations'],
    outputs: ['environment_health_report'],
  },
];

interface AgentRow {
  agent_id: AgentId;
  agent_name: string;
  role: string;
  enabled: number;
  health_status: AgentHealthStatus;
  execution_status: AgentExecutionStatus;
  last_started_at: string | null;
  last_completed_at: string | null;
  last_error: string | null;
  last_result: string | null;
  execution_count: number;
  success_count: number;
  failure_count: number;
}

interface ListStmt extends DbStatement {
  all<T>(): Promise<{ results: T[] }>;
}

export async function ensureAll14AgentsRegistered(db: AtomicDatabase, nowIso: string): Promise<void> {
  const statements = ALL_14_AGENTS.map(def =>
    db.prepare(`INSERT INTO agent_registry
      (agent_id, agent_name, role, enabled, health_status, execution_status, execution_count, success_count, failure_count, updated_at)
      VALUES (?, ?, ?, ?, ?, 'IDLE', 0, 0, 0, ?)
      ON CONFLICT(agent_id) DO UPDATE SET agent_name = excluded.agent_name, role = excluded.role`)
      .bind(
        def.agent_id,
        def.agent_name,
        def.role,
        def.defaultEnabled ? 1 : 0,
        def.defaultEnabled ? 'UNKNOWN' : 'DISABLED',
        nowIso
      )
  );
  await db.batch(statements);
}

export async function listRegisteredAgents(db: AtomicDatabase): Promise<AgentRegistryRecord[]> {
  const rows = (await (db.prepare('SELECT * FROM agent_registry ORDER BY agent_id') as ListStmt).all<AgentRow>()).results;
  const defMap = new Map(ALL_14_AGENTS.map(d => [d.agent_id, d]));
  return rows.map(r => {
    const def = defMap.get(r.agent_id);
    return {
      agent_id: r.agent_id,
      agent_name: r.agent_name,
      role: r.role,
      enabled: r.enabled === 1,
      health_status: r.health_status,
      execution_status: r.execution_status,
      last_started_at: r.last_started_at,
      last_completed_at: r.last_completed_at,
      last_error: r.last_error,
      last_result: r.last_result,
      execution_count: r.execution_count,
      success_count: r.success_count,
      failure_count: r.failure_count,
      dependencies: def?.dependencies ?? [],
      inputs: def?.inputs ?? [],
      outputs: def?.outputs ?? [],
    };
  });
}

export function validateAgentDependencies(): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const known = new Set(ALL_14_AGENTS.map(a => a.agent_id));
  for (const agent of ALL_14_AGENTS) {
    for (const dep of agent.dependencies) {
      if (!known.has(dep)) errors.push(`${agent.agent_id} depends on unknown ${dep}`);
      if (dep === agent.agent_id) errors.push(`${agent.agent_id} cannot depend on itself`);
    }
  }
  return { valid: errors.length === 0, errors };
}
