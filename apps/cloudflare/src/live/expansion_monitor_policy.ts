/**
 * Monitoring foundations and dashboard labeling for the disabled national /
 * Hindi-belt portal expansion registry. Pure, offline, fail-closed helpers.
 *
 * Registry presence never enables collection. All expansion sources remain
 * DISABLED and BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW until independent
 * rights review, controlled-egress enablement and separate activation approval.
 */

import {
  EXPANSION_MONITORING_POLICY,
  EXPANSION_SOURCE_BY_ID,
  type ExpansionSource,
} from './expansion_portals';

export type ExpansionTier = 1 | 2 | 3;

export const EXPANSION_POLL_POLICY = EXPANSION_MONITORING_POLICY;

/** Tier interval (minutes) with the policy floor applied. Never aggressive polling. */
export function expansionTierIntervalMinutes(tier: ExpansionTier): number {
  const raw = tier === 1
    ? EXPANSION_POLL_POLICY.tier_intervals_minutes.tier1
    : tier === 2
      ? EXPANSION_POLL_POLICY.tier_intervals_minutes.tier2
      : EXPANSION_POLL_POLICY.tier_intervals_minutes.tier3;
  return Math.max(EXPANSION_POLL_POLICY.min_interval_minutes, raw);
}

function parseSleepWindow(): { startHour: number; endHour: number } {
  const match = /^(\d{2}):\d{2}-(\d{2}):\d{2}$/.exec(EXPANSION_POLL_POLICY.sleep_window_ist);
  if (!match) return { startHour: 23, endHour: 5 };
  return { startHour: Number(match[1]), endHour: Number(match[2]) };
}

/** True inside the configured IST sleep window (23:00–05:00). */
export function isExpansionSleepWindow(now: Date): boolean {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const hour = ist.getUTCHours();
  const { startHour, endHour } = parseSleepWindow();
  if (startHour > endHour) return hour >= startHour || hour < endHour;
  return hour >= startHour && hour < endHour;
}

/** Whether a tier's cadence allows a check now. Unknown/invalid timestamps are not treated as fresh. */
export function isExpansionSourceDue(
  lastCheckedAt: string | null | undefined,
  tier: ExpansionTier,
  now: Date,
): boolean {
  if (!lastCheckedAt) return true;
  const parsed = Date.parse(lastCheckedAt);
  if (!Number.isFinite(parsed)) return true;
  const elapsedMs = now.getTime() - parsed;
  if (elapsedMs < 0) return false;
  return elapsedMs >= expansionTierIntervalMinutes(tier) * 60_000;
}

/** Bounded exponential backoff (seconds) with server Retry-After honored up to its policy cap. */
export function computeRetryDelaySeconds(attempt: number, retryAfterSeconds?: number | null): number {
  const retry = EXPANSION_POLL_POLICY.retry;
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError('attempt must be a positive integer');
  }
  const exponential = retry.initial_backoff_seconds * Math.pow(retry.multiplier, attempt - 1);
  const bounded = Math.min(retry.max_backoff_seconds, Math.max(retry.initial_backoff_seconds, exponential));
  if (retryAfterSeconds === undefined || retryAfterSeconds === null) return bounded;
  if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 0) {
    throw new RangeError('retryAfterSeconds must be a non-negative finite number');
  }
  const retryAfter = Math.min(retry.max_retry_after_seconds, Math.ceil(retryAfterSeconds));
  return Math.min(retry.max_retry_after_seconds, Math.max(bounded, retryAfter));
}

/** Retry budget check: attemptsSoFar is the number of attempts already made. */
export function canRetryExpansionRequest(attemptsSoFar: number): boolean {
  if (!Number.isFinite(attemptsSoFar) || attemptsSoFar < 0) return false;
  return attemptsSoFar < EXPANSION_POLL_POLICY.retry.max_attempts;
}

