/**
 * Phases 4 & 5 — Telegram Staging Monitoring Bot & Notification Policy.
 * Reuses TelegramApiTransport, enforces private-group isolation (never @examindiano1),
 * HTML-escapes and truncates <= 4096 chars, deduplicates, rate-limits, and prevents retry loops.
 */

import { redactSensitiveText } from '../config/environment';
import type { AtomicDatabase } from '../outbox/create';
import { DEFAULT_EXAM_ALERT_CHANNEL, type TelegramApiTransport } from './publisher';
import { escapeTelegramHtml } from './templates';

export type MonitoringNotificationType =
  | 'SYSTEM_STARTED'
  | 'AGENT_STARTED'
  | 'AGENT_COMPLETED'
  | 'AGENT_FAILED'
  | 'NEW_UPDATE_DISCOVERED'
  | 'VERIFICATION_RESULT'
  | 'APPROVAL_REQUIRED'
  | 'TELEGRAM_DELIVERY_REPORT'
  | 'HOURLY_SYSTEM_HEALTH'
  | 'DAILY_SUMMARY';

export type NotificationSeverity = 'critical' | 'routine';

export type MonitoringPayload =
  | { type: 'SYSTEM_STARTED'; environment: string; agentsCount: number; monitoringStatus: string }
  | { type: 'AGENT_STARTED'; agentName: string; task: string; executionId: string; startedAt: string }
  | { type: 'AGENT_COMPLETED'; agentName: string; task: string; result: string; durationMs: number }
  | { type: 'AGENT_FAILED'; agentName: string; task: string; error: string; retryAttempt: number }
  | { type: 'NEW_UPDATE_DISCOVERED'; institution: string; updateType: string; examName: string; publishedDate: string | null; sourceUrl: string }
  | { type: 'VERIFICATION_RESULT'; noticeName: string; officialDomain: string; dateCheck: 'PASS' | 'FAIL'; vacancyCheck: 'PASS' | 'FAIL' | 'UNKNOWN'; corrigendumCheck: 'PASS' | 'FAIL' | 'UNKNOWN'; aiVerified: boolean; humanReviewRequired: boolean }
  | { type: 'APPROVAL_REQUIRED'; noticeName: string; institution: string; reason: string; dashboardUrl: string }
  | { type: 'TELEGRAM_DELIVERY_REPORT'; noticeName: string; destination: string; delivery: 'SUCCESS' | 'FAILED' | 'UNKNOWN'; attempt: number; messageId: string | null }
  | {
      type: 'HOURLY_SYSTEM_HEALTH';
      overallStatus: 'HEALTHY' | 'DEGRADED' | 'BLOCKED';
      registered: number; healthy: number; running: number; failed: number; blocked: number;
      sourcesChecked: number; newNotices: number; verified: number; pendingApproval: number; published: number; failedDeliveries: number;
      lastSchedulerRun: string;
    }
  | {
      type: 'DAILY_SUMMARY';
      date: string;
      sourcesChecked: number; newNotices: number; categoriesSummary: string; verified: number;
      pendingApprovals: number; published: number; failedJobs: number; agentStats: string;
      uptimePercent: string; outstandingIssues: string;
    };

export function getNotificationSeverity(payload: MonitoringPayload): NotificationSeverity {
  switch (payload.type) {
    case 'AGENT_FAILED':
      return 'critical';
    case 'TELEGRAM_DELIVERY_REPORT':
      return payload.delivery === 'SUCCESS' ? 'routine' : 'critical';
    case 'VERIFICATION_RESULT':
      return payload.dateCheck === 'FAIL' || payload.corrigendumCheck === 'FAIL' ? 'critical' : 'routine';
    case 'HOURLY_SYSTEM_HEALTH':
      return payload.overallStatus === 'HEALTHY' ? 'routine' : 'critical';
    default:
      return 'routine';
  }
}

