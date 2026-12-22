-- Migration 0035: Additive portal governance and authorization reconciliation table (F-05).
-- Preserves all 30 protected portals and does not mutate historical rows in live_portals.
-- Enforces explicit separation of: discovered, configured, render_mode, authorization_status,
-- and requires_hybrid_js so unverified expansion portals and JS-SPA shells are fail-closed at runtime.

CREATE TABLE IF NOT EXISTS live_portal_governance (
  portal_id TEXT PRIMARY KEY,
  portal_group TEXT NOT NULL CHECK (portal_group IN ('protected', 'expansion')),
  render_mode TEXT NOT NULL DEFAULT 'static_html' CHECK (
    render_mode IN ('static_html', 'official_api', 'rss_xml', 'json_endpoint', 'js_spa', 'dynamic_server', 'redirect_pending', 'blocked')
  ),
  authorization_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    authorization_status IN ('protected_approved', 'approved', 'unverified', 'revoked')
  ),
  requires_hybrid_js INTEGER NOT NULL DEFAULT 0,
  owner_approved_at TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_live_portal_governance_auth
  ON live_portal_governance (authorization_status, portal_group);

-- Seed all 30 protected portals as protected_approved (idempotent).
INSERT OR IGNORE INTO live_portal_governance (portal_id, portal_group, render_mode, authorization_status, requires_hybrid_js, notes) VALUES
  ('upsc', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('ssc', 'protected', 'official_api', 'protected_approved', 1, 'Protected national portal with JSON notice API + hybrid JS'),
  ('nta', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('rrb', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('ibps', 'protected', 'official_api', 'protected_approved', 1, 'Protected national portal with WP JSON API + hybrid JS'),
  ('nabard', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('fci', 'protected', 'js_spa', 'protected_approved', 1, 'Protected national portal (hybrid JS recommended)'),
  ('ctet', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('epfo', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('icar', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('asrb', 'protected', 'static_html', 'protected_approved', 0, 'Protected national portal'),
  ('br_bpsc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('cg_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('hr_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('hr_sssc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('hp_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('jh_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('mp_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('rj_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('up_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('up_sssc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('up_prpb', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('up_deled', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('up_essc', 'protected', 'js_spa', 'protected_approved', 1, 'Protected state portal (hybrid JS recommended)'),
  ('uk_psc', 'protected', 'static_html', 'protected_approved', 0, 'Protected state portal'),
  ('dl_dsssb', 'protected', 'static_html', 'protected_approved', 0, 'Protected court/board portal'),
  ('supreme_court_india', 'protected', 'static_html', 'protected_approved', 0, 'Protected court portal'),
  ('allahabad_high_court', 'protected', 'static_html', 'protected_approved', 0, 'Protected court portal'),
  ('patna_high_court', 'protected', 'static_html', 'protected_approved', 0, 'Protected court portal'),
  ('delhi_high_court', 'protected', 'static_html', 'protected_approved', 0, 'Protected court portal');

-- Reconcile expansion portals from migrations 0031/0032 as unverified until explicit owner authorization.
INSERT OR IGNORE INTO live_portal_governance (portal_id, portal_group, render_mode, authorization_status, requires_hybrid_js, notes) VALUES
  ('bssc', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('bpssc', 'expansion', 'blocked', 'unverified', 0, 'Blocked / unreachable'),
  ('csbc', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('mpesb', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('rssb', 'expansion', 'dynamic_server', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('rajasthan_recruitment', 'expansion', 'dynamic_server', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('jssc', 'expansion', 'blocked', 'unverified', 0, 'Blocked / unreachable'),
  ('uksssc', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('opsc', 'expansion', 'blocked', 'unverified', 0, 'Blocked / unreachable'),
  ('ossc', 'expansion', 'dynamic_server', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('osssc', 'expansion', 'dynamic_server', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('jkssb', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('wbpsc', 'expansion', 'dynamic_server', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('psssb', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('wbssc', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('sbi_careers', 'expansion', 'blocked', 'unverified', 0, 'Blocked / unreachable'),
  ('rbi', 'expansion', 'js_spa', 'unverified', 1, 'JS SPA shell — must route via hybrid Playwright once authorized'),
  ('lic', 'expansion', 'dynamic_server', 'unverified', 1, 'Pending source_authorization_register approval'),
  ('india_post_gds', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('aai', 'expansion', 'redirect_pending', 'unverified', 1, 'Redirect domain pending allowlist & authorization approval'),
  ('fssai', 'expansion', 'js_spa', 'unverified', 1, 'JS SPA shell — must route via hybrid Playwright once authorized'),
  ('drdo_rac', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('isro', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('kvs', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('nvs', 'expansion', 'js_spa', 'unverified', 1, 'JS SPA shell — must route via hybrid Playwright once authorized'),
  ('upsc_online', 'expansion', 'js_spa', 'unverified', 1, 'Disabled supplementary JS SPA'),
  ('rrb_unified', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('rrb_apply', 'expansion', 'js_spa', 'unverified', 1, 'Disabled supplementary JS SPA'),
  ('nta_home', 'expansion', 'static_html', 'unverified', 0, 'Disabled supplementary source'),
  ('nta_exams', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('ctet_home', 'expansion', 'static_html', 'unverified', 0, 'Disabled supplementary source'),
  ('ctet_latest_news', 'expansion', 'static_html', 'unverified', 0, 'Pending source_authorization_register approval'),
  ('ibps_reg', 'expansion', 'js_spa', 'unverified', 1, 'Disabled supplementary JS SPA');