/** Effective cache lifetime in seconds from Cache-Control, bounded by policy. */
export function parseExpansionCacheMaxAgeSeconds(cacheControl: string | null | undefined): number {
  const cache = EXPANSION_POLL_POLICY.cache;
  if (!cacheControl) return cache.default_min_cache_seconds;
  const lower = cacheControl.toLowerCase();
  if (/\bno-store\b|\bno-cache\b/.test(lower)) return 0;
  const match = /\b(?:s-maxage|max-age)\s*=\s*"?(\d+)"?/i.exec(lower);
  if (!match) return cache.default_min_cache_seconds;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return cache.default_min_cache_seconds;
  return Math.min(cache.max_cache_seconds, Math.max(0, seconds));
}

/** Whether the last cached response is still fresh under policy. */
export function isExpansionCacheFresh(
  lastFetchedAt: string | null | undefined,
  cacheControl: string | null | undefined,
  now: Date,
): boolean {
  if (!lastFetchedAt) return false;
  const parsed = Date.parse(lastFetchedAt);
  if (!Number.isFinite(parsed)) return false;
  const maxAgeSeconds = parseExpansionCacheMaxAgeSeconds(cacheControl);
  if (maxAgeSeconds <= 0) return false;
  return now.getTime() - parsed < maxAgeSeconds * 1000;
}

/** Conditional request headers (ETag / Last-Modified) for cache revalidation. */
export function buildConditionalRequestHeaders(previous: {
  readonly etag?: string | null;
  readonly lastModified?: string | null;
} | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!previous) return headers;
  if (EXPANSION_POLL_POLICY.cache.send_if_none_match && previous.etag) {
    headers['If-None-Match'] = previous.etag;
  }
  if (EXPANSION_POLL_POLICY.cache.send_if_modified_since && previous.lastModified) {
    headers['If-Modified-Since'] = previous.lastModified;
  }
  return headers;
}

export interface ExpansionDocumentObservation {
  readonly documentUrl: string;
  readonly contentType: string | null;
  readonly etag: string | null;
  readonly lastModified: string | null;
  readonly contentLength: number | null;
  readonly bytes: Uint8Array;
}

export interface ExpansionDocumentFingerprint {
  readonly algorithm: 'sha256';
  readonly documentUrl: string;
  readonly contentType: string | null;
  readonly etag: string | null;
  readonly lastModified: string | null;
  readonly contentLength: number | null;
  readonly contentHash: string;
  readonly isPdf: boolean;
}

function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 5
    && bytes[0] === 0x25
    && bytes[1] === 0x50
    && bytes[2] === 0x44
    && bytes[3] === 0x46;
}

/** SHA-256 content fingerprint; same URL can change content (including PDF bytes) without URL change. */
export async function computeExpansionDocumentFingerprint(
  observation: ExpansionDocumentObservation,
): Promise<ExpansionDocumentFingerprint> {
  const digest = await crypto.subtle.digest('SHA-256', observation.bytes);
  return {
    algorithm: EXPANSION_POLL_POLICY.fingerprint.algorithm,
    documentUrl: observation.documentUrl,
    contentType: observation.contentType,
    etag: observation.etag,
    lastModified: observation.lastModified,
    contentLength: observation.contentLength,
    contentHash: bytesToHex(digest),
    isPdf: isPdfBytes(observation.bytes),
  };
}

export type ExpansionDocumentChangeKind =
  | 'baseline'
  | 'unchanged'
  | 'same_url_content_changed'
  | 'document_url_replaced';

export interface ExpansionDocumentChange {
  readonly kind: ExpansionDocumentChangeKind;
  readonly changed: boolean;
  readonly pdfChangedAtSameUrl: boolean;
}

/** Detect same-URL content changes, PDF content changes at the same URL, and document URL replacement. */
export function detectExpansionDocumentChange(
  previous: ExpansionDocumentFingerprint | null,
  current: ExpansionDocumentFingerprint,
): ExpansionDocumentChange {
  if (!previous) {
    return { kind: 'baseline', changed: true, pdfChangedAtSameUrl: false };
  }
  if (previous.documentUrl !== current.documentUrl) {
    return { kind: 'document_url_replaced', changed: true, pdfChangedAtSameUrl: false };
  }
  if (previous.contentHash !== current.contentHash) {
    return {
      kind: 'same_url_content_changed',
      changed: true,
      pdfChangedAtSameUrl: EXPANSION_POLL_POLICY.fingerprint.detect_pdf_content_change_at_same_url
        && (previous.isPdf || current.isPdf),
    };
  }
  return { kind: 'unchanged', changed: false, pdfChangedAtSameUrl: false };
}

