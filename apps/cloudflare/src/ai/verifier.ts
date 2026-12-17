/**
 * Agent 5 — AI Verification & Fact-Checking Service.
 * Uses present free-tier models with automatic model & key rotation:
 * - Primary provider: Gemini free-tier flash models
 * - Backup provider: Groq free-tier chat models
 * - Dynamic /models auto-discovery: if configured models are retired or renamed
 *   in the future (HTTP 404/410/400), automatically queries the provider's live
 *   /models endpoint to select an active free model without manual code edits.
 * Never treats AI output as proof; cross-checks dates, numbers, and URLs against source text.
 */

import type { ExamUpdateRecord } from '../models/exam_update';
import { isOfficialDomainUrl } from '../sources/registry';

export const DEFAULT_GEMINI_FREE_MODELS: readonly string[] = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemma-4',
];

export const DEFAULT_GROQ_FREE_MODELS: readonly string[] = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
];

export interface AiCompletionRequest {
  readonly prompt: string;
  readonly maxTokens: number;
}

export interface AiCompletionResponse {
  readonly provider: 'gemini' | 'groq';
  readonly text: string;
  readonly modelUsed?: string;
}

export interface AiCompletionTransport {
  complete(provider: 'gemini' | 'groq', req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export interface HttpAiTransportConfig {
  readonly geminiApiKey?: string;
  readonly geminiApiKeys?: readonly string[];
  readonly geminiModels?: readonly string[];
  readonly groqApiKey?: string;
  readonly groqApiKeys?: readonly string[];
  readonly groqModels?: readonly string[];
  readonly autoDiscoverFreeModels?: boolean;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

function stripJsonCodeFence(raw: string): string {
  return raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

function collectKeys(single?: string, multiple?: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [single, ...(multiple ?? [])]) {
    const trimmed = raw?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function isModelUnavailableStatus(status: number): boolean {
  return status === 404 || status === 410 || status === 400;
}

function isRotatableStatus(status: number): boolean {
  return isModelUnavailableStatus(status) || status === 429;
}

/**
 * Picks the best free-tier Gemini model from Google's live /v1beta/models list.
 * Prefers stable flash-tier models that support generateContent and excludes
 * experimental/embedding/tts/image-only/pro-only models.
 */
export function selectFreeGeminiModelsFromCatalog(
  models: ReadonlyArray<{ name?: string; supportedGenerationMethods?: readonly string[] }>
): string[] {
  const candidates: string[] = [];
  for (const m of models) {
    const rawName = (m.name ?? '').replace(/^models\//, '').trim();
    if (!rawName) continue;
    const methods = m.supportedGenerationMethods ?? [];
    if (methods.length > 0 && !methods.includes('generateContent')) continue;
    const lower = rawName.toLowerCase();
    if (/(?:embed|imagen|veo|tts|audio|live|thinking-exp|vision-only|aqa)/i.test(lower)) continue;
    if (/gemini-(?:1\.|2\.0|2\.5)/i.test(lower)) continue;
    const isFreeEligible =
      (lower.includes('gemini') && (lower.includes('flash') || lower.includes('hydrogen'))) ||
      lower.startsWith('gemma-4');
    if (!isFreeEligible) continue;
    candidates.push(rawName);
  }
  // Prefer stable newer flash/hydrogen models over preview/exp/gemma fallbacks
  candidates.sort((a, b) => {
    const rank = (s: string) => {
      let score = 0;
      if (/^gemini-4/i.test(s)) score += 40;
      else if (/^gemini-3\./i.test(s)) score += 35;
      else if (/^gemini-/i.test(s)) score += 20;
      else if (/^gemma-4/i.test(s)) score += 10;
      if (/flash(?!-lite)/i.test(s)) score += 10;
      if (/hydrogen/i.test(s)) score += 12;
      if (/(?:preview|exp|latest)/i.test(s)) score -= 15;
      return score;
    };
    const diff = rank(b) - rank(a);
    return diff !== 0 ? diff : b.localeCompare(a);
  });
  return Array.from(new Set(candidates));
}

/**
 * Picks active free-tier chat models from Groq's live /openai/v1/models list.
 * Excludes audio/whisper/tts/guard/moderation models.
 */
export function selectFreeGroqModelsFromCatalog(
  models: ReadonlyArray<{ id?: string; active?: boolean }>
): string[] {
  const candidates: string[] = [];
  for (const m of models) {
    if (m.active === false) continue;
    const id = (m.id ?? '').trim();
    if (!id) continue;
    const lower = id.toLowerCase();
    if (/(?:whisper|tts|playai|guard|safeguard|embed|vision-preview|orpheus)/i.test(lower)) continue;
    if (/(?:gpt-oss|qwen|gemma|deepseek|mixtral)/i.test(lower)) {
      candidates.push(id);
    }
  }
  // Prefer current Dec 2026 free-tier Groq chat models (gpt-oss-120b, gpt-oss-20b, qwen3.8-27b)
  candidates.sort((a, b) => {
    const score = (s: string) =>
      (/gpt-oss-120b/i.test(s) ? 40 : 0) +
      (/gpt-oss-20b/i.test(s) ? 35 : 0) +
      (/qwen3\.8/i.test(s) ? 30 : 0) +
      (/gpt-oss/i.test(s) ? 15 : 0) +
      (/qwen/i.test(s) ? 10 : 0);
    const diff = score(b) - score(a);
    return diff !== 0 ? diff : b.localeCompare(a);
  });
  return Array.from(new Set(candidates));
}

async function discoverLiveModels(
  provider: 'gemini' | 'groq',
  apiKey: string,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<string[]> {
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    if (provider === 'gemini') {
      const resp = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal,
      });
      if (!resp.ok) return [];
      const data = await resp.json() as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      return selectFreeGeminiModelsFromCatalog(data.models ?? []);
    }

    const resp = await fetchFn('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': 'ExamUpdateHub/1.0',
      },
      signal,
    });
    if (!resp.ok) return [];
    const data = await resp.json() as { data?: Array<{ id?: string; active?: boolean }> };
    return selectFreeGroqModelsFromCatalog(data.data ?? []);
  } catch {
    return [];
  }
}

/**
 * Worker-compatible HTTP AI transport using Web Fetch + AbortSignal.timeout.
 * Keys are sent only in request headers (never URLs) and never included in errors.
 * Automatically rotates across free models and backup keys on HTTP 404/410/400/429,
 * and queries the provider's live /models endpoint if configured models are retired.
 */
export function createHttpAiTransport(config: HttpAiTransportConfig): AiCompletionTransport {
  const fetchFn = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? 10_000;
  const autoDiscover = config.autoDiscoverFreeModels ?? true;

  const geminiKeys = collectKeys(config.geminiApiKey, config.geminiApiKeys);
  const groqKeys = collectKeys(config.groqApiKey, config.groqApiKeys);

  let activeGeminiModels = [...(config.geminiModels?.length ? config.geminiModels : DEFAULT_GEMINI_FREE_MODELS)];
  let activeGroqModels = [...(config.groqModels?.length ? config.groqModels : DEFAULT_GROQ_FREE_MODELS)];

  async function callGeminiOnce(apiKey: string, model: string, req: AiCompletionRequest) {
    const signal = AbortSignal.timeout(timeoutMs);
    const resp = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: req.prompt }] }],
          generationConfig: { maxOutputTokens: req.maxTokens, responseMimeType: 'application/json' },
        }),
        signal,
      }
    );
    if (!resp.ok) {
      return { ok: false as const, status: resp.status };
    }
    const data = await resp.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return { ok: false as const, status: 502 };
    return { ok: true as const, text: stripJsonCodeFence(text) };
  }

  async function callGroqOnce(apiKey: string, model: string, req: AiCompletionRequest) {
    const signal = AbortSignal.timeout(timeoutMs);
    const resp = await fetchFn('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'User-Agent': 'ExamUpdateHub/1.0',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: req.prompt }],
        max_tokens: req.maxTokens,
        response_format: { type: 'json_object' },
      }),
      signal,
    });
    if (!resp.ok) {
      return { ok: false as const, status: resp.status };
    }
    const data = await resp.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = data.choices?.[0]?.message?.content;
    if (!text) return { ok: false as const, status: 502 };
    return { ok: true as const, text: stripJsonCodeFence(text) };
  }

  return {
    async complete(provider, req) {
      const keys = provider === 'gemini' ? geminiKeys : groqKeys;
      if (keys.length === 0) {
        throw new Error(provider === 'gemini' ? 'GEMINI_NOT_CONFIGURED' : 'GROQ_NOT_CONFIGURED');
      }

      const initialModels = provider === 'gemini' ? activeGeminiModels : activeGroqModels;
      const triedModels = new Set<string>();
      let sawModelUnavailable = false;
      let lastStatus = 500;

      const tryModelList = async (models: readonly string[]): Promise<AiCompletionResponse | null> => {
        for (const model of models) {
          if (triedModels.has(model)) continue;
          triedModels.add(model);

          for (const apiKey of keys) {
            const res = provider === 'gemini'
              ? await callGeminiOnce(apiKey, model, req)
              : await callGroqOnce(apiKey, model, req);

            if (res.ok) {
              // Promote the working model to the front for subsequent requests
              const promoted = [model, ...models.filter(m => m !== model)];
              if (provider === 'gemini') activeGeminiModels = promoted;
              else activeGroqModels = promoted;
              return { provider, text: res.text, modelUsed: model };
            }

            lastStatus = res.status;
            if (isModelUnavailableStatus(res.status)) {
              sawModelUnavailable = true;
              // Model itself is retired/missing — try next model rather than repeating same model on other keys
              break;
            }
            if (res.status === 429) {
              // Rate-limited on this key/model — try next backup key, then next free model
              continue;
            }
            // Non-rotatable upstream outage (e.g. 500/503): fail fast to backup provider
            throw new Error(`${provider.toUpperCase()}_HTTP_${res.status}`);
          }
        }
        return null;
      };

      const firstPass = await tryModelList(initialModels);
      if (firstPass) return firstPass;

      // If configured models were retired/changed, auto-discover currently available free models
      if (autoDiscover && (sawModelUnavailable || isRotatableStatus(lastStatus))) {
        const discovered = await discoverLiveModels(provider, keys[0], fetchFn, timeoutMs);
        const unseen = discovered.filter(m => !triedModels.has(m));
        if (unseen.length > 0) {
          const secondPass = await tryModelList(unseen);
          if (secondPass) return secondPass;
        }
      }

      throw new Error(`${provider.toUpperCase()}_HTTP_${lastStatus}`);
    },
  };
}

