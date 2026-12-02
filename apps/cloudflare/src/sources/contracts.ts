/** Design-only contracts: no network, parsing, source polling or adapters are implemented. */
export type AdapterKind = 'html' | 'pdf' | 'rss' | 'authorized_api' | 'browser';
export type AdapterStatus = 'not_configured' | 'configured' | 'degraded' | 'blocked';
export interface SourceAdapterInput {
  sourceId: string;
  /** Must be independently approved and verified before any future network use. */
  approvedUrl: string;
}
export interface SourceReference {
  eventId: string; sourceId: string; sourceUrl: string; documentUrl: string | null;
  publicationDate: string | null; discoveredAt: string; verificationStatus: 'unverified' | 'in_review' | 'verified' | 'rejected';
  relevanceCategory: string; deduplicationKey: string;
}
export interface SourceAdapter {
  readonly kind: AdapterKind;
  /** Future implementation must respect access terms, limits and degradation policy. */
  inspect(input: SourceAdapterInput): Promise<readonly SourceReference[]>;
}
