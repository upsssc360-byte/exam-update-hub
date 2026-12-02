/**
 * Phase 2B Source Adapter Implementations & Contracts (fixture-tested, offline-safe).
 * Never performs arbitrary crawling or bypasses website restrictions.
 */

import { computeContentHash, type ExamUpdateCategory } from '../models/exam_update';
import type { AdapterKind, SourceAdapterInput, SourceReference } from './contracts';
import { assertOfficialUrl, isOfficialDomainUrl, type SourceProfile, type SourceSectionKey } from './registry';

export interface ParsedDocumentCandidate {
  readonly title: string;
  readonly sourceUrl: string;
  readonly documentUrl: string | null;
  readonly officialPublishedAt: string | null;
  readonly category: ExamUpdateCategory;
  readonly summary: string | null;
  readonly evidence: string;
}

export interface AdapterParseOutcome {
  readonly kind: AdapterKind;
  readonly sourceId: string;
  readonly status: 'ok' | 'degraded';
  readonly degradedReason: string | null;
  readonly candidates: readonly ParsedDocumentCandidate[];
  readonly references: readonly SourceReference[];
}

export interface HtmlAdapterConfig {
  readonly expectedMarker: string;
  readonly linkPattern?: RegExp;
  readonly defaultCategory: ExamUpdateCategory;
}

export class StructureDriftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StructureDriftError';
  }
}

function classifyTitleCategory(title: string, fallback: ExamUpdateCategory): ExamUpdateCategory {
  const t = title.toLowerCase();
  if (/corrigend|addendum|amendment|errata/.test(t)) return 'corrigendum';
  if (/postpone|reschedul|defer/.test(t)) return 'exam_postponement';
  if (/admit\s*card|hall\s*ticket|call\s*letter/.test(t)) return 'admit_card';
  if (/exam\s*city|city\s*intimation/.test(t)) return 'exam_city_slip';
  if (/answer\s*key/.test(t)) return 'answer_key';
  if (/objection/.test(t)) return 'objection_window';
  if (/merit\s*list/.test(t)) return 'merit_list';
  if (/cut[-\s]*off/.test(t)) return 'cut_off';
  if (/document\s*verif|\bdv\b/.test(t)) return 'document_verification';
  if (/final\s*result|final\s*selection/.test(t)) return 'final_selection';
  if (/\bresult\b/.test(t)) return 'result';
  if (/schedule|calendar|time\s*table|exam\s*date/.test(t)) return 'exam_schedule';
  if (/last\s*date|deadline|extension/.test(t)) return 'application_deadline';
  if (/correction\s*window|edit\s*window/.test(t)) return 'application_correction_window';
  if (/recruit|vacanc|advertisement|advt|notification/.test(t)) return 'recruitment_announcement';
  return fallback;
}

function extractIsoDateFromText(text: string): string | null {
  // Match YYYY-MM-DD or DD-MM-YYYY / DD/MM/YYYY explicitly present in official fixture text.
  const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T00:00:00.000Z`;
  const dmy = text.match(/\b(0[1-9]|[12]\d|3[01])[./-](0[1-9]|1[0-2])[./-](20\d{2})\b/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00.000Z`;
  return null;
}

function resolveOfficialHref(href: string, baseUrl: string, profile: SourceProfile): string | null {
  try {
    const abs = new URL(href, baseUrl).toString();
    if (!profile.officialDomain) return null;
    return isOfficialDomainUrl(abs, profile.officialDomain, profile.allowedSubdomains) ? abs : null;
  } catch {
    return null;
  }
}