export interface ExpansionHealthState {
  readonly portalId: string;
  readonly tier: ExpansionTier;
  readonly lastOkAt: string | null;
  readonly lastCheckedAt: string | null;
  readonly lastError: string | null;
  readonly consecutiveFailures: number;
  readonly healthy: boolean;
  readonly status: 'HEALTHY' | 'UNHEALTHY' | 'DISABLED_NOT_POLLED';
}

export interface ExpansionHealthEvent {
  readonly portalId: string;
  readonly tier: ExpansionTier;
  readonly ok: boolean;
  readonly checkedAt: string;
  readonly error?: string | null;
}

export interface InternalExpansionAlert {
  readonly portalId: string;
  readonly tier: ExpansionTier;
  readonly reason: 'FAILURE_THRESHOLD' | 'HIGH_PRIORITY_FAILURE_THRESHOLD';
  readonly consecutiveFailures: number;
  readonly alertChannel: 'internal_audit_admin_only';
  readonly publicMessage: false;
}

export interface ExpansionHealthEvaluation {
  readonly state: ExpansionHealthState;
  readonly alert: InternalExpansionAlert | null;
}

/**
 * Pure health transition for a reviewed polling event. Tracks last success
 * (`last_ok_at`), consecutive failures and an internal admin-only alert at the
 * tier-1 or standard failure threshold. Callers must never poll disabled
 * expansion sources; disabled views use `DISABLED_NOT_POLLED` below.
 */
export function evaluateExpansionHealth(
  previous: ExpansionHealthState | null,
  event: ExpansionHealthEvent,
): ExpansionHealthEvaluation {
  const failures = event.ok ? 0 : (previous?.consecutiveFailures ?? 0) + 1;
  const state: ExpansionHealthState = {
    portalId: event.portalId,
    tier: event.tier,
    lastOkAt: event.ok ? event.checkedAt : (previous?.lastOkAt ?? null),
    lastCheckedAt: event.checkedAt,
    lastError: event.ok ? null : String(event.error ?? 'FETCH_FAILED').slice(0, 120),
    consecutiveFailures: failures,
    healthy: event.ok,
    status: event.ok ? 'HEALTHY' : 'UNHEALTHY',
  };
  if (event.ok) {
    return { state, alert: null };
  }
  const highPriorityTiers: readonly number[] = EXPANSION_POLL_POLICY.health.high_priority_tiers;
  const isHighPriority = highPriorityTiers.includes(event.tier);
  const threshold = isHighPriority
    ? EXPANSION_POLL_POLICY.health.high_priority_failure_alert_threshold
    : EXPANSION_POLL_POLICY.health.failure_alert_threshold;
  if (failures < threshold) {
    return { state, alert: null };
  }
  return {
    state,
    alert: {
      portalId: event.portalId,
      tier: event.tier,
      reason: isHighPriority ? 'HIGH_PRIORITY_FAILURE_THRESHOLD' : 'FAILURE_THRESHOLD',
      consecutiveFailures: failures,
      alertChannel: EXPANSION_POLL_POLICY.health.alert_channel,
      publicMessage: false,
    },
  };
}

export interface ExpansionRedirectDecision {
  readonly allowed: boolean;
  readonly action: 'follow' | 'disable_and_alert' | 'deny';
  readonly targetUrl: string | null;
  readonly targetHost: string | null;
  readonly reason: string | null;
}

function hostMatchesSource(source: ExpansionSource, host: string): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, '');
  const domain = source.official_domain.toLowerCase().replace(/\.$/, '');
  if (normalized === domain || normalized.endsWith(`.${domain}`)) return true;
  return source.allowed_subdomains.some(
    (allowed) => allowed.toLowerCase().replace(/\.$/, '') === normalized,
  );
}

/**
 * Revalidate each redirect hop: HTTPS only, no credentials, bounded hops and
 * allowed hosts only. A domain change is never followed; it disables and alerts.
 */