export function renderMonitoringNotificationText(
  payload: MonitoringPayload,
  knownSecrets: readonly string[] = []
): string {
  const safe = (v: string) => escapeTelegramHtml(redactSensitiveText(v, knownSecrets));
  let text: string;

  switch (payload.type) {
    case 'SYSTEM_STARTED':
      text = [
        `🟢 <b>EXAM UPDATE HUB — STAGING STARTED</b>`,
        '',
        `System: ONLINE`,
        `Environment: ${safe(payload.environment)}`,
        `Orchestrator: READY`,
        `Agents: ${payload.agentsCount} registered`,
        `Source polling: CONTROLLED`,
        `Telegram monitoring: ${safe(payload.monitoringStatus)}`,
        '',
        `Mode: TESTING ONLY`,
      ].join('\n');
      break;
    case 'AGENT_STARTED':
      text = [
        `⚙️ <b>AGENT EXECUTION STARTED</b>`,
        '',
        `Agent: ${safe(payload.agentName)}`,
        `Task: ${safe(payload.task)}`,
        `Execution ID: <code>${safe(payload.executionId)}</code>`,
        `Started: ${safe(payload.startedAt)}`,
        `Status: RUNNING`,
      ].join('\n');
      break;
    case 'AGENT_COMPLETED':
      text = [
        `✅ <b>AGENT EXECUTION COMPLETED</b>`,
        '',
        `Agent: ${safe(payload.agentName)}`,
        `Task: ${safe(payload.task)}`,
        `Result: ${safe(payload.result)}`,
        `Duration: ${payload.durationMs}ms`,
        `Status: SUCCESS`,
      ].join('\n');
      break;
    case 'AGENT_FAILED':
      text = [
        `🔴 <b>AGENT FAILURE</b>`,
        '',
        `Agent: ${safe(payload.agentName)}`,
        `Task: ${safe(payload.task)}`,
        `Error: ${safe(payload.error)}`,
        `Retry: ${payload.retryAttempt}`,
        `Status: FAILED / RETRYING`,
      ].join('\n');
      break;
    case 'NEW_UPDATE_DISCOVERED':
      text = [
        `📰 <b>NEW OFFICIAL UPDATE DETECTED</b>`,
        '',
        `Institution: ${safe(payload.institution)}`,
        `Update Type: ${safe(payload.updateType)}`,
        `Post/Exam: ${safe(payload.examName)}`,
        `Published: ${safe(payload.publishedDate ?? 'UNKNOWN')}`,
        `Source: ${safe(payload.sourceUrl)}`,
        '',
        `Verification: PENDING`,
        `Publication: NOT SENT`,
      ].join('\n');
      break;
    case 'VERIFICATION_RESULT':
      text = [
        `🔍 <b>VERIFICATION REPORT</b>`,
        '',
        `Notice: ${safe(payload.noticeName)}`,
        `Source: ${safe(payload.officialDomain)}`,
        `Date Verification: ${payload.dateCheck}`,
        `Vacancy Verification: ${payload.vacancyCheck}`,
        `Corrigendum Check: ${payload.corrigendumCheck}`,
        `AI Status: ${payload.aiVerified ? 'VERIFIED' : 'NOT VERIFIED'}`,
        `Human Review: ${payload.humanReviewRequired ? 'REQUIRED' : 'NOT REQUIRED'}`,
      ].join('\n');
      break;
    case 'APPROVAL_REQUIRED':
      text = [
        `🟡 <b>HUMAN APPROVAL REQUIRED</b>`,
        '',
        `Notice: ${safe(payload.noticeName)}`,
        `Institution: ${safe(payload.institution)}`,
        `Reason: ${safe(payload.reason)}`,
        `Dashboard: ${safe(payload.dashboardUrl)}`,
        '',
        `Status: WAITING FOR APPROVAL`,
      ].join('\n');
      break;
    case 'TELEGRAM_DELIVERY_REPORT':
      text = [
        `📨 <b>DELIVERY REPORT</b>`,
        '',
        `Notice: ${safe(payload.noticeName)}`,
        `Destination: ${safe(payload.destination)}`,
        `Delivery: ${payload.delivery}`,
        `Attempt: ${payload.attempt}`,
        `Message ID: ${safe(payload.messageId ?? 'NONE')}`,
      ].join('\n');
      break;
    case 'HOURLY_SYSTEM_HEALTH':
      text = [
        `📊 <b>EXAM UPDATE HUB — HOURLY REPORT</b>`,
        '',
        `Overall Status: ${payload.overallStatus}`,
        '',
        `Agents:`,
        `Registered: ${payload.registered}`,
        `Healthy: ${payload.healthy}`,
        `Running: ${payload.running}`,
        `Failed: ${payload.failed}`,
        `Blocked: ${payload.blocked}`,
        '',
        `Sources Checked: ${payload.sourcesChecked}`,
        `New Notices: ${payload.newNotices}`,
        `Verified: ${payload.verified}`,
        `Pending Approval: ${payload.pendingApproval}`,
        `Published: ${payload.published}`,
        `Failed Deliveries: ${payload.failedDeliveries}`,
        '',
        `Last Scheduler Run: ${safe(payload.lastSchedulerRun)}`,
      ].join('\n');
      break;
    case 'DAILY_SUMMARY':
      text = [
        `📈 <b>EXAM UPDATE HUB — DAILY SUMMARY (${safe(payload.date)})</b>`,
        '',
        `Sources Checked: ${payload.sourcesChecked}`,
        `New Notices: ${payload.newNotices}`,
        `Categories: ${safe(payload.categoriesSummary)}`,
        `Verified: ${payload.verified}`,
        `Pending Approvals: ${payload.pendingApprovals}`,
        `Published: ${payload.published}`,
        `Failed Jobs: ${payload.failedJobs}`,
        `Agent Stats: ${safe(payload.agentStats)}`,
        `Uptime: ${safe(payload.uptimePercent)}`,
        `Outstanding Issues: ${safe(payload.outstandingIssues)}`,
      ].join('\n');
      break;
  }

  return text.length <= 4096 ? text : `${text.slice(0, 4095)}…`;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface MonitoringDispatchResult {
  readonly status: 'sent' | 'dry_run_ok' | 'dedup_suppressed' | 'rate_limited' | 'failed' | 'not_configured' | 'public_channel_blocked';
  readonly messageId: string | null;
  readonly severity: NotificationSeverity;
  readonly renderedText: string;
}

/**
 * Dispatches a staging monitoring notification strictly to the private `monitorChatId`.
 * Refuses to target `@examindiano1` or any public exam channel. Never loops on failure.
 */
export async function dispatchMonitoringNotification(params: {
  db: AtomicDatabase;
  payload: MonitoringPayload;
  monitorChatId: string | null;
  publicChannelId?: string;
  dryRun: boolean;
  now: Date;
  transport?: TelegramApiTransport;
  hourlyLimit?: number;
  knownSecrets?: readonly string[];
}): Promise<MonitoringDispatchResult> {
  const severity = getNotificationSeverity(params.payload);
  const renderedText = renderMonitoringNotificationText(params.payload, params.knownSecrets);
  const chatId = params.monitorChatId?.trim() ?? '';
  const forbiddenPublic = (params.publicChannelId?.trim() || DEFAULT_EXAM_ALERT_CHANNEL).toLowerCase();

  // Hard isolation guard: monitoring messages must NEVER target the public student channel
  if (chatId.toLowerCase() === forbiddenPublic || chatId.toLowerCase() === '@examindiano1' || chatId === '-1005639528588' || chatId.toLowerCase() === '@examindiano1') {
    return { status: 'public_channel_blocked', messageId: null, severity, renderedText };
  }

  const timeIso = params.now.toISOString();
  const dedupHash = await sha256Hex(`${params.payload.type}|${chatId}|${renderedText}`);

  if (!chatId || (!params.dryRun && !params.transport)) {
    await params.db.prepare(`INSERT INTO monitoring_notifications
      (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
      VALUES (?, ?, ?, ?, ?, 'not_configured', NULL, 'MONITOR_CHAT_OR_TRANSPORT_UNCONFIGURED', ?)`)
      .bind(crypto.randomUUID(), params.payload.type, severity, chatId || 'unconfigured', dedupHash, timeIso)
      .run();
    return { status: 'not_configured', messageId: null, severity, renderedText };
  }

  // Deduplication check within last 10 minutes
  const dedupCutoff = new Date(params.now.getTime() - 600_000).toISOString();
  const dup = await params.db.prepare(`SELECT id FROM monitoring_notifications
    WHERE dedup_hash = ? AND created_at > ? AND status IN ('sent','dry_run_ok') LIMIT 1`)
    .bind(dedupHash, dedupCutoff)
    .first<{ id: string }>();
  if (dup) {
    await params.db.prepare(`INSERT INTO monitoring_notifications
      (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
      VALUES (?, ?, ?, ?, ?, 'dedup_suppressed', NULL, NULL, ?)`)
      .bind(crypto.randomUUID(), params.payload.type, severity, chatId, dedupHash, timeIso)
      .run();
    return { status: 'dedup_suppressed', messageId: null, severity, renderedText };
  }

  // Hourly rate-limit check (critical alerts get extra headroom of +10)
  const hourCutoff = new Date(params.now.getTime() - 3_600_000).toISOString();
  const baseLimit = params.hourlyLimit ?? 30;
  const effectiveLimit = severity === 'critical' ? baseLimit + 10 : baseLimit;
  const recentCount = await params.db.prepare(`SELECT COUNT(*) AS n FROM monitoring_notifications
    WHERE created_at > ? AND status IN ('sent','dry_run_ok')`)
    .bind(hourCutoff)
    .first<{ n: number }>();
  if ((recentCount?.n ?? 0) >= effectiveLimit) {
    await params.db.prepare(`INSERT INTO monitoring_notifications
      (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
      VALUES (?, ?, ?, ?, ?, 'rate_limited', NULL, 'HOURLY_MONITOR_RATE_LIMIT', ?)`)
      .bind(crypto.randomUUID(), params.payload.type, severity, chatId, dedupHash, timeIso)
      .run();
    return { status: 'rate_limited', messageId: null, severity, renderedText };
  }

  if (params.dryRun || !params.transport) {
    await params.db.prepare(`INSERT INTO monitoring_notifications
      (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
      VALUES (?, ?, ?, ?, ?, 'dry_run_ok', NULL, NULL, ?)`)
      .bind(crypto.randomUUID(), params.payload.type, severity, chatId, dedupHash, timeIso)
      .run();
    return { status: 'dry_run_ok', messageId: null, severity, renderedText };
  }

  // Bounded retry (up to 2 attempts) with anti-loop guarantee: failures NEVER trigger another Telegram notification
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await params.transport.sendMessage({
        chatId,
        text: renderedText,
        parseMode: 'HTML',
        disableWebPagePreview: true,
      });
      if (res.ok && res.messageId !== undefined) {
        const msgId = String(res.messageId);
        await params.db.prepare(`INSERT INTO monitoring_notifications
          (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
          VALUES (?, ?, ?, ?, ?, 'sent', ?, NULL, ?)`)
          .bind(crypto.randomUUID(), params.payload.type, severity, chatId, dedupHash, msgId, timeIso)
          .run();
        return { status: 'sent', messageId: msgId, severity, renderedText };
      }
      if (res.errorCode && res.errorCode < 500 && res.errorCode !== 429) {
        break; // Permanent client error; do not retry
      }
    } catch {
      // Retry transient network failure once, then fall through to failed audit without recursion
    }
  }

  await params.db.prepare(`INSERT INTO monitoring_notifications
    (id, notification_type, severity, chat_id, dedup_hash, status, telegram_message_id, error_summary, created_at)
    VALUES (?, ?, ?, ?, ?, 'failed', NULL, 'MONITOR_SEND_FAILED_NO_LOOP', ?)`)
    .bind(crypto.randomUUID(), params.payload.type, severity, chatId, dedupHash, timeIso)
    .run();
  return { status: 'failed', messageId: null, severity, renderedText };
}
