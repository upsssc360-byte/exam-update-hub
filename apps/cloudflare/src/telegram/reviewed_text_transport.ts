/**
 * Conservative HTTP adapter for the reviewed text journal. NOT wired to a
 * Queue or scheduled job; a separate default-off manual route uses it. Network failures are ambiguous and
 * must never cause an automatic resend. Only use with an isolated test bot
 * after access, destination, deployment, and budget gates have been reviewed.
 */
import { PUBLIC_DESTINATION, type TextSender } from './durable_journal';

const MAX_REPLY_BYTES = 16_384;
const REQUEST_TIMEOUT_MS = 10_000; // well below the journal's 120-second stale threshold

async function readLimited(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body) throw new Error('INVALID_RESPONSE');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > MAX_REPLY_BYTES) throw new Error('OVERSIZED_RESPONSE');
      parts.push(next.value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  if (signal.aborted) throw new Error('ABORTED');
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

/** No raw token, URL, response body, or transport error is exposed to caller. */
export function createReviewedTextTransport(token: string, fetchImpl: typeof fetch = fetch): TextSender {
  if (!/^\d{5,15}:[A-Za-z0-9_-]{20,100}$/.test(token)) throw new Error('TELEGRAM_TOKEN_INVALID');
  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  return {
    async sendText(destination, text) {
      // Fail closed before a request; the journal always supplies its fixed destination.
      if (destination !== PUBLIC_DESTINATION || !text.trim() || text.length > 4000) return { kind: 'unknown' };
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timedOut = new Promise<never>((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error('TIMEOUT')); }, REQUEST_TIMEOUT_MS);
        });
        const work = (async () => {
          const response = await fetchImpl(endpoint, {
            method: 'POST', redirect: 'manual', signal: controller.signal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ chat_id: PUBLIC_DESTINATION, text, link_preview_options: { is_disabled: true } }),
          });
          // Never follow redirects, even for a nominally well-formed provider body.
          if (response.status >= 300 && response.status < 400) {
            if (response.body) void response.body.cancel().catch(() => {});
            return {kind:'unknown'} as const;
          }
          // Do not trust an HTTP error without a matching well-formed API error.
          const data = await readLimited(response, controller.signal);
          if (!data || typeof data !== 'object' || Array.isArray(data)) return { kind: 'unknown' } as const;
          const obj = data as Record<string, unknown>;
          if (response.ok && obj.ok === true && obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)) {
            const result = obj.result as Record<string, unknown>;
            const chat = result.chat && typeof result.chat === 'object' && !Array.isArray(result.chat)
              ? result.chat as Record<string, unknown> : null;
            if (typeof result.message_id === 'number' && Number.isSafeInteger(result.message_id) && result.message_id > 0 &&
                chat?.type === 'channel' && typeof chat.username === 'string' && chat.username.toLowerCase() === PUBLIC_DESTINATION.slice(1)) {
              return { kind: 'sent', messageId: result.message_id } as const;
            }
          }
          if (!response.ok && obj.ok === false && typeof obj.error_code === 'number' &&
              Number.isInteger(obj.error_code) && obj.error_code === response.status &&
              response.status >= 400 && response.status < 500 && response.status !== 408) {
            return { kind: 'rejected', code: response.status } as const;
          }
          return { kind: 'unknown' } as const;
        })();
        return await Promise.race([work, timedOut]);
      } catch {
        // Even an aborted request may have reached Telegram. Never expose the error.
        return { kind: 'unknown' };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        controller.abort();
      }
    },
  };
}
