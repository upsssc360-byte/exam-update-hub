/**
 * AUTO-GENERATED FILE — DO NOT EDIT BY HAND.
 * Source: config/source_expansion/national_portal_expansion.yaml
 * Regenerate: python scripts/generate_expansion_registry.py
 *
 * Registry metadata only. Every expansion source is DISABLED and collection is
 * BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW pending independent rights review,
 * controlled-egress enablement and separate activation approval. Official
 * ownership or HTTP availability is never collection permission.
 */

export type ExpansionVerificationStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED' | 'BLOCKED';
export type ExpansionOperationalStatus = 'DISABLED';
export type ExpansionEndpointStatus = 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED';
export type ExpansionRecordType = 'candidate_authority' | 'supplementary_endpoint';

export interface ExpansionEndpoint {
  readonly url: string | null;
  readonly status: ExpansionEndpointStatus;
  readonly reason: string | null;
}

export interface ExpansionAuxiliaryUrl {
  readonly label: string;
  readonly url: string;
  readonly status: string;
  readonly http_status: number | null;
  readonly note: string | null;
}

export interface ExpansionDuplicateReconciliation {
  readonly existing_planning_ids: readonly string[];
  readonly existing_intelligence_ids: readonly string[];
  readonly existing_runtime_portal_ids: readonly string[];
  readonly existing_collector_spec_ids: readonly string[];
  readonly existing_auth_register_entry: boolean;
  readonly action: string;
  readonly notes: string;
}

export interface ExpansionSource {
  readonly id: string;
  readonly short_name: string;
  readonly record_type: ExpansionRecordType;
  readonly group: string;
  readonly parent_authority_id: string | null;
  readonly organization: string;
  readonly source_category: string;
  readonly categories: readonly string[];
  readonly jurisdiction: string;
  readonly official_domain: string;
  readonly allowed_subdomains: readonly string[];
  readonly homepage_url: string | null;
  readonly verification_status: ExpansionVerificationStatus;
  readonly verification_reason: string | null;
  readonly verification_date: string;
  readonly verified_at: string;
  readonly evidence_url: string | null;
  readonly verification_method: string;
  readonly verification_client: string;
  readonly http_status: number | null;
  readonly page_title: string | null;
  readonly access_restrictions: readonly string[];
  readonly rights_review_status: string;
  readonly operational_status: ExpansionOperationalStatus;
  readonly collection_status: string;
  readonly parser_status: string;
  readonly adapter_status: string;
  readonly parser_adapter: string | null;
  readonly tier: 1 | 2 | 3;
  readonly page_render_mode: string;
  readonly endpoints: Readonly<Record<string, ExpansionEndpoint>>;
  readonly verified_auxiliary_urls: readonly ExpansionAuxiliaryUrl[];
  readonly observed_redirect_url: string | null;
  readonly duplicate_reconciliation: ExpansionDuplicateReconciliation;
  readonly notes: string;
}

export interface ExpansionLivePortalSeed {
  readonly id: string;
  readonly org: string;
  readonly url: string;
  readonly tier: 1 | 2 | 3;
  readonly enabled: false;
}

export const EXPANSION_REGISTRY_METADATA = {
  "version": 1,
  "expansion_id": "national_portal_expansion_2026_12",
  "status": "REGISTRY_ONLY_DISABLED_PENDING_AUTHORIZATION",
  "verified_on": "2026-12-24",
  "source_count": 39,
  "candidate_authority_count": 31,
  "supplementary_endpoint_count": 8,
  "group_counts": {
    "hindi_belt": 8,
    "other_state": 7,
    "banking_psu": 8,
    "teaching_national": 8,
    "supplementary": 8
  },
  "record_type_counts": {
    "candidate_authority": 31,
    "supplementary_endpoint": 8
  },
  "verification_status_counts": {
    "VERIFIED": 25,
    "PARTIALLY_VERIFIED": 10,
    "BLOCKED": 4
  },
  "operational_status_counts": {
    "DISABLED": 39
  },
  "collection_status_counts": {
    "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW": 39
  },
  "tier_counts": {
    "1": 17,
    "2": 19,
    "3": 3
  },
  "rights_review_status_counts": {
    "pending_independent_review": 39
  },
  "protected_runtime_portal_count": 30,
  "protected_runtime_portal_source": "apps/cloudflare/src/live/portals.ts",
  "policy": {
    "official_ownership_is_not_collection_permission": true,
    "no_selectors_or_pdf_patterns_invented": true,
    "unverified_endpoints_must_be_null_with_reason": true,
    "all_new_sources_remain_disabled": true,
    "live_collection_enabled": false,
    "public_telegram_publishing_enabled": false,
    "telegram": {
      "channel_username": "@examindiano1",
      "public_url": "https://t.me/examindiano1",
      "chat_id": "-1005639528588",
      "identity_verification": "PENDING_LIVE_IDENTITY_VERIFICATION",
      "verification_status": "awaiting_admin_confirmation",
      "verification_note": "Admin must verify bot @examindiano1 has post permission in channel -1005639528588 before enabling publication",
      "verification_method": "manual_telegram_check",
      "verification_date": null,
      "verified_on": null
    },
    "verification_evidence_policy": "Only URLs actually probed on 2026-12-21 are recorded; blocked and JS-shell sources keep null endpoints and explicit reasons."
  }
} as const;

export const EXPANSION_EVENT_MAPPING = {
  "NEW_VACANCY": "new_vacancy",
  "NEW_RECRUITMENT": "new_recruitment",
  "RECRUITMENT_ANNOUNCEMENT": "recruitment_announcement",
  "APPLICATION_OPEN": "application_opening",
  "APPLICATION_STARTED": "application_started",
  "APPLICATION_DEADLINE": "application_deadline",
  "LAST_DATE_EXTENSION": "deadline_extended",
  "CORRECTION_WINDOW": "application_correction_window",
  "CORRIGENDUM": "corrigendum",
  "EXAM_CALENDAR": "exam_schedule",
  "EXAM_DATE": "exam_date",
  "EXAM_POSTPONEMENT": "exam_postponement",
  "EXAM_CANCELLATION": "exam_cancellation",
  "EXAM_CITY_SLIP": "exam_city_slip",
  "ADMIT_CARD": "admit_card",
  "ANSWER_KEY": "answer_key",
  "OBJECTION_WINDOW": "objection_window",
  "RESULT": "result",
  "CUT_OFF": "cut_off",
  "MERIT_LIST": "merit_list",
  "DOCUMENT_VERIFICATION": "document_verification",
  "INTERVIEW": "interview",
  "FINAL_SELECTION": "final_selection",
  "OTHER_IMPORTANT_UPDATE": "other_important_update"
} as const;