export function evaluateExpansionRedirect(
  source: ExpansionSource,
  fromUrl: string,
  status: number,
  location: string | null,
  hop: number,
): ExpansionRedirectDecision {
  const redirectPolicy = EXPANSION_POLL_POLICY.redirects;
  if (!(status >= 300 && status < 400)) {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'NOT_REDIRECT_STATUS' };
  }
  if (!Number.isInteger(hop) || hop < 1 || hop > redirectPolicy.max_redirects) {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'TOO_MANY_REDIRECTS' };
  }
  if (!location) {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'REDIRECT_LOCATION_MISSING' };
  }
  let resolved: URL;
  try {
    resolved = new URL(location, fromUrl);
  } catch {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'REDIRECT_LOCATION_INVALID' };
  }
  if (resolved.protocol !== 'https:') {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'HTTPS_REQUIRED' };
  }
  if (resolved.username || resolved.password) {
    return { allowed: false, action: 'deny', targetUrl: null, targetHost: null, reason: 'CREDENTIALS_FORBIDDEN' };
  }
  const targetHost = resolved.hostname.toLowerCase();
  if (!hostMatchesSource(source, targetHost)) {
    return {
      allowed: false,
      action: redirectPolicy.domain_change_action === 'disable_and_alert' ? 'disable_and_alert' : 'deny',
      targetUrl: resolved.toString(),
      targetHost,
      reason: 'DOMAIN_CHANGE_PENDING_REVIEW',
    };
  }
  return { allowed: true, action: 'follow', targetUrl: resolved.toString(), targetHost, reason: null };
}

/** Egress guard invariants that must hold before any future collection activation. */
export function getExpansionEgressGuardPolicy() {
  return EXPANSION_POLL_POLICY.egress_guard;
}

/** Registry presence never enables collection; every expansion source is disabled. */
export function isExpansionCollectionEnabled(): false {
  return false;
}

/** True for any known expansion source ID (currently all disabled/collection-blocked). */
export function isExpansionSourceBlocked(sourceId: string): boolean {
  return EXPANSION_SOURCE_BY_ID.has(sourceId);
}

/** Health view for a disabled expansion source: never HEALTHY and never LIVE. */
export function disabledExpansionHealthView(portalId: string): ExpansionHealthState {
  const source = EXPANSION_SOURCE_BY_ID.get(portalId);
  const tier: ExpansionTier = source ? source.tier : 2;
  return {
    portalId,
    tier,
    lastOkAt: null,
    lastCheckedAt: null,
    lastError: null,
    consecutiveFailures: 0,
    healthy: false,
    status: 'DISABLED_NOT_POLLED',
  };
}

/**
 * Dashboard/admin inventory overlay. Expansion rows carry canonical verification,
 * origin (existing ID reuse vs new), disabled/collection-blocked labels and a
 * DISABLED_NOT_POLLED health label that is never HEALTHY/LIVE. Existing rows
 * keep DB flags and add truthful labels; disabled/unverified rows are never
 * shown as healthy.
 */
