/** One explicit private-chat staging smoke test. Never retry an ambiguous send.
 * Does not test the publication journal, Queue, reviewer or production delivery. */
import { pathToFileURL } from 'node:url';

const TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{20,100}$/;
const PRIVATE_ID = /^[1-9]\d{4,19}$/;
const LIMIT = 16_384;
const TEXT = 'Exam Update Hub: private staging connectivity test. No public publication.';

async function request(token, method, body, fetcher, timeoutMs) {
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('TIMEOUT')); }, timeoutMs);
    });
    const work = (async () => {
      const res = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!res.body) throw new Error('EMPTY');
      const reader = res.body.getReader();
      const chunks = []; let size = 0;
      const cancel = () => { void reader.cancel().catch(() => {}); };
      controller.signal.addEventListener('abort', cancel, { once: true });
      if (controller.signal.aborted) cancel();
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > LIMIT) throw new Error('LIMIT');
          chunks.push(part.value);
        }
      } catch (error) { void reader.cancel().catch(() => {}); throw error; }
      finally { controller.signal.removeEventListener('abort', cancel); reader.releaseLock(); }
      if (controller.signal.aborted) throw new Error('ABORTED');
      const bytes = new Uint8Array(size); let offset = 0;
      for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength; }
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      return { status: res.status, value };
    })();
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
  }
}

/** Returns sanitized codes only, never a raw response, token, URL or exception. */
export async function probePrivateStaging(input, fetcher = fetch, timeoutMs = 10_000) {
  const { stagingToken, referenceToken, chatId, explicit, runAttempt } = input;
  if (explicit !== true || runAttempt !== '1' || !TOKEN.test(stagingToken || '') ||
      !TOKEN.test(referenceToken || '') || stagingToken === referenceToken || !PRIVATE_ID.test(chatId || '')) {
    return 'NOT_CONFIGURED_OR_NOT_EXPLICIT';
  }
  try {
    const stage = await request(stagingToken, 'getMe', {}, fetcher, timeoutMs);
    const reference = await request(referenceToken, 'getMe', {}, fetcher, timeoutMs);
    const stageId = stage.value?.result?.id, referenceId = reference.value?.result?.id;
    if (stage.status !== 200 || stage.value?.ok !== true || stage.value?.result?.is_bot !== true ||
        reference.status !== 200 || reference.value?.ok !== true || reference.value?.result?.is_bot !== true ||
        !Number.isSafeInteger(stageId) || !Number.isSafeInteger(referenceId) || stageId <= 0 ||
        referenceId <= 0 || stageId === referenceId) return 'BOT_ISOLATION_NOT_VERIFIED';
    const chat = await request(stagingToken, 'getChat', { chat_id: chatId }, fetcher, timeoutMs);
    if (chat.status !== 200 || chat.value?.ok !== true || chat.value?.result?.type !== 'private' ||
        String(chat.value?.result?.id) !== chatId) return 'PRIVATE_CHAT_NOT_VERIFIED';
  } catch { return 'PREFLIGHT_FAILED'; }

  // A request may reach Telegram even when the response times out: never retry.
  try {
    const sent = await request(stagingToken, 'sendMessage', { chat_id: chatId, text: TEXT }, fetcher, timeoutMs);
    if (sent.status === 200 && sent.value?.ok === true &&
        Number.isSafeInteger(sent.value?.result?.message_id) && sent.value.result.message_id > 0 &&
        sent.value?.result?.chat?.type === 'private' && String(sent.value.result.chat.id) === chatId) return 'CONFIRMED';
    if (sent.status >= 400 && sent.status < 500 && sent.status !== 408 &&
        sent.value?.ok === false && sent.value?.error_code === sent.status) return 'REJECTED';
  } catch { /* ambiguous, including timeout after request started */ }
  return 'UNKNOWN_DO_NOT_RETRY';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await probePrivateStaging({
    stagingToken: (process.env.STAGING_TELEGRAM_BOT_TOKEN || '').trim(),
    referenceToken: (process.env.REFERENCE_TELEGRAM_BOT_TOKEN || '').trim(),
    chatId: (process.env.STAGING_TELEGRAM_PRIVATE_CHAT_ID || '').trim(),
    explicit: process.env.EXPLICIT_PRIVATE_PROBE === 'true',
    runAttempt: process.env.GITHUB_RUN_ATTEMPT || '',
  });
  console.log(`Private staging probe: ${result}`);
  if (result !== 'CONFIRMED') process.exitCode = 1;
}