export const EXPANSION_LIFECYCLE_STATES: readonly string[] = [
  "DISCOVERED",
  "FETCHED",
  "PARSED",
  "CONTENT_EXTRACTION_PENDING",
  "DRAFT_READY",
  "NEEDS_VERIFICATION",
  "READY_FOR_ADMIN_REVIEW",
  "APPROVED",
  "REJECTED",
  "SCHEDULED",
  "PUBLISHED",
  "DELIVERY_FAILED",
  "ARCHIVED"
];

export const EXPANSION_MONITORING_POLICY = {
  "tier_intervals_minutes": {
    "tier1": 60,
    "tier2": 180,
    "tier3": 360
  },
  "min_interval_minutes": 30,
  "max_concurrent_portals": 2,
  "max_requests_per_portal_per_hour": 4,
  "max_requests_per_portal_per_minute": 1,
  "sleep_window_ist": "23:00-05:00",
  "retry": {
    "max_attempts": 3,
    "initial_backoff_seconds": 300,
    "multiplier": 2,
    "max_backoff_seconds": 3600,
    "max_retry_after_seconds": 86400
  },
  "cache": {
    "respect_cache_control": true,
    "default_min_cache_seconds": 300,
    "send_if_none_match": true,
    "send_if_modified_since": true,
    "max_cache_seconds": 86400
  },
  "fingerprint": {
    "algorithm": "sha256",
    "headers": [
      "etag",
      "last-modified",
      "content-type",
      "content-length"
    ],
    "detect_same_url_content_change": true,
    "detect_pdf_content_change_at_same_url": true,
    "detect_document_url_replacement": true
  },
  "health": {
    "last_success_field": "last_ok_at",
    "failure_alert_threshold": 3,
    "high_priority_failure_alert_threshold": 2,
    "alert_channel": "internal_audit_admin_only",
    "high_priority_tiers": [
      1
    ]
  },
  "redirects": {
    "max_redirects": 3,
    "revalidate_dns_ip_each_hop": true,
    "revalidate_tls_hostname": true,
    "deny_proxy": true,
    "domain_change_action": "disable_and_alert",
    "allowed_hosts_only": true
  },
  "egress_guard": {
    "public_unicast_only": true,
    "dns_rebinding_protection": true,
    "allowlist_required": true,
    "authorization_required": true,
    "independent_review_required": true
  }
} as const;

export const EXPANSION_ACTIVATION_PRECONDITIONS: readonly string[] = [
  "Independent rights review approval recorded in config/source_authorization_register.yaml with non-null canonical_domain, evidence_location, allowed_method and future review_expiry for each source.",
  "Controlled egress gateway reviewed and enabled with DNS/IP validation, public-unicast-only checks, rebinding protection, TLS hostname verification, redirect revalidation, proxy denial and per-host allowlist.",
  "Explicit independent security review sign-off and deployment gate change; this expansion registry does not alter deploymentVerified=false or any fail-closed gate.",
  "Parser/adapter binding approved per source with offline fixture tests and canonical event/category/lifecycle mapping; no selectors or PDF patterns inferred from this registry.",
  "Monitoring policy activated with tier intervals, rate limits, bounded retries/backoff, cache headers, content/document fingerprints, last-success tracking and internal unhealthy-source alerts.",
  "Database rows remain enabled=0 until a separate reviewed activation change updates each source explicitly; registry presence never enables collection.",
  "Dashboard continues to label these sources disabled/collection-blocked until live verified polling produces health telemetry and independent review approves status display."
];

