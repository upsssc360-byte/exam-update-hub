/**
 * Agent 7 — Telegram Publishing Engineer for @examupdatehub1.
 * Never logs, prints, or stores raw tokens. Supports dry-run mode, bot/admin
 * permission checks, duplicate delivery prevention, and safe redelivery.
 */

import { redactSensitiveText } from '../config/environment';
import type { ExamUpdateRecord } from '../models/exam_update';
import type { AtomicDatabase } from '../outbox/create';
import { renderTelegramPostHtml, type TemplateRenderInput } from './templates';

export const DEFAULT_EXAM_ALERT_CHANNEL = '@examupdatehub1';

export type TelegramValidationStatus =
  | 'NOT_CONFIGURED'
  | 'INVALID_TOKEN'
  | 'BOT_VERIFIED_NOT_ADMIN'
  | 'MISSING_POST_PERMISSION'
  | 'VERIFIED_READY';

export interface TelegramBotProfile {
  readonly id: number;
  readonly username: string;
  readonly isBot: boolean;
}

export interface TelegramChatMember {
  readonly status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  readonly canPostMessages?: boolean;
}

export interface TelegramApiTransport {
  getMe(): Promise<{ ok: boolean; result?: TelegramBotProfile; errorCode?: number; description?: string }>;
  getChat(chatId: string): Promise<{ ok: boolean; result?: { id: number; username?: string; type: string }; errorCode?: number }>;
  getChatMember(chatId: string, userId: number): Promise<{ ok: boolean; result?: TelegramChatMember; errorCode?: number }>;
  sendMessage(params: {
    chatId: string;
    text: string;
    parseMode: 'HTML';
    disableWebPagePreview: boolean;
  }): Promise<{ ok: boolean; messageId?: number; errorCode?: number; description?: string }>;
  sendDocument?(params: {
    chatId: string;
    documentUrl: string;
    caption: string;
    parseMode: 'HTML';
  }): Promise<{ ok: boolean; messageId?: number; errorCode?: number; description?: string }>;
  sendPhoto?(params: {
    chatId: string;
    photoUrl: string;
    caption: string;
    parseMode: 'HTML';
  }): Promise<{ ok: boolean; messageId?: number; errorCode?: number; description?: string }>;
  sendMediaGroup?(params: {
    chatId: string;
    media: readonly { type: 'photo'; media: string; caption?: string; parse_mode?: 'HTML' }[];
  }): Promise<{ ok: boolean; messageIds?: readonly number[]; errorCode?: number; description?: string }>;
}

export interface BotChannelValidationResult {
  readonly status: TelegramValidationStatus;
  readonly chatId: string;
  readonly botUsername: string | null;
  readonly canPostMessages: boolean;
  readonly reason: string;
}