export interface AiVerificationResult {
  readonly providerUsed: 'gemini' | 'groq' | 'deterministic_fallback';
  readonly modelUsed?: string;
  readonly aiVerified: boolean;
  readonly hindiSummary: string;
  readonly englishSummary: string;
  readonly extractedDates: readonly string[];
  readonly contradictions: readonly string[];
  readonly missingFields: readonly string[];
  readonly confidenceScore: number;
  readonly requiresManualReview: boolean;
}

interface ParsedAiJson {
  hindiSummary?: unknown;
  englishSummary?: unknown;
  extractedDates?: unknown;
  contradictions?: unknown;
  missingFields?: unknown;
  referencedUrls?: unknown;
  claimedVacancies?: unknown;
}

function buildDeterministicSummary(record: ExamUpdateRecord, sourceText: string): AiVerificationResult {
  const missingFields: string[] = [];
  if (!record.officialPublishedAt) missingFields.push('officialPublishedAt');
  if (!record.applicationDeadline && /recruit|advertisement|application/i.test(record.category)) {
    missingFields.push('applicationDeadline');
  }
  const dates = Array.from(sourceText.matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/g))
    .map(m => m[0])
    .slice(0, 8);

  const hindiSummary = `${record.organization} ने "${record.title}" (${record.examName}) से संबंधित आधिकारिक सूचना जारी की है। विस्तृत विवरण नीचे दिए गए आधिकारिक नोटिस में देखें।`;
  const englishSummary = `${record.organization} published an official update: ${record.title}. Check the official notice link below for complete details.`;

  return {
    providerUsed: 'deterministic_fallback',
    aiVerified: false,
    hindiSummary,
    englishSummary,
    extractedDates: dates,
    contradictions: [],
    missingFields,
    confidenceScore: missingFields.length === 0 ? 0.78 : 0.62,
    requiresManualReview: true,
  };
}