export function decorateSourceInventoryRow(row: Record<string, unknown>): Record<string, unknown> {
  const id = String(row.id ?? '');
  const source = EXPANSION_SOURCE_BY_ID.get(id);
  if (source) {
    const endpointSummary = { verified: 0, partially_verified: 0, unverified: 0 };
    for (const endpoint of Object.values(source.endpoints)) {
      if (endpoint.status === 'VERIFIED') endpointSummary.verified += 1;
      else if (endpoint.status === 'PARTIALLY_VERIFIED') endpointSummary.partially_verified += 1;
      else endpointSummary.unverified += 1;
    }
    const origin = source.duplicate_reconciliation.action === 'reused_existing_id' ? 'existing' : 'new';
    return {
      ...row,
      official_domain: source.official_domain,
      verification_status: source.verification_status,
      db_verification_status: row.verification_status ?? null,
      is_expansion: true,
      source_class: 'expansion_disabled',
      origin,
      record_type: source.record_type,
      group: source.group,
      parent_authority_id: source.parent_authority_id,
      duplicate_reconciliation_action: source.duplicate_reconciliation.action,
      canonical_verification_status: source.verification_status,
      verification_reason: source.verification_reason,
      operational_status: 'DISABLED',
      collection_status: source.collection_status,
      collection_blocked: true,
      rights_review_status: source.rights_review_status,
      rights_approval_status: 'not_approved',
      parser_status: source.parser_status,
      adapter_status: source.adapter_status,
      parser_adapter: source.parser_adapter,
      tier: source.tier,
      homepage_url: source.homepage_url,
      evidence_url: source.evidence_url,
      endpoint_summary: endpointSummary,
      db_enabled: row.enabled ?? 0,
      enabled_for_polling: false,
      health_status: 'DISABLED_NOT_POLLED',
      is_healthy: false,
      display_status: 'DISABLED_COLLECTION_BLOCKED',
      dashboard_label: 'DISABLED / COLLECTION-BLOCKED (NOT LIVE)',
    };
  }

  const dbEnabled = Number(row.enabled ?? 0) === 1;
  const dbVerification = typeof row.verification_status === 'string' ? row.verification_status : 'UNVERIFIED';
  const hasHealth = row.health_last_checked_at !== undefined && row.health_last_checked_at !== null;
  const failures = Number(row.health_consecutive_failures ?? 0);
  const links = Number(row.health_links_found ?? 0);
  const telemetryHealthy = dbEnabled && dbVerification === 'VERIFIED' && hasHealth && failures === 0 && links > 0;
  const telemetryUnhealthy = dbEnabled && hasHealth && !telemetryHealthy;

  let healthStatus: string;
  let displayStatus: string;
  let dashboardLabel: string;
  if (!dbEnabled) {
    healthStatus = 'DISABLED_NOT_POLLED';
    displayStatus = 'DISABLED';
    dashboardLabel = 'DISABLED (NOT POLLED)';
  } else if (dbVerification !== 'VERIFIED') {
    healthStatus = hasHealth && failures > 0 ? 'UNVERIFIED_NOT_HEALTHY' : 'NOT_VERIFIED';
    displayStatus = 'ENABLED_UNVERIFIED';
    dashboardLabel = 'ENABLED CONFIG ONLY / NOT VERIFIED (NOT LIVE)';
  } else if (telemetryHealthy) {
    healthStatus = 'HEALTHY_TELEMETRY';
    displayStatus = 'ENABLED_HEALTHY_TELEMETRY';
    dashboardLabel = 'ENABLED / HEALTHY TELEMETRY (COLLECTION GATES STILL APPLY)';
  } else if (telemetryUnhealthy) {
    healthStatus = 'UNHEALTHY_TELEMETRY';
    displayStatus = 'ENABLED_UNHEALTHY_TELEMETRY';
    dashboardLabel = 'ENABLED / UNHEALTHY TELEMETRY';
  } else {
    healthStatus = 'NO_HEALTH_TELEMETRY';
    displayStatus = 'ENABLED_AWAITING_TELEMETRY';
    dashboardLabel = 'ENABLED / AWAITING HEALTH TELEMETRY';
  }

  return {
    ...row,
    db_verification_status: dbVerification,
    verification_status: dbVerification,
    is_expansion: false,
    source_class: 'protected_or_existing',
    origin: 'existing',
    record_type: 'existing_source_profile',
    group: null,
    parent_authority_id: null,
    duplicate_reconciliation_action: null,
    canonical_verification_status: null,
    verification_reason: row.degraded_reason ?? null,
    operational_status: dbEnabled ? 'ENABLED_PROFILE' : 'DISABLED',
    collection_status: 'BLOCKED_BY_COLLECTION_GATES',
    collection_blocked: true,
    rights_review_status: 'not_asserted',
    rights_approval_status: 'not_approved',
    parser_status: null,
    adapter_status: null,
    parser_adapter: null,
    db_enabled: row.enabled ?? 0,
    enabled_for_polling: false,
    health_status: healthStatus,
    is_healthy: telemetryHealthy,
    display_status: displayStatus,
    dashboard_label: dashboardLabel,
  };
}