export async function validateBotAndChannelPermissions(params: {
  tokenConfigured: boolean;
  chatId: string;
  transport?: TelegramApiTransport;
}): Promise<BotChannelValidationResult> {
  const chatId = params.chatId.trim() || DEFAULT_EXAM_ALERT_CHANNEL;
  if (!params.tokenConfigured || !params.transport) {
    return {
      status: 'NOT_CONFIGURED',
      chatId,
      botUsername: null,
      canPostMessages: false,
      reason: 'TELEGRAM_EXAM_ALERT_BOT_TOKEN_NOT_CONFIGURED',
    };
  }

  const me = await params.transport.getMe();
  if (!me.ok || !me.result) {
    return {
      status: 'INVALID_TOKEN',
      chatId,
      botUsername: null,
      canPostMessages: false,
      reason: `GET_ME_FAILED:${me.errorCode ?? 'UNKNOWN'}`,
    };
  }

  const chat = await params.transport.getChat(chatId);
  if (!chat.ok || !chat.result) {
    return {
      status: 'BOT_VERIFIED_NOT_ADMIN',
      chatId,
      botUsername: me.result.username,
      canPostMessages: false,
      reason: `CHANNEL_INACCESSIBLE:${chat.errorCode ?? 'UNKNOWN'}`,
    };
  }

  const member = await params.transport.getChatMember(chatId, me.result.id);
  if (!member.ok || !member.result) {
    return {
      status: 'BOT_VERIFIED_NOT_ADMIN',
      chatId,
      botUsername: me.result.username,
      canPostMessages: false,
      reason: 'CHAT_MEMBER_CHECK_FAILED',
    };
  }

  const isAdmin = member.result.status === 'administrator' || member.result.status === 'creator';
  if (!isAdmin) {
    return {
      status: 'BOT_VERIFIED_NOT_ADMIN',
      chatId,
      botUsername: me.result.username,
      canPostMessages: false,
      reason: `BOT_STATUS_${member.result.status.toUpperCase()}`,
    };
  }

  const canPost = member.result.status === 'creator' || member.result.canPostMessages === true;
  if (!canPost) {
    return {
      status: 'MISSING_POST_PERMISSION',
      chatId,
      botUsername: me.result.username,
      canPostMessages: false,
      reason: 'CAN_POST_MESSAGES_FALSE',
    };
  }

  return {
    status: 'VERIFIED_READY',
    chatId,
    botUsername: me.result.username,
    canPostMessages: true,
    reason: 'BOT_AND_CHANNEL_ADMIN_VERIFIED',
  };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function createHttpTelegramTransport(
  botToken: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 10_000
): TelegramApiTransport {
  const token = botToken.trim();
  const baseUrl = `https://api.telegram.org/bot${token}`;

  async function callApi<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const resp = await fetchImpl(`${baseUrl}/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await resp.json() as T & { ok?: boolean; error_code?: number; description?: string };
    return data;
  }

  return {
    async getMe() {
      const r = await callApi<{ ok: boolean; result?: { id: number; username: string; is_bot: boolean }; error_code?: number; description?: string }>('getMe');
      return {
        ok: r.ok,
        result: r.result ? { id: r.result.id, username: r.result.username, isBot: r.result.is_bot } : undefined,
        errorCode: r.error_code,
        description: r.description ? redactSensitiveText(r.description, [token]) : undefined,
      };
    },
    async getChat(chatId) {
      const r = await callApi<{ ok: boolean; result?: { id: number; username?: string; type: string }; error_code?: number }>('getChat', { chat_id: chatId });
      return { ok: r.ok, result: r.result, errorCode: r.error_code };
    },
    async getChatMember(chatId, userId) {
      const r = await callApi<{ ok: boolean; result?: { status: TelegramChatMember['status']; can_post_messages?: boolean }; error_code?: number }>('getChatMember', { chat_id: chatId, user_id: userId });
      return {
        ok: r.ok,
        result: r.result ? { status: r.result.status, canPostMessages: r.result.can_post_messages } : undefined,
        errorCode: r.error_code,
      };
    },
    async sendMessage(params) {
      const r = await callApi<{ ok: boolean; result?: { message_id: number }; error_code?: number; description?: string }>('sendMessage', {
        chat_id: params.chatId,
        text: params.text,
        parse_mode: params.parseMode,
        disable_web_page_preview: params.disableWebPagePreview,
      });
      return {
        ok: r.ok,
        messageId: r.result?.message_id,
        errorCode: r.error_code,
        description: r.description ? redactSensitiveText(r.description, [token]) : undefined,
      };
    },
    async sendPhoto(params) {
      const r = await callApi<{ ok: boolean; result?: { message_id: number }; error_code?: number; description?: string }>('sendPhoto', {
        chat_id: params.chatId,
        photo: params.photoUrl,
        caption: params.caption.slice(0, 1024),
        parse_mode: params.parseMode,
      });
      return {
        ok: r.ok,
        messageId: r.result?.message_id,
        errorCode: r.error_code,
        description: r.description ? redactSensitiveText(r.description, [token]) : undefined,
      };
    },
    async sendMediaGroup(params) {
      const r = await callApi<{ ok: boolean; result?: { message_id: number }[]; error_code?: number; description?: string }>('sendMediaGroup', {
        chat_id: params.chatId,
        media: params.media.slice(0, 10),
      });
      return {
        ok: r.ok,
        messageIds: r.result?.map(item => item.message_id),
        errorCode: r.error_code,
        description: r.description ? redactSensitiveText(r.description, [token]) : undefined,
      };
    },
  };
}

export interface TelegramPublishOutcome {
  readonly status: 'dry_run_ok' | 'delivered' | 'duplicate_blocked' | 'cap_exceeded' | 'unapproved_blocked' | 'retryable_failed' | 'permanent_failed' | 'ambiguous_unknown';
  readonly deliveryId: string | null;
  readonly telegramMessageId: string | null;
  readonly renderedHtml: string;
  readonly reason: string;
}

export async function publishUpdateToTelegram(params: {
  db: AtomicDatabase;
  jobId: string;
  templateInput: TemplateRenderInput;
  chatId: string;
  dryRun: boolean;
  now: Date;
  transport?: TelegramApiTransport;
  dailyCap?: number;
  knownSecrets?: readonly string[];
}): Promise<TelegramPublishOutcome> {
  const { db, jobId, templateInput, now, transport } = params;
  const record: ExamUpdateRecord = templateInput.record;
  const chatId = params.chatId.trim() || DEFAULT_EXAM_ALERT_CHANNEL;
  const renderedHtml = renderTelegramPostHtml(templateInput);
  const messageHash = await sha256Hex(`${chatId}|${renderedHtml}`);
  const timeIso = now.toISOString();
  const windowDate = timeIso.slice(0, 10);
  const dailyCap = params.dailyCap ?? 20;

  // Guard 1: Verification & human approval requirement
  if ((record.verificationStatus !== 'VERIFIED' && record.verificationStatus !== 'PUBLISHED') ||
      !record.auditMetadata.approvedBy || record.auditMetadata.conflictFlags.length > 0) {
    return {
      status: 'unapproved_blocked',
      deliveryId: null,
      telegramMessageId: null,
      renderedHtml,
      reason: 'RECORD_NOT_VERIFIED_OR_NOT_APPROVED',
    };
  }

  // Guard 2: Duplicate delivery protection
  const existing = await db.prepare(`SELECT id, status FROM telegram_delivery_attempts
    WHERE exam_update_id = ? AND chat_id = ? AND message_hash = ? AND dry_run = ? AND status IN ('dry_run_ok','sent')`)
    .bind(record.id, chatId, messageHash, params.dryRun ? 1 : 0)
    .first<{ id: string; status: string }>();
  if (existing) {
    return {
      status: 'duplicate_blocked',
      deliveryId: existing.id,
      telegramMessageId: null,
      renderedHtml,
      reason: 'DUPLICATE_DELIVERY_PREVENTED',
    };
  }

  // Guard 3: Daily publication cap check
  const capRow = await db.prepare('SELECT published_today, daily_limit, window_date FROM publication_caps WHERE channel_id = ?')
    .bind(chatId)
    .first<{ published_today: number; daily_limit: number; window_date: string }>();
  const currentCount = capRow && capRow.window_date === windowDate ? capRow.published_today : 0;
  const limit = capRow?.daily_limit ?? dailyCap;
  if (!params.dryRun && currentCount >= limit) {
    return {
      status: 'cap_exceeded',
      deliveryId: null,
      telegramMessageId: null,
      renderedHtml,
      reason: 'DAILY_PUBLICATION_CAP_REACHED',
    };
  }

  const deliveryId = crypto.randomUUID();
  const attemptId = crypto.randomUUID();

  if (params.dryRun || !transport) {
    const dryStatus = params.dryRun ? 'dry_run_ok' : 'permanent_failed';
    const delivStatus = params.dryRun ? 'pending' : 'failed';
    await db.batch([
      db.prepare(`INSERT INTO deliveries
        (id, job_id, content_item_id, destination_type, destination_identifier, delivery_status, external_message_id, delivered_at, error_message, created_at)
        VALUES (?, ?, NULL, 'telegram_channel', ?, ?, NULL, NULL, ?, ?)`)
        .bind(deliveryId, jobId, chatId, delivStatus, params.dryRun ? 'DRY_RUN_ONLY' : 'TRANSPORT_NOT_CONFIGURED', timeIso),
      db.prepare(`INSERT INTO telegram_delivery_attempts
        (id, delivery_id, exam_update_id, chat_id, message_hash, dry_run, attempt_number, status, telegram_message_id, error_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)`)
        .bind(attemptId, deliveryId, record.id, chatId, messageHash, params.dryRun ? 1 : 0, dryStatus, params.dryRun ? null : 'NOT_CONFIGURED', timeIso),
    ]);
    return {
      status: params.dryRun ? 'dry_run_ok' : 'permanent_failed',
      deliveryId,
      telegramMessageId: null,
      renderedHtml,
      reason: params.dryRun ? 'DRY_RUN_VALIDATED_NO_SEND' : 'TELEGRAM_TRANSPORT_NOT_CONFIGURED',
    };
  }

  let sendRes: Awaited<ReturnType<TelegramApiTransport['sendMessage']>>;
  try {
    sendRes = await transport.sendMessage({
      chatId,
      text: renderedHtml,
      parseMode: 'HTML',
      disableWebPagePreview: false,
    });
  } catch (err) {
    // Network timeout or connection drop: external Telegram state is ambiguous, never claim delivered or failed blindly.
    const safeMsg = redactSensitiveText(err instanceof Error ? err.message : 'NETWORK_TIMEOUT', params.knownSecrets ?? []).slice(0, 200);
    await db.batch([
      db.prepare(`INSERT INTO deliveries
        (id, job_id, content_item_id, destination_type, destination_identifier, delivery_status, external_message_id, delivered_at, error_message, created_at)
        VALUES (?, ?, NULL, 'telegram_channel', ?, 'unknown', NULL, NULL, ?, ?)`)
        .bind(deliveryId, jobId, chatId, safeMsg, timeIso),
      db.prepare(`INSERT INTO telegram_delivery_attempts
        (id, delivery_id, exam_update_id, chat_id, message_hash, dry_run, attempt_number, status, telegram_message_id, error_code, created_at)
        VALUES (?, ?, ?, ?, ?, 0, 1, 'retryable_failed', NULL, 'AMBIGUOUS_NETWORK_ERROR', ?)`)
        .bind(attemptId, deliveryId, record.id, chatId, messageHash, timeIso),
    ]);
    return {
      status: 'ambiguous_unknown',
      deliveryId,
      telegramMessageId: null,
      renderedHtml,
      reason: 'AMBIGUOUS_NETWORK_OR_TIMEOUT_RECONCILE_BEFORE_RETRY',
    };
  }

  if (sendRes.ok && sendRes.messageId !== undefined) {
    const extId = String(sendRes.messageId);
    await db.batch([
      db.prepare(`INSERT INTO deliveries
        (id, job_id, content_item_id, destination_type, destination_identifier, delivery_status, external_message_id, delivered_at, error_message, created_at)
        VALUES (?, ?, NULL, 'telegram_channel', ?, 'delivered', ?, ?, NULL, ?)`)
        .bind(deliveryId, jobId, chatId, extId, timeIso, timeIso),
      db.prepare(`INSERT INTO telegram_delivery_attempts
        (id, delivery_id, exam_update_id, chat_id, message_hash, dry_run, attempt_number, status, telegram_message_id, error_code, created_at)
        VALUES (?, ?, ?, ?, ?, 0, 1, 'sent', ?, NULL, ?)`)
        .bind(attemptId, deliveryId, record.id, chatId, messageHash, extId, timeIso),
      db.prepare(`INSERT INTO publication_caps (channel_id, daily_limit, published_today, window_date, updated_at)
        VALUES (?, ?, 1, ?, ?)
        ON CONFLICT(channel_id) DO UPDATE SET
          published_today = CASE WHEN publication_caps.window_date = excluded.window_date THEN publication_caps.published_today + 1 ELSE 1 END,
          window_date = excluded.window_date,
          updated_at = excluded.updated_at`)
        .bind(chatId, limit, windowDate, timeIso),
    ]);
    return {
      status: 'delivered',
      deliveryId,
      telegramMessageId: extId,
      renderedHtml,
      reason: 'TELEGRAM_DELIVERY_RECORDED',
    };
  }

  const code = sendRes.errorCode ?? 500;
  const retryable = code === 429 || code >= 500;
  const safeErr = redactSensitiveText(sendRes.description ?? `HTTP_${code}`, params.knownSecrets ?? []).slice(0, 200);
  await db.batch([
    db.prepare(`INSERT INTO deliveries
      (id, job_id, content_item_id, destination_type, destination_identifier, delivery_status, external_message_id, delivered_at, error_message, created_at)
      VALUES (?, ?, NULL, 'telegram_channel', ?, 'failed', NULL, NULL, ?, ?)`)
      .bind(deliveryId, jobId, chatId, safeErr, timeIso),
    db.prepare(`INSERT INTO telegram_delivery_attempts
      (id, delivery_id, exam_update_id, chat_id, message_hash, dry_run, attempt_number, status, telegram_message_id, error_code, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 1, ?, NULL, ?, ?)`)
      .bind(attemptId, deliveryId, record.id, chatId, messageHash, retryable ? 'retryable_failed' : 'permanent_failed', `TG_${code}`, timeIso),
  ]);

  return {
    status: retryable ? 'retryable_failed' : 'permanent_failed',
    deliveryId,
    telegramMessageId: null,
    renderedHtml,
    reason: `TELEGRAM_SEND_FAILED_${code}`,
  };
}
