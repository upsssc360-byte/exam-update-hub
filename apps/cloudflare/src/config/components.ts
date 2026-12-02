/** Pure local policy helper only. It is not wired into the Worker or providers. */
export type Component = 'database' | 'queue' | 'admin' | 'telegram' | 'drive' | 'x' | 'ai' | 'news';
export type ConfigurationStatus = 'blocked' | 'not_configured' | 'configured';
export interface ConfigurationAssessment {
  component: Component;
  status: ConfigurationStatus;
  missing: readonly string[];
}
const requirements: Record<Component, {mandatory: boolean; names: readonly string[]}> = {
  database: {mandatory: true, names: ['DB']},
  queue: {mandatory: true, names: ['JOBS_QUEUE']},
  admin: {mandatory: true, names: ['ADMIN_API_TOKEN']},
  telegram: {mandatory: false, names: ['TELEGRAM_BOT_TOKEN','TELEGRAM_CHANNEL_ID']},
  drive: {mandatory: false, names: ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET',
    'GOOGLE_OAUTH_REFRESH_TOKEN','GOOGLE_DRIVE_FOLDER_ID']},
  x: {mandatory: false, names: ['X_API_BEARER_TOKEN']},
  ai: {mandatory: false, names: ['AI_API_KEY']},
  news: {mandatory: false, names: ['NEWS_API_KEY']},
};
function present(name: string, value: unknown): boolean {
  if (name === 'DB') return value !== null && typeof value === 'object' &&
    typeof (value as {prepare?: unknown}).prepare === 'function';
  if (name === 'JOBS_QUEUE') return value !== null && typeof value === 'object' &&
    typeof (value as {send?: unknown}).send === 'function';
  if (typeof value !== 'string' || !value.trim()) return false;
  const trimmed = value.trim().toLowerCase();
  return !/^(placeholder|change-me|changeme|replace-me|example|<[^>]*>|\$\{[^}]*\})$/.test(trimmed);
}
/** Assesses configuration only, never connectivity, authorization, cost or health. */
export function assessComponent(component: Component, enabled: boolean,
  bindings: Readonly<Record<string, unknown>>): ConfigurationAssessment {
  const spec = requirements[component];
  if (!enabled) return {component, status:'not_configured', missing:[]};
  const missing = spec.names.filter(name => !present(name, bindings[name]));
  if (missing.length) return {component, status:spec.mandatory ? 'blocked' : 'not_configured', missing};
  return {component, status:'configured', missing:[]};
}
