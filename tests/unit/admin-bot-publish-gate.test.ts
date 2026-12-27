import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  executeAgentTool,
  replyAdmin,
  resolvePublicChannel,
  type AdminBotEnv,
} from '../../apps/cloudflare/src/live/admin_bot';

const CHANNEL = '-100123456789';

function baseEnv(overrides: Partial<AdminBotEnv> = {}): AdminBotEnv {
  return { TELEGRAM_EXAM_CHAT_ID: CHANNEL, ...overrides } as unknown as AdminBotEnv;
}

const unusedDb = {} as never;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('admin bot public-channel gate', () => {
  it('has no public channel unless PUBLISH_PUBLIC_CHANNEL is exactly true', () => {
    expect(resolvePublicChannel(baseEnv())).toBeNull();
    expect(resolvePublicChannel(baseEnv({ PUBLISH_PUBLIC_CHANNEL: 'false' }))).toBeNull();
    expect(resolvePublicChannel(baseEnv({ PUBLISH_PUBLIC_CHANNEL: 'TRUE' }))).toBeNull();
    expect(resolvePublicChannel(baseEnv({ PUBLISH_PUBLIC_CHANNEL: 'true' }))).toBe(CHANNEL);
  });

  it('never falls back to a hardcoded public channel id', () => {
    const env = { PUBLISH_PUBLIC_CHANNEL: 'true' } as unknown as AdminBotEnv;
    expect(resolvePublicChannel(env)).toBeNull();
  });

  it('refuses publish_group_post_now and sends nothing when the gate is off', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await executeAgentTool(baseEnv(), unusedDb, 'TOKEN', 1, 'publish_group_post_now', {
      headline: 'Test',
      bullets: ['a'],
    });
    expect(JSON.parse(out)).toEqual({ ok: false, error: 'PUBLIC_PUBLISHING_DISABLED' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses publish_group_posts_batch and dispatches no workflow when the gate is off', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await executeAgentTool(
      baseEnv({ GH_PERSONAL_ACCESS_TOKEN: 'x' } as Partial<AdminBotEnv>),
      unusedDb,
      'TOKEN',
      1,
      'publish_group_posts_batch',
      { posts: [{ headline: 'h', url: 'https://example.gov.in/a.pdf' }] },
    );
    expect(JSON.parse(out).error).toBe('PUBLIC_PUBLISHING_DISABLED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses chat-triggered deploy-production dispatch (not on the allowlist)', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await executeAgentTool(
      baseEnv({ GH_PERSONAL_ACCESS_TOKEN: 'x' } as Partial<AdminBotEnv>),
      unusedDb,
      'TOKEN',
      1,
      'trigger_workflow',
      { workflow: 'deploy-production.yml' },
    );
    expect(JSON.parse(out)).toEqual({ ok: false, error: 'Unsupported workflow' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('admin bot ambiguous-send handling', () => {
  it('does not resend when the first call times out (ambiguous: message may exist)', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('AbortError: timed out');
    });
    vi.stubGlobal('fetch', fetchMock);
    const ok = await replyAdmin('TOKEN', 1, '<b>hi</b>');
    expect(ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries as plain text only on an explicit Telegram 400 rejection', async () => {
    const bodies: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''));
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ ok: false, error_code: 400, description: "can't parse entities" }), { status: 400 });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 2 } }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const ok = await replyAdmin('TOKEN', 1, '<b>hi</b>');
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(bodies[1]).parse_mode).toBeUndefined();
  });

  it('does not retry on a 429 or 5xx rejection', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: false, error_code: 429 }), { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await replyAdmin('TOKEN', 1, 'x')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