export async function parseHtmlSectionFixture(
  profile: SourceProfile,
  section: SourceSectionKey,
  html: string,
  config: HtmlAdapterConfig,
  nowIso: string
): Promise<AdapterParseOutcome> {
  const sectionUrl = profile.sections[section]?.url ?? profile.officialHomepage;
  if (!sectionUrl || !profile.officialDomain) {
    return { kind: 'html', sourceId: profile.id, status: 'degraded', degradedReason: 'UNVERIFIED_SECTION_URL', candidates: [], references: [] };
  }
  assertOfficialUrl(sectionUrl, profile.officialDomain, profile.allowedSubdomains);

  if (!html.includes(config.expectedMarker)) {
    return {
      kind: 'html',
      sourceId: profile.id,
      status: 'degraded',
      degradedReason: `MISSING_EXPECTED_MARKER:${config.expectedMarker}`,
      candidates: [],
      references: [],
    };
  }

  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const candidates: ParsedDocumentCandidate[] = [];
  const references: SourceReference[] = [];
  let match: RegExpExecArray | null;

  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = match[1].trim();
    const text = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
    const officialLink = resolveOfficialHref(rawHref, sectionUrl, profile);
    if (!officialLink) continue; // Ignore off-domain links safely
    if (config.linkPattern && !config.linkPattern.test(officialLink) && !config.linkPattern.test(text)) continue;

    const isPdf = officialLink.toLowerCase().endsWith('.pdf');
    const publishedAt = extractIsoDateFromText(text);
    const category = classifyTitleCategory(text, config.defaultCategory);
    const hash = await computeContentHash({
      sourceId: profile.id,
      title: text,
      officialSourceUrl: sectionUrl,
      documentUrl: isPdf ? officialLink : null,
      officialPublishedAt: publishedAt,
    });

    candidates.push({
      title: text,
      sourceUrl: sectionUrl,
      documentUrl: isPdf ? officialLink : officialLink,
      officialPublishedAt: publishedAt,
      category,
      summary: null,
      evidence: `html_anchor:${section}`,
    });

    references.push({
      eventId: hash.slice(0, 16),
      sourceId: profile.id,
      sourceUrl: sectionUrl,
      documentUrl: officialLink,
      publicationDate: publishedAt,
      discoveredAt: nowIso,
      verificationStatus: 'unverified',
      relevanceCategory: category,
      deduplicationKey: `${profile.id}:${category}:${hash.slice(0, 20)}`,
    });
  }

  return { kind: 'html', sourceId: profile.id, status: 'ok', degradedReason: null, candidates, references };
}

export interface PdfMetadataResult {
  readonly validPdf: boolean;
  readonly sourceId: string;
  readonly documentUrl: string;
  readonly title: string | null;
  readonly byteLength: number;
  readonly sha256: string;
  readonly officialPublishedAt: string | null;
  readonly reason: string | null;
}