export function crossCheckAiOutput(
  parsed: ParsedAiJson,
  record: ExamUpdateRecord,
  officialDomain: string,
  sourceText: string,
  providerUsed: 'gemini' | 'groq',
  modelUsed?: string
): AiVerificationResult {
  const contradictions: string[] = [];
  const missingFields: string[] = Array.isArray(parsed.missingFields)
    ? parsed.missingFields.filter((x): x is string => typeof x === 'string') : [];
  const extractedDates = Array.isArray(parsed.extractedDates)
    ? parsed.extractedDates.filter((x): x is string => typeof x === 'string') : [];

  for (const d of extractedDates) {
    const inSource = sourceText.includes(d) ||
      (record.officialPublishedAt?.startsWith(d) ?? false) ||
      (record.applicationDeadline?.startsWith(d) ?? false);
    if (!inSource) {
      contradictions.push(`UNVERIFIED_AI_DATE:${d}`);
    }
  }

  if (Array.isArray(parsed.referencedUrls)) {
    for (const u of parsed.referencedUrls) {
      if (typeof u === 'string' && !isOfficialDomainUrl(u, officialDomain)) {
        contradictions.push(`UNVERIFIED_AI_URL:${u.slice(0, 80)}`);
      }
    }
  }

  if (typeof parsed.claimedVacancies === 'number' && Number.isFinite(parsed.claimedVacancies)) {
    if (!sourceText.includes(String(parsed.claimedVacancies))) {
      contradictions.push(`UNVERIFIED_VACANCY_COUNT:${parsed.claimedVacancies}`);
    }
  }

  if (Array.isArray(parsed.contradictions)) {
    for (const c of parsed.contradictions) {
      if (typeof c === 'string' && c.trim()) contradictions.push(c.trim());
    }
  }

  const hindiSummary = typeof parsed.hindiSummary === 'string' && parsed.hindiSummary.trim()
    ? parsed.hindiSummary.trim().slice(0, 1800)
    : `${record.organization}: ${record.title}`;
  const englishSummary = typeof parsed.englishSummary === 'string' && parsed.englishSummary.trim()
    ? parsed.englishSummary.trim().slice(0, 1800)
    : `${record.organization}: ${record.title}`;

  const hasIssues = contradictions.length > 0 || missingFields.length > 0;
  const confidenceScore = contradictions.length > 0 ? 0.35 : (missingFields.length > 0 ? 0.65 : 0.88);

  return {
    providerUsed,
    ...(modelUsed ? { modelUsed } : {}),
    aiVerified: true,
    hindiSummary,
    englishSummary,
    extractedDates,
    contradictions,
    missingFields,
    confidenceScore,
    requiresManualReview: hasIssues || confidenceScore < 0.85,
  };
}

