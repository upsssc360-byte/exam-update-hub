import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  FileCheck2,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sliders,
} from 'lucide-react';

export type ConsoleTab =
  | 'overview'
  | 'source_health'
  | 'registry'
  | 'discovered'
  | 'pending_approval'
  | 'published'
  | 'failed_deliveries'
  | 'job_queue'
  | 'scheduler'
  | 'integrations'
  | 'audit'
  | 'configuration';

interface SourceItem {
  id: string;
  organization: string;
  jurisdiction: string;
  official_domain: string | null;
  verification_status: string;
  last_verified_at: string | null;
  enabled: number;
}

interface UpdateItem {
  id: string;
  organization: string;
  exam_name: string;
  category: string;
  title: string;
  official_source_url: string;
  verification_status: string;
  first_detected_at: string;
  approved_by: string | null;
}

interface JobItem {
  id: string;
  job_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  error_code: string | null;
  updated_at: string;
}

interface DeliveryItem {
  id: string;
  job_id: string;
  destination_identifier: string;
  delivery_status: string;
  external_message_id: string | null;
  error_message: string | null;
  created_at: string;
}

interface AuditItem {
  id: string;
  actor_type: string;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  result: string;
  created_at: string;
}

interface SubsystemStatus {
  subsystem: string;
  status: string;
  mandatory: boolean;
}