export const EXPANSION_SOURCES: readonly ExpansionSource[] = [
  {
    "id": "bssc",
    "short_name": "BSSC",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Bihar Staff Selection Commission",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "bihar",
    "official_domain": "bssc.bihar.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://bssc.bihar.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://bssc.bihar.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Bihar Staff Selection Commission",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NO_SEPARATE_RECRUITMENT_SECTION_VERIFIED_NOTICE_BOARD_USED"
      },
      "notice": {
        "url": "https://bssc.bihar.gov.in/NoticeBoard.htm",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "bssc"
      ],
      "existing_intelligence_ids": [
        "bssc"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [
        "bssc"
      ],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "NoticeBoard.htm verified HTTP 200 (Title: Notice Board, 1083 links, 965 PDFs); homepage verified separately. Reused existing ID; rights review pending."
  },
  {
    "id": "bpssc",
    "short_name": "BPSSC",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Bihar Police Subordinate Services Commission",
    "source_category": "state_police_recruitment_board",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "bihar",
    "official_domain": "bpssc.bihar.gov.in",
    "allowed_subdomains": [],
    "homepage_url": null,
    "verification_status": "BLOCKED",
    "verification_reason": "TLS_CERTIFICATE_EXPIRED_CERTIFICATE_VERIFY_FAILED_2026_12_21",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://bpssc.bihar.gov.in/",
    "verification_method": "live_https_get_attempted",
    "verification_client": "attempted_blocked",
    "http_status": null,
    "page_title": null,
    "access_restrictions": [
      "tls_certificate_expired_certificate_verify_failed"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "blocked_source_unavailable",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "unknown",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_TLS_CERTIFICATE_EXPIRED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "bpssc"
      ],
      "existing_intelligence_ids": [
        "bpssc"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [
        "bpssc"
      ],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "Prior intelligence profile (2026-12-02) was PARTIAL; 2026-12-21 probe blocked by expired TLS certificate. Existing ID reused; collector spec remains untouched."
  },
  {
    "id": "csbc",
    "short_name": "CSBC",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Central Selection Board of Constable (Bihar)",
    "source_category": "state_police_recruitment_board",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "bihar",
    "official_domain": "csbc.bihar.gov.in",
    "allowed_subdomains": [
      "csbc-bih.bihar.gov.in"
    ],
    "homepage_url": "https://csbc.bihar.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://csbc.bihar.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "both",
    "http_status": 200,
    "page_title": "CSBC Website",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://csbc-bih.bihar.gov.in/advertisement-by-group",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://csbc-bih.bihar.gov.in/notifications",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "csbc"
      ],
      "existing_intelligence_ids": [
        "csbc"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [
        "csbc"
      ],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "Homepage csbc.bihar.gov.in verified HTTP 200; csbc-bih.bihar.gov.in and section pages verified HTTP 200 (title: Central Selection Board Of Constable :: CSBC). Reused existing ID; rights review pending."
  },
  {
    "id": "mpesb",
    "short_name": "MPESB",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Madhya Pradesh Employees Selection Board",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "madhya_pradesh",
    "official_domain": "esb.mp.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://esb.mp.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://esb.mp.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "M.P. EMPLOYEES SELECTION BOARD, BHOPAL",
    "access_restrictions": [
      "legacy_tls_renegotiation_required_python_client_failed"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Verified via curl with legacy TLS server connection enabled after Python urllib rejected unsafe legacy renegotiation. No dedicated section URLs independently verified in this pass."
  },
  {
    "id": "rssb",
    "short_name": "RSMSSB",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Rajasthan Subordinate and Ministerial Services Selection Board (RSMSSB)",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "rajasthan",
    "official_domain": "rsmssb.rajasthan.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://rsmssb.rajasthan.gov.in/page?menuName=Home",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://rsmssb.rajasthan.gov.in/page?menuName=Home",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "Rajasthan Subordinate and Ministerial Services Selection Board, Jaipur",
    "access_restrictions": [
      "legacy_tls_renegotiation_required_python_client_failed",
      "dynamic_menu_query_urls"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 1,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "result": {
        "url": "https://rsmssb.rajasthan.gov.in/page?menuName=xSUMQBu0V74=",
        "status": "PARTIALLY_VERIFIED",
        "reason": "DYNAMIC_MENU_QUERY_URL_RETURNED_200_CONTENT_PENDING_PARSER_REVIEW"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_MENU_URLS_RETURNED_SHELL_ONLY_OR_NOT_VERIFIED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Root redirected to /page?menuName=Home and verified HTTP 200 via curl. One observed result menu URL returned 134829 bytes; other dynamic menu URLs returned 1145-byte shells and are not claimed. No selectors invented."
  },
  {
    "id": "rajasthan_recruitment",
    "short_name": "Rajasthan Recruitment",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Rajasthan Recruitment Portal (Department of Personnel, Rajasthan)",
    "source_category": "state_recruitment_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "rajasthan",
    "official_domain": "recruitment.rajasthan.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://recruitment.rajasthan.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://recruitment.rajasthan.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Rajasthan Recruitment Portal (106)",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": "https://recruitment.rajasthan.gov.in/",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_VERIFIED_AS_RECRUITMENT_PORTAL_LANDING"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage verified HTTP 200 with 53 static links; verified as recruitment portal landing."
  },
  {
    "id": "jssc",
    "short_name": "JSSC",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Jharkhand Staff Selection Commission",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "jharkhand",
    "official_domain": "jssc.nic.in",
    "allowed_subdomains": [],
    "homepage_url": null,
    "verification_status": "BLOCKED",
    "verification_reason": "CONNECTION_TIMEOUT_2026_12_21",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://jssc.nic.in/",
    "verification_method": "live_https_get_attempted",
    "verification_client": "attempted_blocked",
    "http_status": null,
    "page_title": null,
    "access_restrictions": [
      "connection_timeout"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "blocked_source_unavailable",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 3,
    "page_render_mode": "unknown",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Python and curl probes timed out from the verification environment on 2026-12-21; recorded BLOCKED with no invented endpoint URLs."
  },
  {
    "id": "uksssc",
    "short_name": "UKSSSC",
    "record_type": "candidate_authority",
    "group": "hindi_belt",
    "parent_authority_id": null,
    "organization": "Uttarakhand Subordinate Service Selection Commission",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "uttarakhand",
    "official_domain": "sssc.uk.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://sssc.uk.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://sssc.uk.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Homepage | Uttarakhand Subordinate Service Selection Commission | Empowering Talent, Building Uttarakhand. | India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://sssc.uk.gov.in/recruitment-notification/",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "admit_card": {
        "url": "https://sssc.uk.gov.in/admit-card/",
        "status": "VERIFIED",
        "reason": null
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": "https://sssc.uk.gov.in/document-category/answer-keys-online-objection-link/",
        "status": "VERIFIED",
        "reason": null
      },
      "result": {
        "url": "https://sssc.uk.gov.in/document-category/result-answer-keys/",
        "status": "VERIFIED",
        "reason": null
      },
      "calendar": {
        "url": "https://sssc.uk.gov.in/exam-calender/",
        "status": "VERIFIED",
        "reason": null
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage and five WordPress section pages verified HTTP 200; 106 links and 21 PDFs observed on homepage."
  },
  {
    "id": "opsc",
    "short_name": "OPSC",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "Odisha Public Service Commission",
    "source_category": "state_psc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "odisha",
    "official_domain": "opsc.gov.in",
    "allowed_subdomains": [],
    "homepage_url": null,
    "verification_status": "BLOCKED",
    "verification_reason": "MAINTENANCE_PAGE_ONLY_AND_LEGACY_PORTAL_PATH_404",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://opsc.gov.in/",
    "verification_method": "live_https_get_attempted",
    "verification_client": "both",
    "http_status": 200,
    "page_title": "We are Upgrading | Scheduled Maintenance",
    "access_restrictions": [
      "maintenance_page_only",
      "legacy_portal_path_404"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "blocked_source_unavailable",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "unknown",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_MAINTENANCE_PAGE_ONLY"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "opsc"
      ],
      "existing_intelligence_ids": [
        "opsc"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "Root returned HTTP 200 maintenance page with 0 links; /Public/OPSC/Default.aspx returned HTTP 404. Prior intelligence profile (2026-12-02) was not a verified live source; existing ID reused and blocked honestly."
  },
  {
    "id": "ossc",
    "short_name": "OSSC",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "Odisha Staff Selection Commission",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "odisha",
    "official_domain": "ossc.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://www.ossc.gov.in/Public/OSSC/Default.aspx",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.ossc.gov.in/Public/OSSC/Default.aspx",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Odisha Staff Selection Commission|OSSC",
    "access_restrictions": [
      "dynamic_section_urls_redirect_to_default_as"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_CONTENT_URLS_REDIRECT_TO_DEFAULT_AS_NOT_STABLE"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "https://www.ossc.gov.in/ redirects to /Public/OSSC/Default.aspx (HTTP 200, 58 links). Observed section content URLs redirect to default page; no stable per-section URL claimed."
  },
  {
    "id": "osssc",
    "short_name": "OSSSC",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "Odisha Sub-ordinate Staff Selection Commission",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "odisha",
    "official_domain": "osssc.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://osssc.gov.in/Public/OSSSC/Default.aspx",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://osssc.gov.in/Public/OSSSC/Default.aspx",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "Odisha Sub-ordinate Staff Selection Commission|OSSSC",
    "access_restrictions": [
      "python_tls_verification_failed_curl_http_200",
      "dynamic_section_urls_not_stable"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "DYNAMIC_SECTION_URLS_NOT_STABLE_PENDING_REVIEW"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Python urllib certificate verification failed against local trust store; curl reported HTTP 200 SSL verify result 0. Homepage title and 62 links captured; section URLs not stable and not claimed as endpoints."
  },
  {
    "id": "jkssb",
    "short_name": "JKSSB",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "Jammu and Kashmir Services Selection Board",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "jammu_and_kashmir",
    "official_domain": "jkssb.nic.in",
    "allowed_subdomains": [],
    "homepage_url": "https://jkssb.nic.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://jkssb.nic.in/WhatsNew.html",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "JKSSB",
    "access_restrictions": [
      "python_tls_verification_failed_curl_http_200"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOTICE_PAGE_VERIFIED_CONTAINS_RECRUITMENT_LINKS"
      },
      "notice": {
        "url": "https://jkssb.nic.in/WhatsNew.html",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "WhatsNew.html verified via curl HTTP 200 (Title: JKSSB, 1906 links, 1851 PDFs); root also HTTP 200 via curl. Python urllib certificate verification failed; curl verify result 0. www host failed and is not listed."
  },
  {
    "id": "wbpsc",
    "short_name": "WBPSC",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "West Bengal Public Service Commission",
    "source_category": "state_psc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "west_bengal",
    "official_domain": "psc.wb.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://psc.wb.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://psc.wb.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "Public Service Commission,WB",
    "access_restrictions": [
      "legacy_tls_renegotiation_required_python_client_failed"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": "https://psc.wb.gov.in/advertisement.jsp",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://psc.wb.gov.in/notification_announcement.jsp",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": "https://psc.wb.gov.in/answer_key.jsp",
        "status": "VERIFIED",
        "reason": null
      },
      "result": {
        "url": "https://psc.wb.gov.in/results.jsp",
        "status": "VERIFIED",
        "reason": null
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "wbpsc"
      ],
      "existing_intelligence_ids": [
        "wbpsc"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "Homepage verified via curl HTTP 200 after Python rejected legacy renegotiation (240 links, 174 PDFs); four JSP section pages verified HTTP 200. Reused existing planning/intelligence/auth ID."
  },
  {
    "id": "psssb",
    "short_name": "PSSSB",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "Punjab Subordinate Services Selection Board",
    "source_category": "state_ssc",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "punjab",
    "official_domain": "sssb.punjab.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://sssb.punjab.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://sssb.punjab.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "Subordinate Services Selection Board | Punjab",
    "access_restrictions": [
      "legacy_tls_renegotiation_required_python_client_failed"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NO_SINGLE_RECRUITMENT_URL_THREE_VACANCY_GROUP_PAGES_VERIFIED"
      },
      "notice": {
        "url": "https://sssb.punjab.gov.in/rules-notifications/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": "https://sssb.punjab.gov.in/previous-results/",
        "status": "VERIFIED",
        "reason": null
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [
      {
        "label": "vacancy_group_b",
        "url": "https://sssb.punjab.gov.in/vacancy-group-b/",
        "status": "VERIFIED",
        "http_status": 200,
        "note": null
      },
      {
        "label": "vacancy_group_c",
        "url": "https://sssb.punjab.gov.in/vacancy-group-c/",
        "status": "VERIFIED",
        "http_status": 200,
        "note": null
      },
      {
        "label": "vacancy_group_d",
        "url": "https://sssb.punjab.gov.in/vacancy-group-d/",
        "status": "VERIFIED",
        "http_status": 200,
        "note": null
      },
      {
        "label": "previous_advertisements",
        "url": "https://sssb.punjab.gov.in/previous-advertisements/",
        "status": "VERIFIED",
        "http_status": 200,
        "note": null
      }
    ],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage verified via curl HTTP 200 with legacy TLS renegotiation (104 links, 55 PDFs); notices, previous results, vacancy groups B/C/D and previous advertisements pages verified HTTP 200."
  },
  {
    "id": "wbssc",
    "short_name": "WBSSC",
    "record_type": "candidate_authority",
    "group": "other_state",
    "parent_authority_id": null,
    "organization": "West Bengal Staff Selection Commission",
    "source_category": "state_teacher_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "west_bengal",
    "official_domain": "westbengalssc.com",
    "allowed_subdomains": [],
    "homepage_url": "https://www.westbengalssc.com/otr/recruitment/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.westbengalssc.com/otr/recruitment/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "WBSSC Teacher and Non-Teacher Recruitment",
    "access_restrictions": [
      "non_government_com_domain_requires_ownership_review",
      "otr_downloads_notice_path_returned_http_403"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://www.westbengalssc.com/otr/recruitment/",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OTR_DOWNLOADS_NOTICE_RETURNED_HTTP_403_ON_2026_12_21"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": "https://www.westbengalssc.com/otr/answerkey/",
        "status": "VERIFIED",
        "reason": null
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage and /otr/recruitment/ verified HTTP 200 (75 links, 32 PDFs); /otr/answerkey/ verified HTTP 200. Domain is .com, not a government suffix; ownership/allowlist review remains mandatory before any approval. /otr/downloads/notice/ returned HTTP 403 and is not claimed."
  },
  {
    "id": "sbi_careers",
    "short_name": "SBI Careers",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "State Bank of India Careers",
    "source_category": "public_sector_bank_careers",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "sbi.bank.in",
    "allowed_subdomains": [],
    "homepage_url": null,
    "verification_status": "BLOCKED",
    "verification_reason": "CONNECTION_TIMEOUT_2026_12_21",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://sbi.bank.in/web/careers",
    "verification_method": "live_https_get_attempted",
    "verification_client": "both",
    "http_status": null,
    "page_title": null,
    "access_restrictions": [
      "connection_timeout"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "blocked_source_unavailable",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "unknown",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "SOURCE_BLOCKED_CONNECTION_TIMEOUT"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [
        "sbi_careers"
      ],
      "existing_intelligence_ids": [
        "sbi_careers"
      ],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": true,
      "action": "reused_existing_id",
      "notes": "Reused existing canonical ID across planning/intelligence/authorization registries; auth entry remains unverified and unmodified."
    },
    "notes": "Prior intelligence profile (2026-12-02) listed sbi.bank.in/web/careers as PARTIAL; 2026-12-21 probes to /web/careers and /web/careers/Current-openings timed out. Existing ID reused; unverified authorization entry untouched."
  },
  {
    "id": "rbi",
    "short_name": "RBI Opportunities",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "Reserve Bank of India Opportunities",
    "source_category": "central_bank_careers",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "rbi.org.in",
    "allowed_subdomains": [
      "opportunities.rbi.org.in"
    ],
    "homepage_url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HTTP_200_ANTI_BOT_JAVASCRIPT_SHELL_ONLY_NO_TITLE",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": null,
    "access_restrictions": [
      "javascript_anti_bot_challenge_shell"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
        "status": "PARTIALLY_VERIFIED",
        "reason": "HTTP_200_ANTI_BOT_JS_SHELL_ONLY"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_ANTI_BOT_JS_SHELL_ONLY"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Both https://opportunities.rbi.org.in/ and /Scripts/Vacancies.aspx returned HTTP 200 but only an anti-bot JavaScript challenge shell (1 link, no title); recorded PARTIALLY_VERIFIED with no parsing claims."
  },
  {
    "id": "lic",
    "short_name": "LIC Careers",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "Life Insurance Corporation of India Careers",
    "source_category": "public_sector_insurance_careers",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "licindia.in",
    "allowed_subdomains": [],
    "homepage_url": "https://licindia.in/careers",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://licindia.in/careers",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "LIC Careers - Explore Exciting Job Opportunities in Insurance | Official website of Life Insurance Corporation of India.",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": "https://licindia.in/careers",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://licindia.in/web/guest/notices",
        "status": "PARTIALLY_VERIFIED",
        "reason": "GENERAL_CORPORATE_NOTICES_PAGE_NOT_EXCLUSIVELY_RECRUITMENT"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Careers page verified HTTP 200 with canonical URL https://licindia.in/careers (200 links). /web/guest/notices returned HTTP 200 but is a general corporate notices page; marked PARTIALLY_VERIFIED with scope caveat."
  },
  {
    "id": "india_post_gds",
    "short_name": "India Post GDS",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": "india_post",
    "organization": "India Post GDS Online Engagement",
    "source_category": "postal_gds_recruitment_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "indiapost.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://www.indiapost.gov.in/gdsonlineengagement",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.indiapost.gov.in/gdsonlineengagement",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "India Post GDS Online Recruitment | Official Portal",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://www.indiapost.gov.in/gdsonlineengagement",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "New GDS-specific portal ID; parent authority id india_post already exists in planning/intelligence/auth registries and is referenced rather than duplicated."
    },
    "notes": "GDS online engagement portal verified HTTP 200 (5 links); distinct from parent india_post authority (retained unchanged). Parent authority is existing planning/intelligence/auth ID india_post."
  },
  {
    "id": "aai",
    "short_name": "AAI",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "Airports Authority of India",
    "source_category": "airport_authority_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "aai.aero",
    "allowed_subdomains": [],
    "homepage_url": "https://www.aai.aero/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "REDIRECTED_TO_DIFFERENT_DOMAIN_AAI_AERO_IN_PENDING_OWNERSHIP_AND_ALLOWLIST_REVIEW",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.aai.aero/",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": "Airports Authority of India",
    "access_restrictions": [
      "redirect_to_different_domain_aai_aero_in_pending_review",
      "python_tls_verification_failed_curl_http_200"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "unknown",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "HOMEPAGE_REDIRECT_DOMAIN_PENDING_ALLOWLIST_REVIEW"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": "https://aai.aero.in/",
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Python urllib failed local trust/certificate verification. curl -L reported HTTP 200 but redirected https://www.aai.aero/ to a different domain https://aai.aero.in/ (title: Airports Authority of India). Redirect destination is recorded only as observed_redirect_url and requires explicit ownership/allowlist review before endpoint approval."
  },
  {
    "id": "fssai",
    "short_name": "FSSAI",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "Food Safety and Standards Authority of India",
    "source_category": "food_safety_regulator_careers",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "fssai.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://www.fssai.gov.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HTTP_200_JAVASCRIPT_SHELL_ONLY_754_BYTES",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.fssai.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "FSSAI - Food Safety and Standards Authority of India",
    "access_restrictions": [
      "javascript_shell_no_static_links"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 3,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage returned HTTP 200 with 754 bytes, 0 links and 0 PDFs; JS shell only. No section URLs invented; marked PARTIALLY_VERIFIED."
  },
  {
    "id": "drdo_rac",
    "short_name": "DRDO RAC",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Recruitment and Assessment Centre, DRDO",
    "source_category": "defence_research_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "rac.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://rac.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://rac.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Recruitment & Assessment Centre | RAC, DRDO",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://rac.gov.in/content.php?lang=en&id=39",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://rac.gov.in/content.php?lang=en&id=62",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Root redirected to /index.php?lang=en&id=0 (HTTP 200, 58 links, 21 PDFs); content.php id=39 (Recruitment) and id=62 (Direct Recruitment) verified HTTP 200 and HTTP 200 respectively."
  },
  {
    "id": "isro",
    "short_name": "ISRO",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Indian Space Research Organisation",
    "source_category": "space_research_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "isro.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://www.isro.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.isro.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Indian Space Research Organisation",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://www.isro.gov.in/Careers.html",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://www.isro.gov.in/CurrentOpportunities.html",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [
      {
        "label": "view_all_opportunities",
        "url": "https://www.isro.gov.in/ViewAllOpportunities.html",
        "status": "VERIFIED",
        "http_status": 200,
        "note": null
      }
    ],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 (331 links, 15 PDFs); CurrentOpportunities.html HTTP 200 (title: Current Opportunities, 97 links); Careers.html and ViewAllOpportunities.html verified HTTP 200."
  },
  {
    "id": "kvs",
    "short_name": "KVS",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Kendriya Vidyalaya Sangathan",
    "source_category": "central_education_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "kvs.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://kvs.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://kvs.gov.in/en/recruitment/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "KVS - Kendriya Vidyalaya Sangathan, Government of India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://kvs.gov.in/en/recruitment/",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": "https://kvs.gov.in/en/notification/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": "https://kvs.gov.in/en/admit-cards/",
        "status": "VERIFIED",
        "reason": null
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": "https://kvs.gov.in/en/results-misc-answer-keys/",
        "status": "VERIFIED",
        "reason": null
      },
      "result": {
        "url": "https://kvs.gov.in/en/results-misc-answer-keys/",
        "status": "VERIFIED",
        "reason": null
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [
      {
        "label": "interview_notice",
        "url": "https://kvs.gov.in/en/interview-notice/",
        "status": "VERIFIED",
        "http_status": 200,
        "note": "Linked from KVS as Notifications/Recruitment."
      }
    ],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 (269 links, 35 PDFs); recruitment, notification, admit-cards, interview-notice and results-misc-answer-keys pages verified HTTP 200. Combined results/answer-keys page mapped to both result and answer_key endpoints."
  },
  {
    "id": "nvs",
    "short_name": "NVS",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Navodaya Vidyalaya Samiti",
    "source_category": "central_education_recruitment",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "navodaya.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://navodaya.gov.in/nvs/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "ROOT_REDIRECTS_TO_NVS_SHELL_HTTP_200_884_BYTES_NO_LINKS",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://navodaya.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "both",
    "http_status": 200,
    "page_title": "Navodaya Vidyalaya Samiti",
    "access_restrictions": [
      "javascript_shell_no_static_links",
      "root_redirects_to_nvs_path"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 3,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "https://navodaya.gov.in/ redirected to https://navodaya.gov.in/nvs/ returning HTTP 200 with 884 bytes, 0 links and 0 PDFs; title observed. JS shell only; marked PARTIALLY_VERIFIED."
  },
  {
    "id": "upsc_online",
    "short_name": "UPSC Online",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "upsc",
    "organization": "Union Public Service Commission Online Application Portal",
    "source_category": "candidate_application_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "upsconline.nic.in",
    "allowed_subdomains": [],
    "homepage_url": "https://upsconline.nic.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HTTP_200_REDIRECTS_TO_KEYCLOAK_AUTH_LOGIN_QUERY_NOT_RECORDED",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://upsconline.nic.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Union Public Service Commission",
    "access_restrictions": [
      "redirects_to_keycloak_auth_login_query_not_recorded"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 1,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "ONLY_AUTH_LOGIN_LANDING_OBSERVED"
      },
      "candidate": {
        "url": "https://upsconline.nic.in/",
        "status": "PARTIALLY_VERIFIED",
        "reason": "REDIRECTS_TO_KEYCLOAK_AUTH_LOGIN_QUERY_NOT_RECORDED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "https://upsconline.nic.in/ returned HTTP 200 via redirect to a long Keycloak login URL with query parameters; query URL intentionally not recorded. Supplementary endpoint under parent authority upsc; no public notice endpoints claimed."
  },
  {
    "id": "rrb_unified",
    "short_name": "RRB Unified",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "rrb",
    "organization": "Railway Recruitment Boards Unified Portal",
    "source_category": "unified_recruitment_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "indianrailways.gov.in",
    "allowed_subdomains": [
      "rrb.indianrailways.gov.in"
    ],
    "homepage_url": "https://rrb.indianrailways.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://rrb.indianrailways.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "RRB",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NEWS_UPDATES_PATH_RETURNED_246_BYTE_SHELL_ON_2026_12_21"
      },
      "notice": {
        "url": "https://rrb.indianrailways.gov.in/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Unified RRB portal verified HTTP 200 (title: RRB, 107 links, 2 PDFs). Observed /offrings/vacancy/news-updates path returned a 246-byte shell and is NOT claimed as an endpoint. Supplementary endpoint under existing parent authority rrb."
  },
  {
    "id": "rrb_apply",
    "short_name": "RRB Apply",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "rrb",
    "organization": "Railway Recruitment Board Online Application Portal",
    "source_category": "candidate_application_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "rrbapply.gov.in",
    "allowed_subdomains": [],
    "homepage_url": "https://www.rrbapply.gov.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HTTP_200_JAVASCRIPT_SHELL_ONLY_NO_STATIC_LINKS",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://www.rrbapply.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Railway Recruitment Board",
    "access_restrictions": [
      "javascript_shell_no_static_links"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 1,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "candidate": {
        "url": "https://www.rrbapply.gov.in/",
        "status": "PARTIALLY_VERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Landing page verified HTTP 200 with title but 0 static links (JS shell); fragment route #/auth/landing observed in unified portal links is not recorded as a separate path. Supplementary endpoint under parent rrb."
  },
  {
    "id": "nta_home",
    "short_name": "NTA Home",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "nta",
    "organization": "National Testing Agency",
    "source_category": "national_testing_agency_home",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "nta.ac.in",
    "allowed_subdomains": [],
    "homepage_url": "https://nta.ac.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://nta.ac.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "National Testing Agency",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "notice": {
        "url": "https://nta.ac.in/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Primary NTA homepage verified HTTP 200 (title: National Testing Agency; 662 links and 594 PDFs observed within 500KB read bound). Supplementary endpoint under existing parent nta; protected /NoticeBoardArchive URL remains untouched in runtime portals."
  },
  {
    "id": "nta_exams",
    "short_name": "NTA Exams",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "nta",
    "organization": "National Testing Agency Exam Portal",
    "source_category": "exam_portal_directory",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "nta.ac.in",
    "allowed_subdomains": [
      "exams.nta.ac.in"
    ],
    "homepage_url": "https://exams.nta.ac.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://exams.nta.ac.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "NTA Exam | India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "notice": {
        "url": "https://exams.nta.ac.in/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Exam-specific NTA subdomain verified HTTP 200 (title: NTA Exam | India, 54 links). Supplementary endpoint under parent nta."
  },
  {
    "id": "ctet_home",
    "short_name": "CTET Home",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "ctet",
    "organization": "Central Teacher Eligibility Test",
    "source_category": "central_teacher_eligibility_test_home",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "ctet.nic.in",
    "allowed_subdomains": [],
    "homepage_url": "https://ctet.nic.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://ctet.nic.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Central Teacher Eligibility Test | CTET | India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "LATEST_NEWS_TRACKED_AS_SEPARATE_SUPPLEMENTARY_ENDPOINT_CTET_LATEST_NEWS"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": "https://ctet.nic.in/previous-year-final-answer-key/",
        "status": "VERIFIED",
        "reason": null
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "CTET homepage verified HTTP 200 (title: Central Teacher Eligibility Test | CTET | India; 83 links, 13 PDFs). previous-year-final-answer-key page verified HTTP 200. Supplementary endpoint under existing parent ctet; protected public-notices URL remains untouched."
  },
  {
    "id": "ctet_latest_news",
    "short_name": "CTET Latest News",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "ctet",
    "organization": "Central Teacher Eligibility Test Latest News",
    "source_category": "public_notices",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "ctet.nic.in",
    "allowed_subdomains": [],
    "homepage_url": "https://ctet.nic.in/category/latest-news/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://ctet.nic.in/category/latest-news/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Latest News | Central Teacher Eligibility Test | India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "notice": {
        "url": "https://ctet.nic.in/category/latest-news/",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_21_PASS"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Latest news listing verified HTTP 200 (title: Latest News | Central Teacher Eligibility Test | India, 66 links). Supplementary endpoint under parent ctet."
  },
  {
    "id": "ibps_reg",
    "short_name": "IBPS Registration",
    "record_type": "supplementary_endpoint",
    "group": "supplementary",
    "parent_authority_id": "ibps",
    "organization": "Institute of Banking Personnel Selection Registration Portal",
    "source_category": "candidate_registration_portal",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "ibps.in",
    "allowed_subdomains": [
      "ibpsreg.ibps.in"
    ],
    "homepage_url": "https://ibpsreg.ibps.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HTTP_200_MINIMAL_JAVASCRIPT_SHELL_324_BYTES_NO_TITLE",
    "verification_date": "2026-12-21",
    "verified_at": "2026-12-21T00:00:00Z",
    "evidence_url": "https://ibpsreg.ibps.in/",
    "verification_method": "live_https_get",
    "verification_client": "curl_cli",
    "http_status": 200,
    "page_title": null,
    "access_restrictions": [
      "javascript_shell_no_static_links"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "shell_page_no_static_parser",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 1,
    "page_render_mode": "js_spa",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      },
      "candidate": {
        "url": "https://ibpsreg.ibps.in/",
        "status": "PARTIALLY_VERIFIED",
        "reason": "JS_SHELL_NO_STATIC_LINKS_OBSERVED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_supplementary_endpoint_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Registration subdomain returned HTTP 200 with 324 bytes, no title and 0 links (JS shell; verified via curl HTTP 200). Supplementary endpoint under existing parent ibps; protected /index.php/crp-updates/ URL remains untouched."
  },
  {
    "id": "ugc",
    "short_name": "UGC",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "University Grants Commission",
    "source_category": "central_higher_education",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "ugc.gov.in",
    "allowed_subdomains": [
      "www.ugc.gov.in"
    ],
    "homepage_url": "https://www.ugc.gov.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HOMEPAGE_HTTP_200_STATIC_LINKS_PDFS_RECRUITMENT_PAGE_REDIRECTS_TO_RECRUITMENT_UGC_AC_IN",
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.ugc.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Welcome to UGC, New Delhi, India",
    "access_restrictions": [
      "redirect_to_official_domain_official_recruitment_ugc_ac_in"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "REDIRECT_TO_OFFICIAL_DOMAIN_RECRUITMENT_RECRUITMENT_UGC_AC_IN"
      },
      "notice": {
        "url": "https://www.ugc.gov.in/Tenders/Jobs",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": "https://recruitment.ugc.ac.in/",
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 with static links and PDFs; /recruitment redirects to the off-domain recruitment.ugc.ac.in; /Tenders/Jobs verified HTTP 200."
  },
  {
    "id": "nios",
    "short_name": "NIOS",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "National Institute of Open Schooling",
    "source_category": "central_open_schooling",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "nios.ac.in",
    "allowed_subdomains": [
      "www.nios.ac.in"
    ],
    "homepage_url": "https://www.nios.ac.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.nios.ac.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Home: The National Institute of Open Schooling (NIOS)",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "notice": {
        "url": "https://www.nios.ac.in/notice-boardoffice-order.aspx",
        "status": "VERIFIED",
        "reason": null
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 with static links; notice board page verified HTTP 200."
  },
  {
    "id": "ignou",
    "short_name": "IGNOU",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Indira Gandhi National Open University",
    "source_category": "central_open_and_distance_learning",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "ignou.ac.in",
    "allowed_subdomains": [
      "www.ignou.ac.in"
    ],
    "homepage_url": "https://www.ignou.ac.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HOMEPAGE_HTTP_200_DYNAMIC_PAGE_MULTI_OFFICIAL_DOMAIN_SUBDOMAINS",
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.ignou.ac.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "IGNOU",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "dynamic_server",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "MULTI_OFFICIAL_DOMAIN_SUBDOMAINS_NOT_ALLOWED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 (dynamic page); off-domain subdomains observed but not allowlisted."
  },
  {
    "id": "sebi",
    "short_name": "SEBI",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "Securities and Exchange Board of India",
    "source_category": "securities_and_exchange_board",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "sebi.gov.in",
    "allowed_subdomains": [
      "www.sebi.gov.in"
    ],
    "homepage_url": "https://www.sebi.gov.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.sebi.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Securities and Exchange Board of India",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://www.sebi.gov.in/sebiweb/about/AboutAction.do?doVacancies=yes",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 with static links; vacancies page verified HTTP 200."
  },
  {
    "id": "niacl",
    "short_name": "NIACL",
    "record_type": "candidate_authority",
    "group": "banking_psu",
    "parent_authority_id": null,
    "organization": "New India Assurance",
    "source_category": "public_sector_insurance",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "newindia.co.in",
    "allowed_subdomains": [
      "www.newindia.co.in"
    ],
    "homepage_url": "https://www.newindia.co.in/",
    "verification_status": "VERIFIED",
    "verification_reason": null,
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.newindia.co.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "New India Assurance",
    "access_restrictions": [],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "existing_anchor_parser_candidate_unbound",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": "parse_anchor_notices",
    "tier": 1,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": "https://www.newindia.co.in/recruitment/list",
        "status": "VERIFIED",
        "reason": null
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "NOT_VERIFIED_IN_2026_12_24"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": null,
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage HTTP 200 with static links; recruitment list verified HTTP 200."
  },
  {
    "id": "bsf",
    "short_name": "BSF",
    "record_type": "candidate_authority",
    "group": "teaching_national",
    "parent_authority_id": null,
    "organization": "Border Security Force",
    "source_category": "central_defence",
    "categories": [
      "recruitment_announcement",
      "new_recruitment",
      "admit_card",
      "result",
      "answer_key",
      "exam_schedule",
      "corrigendum",
      "other_important_update"
    ],
    "jurisdiction": "central",
    "official_domain": "bsf.gov.in",
    "allowed_subdomains": [
      "www.bsf.gov.in"
    ],
    "homepage_url": "https://www.bsf.gov.in/",
    "verification_status": "PARTIALLY_VERIFIED",
    "verification_reason": "HOMEPAGE_REDIRECTS_TO_OFFICIAL_DOMAIN_BSF_MHA",
    "verification_date": "2026-12-24",
    "verified_at": "2026-12-24T00:00:00Z",
    "evidence_url": "https://www.bsf.gov.in/",
    "verification_method": "live_https_get",
    "verification_client": "python_urllib",
    "http_status": 200,
    "page_title": "Border Security Force || BSF",
    "access_restrictions": [
      "redirect_to_different_domain_bsf_mha"
    ],
    "rights_review_status": "pending_independent_review",
    "operational_status": "DISABLED",
    "collection_status": "BLOCKED_PENDING_RIGHTS_AND_EGRESS_REVIEW",
    "parser_status": "not_selected_pending_review",
    "adapter_status": "not_registered_collection_blocked",
    "parser_adapter": null,
    "tier": 2,
    "page_render_mode": "static_html",
    "endpoints": {
      "recruitment": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "notice": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "admit_card": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "exam_city": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "answer_key": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "result": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "calendar": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "corrigendum": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      },
      "candidate": {
        "url": null,
        "status": "UNVERIFIED",
        "reason": "OFF_DOMAIN_REDIRECT_NOT_ALLOWED"
      }
    },
    "verified_auxiliary_urls": [],
    "observed_redirect_url": "https://bsf.mha.gov.in/",
    "duplicate_reconciliation": {
      "existing_planning_ids": [],
      "existing_intelligence_ids": [],
      "existing_runtime_portal_ids": [],
      "existing_collector_spec_ids": [],
      "existing_auth_register_entry": false,
      "action": "new_id",
      "notes": "No existing planning/intelligence/runtime/collector ID collision; new unverified authorization-register entry added."
    },
    "notes": "Homepage redirects to https://bsf.mha.gov.in/ (off-domain); no endpoint claimed."
  }
];

export const EXPANSION_LIVE_PORTALS: readonly ExpansionLivePortalSeed[] = [
  {
    "id": "bssc",
    "org": "BSSC",
    "url": "https://bssc.bihar.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "csbc",
    "org": "CSBC",
    "url": "https://csbc.bihar.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "mpesb",
    "org": "MPESB",
    "url": "https://esb.mp.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "rssb",
    "org": "RSMSSB",
    "url": "https://rsmssb.rajasthan.gov.in/page?menuName=Home",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "rajasthan_recruitment",
    "org": "Rajasthan Recruitment",
    "url": "https://recruitment.rajasthan.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "uksssc",
    "org": "UKSSSC",
    "url": "https://sssc.uk.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ossc",
    "org": "OSSC",
    "url": "https://www.ossc.gov.in/Public/OSSC/Default.aspx",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "osssc",
    "org": "OSSSC",
    "url": "https://osssc.gov.in/Public/OSSSC/Default.aspx",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "jkssb",
    "org": "JKSSB",
    "url": "https://jkssb.nic.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "wbpsc",
    "org": "WBPSC",
    "url": "https://psc.wb.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "psssb",
    "org": "PSSSB",
    "url": "https://sssb.punjab.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "wbssc",
    "org": "WBSSC",
    "url": "https://www.westbengalssc.com/otr/recruitment/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "rbi",
    "org": "RBI Opportunities",
    "url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "lic",
    "org": "LIC Careers",
    "url": "https://licindia.in/careers",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "india_post_gds",
    "org": "India Post GDS",
    "url": "https://www.indiapost.gov.in/gdsonlineengagement",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "aai",
    "org": "AAI",
    "url": "https://www.aai.aero/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "fssai",
    "org": "FSSAI",
    "url": "https://www.fssai.gov.in/",
    "tier": 3,
    "enabled": false
  },
  {
    "id": "drdo_rac",
    "org": "DRDO RAC",
    "url": "https://rac.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "isro",
    "org": "ISRO",
    "url": "https://www.isro.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "kvs",
    "org": "KVS",
    "url": "https://kvs.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "nvs",
    "org": "NVS",
    "url": "https://navodaya.gov.in/nvs/",
    "tier": 3,
    "enabled": false
  },
  {
    "id": "upsc_online",
    "org": "UPSC Online",
    "url": "https://upsconline.nic.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "rrb_unified",
    "org": "RRB Unified",
    "url": "https://rrb.indianrailways.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "rrb_apply",
    "org": "RRB Apply",
    "url": "https://www.rrbapply.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "nta_home",
    "org": "NTA Home",
    "url": "https://nta.ac.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "nta_exams",
    "org": "NTA Exams",
    "url": "https://exams.nta.ac.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ctet_home",
    "org": "CTET Home",
    "url": "https://ctet.nic.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ctet_latest_news",
    "org": "CTET Latest News",
    "url": "https://ctet.nic.in/category/latest-news/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ibps_reg",
    "org": "IBPS Registration",
    "url": "https://ibpsreg.ibps.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ugc",
    "org": "UGC",
    "url": "https://www.ugc.gov.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "nios",
    "org": "NIOS",
    "url": "https://www.nios.ac.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "ignou",
    "org": "IGNOU",
    "url": "https://www.ignou.ac.in/",
    "tier": 2,
    "enabled": false
  },
  {
    "id": "sebi",
    "org": "SEBI",
    "url": "https://www.sebi.gov.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "niacl",
    "org": "NIACL",
    "url": "https://www.newindia.co.in/",
    "tier": 1,
    "enabled": false
  },
  {
    "id": "bsf",
    "org": "BSF",
    "url": "https://www.bsf.gov.in/",
    "tier": 2,
    "enabled": false
  }
];

export const EXPANSION_SOURCE_BY_ID: ReadonlyMap<string, ExpansionSource> = new Map(
  EXPANSION_SOURCES.map((source) => [source.id, source]),
);