export async function verifyNoticeWithOptionalAi(params: {
  record: ExamUpdateRecord;
  officialDomain: string;
  sourceText: string;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  transport?: AiCompletionTransport;
}): Promise<AiVerificationResult> {
  const { record, officialDomain, sourceText, geminiConfigured, groqConfigured, transport } = params;

  if (!transport || (!geminiConfigured && !groqConfigured)) {
    return buildDeterministicSummary(record, sourceText);
  }

  const providers: Array<'gemini' | 'groq'> = [];
  if (geminiConfigured) providers.push('gemini');
  if (groqConfigured) providers.push('groq');

  const prompt = JSON.stringify({
    task: 'Return JSON with keys hindiSummary, englishSummary, extractedDates, missingFields, referencedUrls, claimedVacancies without inventing any facts.',
    organization: record.organization,
    title: record.title,
    officialSourceUrl: record.officialSourceUrl,
    sourceText: sourceText.slice(0, 4000),
  });

  for (const provider of providers) {
    try {
      const resp = await transport.complete(provider, { prompt, maxTokens: 600 });
      const parsed = JSON.parse(resp.text) as ParsedAiJson;
      return crossCheckAiOutput(parsed, record, officialDomain, sourceText, provider, resp.modelUsed);
    } catch {
      // Fall back to secondary provider or deterministic verifier
    }
  }

  return buildDeterministicSummary(record, sourceText);
}

export function compareCorrigendumWithPrior(
  priorText: string,
  corrigendumText: string
): { changedDatesDetected: boolean; priorDates: string[]; corrigendumDates: string[] } {
  const dateRe = /\b(?:\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/g;
  const priorDates = Array.from(new Set(priorText.match(dateRe) ?? []));
  const corrigendumDates = Array.from(new Set(corrigendumText.match(dateRe) ?? []));
  const changedDatesDetected = corrigendumDates.some(d => !priorDates.includes(d));
  return { changedDatesDetected, priorDates, corrigendumDates };
}
