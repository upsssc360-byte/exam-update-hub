/**
 * Centralized environment registry and configuration assessment for Phase 2B.
 * Pure local validation only: never performs network calls, activates providers,
 * or prints/returns raw secret values.
 */

export type RuntimeTarget = 'github_actions' | 'cloudflare_runtime';
export type EnvironmentName = 'development' | 'staging' | 'production';
export type ConfigStatus = 'not_configured' | 'configured_unverified' | 'verified' | 'invalid' | 'blocked';
export type ConfigKind = 'secret' | 'variable' | 'binding';

export type SubsystemId =
  | 'core_runtime'
  | 'admin_api'
  | 'cloudflare_ci'
  | 'telegram_newspaper'
  | 'telegram_exam_alert'
  | 'telegram_monitoring'
  | 'telegram_study'
  | 'telegram_admin'
  | 'google_drive'
  | 'ai_gemini'
  | 'ai_groq'
  | 'ai_openrouter'
  | 'ai_openai'
  | 'news_api'
  | 'news_data'
  | 'gnews'
  | 'x_social'
  | 'monitoring_sentry'
  | 'monitoring_turnstile'
  | 'newspaper_epaper';

export interface EnvVariableSpec {
  readonly name: string;
  readonly kind: ConfigKind;
  readonly runtimeTarget: RuntimeTarget;
  readonly subsystem: SubsystemId;
  readonly mandatoryWhenEnabled: boolean;
  readonly policyDisabled?: boolean;
  readonly formatCheck?: 'env_name' | 'https_url' | 'telegram_token' | 'telegram_chat_id' | 'service_account_json';
}

export interface EnvRegistryEntry {
  readonly name: string;
  readonly kind: ConfigKind;
  readonly runtimeTarget: RuntimeTarget;
  readonly subsystem: SubsystemId;
  readonly status: ConfigStatus;
  readonly reason: string | null;
}

export interface SubsystemAssessment {
  readonly subsystem: SubsystemId;
  readonly enabled: boolean;
  readonly mandatory: boolean;
  readonly status: ConfigStatus;
  readonly missing: readonly string[];
  readonly invalid: readonly string[];
  readonly policyBlocked: boolean;
}

export interface CentralEnvironmentReport {
  readonly runtimeTarget: RuntimeTarget;
  readonly environment: EnvironmentName | null;
  readonly platformOperational: boolean;
  readonly blockedSubsystems: readonly SubsystemId[];
  readonly entries: readonly EnvRegistryEntry[];
  readonly subsystems: readonly SubsystemAssessment[];
}