const OFFLINE_FIXTURE_SOURCES: SourceItem[] = [
  { id: 'upsc', organization: 'Union Public Service Commission', jurisdiction: 'central', official_domain: 'upsc.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
  { id: 'ibps', organization: 'Institute of Banking Personnel Selection', jurisdiction: 'central', official_domain: 'ibps.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T07:18:00Z', enabled: 0 },
  { id: 'upsssc', organization: 'UPSSSC', jurisdiction: 'uttar_pradesh', official_domain: 'upsssc.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
  { id: 'bpsc', organization: 'Bihar Public Service Commission', jurisdiction: 'bihar', official_domain: 'bpsc.bihar.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
];

const OFFLINE_FIXTURE_SUBSYSTEMS: SubsystemStatus[] = [
  { subsystem: 'core_runtime', status: 'not_configured', mandatory: true },
  { subsystem: 'telegram_exam_alert', status: 'not_configured', mandatory: true },
  { subsystem: 'ai_gemini', status: 'not_configured', mandatory: false },
  { subsystem: 'newspaper_epaper', status: 'blocked', mandatory: false },
];

const TABS: Array<{ id: ConsoleTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'source_health', label: 'Source Health' },
  { id: 'registry', label: 'Institution Registry' },
  { id: 'discovered', label: 'Discovered Notices' },
  { id: 'pending_approval', label: 'Pending Approval' },
  { id: 'published', label: 'Published Updates' },
  { id: 'failed_deliveries', label: 'Failed Deliveries' },
  { id: 'job_queue', label: 'Job Queue' },
  { id: 'scheduler', label: 'Scheduler Health' },
  { id: 'integrations', label: 'Integration Status' },
  { id: 'audit', label: 'Audit History' },
  { id: 'configuration', label: 'Configuration Status' },
];

export function OperationsConsole() {
  const [tab, setTab] = useState<ConsoleTab>('overview');
  const [apiBase, setApiBase] = useState<string>('');
  const [adminToken, setAdminToken] = useState<string>('');
  const [mode, setMode] = useState<'unauthenticated' | 'connected' | 'offline_fixture'>('unauthenticated');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [updates, setUpdates] = useState<UpdateItem[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [subsystems, setSubsystems] = useState<SubsystemStatus[]>([]);

  async function apiFetch(path: string, method = 'GET', body?: unknown) {
    const base = apiBase.trim().replace(/\/$/, '');
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${adminToken.trim()}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Unauthorized (${res.status}): check Admin Bearer token or origin.`);
    }
    if (res.status === 503) {
      throw new Error('Backend unavailable (503): ADMIN_API_TOKEN or DB binding not configured.');
    }
    if (!res.ok) {
      throw new Error(`Request failed (HTTP ${res.status})`);
    }
    return res.json();
  }

  async function refreshFromBackend() {
    setErrorMsg(null);
    if (!adminToken.trim()) {
      setErrorMsg('Authentication required: enter a valid Admin Bearer token to query /api/admin/*.');
      return;
    }
    setLoading(true);
    try {
      const [srcRes, updRes, jobRes, delRes, audRes, intRes] = await Promise.all([
        apiFetch('/api/admin/sources'),
        apiFetch('/api/admin/updates'),
        apiFetch('/api/admin/jobs'),
        apiFetch('/api/admin/deliveries'),
        apiFetch('/api/admin/audit'),
        apiFetch('/api/admin/integrations'),
      ]);
      setSources(srcRes.sources ?? []);
      setUpdates(updRes.updates ?? []);
      setJobs(jobRes.jobs ?? []);
      setDeliveries(delRes.deliveries ?? []);
      setAuditLogs(audRes.auditLogs ?? []);
      setSubsystems(intRes.subsystems ?? []);
      setMode('connected');
    } catch (err) {
      setMode('unauthenticated');
      setSources([]);
      setUpdates([]);
      setJobs([]);
      setDeliveries([]);
      setAuditLogs([]);
      setSubsystems([]);
      setErrorMsg(err instanceof Error ? err.message : 'Backend connection failed');
    } finally {
      setLoading(false);
    }
  }

  function loadOfflineFixturePreview() {
    setErrorMsg(null);
    setSources(OFFLINE_FIXTURE_SOURCES);
    setUpdates([]);
    setJobs([]);
    setDeliveries([]);
    setAuditLogs([]);
    setSubsystems(OFFLINE_FIXTURE_SUBSYSTEMS);
    setMode('offline_fixture');
  }

  async function triggerAction(path: string, body?: unknown) {
    if (mode !== 'connected') {
      setErrorMsg('Write actions require a live authenticated Admin API connection.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await apiFetch(path, 'POST', body);
      await refreshFromBackend();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action rejected');
      setLoading(false);
    }
  }

  function handleEditSummary(updateId: string) {
    const summary = window.prompt('Enter updated Hindi summary for verification review:');
    if (summary && summary.trim()) {
      void triggerAction(`/api/admin/updates/${updateId}/edit-summary`, { hindiSummary: summary.trim() });
    }
  }

  const activeCount = sources.filter(s => s.enabled === 1).length;
  const disabledCount = sources.filter(s => s.enabled === 0).length;
  const pendingCount = updates.filter(u => u.verification_status === 'VERIFICATION_PENDING').length;
  const publishedCount = updates.filter(u => u.verification_status === 'PUBLISHED').length;
  const failedJobsCount = jobs.filter(j => j.status === 'failed' || j.status === 'dead_letter').length;
  const failedDelivCount = deliveries.filter(d => d.delivery_status === 'failed' || d.delivery_status === 'unknown').length;

  return (
    <section className="console-section">
      <div className="shell">
        <div className="console-top">
          <div>
            <span className="kicker">OPERATIONS &amp; ADMIN CONSOLE <i /></span>
            <h2>Central Backend &amp; Source Intelligence</h2>
            <p className="console-sub">
              State: <strong>{mode === 'connected' ? 'Live Authenticated Backend' : mode === 'offline_fixture' ? 'Offline Sample Fixture (Not Live)' : 'Unauthenticated — Connect Admin API'}</strong> · Target Channel: <code>@examupdatehub1</code>
            </p>
          </div>
          <div className="console-auth-box">
            <input
              type="text"
              placeholder="Worker URL (e.g. http://127.0.0.1:8787)"
              value={apiBase}
              onChange={e => setApiBase(e.target.value)}
              aria-label="Worker API Base URL"
            />
            <input
              type="password"
              placeholder="Session Admin Bearer Token"
              value={adminToken}
              onChange={e => setAdminToken(e.target.value)}
              aria-label="Admin Bearer Token"
            />
            <button type="button" className="button primary console-btn" onClick={refreshFromBackend} disabled={loading}>
              <RefreshCw size={14} /> {loading ? 'Loading...' : 'Connect / Refresh'}
            </button>
            <button type="button" className="nav-console-btn" onClick={loadOfflineFixturePreview} disabled={loading}>
              Offline Fixture
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="console-alert" role="alert">
            <AlertTriangle size={16} /> <span>{errorMsg}</span>
          </div>
        )}

        <div className="console-tabs" role="tablist" aria-label="Operations views">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`console-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="console-panel">
          {mode === 'unauthenticated' && !loading ? (
            <div className="empty-state">
              <Lock size={20} />
              <p>Connect with a valid Admin Bearer token to load live D1 sources, approvals, jobs, deliveries, and integration statuses. No secrets are stored in the browser.</p>
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="metric-grid">
                  <div className="metric-card"><Database size={18} /><b>{activeCount} / {disabledCount}</b><span>Active / Disabled Sources</span></div>
                  <div className="metric-card"><Clock size={18} /><b>{pendingCount}</b><span>Pending Approvals</span></div>
                  <div className="metric-card"><Send size={18} /><b>{publishedCount}</b><span>Published Updates</span></div>
                  <div className="metric-card"><AlertTriangle size={18} /><b>{failedJobsCount} / {failedDelivCount}</b><span>Failed Jobs / Deliveries</span></div>
                  <div className="metric-card"><Shield size={18} /><b>@examupdatehub1</b><span>Telegram Target Channel</span></div>
                  <div className="metric-card"><Activity size={18} /><b>{subsystems.find(s => s.subsystem === 'ai_gemini')?.status ?? 'not_configured'}</b><span>Primary AI Provider</span></div>
                </div>
              )}

              {(tab === 'source_health' || tab === 'registry') && (
                <div className="table-wrap">
                  <table className="console-table">
                    <thead><tr><th>ID</th><th>Organization</th><th>Jurisdiction</th><th>Official Domain</th><th>Status</th><th>Last Verified</th><th>State</th><th>Actions</th></tr></thead>
                    <tbody>
                      {sources.length === 0 ? (
                        <tr><td colSpan={8}>No source profiles returned from backend.</td></tr>
                      ) : sources.map(s => (
                        <tr key={s.id}>
                          <td><code>{s.id}</code></td>
                          <td>{s.organization}</td>
                          <td>{s.jurisdiction}</td>
                          <td>{s.official_domain ?? 'UNVERIFIED'}</td>
                          <td><span className="pill">{s.verification_status}</span></td>
                          <td>{s.last_verified_at ?? 'Never'}</td>
                          <td>{s.enabled === 1 ? 'Active' : 'Disabled'}</td>
                          <td className="row-actions">
                            <button type="button" onClick={() => triggerAction(`/api/admin/sources/${s.id}/pause`)} title="Pause"><PauseCircle size={14} /></button>
                            <button type="button" onClick={() => triggerAction(`/api/admin/sources/${s.id}/resume`)} title="Resume"><PlayCircle size={14} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(tab === 'discovered' || tab === 'pending_approval' || tab === 'published') && (
                <div className="table-wrap">
                  <table className="console-table">
                    <thead><tr><th>ID</th><th>Institution</th><th>Category</th><th>Title</th><th>Status</th><th>Detected</th><th>Actions</th></tr></thead>
                    <tbody>
                      {updates.filter(u => tab === 'discovered' ? true : tab === 'pending_approval' ? u.verification_status === 'VERIFICATION_PENDING' : u.verification_status === 'PUBLISHED').length === 0 ? (
                        <tr><td colSpan={7}>No exam updates in this state.</td></tr>
                      ) : updates
                        .filter(u => tab === 'discovered' ? true : tab === 'pending_approval' ? u.verification_status === 'VERIFICATION_PENDING' : u.verification_status === 'PUBLISHED')
                        .map(u => (
                          <tr key={u.id}>
                            <td><code>{u.id}</code></td>
                            <td>{u.organization}</td>
                            <td>{u.category}</td>
                            <td><a href={u.official_source_url} target="_blank" rel="noreferrer">{u.title}</a></td>
                            <td><span className="pill">{u.verification_status}</span></td>
                            <td>{u.first_detected_at}</td>
                            <td className="row-actions">
                              <button type="button" onClick={() => triggerAction(`/api/admin/updates/${u.id}/approve`)} title="Approve"><CheckCircle2 size={14} /></button>
                              <button type="button" onClick={() => triggerAction(`/api/admin/updates/${u.id}/reject`)} title="Reject"><AlertTriangle size={14} /></button>
                              <button type="button" onClick={() => handleEditSummary(u.id)} title="Edit Summary"><Edit3 size={14} /></button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === 'failed_deliveries' && (
                <div className="table-wrap">
                  <table className="console-table">
                    <thead><tr><th>Delivery ID</th><th>Destination</th><th>Status</th><th>Error</th><th>Created</th></tr></thead>
                    <tbody>
                      {deliveries.length === 0 ? (
                        <tr><td colSpan={5}>No deliveries recorded.</td></tr>
                      ) : deliveries.map(d => (
                        <tr key={d.id}><td><code>{d.id}</code></td><td>{d.destination_identifier}</td><td>{d.delivery_status}</td><td>{d.error_message ?? '-'}</td><td>{d.created_at}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(tab === 'job_queue' || tab === 'scheduler') && (
                <div>
                  <div style={{ marginBottom: '12px' }}>
                    <button type="button" className="nav-console-btn" onClick={() => triggerAction('/api/admin/scheduler/tick')}>
                      Trigger Bounded Scheduler Tick
                    </button>
                  </div>
                  <div className="table-wrap">
                    <table className="console-table">
                      <thead><tr><th>Job ID</th><th>Type</th><th>Status</th><th>Attempts</th><th>Error Code</th><th>Updated</th><th>Replay</th></tr></thead>
                      <tbody>
                        {jobs.length === 0 ? (
                          <tr><td colSpan={7}>No jobs recorded.</td></tr>
                        ) : jobs.map(j => (
                          <tr key={j.id}>
                            <td><code>{j.id}</code></td><td>{j.job_type}</td><td>{j.status}</td><td>{j.attempts}/{j.max_attempts}</td><td>{j.error_code ?? '-'}</td><td>{j.updated_at}</td>
                            <td><button type="button" onClick={() => triggerAction(`/api/admin/jobs/${j.id}/replay`)} title="Replay"><RefreshCw size={14} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(tab === 'integrations' || tab === 'configuration') && (
                <div className="metric-grid">
                  {subsystems.map(s => (
                    <div className="metric-card" key={s.subsystem}>
                      {s.mandatory ? <Lock size={16} /> : <Sliders size={16} />}
                      <b>{s.subsystem}</b>
                      <span>Status: <code>{s.status}</code> · {s.mandatory ? 'Mandatory' : 'Optional'}</span>
                    </div>
                  ))}
                  <div className="metric-card">
                    <Settings size={16} />
                    <b>Scope Isolation</b>
                    <span>GitHub Actions secrets &ne; Cloudflare Worker runtime bindings. Values never shown.</span>
                  </div>
                  <div className="metric-card">
                    <FileCheck2 size={16} />
                    <b>Owner Rotations</b>
                    <span><code>GH_PERSONAL_ACCESS_TOKEN</code> &amp; <code>CLOUDFLARE_GLOBAL_API_KEY</code> marked ROTATION_REQUIRED.</span>
                  </div>
                </div>
              )}

              {tab === 'audit' && (
                <div className="table-wrap">
                  <table className="console-table">
                    <thead><tr><th>Actor</th><th>Action</th><th>Resource</th><th>Result</th><th>Timestamp</th></tr></thead>
                    <tbody>
                      {auditLogs.length === 0 ? (
                        <tr><td colSpan={5}>No sanitized audit logs recorded.</td></tr>
                      ) : auditLogs.map(a => (
                        <tr key={a.id}><td>{a.actor_type}:{a.actor_id}</td><td>{a.action}</td><td>{a.resource_type}:{a.resource_id}</td><td>{a.result}</td><td>{a.created_at}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