export async function inspectPdfFixture(
  profile: SourceProfile,
  documentUrl: string,
  bytes: Uint8Array
): Promise<PdfMetadataResult> {
  if (!profile.officialDomain || !isOfficialDomainUrl(documentUrl, profile.officialDomain, profile.allowedSubdomains)) {
    throw new StructureDriftError('PDF URL rejected: outside verified official domain');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  const text = new TextDecoder('latin1').decode(bytes);
  if (!text.startsWith('%PDF-1.') && !text.startsWith('%PDF-2.')) {
    return { validPdf: false, sourceId: profile.id, documentUrl, title: null, byteLength: bytes.byteLength, sha256, officialPublishedAt: null, reason: 'INVALID_PDF_HEADER' };
  }
  const titleMatch = text.match(/\/Title\s*\(([^)]{1,200})\)/);
  const dateMatch = text.match(/\/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})/);
  const officialPublishedAt = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T00:00:00.000Z` : null;
  return {
    validPdf: true,
    sourceId: profile.id,
    documentUrl,
    title: titleMatch ? titleMatch[1].trim() : null,
    byteLength: bytes.byteLength,
    sha256,
    officialPublishedAt,
    reason: null,
  };
}

export async function parseRssFixture(
  profile: SourceProfile,
  feedUrl: string,
  xml: string,
  nowIso: string
): Promise<AdapterParseOutcome> {
  if (!profile.officialDomain || !isOfficialDomainUrl(feedUrl, profile.officialDomain, profile.allowedSubdomains)) {
    return { kind: 'rss', sourceId: profile.id, status: 'degraded', degradedReason: 'UNAPPROVED_FEED_URL', candidates: [], references: [] };
  }
  if (!/<(rss|feed)\b/i.test(xml)) {
    return { kind: 'rss', sourceId: profile.id, status: 'degraded', degradedReason: 'INVALID_FEED_ROOT', candidates: [], references: [] };
  }
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const candidates: ParsedDocumentCandidate[] = [];
  const references: SourceReference[] = [];
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1];
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() ?? '';
    const link = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1]?.trim() ?? '';
    const pubDate = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim() ?? '';
    if (!title || !link || !isOfficialDomainUrl(link, profile.officialDomain, profile.allowedSubdomains)) continue;
    const parsedDate = pubDate && !Number.isNaN(Date.parse(pubDate)) ? new Date(pubDate).toISOString() : null;
    const category = classifyTitleCategory(title, 'recruitment_announcement');
    const hash = await computeContentHash({ sourceId: profile.id, title, officialSourceUrl: feedUrl, documentUrl: link, officialPublishedAt: parsedDate });
    candidates.push({ title, sourceUrl: feedUrl, documentUrl: link, officialPublishedAt: parsedDate, category, summary: null, evidence: 'rss_item' });
    references.push({
      eventId: hash.slice(0, 16),
      sourceId: profile.id,
      sourceUrl: feedUrl,
      documentUrl: link,
      publicationDate: parsedDate,
      discoveredAt: nowIso,
      verificationStatus: 'unverified',
      relevanceCategory: category,
      deduplicationKey: `${profile.id}:${category}:${hash.slice(0, 20)}`,
    });
  }
  return { kind: 'rss', sourceId: profile.id, status: 'ok', degradedReason: null, candidates, references };
}

export async function parseAuthorizedApiFixture(
  profile: SourceProfile,
  endpointUrl: string,
  payload: unknown,
  nowIso: string
): Promise<AdapterParseOutcome> {
  if (!profile.officialDomain || !isOfficialDomainUrl(endpointUrl, profile.officialDomain, profile.allowedSubdomains)) {
    return { kind: 'authorized_api', sourceId: profile.id, status: 'degraded', degradedReason: 'UNAPPROVED_API_URL', candidates: [], references: [] };
  }
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { items?: unknown }).items)) {
    return { kind: 'authorized_api', sourceId: profile.id, status: 'degraded', degradedReason: 'INVALID_API_SCHEMA', candidates: [], references: [] };
  }
  const items = (payload as { items: Array<Record<string, unknown>> }).items;
  const candidates: ParsedDocumentCandidate[] = [];
  const references: SourceReference[] = [];
  for (const item of items) {
    if (typeof item.title !== 'string' || typeof item.url !== 'string') continue;
    if (!isOfficialDomainUrl(item.url, profile.officialDomain, profile.allowedSubdomains)) continue;
    const pub = typeof item.publishedAt === 'string' && !Number.isNaN(Date.parse(item.publishedAt))
      ? new Date(item.publishedAt).toISOString() : null;
    const category = classifyTitleCategory(item.title, 'recruitment_announcement');
    const hash = await computeContentHash({ sourceId: profile.id, title: item.title, officialSourceUrl: endpointUrl, documentUrl: item.url, officialPublishedAt: pub });
    candidates.push({ title: item.title.trim(), sourceUrl: endpointUrl, documentUrl: item.url, officialPublishedAt: pub, category, summary: null, evidence: 'authorized_api' });
    references.push({
      eventId: hash.slice(0, 16),
      sourceId: profile.id,
      sourceUrl: endpointUrl,
      documentUrl: item.url,
      publicationDate: pub,
      discoveredAt: nowIso,
      verificationStatus: 'unverified',
      relevanceCategory: category,
      deduplicationKey: `${profile.id}:${category}:${hash.slice(0, 20)}`,
    });
  }
  return { kind: 'authorized_api', sourceId: profile.id, status: 'ok', degradedReason: null, candidates, references };
}

/**
 * Bounded browser target guard: allows browser adapter ONLY on verified official paths
 * of a profile whose extraction method permits 'browser', blocking arbitrary crawling.
 */
export function isAllowedBrowserTarget(profile: SourceProfile, targetUrl: string): boolean {
  if (!profile.officialDomain || profile.extractionMethod !== 'browser') return false;
  if (!isOfficialDomainUrl(targetUrl, profile.officialDomain, profile.allowedSubdomains)) return false;
  const normalizedTarget = new URL(targetUrl).toString().replace(/\/$/, '');
  const allowedUrls = [
    profile.officialHomepage,
    ...Object.values(profile.sections).filter(s => s.status === 'VERIFIED').map(s => s.url),
  ].filter((u): u is string => Boolean(u)).map(u => new URL(u).toString().replace(/\/$/, ''));
  return allowedUrls.includes(normalizedTarget);
}

export type FixtureSourceAdapterInput = SourceAdapterInput;