export const CENTRAL_ENV_SPECS: readonly EnvVariableSpec[] = [
  // Core runtime
  { name: 'EXAM_HUB_ENV', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'core_runtime', mandatoryWhenEnabled: true, formatCheck: 'env_name' },
  { name: 'DB', kind: 'binding', runtimeTarget: 'cloudflare_runtime', subsystem: 'core_runtime', mandatoryWhenEnabled: true },
  { name: 'JOBS_QUEUE', kind: 'binding', runtimeTarget: 'cloudflare_runtime', subsystem: 'core_runtime', mandatoryWhenEnabled: true },
  { name: 'ADMIN_API_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'admin_api', mandatoryWhenEnabled: true },

  // GitHub Actions CI deployment (never Worker runtime)
  { name: 'CLOUDFLARE_ACCOUNT_ID', kind: 'variable', runtimeTarget: 'github_actions', subsystem: 'cloudflare_ci', mandatoryWhenEnabled: true },
  { name: 'CLOUDFLARE_API_TOKEN', kind: 'secret', runtimeTarget: 'github_actions', subsystem: 'cloudflare_ci', mandatoryWhenEnabled: true },

  // Core Telegram bots
  { name: 'TELEGRAM_NEWSPAPER_BOT_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_newspaper', mandatoryWhenEnabled: true, formatCheck: 'telegram_token' },
  { name: 'TELEGRAM_NEWSPAPER_CHAT_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_newspaper', mandatoryWhenEnabled: true, formatCheck: 'telegram_chat_id' },
  { name: 'TELEGRAM_EXAM_ALERT_BOT_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_exam_alert', mandatoryWhenEnabled: true, formatCheck: 'telegram_token' },
  { name: 'TELEGRAM_EXAM_CHAT_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_exam_alert', mandatoryWhenEnabled: true, formatCheck: 'telegram_chat_id' },
  { name: 'TELEGRAM_MONITOR_CHAT_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_monitoring', mandatoryWhenEnabled: true, formatCheck: 'telegram_chat_id' },
  { name: 'TELEGRAM_STUDY_BOT_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_study', mandatoryWhenEnabled: true, formatCheck: 'telegram_token' },
  { name: 'TELEGRAM_STUDY_CHAT_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_study', mandatoryWhenEnabled: true, formatCheck: 'telegram_chat_id' },
  { name: 'TELEGRAM_ADMIN_BOT_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_admin', mandatoryWhenEnabled: true, formatCheck: 'telegram_token' },
  { name: 'TELEGRAM_ADMIN_CHAT_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'telegram_admin', mandatoryWhenEnabled: true, formatCheck: 'telegram_chat_id' },

  // Google Drive
  { name: 'GOOGLE_SERVICE_ACCOUNT_JSON', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'google_drive', mandatoryWhenEnabled: true, formatCheck: 'service_account_json' },
  { name: 'GOOGLE_DRIVE_FOLDER_ID', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'google_drive', mandatoryWhenEnabled: true },

  // AI providers (optional)
  { name: 'GEMINI_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'ai_gemini', mandatoryWhenEnabled: false },
  { name: 'GROQ_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'ai_groq', mandatoryWhenEnabled: false },
  { name: 'OPENROUTER_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'ai_openrouter', mandatoryWhenEnabled: false },
  { name: 'OPENAI_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'ai_openai', mandatoryWhenEnabled: false },

  // News & Social Media (optional)
  { name: 'NEWS_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'news_api', mandatoryWhenEnabled: false },
  { name: 'NEWS_DATA_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'news_data', mandatoryWhenEnabled: false },
  { name: 'GNEWS_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'gnews', mandatoryWhenEnabled: false },
  { name: 'X_API_BEARER_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'x_social', mandatoryWhenEnabled: false },
  { name: 'X_API_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'x_social', mandatoryWhenEnabled: false },
  { name: 'X_API_SECRET', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'x_social', mandatoryWhenEnabled: false },
  { name: 'X_ACCESS_TOKEN', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'x_social', mandatoryWhenEnabled: false },

  // Monitoring
  { name: 'SENTRY_DSN', kind: 'variable', runtimeTarget: 'cloudflare_runtime', subsystem: 'monitoring_sentry', mandatoryWhenEnabled: false, formatCheck: 'https_url' },
  { name: 'SENTRY_AUTH_TOKEN', kind: 'secret', runtimeTarget: 'github_actions', subsystem: 'monitoring_sentry', mandatoryWhenEnabled: false },
  { name: 'TURNSTILE_SECRET_KEY', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'monitoring_turnstile', mandatoryWhenEnabled: false },

  // Newspaper access (disabled by policy unless written redistribution rights exist)
  { name: 'THE_HINDU_EPAPER_CREDENTIAL', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'newspaper_epaper', mandatoryWhenEnabled: false, policyDisabled: true },
  { name: 'JAGRAN_EPAPER_CREDENTIAL', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'newspaper_epaper', mandatoryWhenEnabled: false, policyDisabled: true },
  { name: 'HINDUSTAN_EPAPER_CREDENTIAL', kind: 'secret', runtimeTarget: 'cloudflare_runtime', subsystem: 'newspaper_epaper', mandatoryWhenEnabled: false, policyDisabled: true },
];

const PLACEHOLDER_RE = /^(placeholder|change-me|changeme|replace-me|example|todo|tbd|<[^>]*>|\$\{[^}]*\})$/i;
const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /ghp_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /gsk_[A-Za-z0-9]{20,}/g,
  /hf_[A-Za-z0-9]{20,}/g,
  /nvapi-[A-Za-z0-9_-]{20,}/g,
  /AQ\.[A-Za-z0-9_-]{20,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /\b\d{8,12}:AA[A-Za-z0-9_-]{25,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function redactSensitiveText(input: string, knownSecrets: readonly string[] = []): string {
  let out = input;
  for (const secret of knownSecrets) {
    if (secret && secret.trim().length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  for (const pattern of SENSITIVE_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]');
  }
  return out;
}

function isPlaceholderOrBlank(value: unknown): value is string {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  return !trimmed || PLACEHOLDER_RE.test(trimmed);
}

function checkFormat(spec: EnvVariableSpec, value: unknown): string | null {
  if (spec.kind === 'binding') {
    if (spec.name === 'DB') {
      return value !== null && typeof value === 'object' && typeof (value as { prepare?: unknown }).prepare === 'function'
        ? null : 'INVALID_D1_BINDING';
    }
    if (spec.name === 'JOBS_QUEUE') {
      return value !== null && typeof value === 'object' && typeof (value as { send?: unknown }).send === 'function'
        ? null : 'INVALID_QUEUE_BINDING';
    }
    return 'INVALID_BINDING';
  }
  if (isPlaceholderOrBlank(value)) return 'MISSING_OR_PLACEHOLDER';
  const str = (value as string).trim();
  switch (spec.formatCheck) {
    case 'env_name':
      return str === 'development' || str === 'staging' || str === 'production' ? null : 'INVALID_ENVIRONMENT_NAME';
    case 'https_url':
      try {
        const u = new URL(str);
        return u.protocol === 'https:' ? null : 'HTTPS_REQUIRED';
      } catch {
        return 'INVALID_URL';
      }
    case 'telegram_token':
      return /^\d{6,12}:[A-Za-z0-9_-]{20,}$/.test(str) ? null : 'INVALID_TELEGRAM_TOKEN_FORMAT';
    case 'telegram_chat_id':
      return /^(-?\d{5,20}|@[A-Za-z0-9_]{5,})$/.test(str) ? null : 'INVALID_TELEGRAM_CHAT_ID';
    case 'service_account_json':
      try {
        const parsed = JSON.parse(str) as Record<string, unknown>;
        if (parsed.type !== 'service_account' || typeof parsed.client_email !== 'string' ||
            typeof parsed.private_key !== 'string' || !parsed.private_key.includes('PRIVATE KEY')) {
          return 'INVALID_SERVICE_ACCOUNT_FIELDS';
        }
        return null;
      } catch {
        return 'INVALID_JSON';
      }
    default:
      return null;
  }
}

export interface AssessOptions {
  readonly runtimeTarget: RuntimeTarget;
  readonly bindings: Readonly<Record<string, unknown>>;
  readonly enabledSubsystems?: readonly SubsystemId[];
  readonly verifiedNames?: readonly string[];
  readonly newspaperRightsConfirmed?: boolean;
}

const DEFAULT_ENABLED: readonly SubsystemId[] = ['core_runtime'];

export function assessCentralEnvironment(options: AssessOptions): CentralEnvironmentReport {
  const enabledSet = new Set<SubsystemId>(options.enabledSubsystems ?? DEFAULT_ENABLED);
  const verifiedSet = new Set<string>(options.verifiedNames ?? []);
  const relevantSpecs = CENTRAL_ENV_SPECS.filter(s => s.runtimeTarget === options.runtimeTarget);

  const entries: EnvRegistryEntry[] = relevantSpecs.map(spec => {
    const raw = options.bindings[spec.name];
    if (spec.policyDisabled && !options.newspaperRightsConfirmed) {
      return {
        name: spec.name,
        kind: spec.kind,
        runtimeTarget: spec.runtimeTarget,
        subsystem: spec.subsystem,
        status: raw !== undefined && !isPlaceholderOrBlank(raw) ? 'blocked' : 'not_configured',
        reason: 'DISABLED_BY_RIGHTS_POLICY',
      };
    }
    if (spec.kind === 'binding') {
      if (raw === undefined || raw === null) {
        return { name: spec.name, kind: spec.kind, runtimeTarget: spec.runtimeTarget, subsystem: spec.subsystem, status: 'not_configured', reason: 'MISSING_BINDING' };
      }
      const err = checkFormat(spec, raw);
      if (err) {
        return { name: spec.name, kind: spec.kind, runtimeTarget: spec.runtimeTarget, subsystem: spec.subsystem, status: 'invalid', reason: err };
      }
      return {
        name: spec.name,
        kind: spec.kind,
        runtimeTarget: spec.runtimeTarget,
        subsystem: spec.subsystem,
        status: verifiedSet.has(spec.name) ? 'verified' : 'configured_unverified',
        reason: null,
      };
    }
    if (raw === undefined || isPlaceholderOrBlank(raw)) {
      return { name: spec.name, kind: spec.kind, runtimeTarget: spec.runtimeTarget, subsystem: spec.subsystem, status: 'not_configured', reason: null };
    }
    const err = checkFormat(spec, raw);
    if (err) {
      return { name: spec.name, kind: spec.kind, runtimeTarget: spec.runtimeTarget, subsystem: spec.subsystem, status: 'invalid', reason: err };
    }
    return {
      name: spec.name,
      kind: spec.kind,
      runtimeTarget: spec.runtimeTarget,
      subsystem: spec.subsystem,
      status: verifiedSet.has(spec.name) ? 'verified' : 'configured_unverified',
      reason: null,
    };
  });

  const subsystemIds = [...new Set(relevantSpecs.map(s => s.subsystem))];
  const subsystems: SubsystemAssessment[] = subsystemIds.map(subsystem => {
    const specs = relevantSpecs.filter(s => s.subsystem === subsystem);
    const subEntries = entries.filter(e => e.subsystem === subsystem);
    const enabled = enabledSet.has(subsystem);
    const mandatory = specs.some(s => s.mandatoryWhenEnabled);
    const policyBlocked = specs.some(s => s.policyDisabled) && !options.newspaperRightsConfirmed;
    const missing = subEntries.filter(e => e.status === 'not_configured').map(e => e.name);
    const invalid = subEntries.filter(e => e.status === 'invalid').map(e => e.name);

    let status: ConfigStatus;
    if (policyBlocked) {
      status = 'blocked';
    } else if (!enabled) {
      status = invalid.length > 0 ? 'invalid' : (missing.length === subEntries.length ? 'not_configured' : 'configured_unverified');
    } else if (invalid.length > 0) {
      status = mandatory ? 'blocked' : 'invalid';
    } else if (missing.length > 0) {
      status = mandatory ? 'blocked' : 'not_configured';
    } else if (subEntries.every(e => e.status === 'verified')) {
      status = 'verified';
    } else {
      status = 'configured_unverified';
    }

    return { subsystem, enabled, mandatory, status, missing, invalid, policyBlocked };
  });

  const envVal = options.bindings['EXAM_HUB_ENV'];
  const environment: EnvironmentName | null =
    envVal === 'development' || envVal === 'staging' || envVal === 'production' ? envVal : null;
  const blockedSubsystems = subsystems.filter(s => s.enabled && s.status === 'blocked').map(s => s.subsystem);

  return {
    runtimeTarget: options.runtimeTarget,
    environment,
    platformOperational: !blockedSubsystems.includes('core_runtime'),
    blockedSubsystems,
    entries,
    subsystems,
  };
}
