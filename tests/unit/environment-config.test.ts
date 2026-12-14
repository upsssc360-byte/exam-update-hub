import { describe, expect, it } from 'vitest';
import { assessCentralEnvironment, CENTRAL_ENV_SPECS, redactSensitiveText } from '../../apps/cloudflare/src/config/environment';

describe('central environment configuration registry (Phase 2B)', () => {
  it('separates github_actions deployment variables from cloudflare_runtime bindings', () => {
    const ciReport = assessCentralEnvironment({
      runtimeTarget: 'github_actions',
      bindings: { CLOUDFLARE_ACCOUNT_ID: 'acc-123', CLOUDFLARE_API_TOKEN: 'tok-xyz' },
      enabledSubsystems: ['cloudflare_ci'],
    });
    expect(ciReport.entries.every(e => e.runtimeTarget === 'github_actions')).toBe(true);
    expect(ciReport.subsystems.find(s => s.subsystem === 'cloudflare_ci')?.status).toBe('configured_unverified');

    // Supplying GitHub Actions secrets does NOT satisfy Cloudflare runtime bindings.
    const runtimeReport = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: { CLOUDFLARE_ACCOUNT_ID: 'acc-123', CLOUDFLARE_API_TOKEN: 'tok-xyz' },
      enabledSubsystems: ['core_runtime'],
    });
    expect(runtimeReport.platformOperational).toBe(false);
    expect(runtimeReport.blockedSubsystems).toEqual(['core_runtime']);
  });

  it('distinguishes not_configured, configured_unverified, verified, invalid, and blocked', () => {
    const report = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: {
        EXAM_HUB_ENV: 'development',
        DB: { prepare() {} },
        JOBS_QUEUE: { send() {} },
        ADMIN_API_TOKEN: 'valid-synthetic-token',
        GEMINI_API_KEY: 'valid-synthetic-gemini',
        SENTRY_DSN: 'not-a-https-url',
        TELEGRAM_EXAM_ALERT_BOT_TOKEN: 'bad-token-format',
      },
      enabledSubsystems: ['core_runtime', 'admin_api', 'telegram_exam_alert', 'ai_gemini', 'monitoring_sentry'],
      verifiedNames: ['EXAM_HUB_ENV', 'DB', 'JOBS_QUEUE', 'GEMINI_API_KEY'],
    });

    expect(report.platformOperational).toBe(true);
    expect(report.subsystems.find(s => s.subsystem === 'core_runtime')?.status).toBe('verified');
    expect(report.subsystems.find(s => s.subsystem === 'admin_api')?.status).toBe('configured_unverified');
    expect(report.subsystems.find(s => s.subsystem === 'ai_gemini')?.status).toBe('verified');
    expect(report.subsystems.find(s => s.subsystem === 'ai_groq')?.status).toBe('not_configured');
    expect(report.subsystems.find(s => s.subsystem === 'monitoring_sentry')?.status).toBe('invalid');
    expect(report.subsystems.find(s => s.subsystem === 'telegram_exam_alert')?.status).toBe('blocked');
    expect(report.blockedSubsystems).toEqual(['telegram_exam_alert']);
  });

  it('keeps missing optional providers from crashing or blocking core runtime', () => {
    const report = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: {
        EXAM_HUB_ENV: 'staging',
        DB: { prepare() {} },
        JOBS_QUEUE: { send() {} },
      },
      enabledSubsystems: ['core_runtime', 'x_social', 'ai_openai', 'news_data'],
    });

    expect(report.platformOperational).toBe(true);
    expect(report.blockedSubsystems).toEqual([]);
    expect(report.subsystems.find(s => s.subsystem === 'x_social')?.status).toBe('not_configured');
  });

  it('keeps newspaper e-paper credentials blocked by policy unless rights are explicitly confirmed', () => {
    const report = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: {
        EXAM_HUB_ENV: 'development',
        DB: { prepare() {} },
        JOBS_QUEUE: { send() {} },
        THE_HINDU_EPAPER_CREDENTIAL: 'synthetic-sub-cred',
      },
      enabledSubsystems: ['core_runtime', 'newspaper_epaper'],
      newspaperRightsConfirmed: false,
    });

    const epaper = report.subsystems.find(s => s.subsystem === 'newspaper_epaper');
    expect(epaper?.status).toBe('blocked');
    expect(epaper?.policyBlocked).toBe(true);
  });

  it('validates Google Service Account JSON structure without leaking secret fields', () => {
    const validSa = JSON.stringify({
      type: 'service_account',
      client_email: 'test@example.iam.gserviceaccount.com',
      private_key: '-----BEGIN ' + 'PRIVATE KEY-----\nTEST\n-----END ' + 'PRIVATE KEY-----\n',
    });
    const ok = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: { GOOGLE_SERVICE_ACCOUNT_JSON: validSa, GOOGLE_DRIVE_FOLDER_ID: 'folder-123' },
      enabledSubsystems: ['google_drive'],
    });
    expect(ok.subsystems.find(s => s.subsystem === 'google_drive')?.status).toBe('configured_unverified');
    expect(JSON.stringify(ok)).not.toContain('BEGIN PRIVATE KEY');

    const bad = assessCentralEnvironment({
      runtimeTarget: 'cloudflare_runtime',
      bindings: { GOOGLE_SERVICE_ACCOUNT_JSON: '{invalid', GOOGLE_DRIVE_FOLDER_ID: 'folder-123' },
      enabledSubsystems: ['google_drive'],
    });
    expect(bad.subsystems.find(s => s.subsystem === 'google_drive')?.status).toBe('blocked');
    expect(bad.subsystems.find(s => s.subsystem === 'google_drive')?.invalid).toEqual(['GOOGLE_SERVICE_ACCOUNT_JSON']);
  });

  it('redacts known and pattern-matched secrets in logs and error strings', () => {
    const syntheticPat = 'github_' + 'pat_1234567890abcdefghij123456';
    const raw = `Failed with ${syntheticPat} and customSecretValue99`;
    const clean = redactSensitiveText(raw, ['customSecretValue99']);
    expect(clean).not.toContain(syntheticPat);
    expect(clean).not.toContain('customSecretValue99');
    expect(clean).toContain('[REDACTED]');
    expect(CENTRAL_ENV_SPECS.length).toBeGreaterThanOrEqual(30);
  });
});
