import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  FileCheck2,
  Lock,
  PauseCircle,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sliders,
} from 'lucide-react';

export type ConsoleTab =
  | 'overview'
  | 'live_model_a'
  | 'agents'
  | 'source_health'
  | 'registry'
  | 'discovered'
  | 'pending_approval'
  | 'published'
  | 'failed_deliveries'
  | 'publication_journal'
  | 'job_queue'
  | 'scheduler'
  | 'integrations'
  | 'audit'
  | 'configuration';

interface AgentItem {
  agent_id: string;
  agent_name: string;
  role: string;
  enabled: boolean;
  health_status: string;
  execution_status: string;
  last_started_at: string | null;
  last_completed_at: string | null;
  last_error: string | null;
  last_result: string | null;
  execution_count: number;
  success_count: number;
  failure_count: number;
  dependencies: string[];
}

interface AgentExecutionItem {
  id: string;
  cycle_id: string;
  agent_id: string;
  task_name: string;
  status: string;
  attempt: number;
  duration_ms: number | null;
  result_summary: string | null;
  error_summary: string | null;
  started_at: string;
}

interface MonitoringNotificationItem {
  id: string;
  notification_type: string;
  severity: string;
  chat_id: string;
  status: string;
  telegram_message_id: string | null;
  error_summary: string | null;
  created_at: string;
}

interface OrchestratorState {
  lifecycle_state: string;
  active_cycle_id: string | null;
  last_cycle_started_at: string | null;
  last_cycle_completed_at: string | null;
  last_cycle_outcome: string | null;
}

interface SourceItem {
  id: string;
  organization: string;
  jurisdiction: string;
  official_domain: string | null;
  verification_status: string;
  last_verified_at: string | null;
  enabled: number;
  is_expansion?: boolean;
  source_class?: string;
  origin?: string;
  record_type?: string;
  group?: string | null;
  parent_authority_id?: string | null;
  canonical_verification_status?: string | null;
  db_verification_status?: string | null;
  operational_status?: string;
  collection_status?: string;
  collection_blocked?: boolean;
  rights_review_status?: string;
  rights_approval_status?: string;
  health_status?: string;
  display_status?: string;
  dashboard_label?: string;
  fixture_only?: boolean;
  fixture_label?: string;
}

interface UpdateItem {
  id: string;
  organization: string;
  exam_name: string;
  category: string;
  title: string;
  official_source_url: string;
  content_hash: string;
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

interface JournalItem {
  id: string; state: string; outcome_code: string | null; external_message_id: string | null;
  updated_at: string; title: string; reviewed_text: string; source_url: string; text_sha256:string; update_content_hash:string; reviewed_at:string; revoked_at:string|null;
  cancellation_reason: string | null; cancelled_by: string | null; cancelled_at: string | null;
}
interface JournalHealth { agedPending: boolean; staleSending: boolean; unknown: boolean; rejected: boolean }
interface SuccessorProposal {id:string;parent_id:string;reviewer_id:string;evidence_ref:string;reviewed_at:string}
interface SuccessorItem {id:string;parent_id:string;proposal_id:string;confirmer_id:string;state:string;outcome_code:string|null;cancellation_reason:string|null}
interface JournalRereview {id:string;publication_id:string;reviewer_id:string;evidence_ref:string;reviewed_at:string;revoked_by:string|null;revocation_reason:string|null;revoked_at:string|null}
interface JournalResolution { id:string;publication_id:string;finding:string;reason:string;evidence_ref:string;external_message_id:string|null;proposer_id:string;proposed_at:string;confirmer_id:string|null;confirmed_at:string|null }
interface JournalObservation { publication_id: string; external_message_id: string; observer_id: string; observed_at: string }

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

interface SystemStatusGate {
  gate: string;
  status: string;
  detail: string;
}

interface SystemStatus {
  environment: string;
  migration: { applied: boolean; version: string | null; expected: string };
  journalIntegrity: {
    status: string;
    guardsPresent: number;
    guardsExpected: number;
    insertGuard: boolean;
    replaceGuards: boolean;
    authorityFence: boolean;
    auditGuard: boolean;
  };
  collection: { enabled: boolean; status: string; reason: string };
  scheduler: {
    lifecycle: string;
    lastExecution: { agent_id: string; status: string; started_at: string; completed_at: string | null; error_summary: string | null } | null;
    lastError: string | null;
  };
  telegram: { publicPublishing: string; privateStaging: string; destination: string; note: string };
  gates: SystemStatusGate[];
  releaseReadiness: string;
  blockingGates: string[];
  unresolvedFindings: Array<{ id: string; severity: string; status: string; summary: string }>;
}

interface LiveObservability {
  ok: boolean;
  measured_at: string;
  today_ist: string;
  portals: {
    total_configured: number | 'unavailable';
    total_enabled: number | 'unavailable';
    governance_by_status: Record<string, number> | 'not_migrated';
    scanned_today: number | 'unavailable';
    succeeded_today: number | 'unavailable';
    failed_count: number | 'unavailable';
    failed_portals: Array<{
      portal_id: string;
      last_checked_at: string | null;
      last_ok_at: string | null;
      last_status: string | null;
      last_error: string | null;
      consecutive_failures: number;
      links_found: number;
    }> | 'unavailable';
  };
  notices: {
    discovered_today: number | 'not_migrated';
    queue_by_status: Record<string, number> | 'not_migrated';
    oldest_pending_age_seconds: number | null;
  };
  telegram_delivery: {
    events_by_type: Record<string, number> | 'not_migrated';
  };
  scheduler: {
    recent_runs: Array<{
      run_id: string;
      started_at: string;
      completed_at: string | null;
      status: string;
      portals_selected: number;
      portals_succeeded: number;
      portals_failed: number;
      notices_discovered: number;
      notices_enqueued: number;
      notices_dispatched: number;
      notices_published: number;
      notices_held_unauthorized: number;
      last_error: string | null;
    }> | 'not_migrated';
  };
}

const OFFLINE_FIXTURE_SOURCES: SourceItem[] = [
  { id: 'upsc', organization: 'Union Public Service Commission', jurisdiction: 'central', official_domain: 'upsc.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
  { id: 'ibps', organization: 'Institute of Banking Personnel Selection', jurisdiction: 'central', official_domain: 'ibps.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T07:18:00Z', enabled: 0 },
  { id: 'upsssc', organization: 'UPSSSC', jurisdiction: 'uttar_pradesh', official_domain: 'upsssc.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
  { id: 'bpsc', organization: 'Bihar Public Service Commission', jurisdiction: 'bihar', official_domain: 'bpsc.bihar.gov.in', verification_status: 'PARTIAL', last_verified_at: '2026-12-02T05:02:00Z', enabled: 0 },
].map((row) => ({
  ...row,
  is_expansion: false,
  source_class: 'offline_fixture',
  origin: 'existing',
  record_type: 'OFFLINE_FIXTURE_NOT_LIVE',
  operational_status: 'OFFLINE_FIXTURE_NOT_LIVE',
  collection_status: 'FIXTURE_ONLY',
  collection_blocked: true,
  rights_review_status: 'fixture_only',
  rights_approval_status: 'not_approved',
  health_status: 'OFFLINE_FIXTURE_NOT_LIVE',
  display_status: 'OFFLINE_FIXTURE_NOT_LIVE',
  dashboard_label: 'OFFLINE FIXTURE (NOT LIVE)',
  fixture_only: true,
  fixture_label: 'FIXTURE_ONLY',
}));

const OFFLINE_FIXTURE_SUBSYSTEMS: SubsystemStatus[] = [
  { subsystem: 'core_runtime', status: 'not_configured', mandatory: true },
  { subsystem: 'telegram_exam_alert', status: 'not_configured', mandatory: true },
  { subsystem: 'telegram_monitoring', status: 'not_configured', mandatory: true },
  { subsystem: 'ai_gemini', status: 'not_configured', mandatory: false },
  { subsystem: 'newspaper_epaper', status: 'blocked', mandatory: false },
];

const TABS: Array<{ id: ConsoleTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'live_model_a', label: 'Live Model A Pipeline' },
  { id: 'agents', label: '14 Agents & Orchestrator' },
  { id: 'source_health', label: 'Source Health' },
  { id: 'registry', label: 'Institution Registry' },
  { id: 'discovered', label: 'Discovered Notices' },
  { id: 'pending_approval', label: 'Pending Approval' },
  { id: 'published', label: 'Published Updates' },
  { id: 'failed_deliveries', label: 'Telegram Deliveries' },
  { id: 'publication_journal', label: 'Publication Journal' },
  { id: 'job_queue', label: 'Job Queue' },
  { id: 'scheduler', label: 'Scheduler Health' },
  { id: 'integrations', label: 'Integration Status' },
  { id: 'audit', label: 'Audit & Errors' },
  { id: 'configuration', label: 'Configuration Status' },
];

export function OperationsConsole() {
  const [tab, setTab] = useState<ConsoleTab>('overview');
  const [adminToken, setAdminToken] = useState<string>('');
  const [mode, setMode] = useState<'unauthenticated' | 'connected' | 'offline_fixture'>('unauthenticated');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentItem | null>(null);
  const [executions, setExecutions] = useState<AgentExecutionItem[]>([]);
  const [monitoringLogs, setMonitoringLogs] = useState<MonitoringNotificationItem[]>([]);
  const [orchestratorState, setOrchestratorState] = useState<OrchestratorState | null>(null);
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [updates, setUpdates] = useState<UpdateItem[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryItem[]>([]);
  const [journal, setJournal] = useState<JournalItem[]>([]);
  const [observations, setObservations] = useState<JournalObservation[]>([]);
  const [successorProposals,setSuccessorProposals]=useState<SuccessorProposal[]>([]);
  const [successors,setSuccessors]=useState<SuccessorItem[]>([]);
  const [successorsTruncated,setSuccessorsTruncated]=useState(false);
  const [rereviews,setRereviews]=useState<JournalRereview[]>([]);
  const [rereviewsTruncated,setRereviewsTruncated]=useState(false);
  const [historyView, setHistoryView] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [historyNext, setHistoryNext] = useState<number | null>(null);
  const [resolutions, setResolutions] = useState<JournalResolution[]>([]);
  const [resolutionsTruncated, setResolutionsTruncated] = useState(false);
  const [journalLoaded, setJournalLoaded] = useState(false);
  const [journalTruncated, setJournalTruncated] = useState(false);
  const [observationsTruncated, setObservationsTruncated] = useState(false);
  const [journalHealth, setJournalHealth] = useState<JournalHealth | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [subsystems, setSubsystems] = useState<SubsystemStatus[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [liveObs, setLiveObs] = useState<LiveObservability | null>(null);
  const [liveObsStatus, setLiveObsStatus] = useState<string>('not_loaded');

  async function apiFetch(path: string, method = 'GET', body?: unknown) {
    const res = await fetch(path, {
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
      throw new Error('Backend unavailable or requested feature is not enabled (503).');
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
      const [agtRes, srcRes, updRes, jobRes, delRes, audRes, intRes, sysRes, obsRes] = await Promise.all([
        apiFetch('/api/admin/agents'),
        apiFetch('/api/admin/sources'),
        apiFetch('/api/admin/updates'),
        apiFetch('/api/admin/jobs'),
        apiFetch('/api/admin/deliveries'),
        apiFetch('/api/admin/audit'),
        apiFetch('/api/admin/integrations'),
        apiFetch('/api/admin/system-status'),
        apiFetch('/api/live/observability').catch(() => null),
      ]);
      setSystemStatus(sysRes as SystemStatus);
      if (obsRes && obsRes.ok) {
        setLiveObs(obsRes as LiveObservability);
        setLiveObsStatus('loaded');
      } else {
        setLiveObs(null);
        setLiveObsStatus('unavailable');
      }
      setOrchestratorState(agtRes.orchestratorState ?? null);
      setAgents(agtRes.agents ?? []);
      setExecutions(agtRes.executions ?? []);
      setMonitoringLogs(agtRes.monitoringNotifications ?? []);
      setSources(srcRes.sources ?? []);
      setUpdates(updRes.updates ?? []);
      setJobs(jobRes.jobs ?? []);
      setDeliveries(delRes.deliveries ?? []);
      setAuditLogs(audRes.auditLogs ?? []);
      setSubsystems(intRes.subsystems ?? []);
      setMode('connected');
    } catch (err) {
      setMode('unauthenticated');
      setAgents([]);
      setExecutions([]);
      setMonitoringLogs([]);
      setOrchestratorState(null);
      setSources([]);
      setUpdates([]);
      setJobs([]);
      setDeliveries([]);
      setJournal([]); setObservations([]); setResolutions([]); setRereviews([]); setSuccessors([]); setSuccessorProposals([]); setHistoryView(null); setHistoryId(null); setHistoryNext(null); setJournalLoaded(false); setJournalTruncated(false);
      setAuditLogs([]);
      setSubsystems([]);
      setSystemStatus(null);
      setLiveObs(null);
      setLiveObsStatus('unavailable');
      setErrorMsg(err instanceof Error ? err.message : 'Backend connection failed');
    } finally {
      setLoading(false);
    }
  }

  function loadOfflineFixturePreview() {
    setErrorMsg(null);
    setAgents([]);
    setExecutions([]);
    setMonitoringLogs([]);
    setOrchestratorState({ lifecycle_state: 'STOPPED', active_cycle_id: null, last_cycle_started_at: null, last_cycle_completed_at: null, last_cycle_outcome: 'OFFLINE_PREVIEW' });
    setSources(OFFLINE_FIXTURE_SOURCES);
    setUpdates([]);
    setJobs([]);
    setDeliveries([]);
    setJournal([]); setObservations([]); setResolutions([]); setRereviews([]); setSuccessors([]); setSuccessorProposals([]); setHistoryView(null); setHistoryId(null); setHistoryNext(null); setJournalLoaded(false); setJournalTruncated(false);
    setAuditLogs([]);
    setSubsystems(OFFLINE_FIXTURE_SUBSYSTEMS);
    setSystemStatus(null);
    setLiveObs(null);
    setLiveObsStatus('offline_fixture');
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

  async function loadJournal() {
    if (mode !== 'connected') { setErrorMsg('A connected admin session is required.'); return; }
    setLoading(true); setErrorMsg(null);
    try {
      const response = await apiFetch('/api/admin/publication-journal');
      setJournal(response.publications ?? []); setObservations(response.observations ?? []); setResolutions(response.resolutions ?? []); setResolutionsTruncated(response.resolutionsTruncated === true); setSuccessorProposals(response.successorProposals ?? []); setSuccessors(response.successors ?? []); setSuccessorsTruncated(response.successorsTruncated === true || response.successorProposalsTruncated === true); setRereviews(response.rereviews ?? []); setRereviewsTruncated(response.rereviewsTruncated === true); setJournalTruncated(response.truncated === true);
      setObservationsTruncated(response.observationsTruncated === true); setJournalHealth(response.health ?? null); setJournalLoaded(true);
    } catch (err) { setJournal([]); setObservations([]); setResolutions([]); setRereviews([]); setSuccessors([]); setSuccessorProposals([]); setHistoryView(null); setHistoryId(null); setHistoryNext(null); setJournalLoaded(false); setJournalTruncated(false); setObservationsTruncated(false); setJournalHealth(null); setErrorMsg(err instanceof Error ? err.message : 'Journal unavailable'); }
    finally { setLoading(false); }
  }
  async function cancelPending(item: JournalItem) {
    if (mode !== 'connected' || item.state !== 'pending' || item.cancellation_reason) return;
    const reason=window.prompt('Choose one exact reason: expired_review, incorrect_content, source_changed, other_safety_hold');
    if (!reason || !['expired_review','incorrect_content','source_changed','other_safety_hold'].includes(reason)) { if(reason) setErrorMsg('Invalid cancellation reason.'); return; }
    if (!window.confirm('Permanently cancel this pending intent? It cannot be reactivated or re-reviewed here. No message will be sent.')) return;
    setLoading(true); setErrorMsg(null);
    try { await apiFetch(`/api/admin/publications/${item.id}/cancel`, 'POST', {reason}); await loadJournal(); }
    catch (err) { setErrorMsg(err instanceof Error ? err.message : 'Cancellation rejected'); }
    finally { setLoading(false); }
  }
  async function loadHistory(id:string,offset=0) {
    setLoading(true);setErrorMsg(null);
    try {const result=await apiFetch(`/api/admin/publications/${id}/history?offset=${offset}`);
      setHistoryId(id);setHistoryView(JSON.stringify(result,null,2));setHistoryNext(result.nextOffset ?? null);}
    catch(err){setErrorMsg(err instanceof Error?err.message:'History unavailable');}
    finally{setLoading(false);}
  }
  async function proposeSuccessor(item:JournalItem) {
    const reviewedText=window.prompt('Fresh review of the exact prior text. Only a cancelled-before-claim parent is eligible:',item.reviewed_text);
    if(!reviewedText)return;const evidenceRef=window.prompt('Opaque evidence reference (8–200 characters; no secrets):');if(!evidenceRef)return;
    if(!window.confirm('Record a fresh decision? A different signed operator must authorize the one successor; this will not send.'))return;
    setLoading(true);setErrorMsg(null);try{await apiFetch(`/api/admin/publications/${item.id}/successor/propose`,'POST',
      {contentHash:item.update_content_hash,textHash:item.text_sha256,sourceUrl:item.source_url,reviewedText,evidenceRef});await loadJournal();}
    catch(e){setErrorMsg(e instanceof Error?e.message:'Successor proposal rejected');}finally{setLoading(false);}
  }
  async function confirmSuccessor(item:SuccessorProposal) {
    if(!window.confirm('Independently authorize this one successor? This does not send and is irreversible.'))return;
    setLoading(true);setErrorMsg(null);try{await apiFetch(`/api/admin/publications/${item.parent_id}/successor/confirm`,'POST',{proposalId:item.id});await loadJournal();}
    catch(e){setErrorMsg(e instanceof Error?e.message:'Successor authorization rejected');}finally{setLoading(false);}
  }
  async function cancelSuccessor(item:SuccessorItem) {
    const reason=window.prompt('Reason: incorrect_content, source_changed, or other_safety_hold');
    if(!reason||!['incorrect_content','source_changed','other_safety_hold'].includes(reason)||!window.confirm('Permanently cancel this pending successor?'))return;
    setLoading(true);setErrorMsg(null);try{await apiFetch(`/api/admin/publications/${item.id}/successor/cancel`,'POST',{reason});await loadJournal();}
    catch(e){setErrorMsg(e instanceof Error?e.message:'Successor cancellation rejected');}finally{setLoading(false);}
  }
  async function rereview(item:JournalItem) {
    if(item.state!=='pending' || item.cancellation_reason)return;
    const reviewedText=window.prompt('Re-check the official source and review this exact frozen text. Any change is rejected:',item.reviewed_text);
    if(!reviewedText)return;
    const evidenceRef=window.prompt('Opaque review evidence reference (8–200 letters, digits, dot, dash, underscore or colon; no secrets):');
    if(!evidenceRef || !window.confirm('Record a new signed review of exactly this text? It will expire after 24 hours and does not send a message.'))return;
    setLoading(true);setErrorMsg(null);
    try {await apiFetch(`/api/admin/publications/${item.id}/rereview/review`,'POST',{contentHash:item.update_content_hash,textHash:item.text_sha256,sourceUrl:item.source_url,reviewedText,evidenceRef});await loadJournal();}
    catch(err){setErrorMsg(err instanceof Error?err.message:'Re-review rejected');}finally{setLoading(false);}
  }
  async function revokeRereview(item:JournalRereview) {
    const reason=window.prompt('Revocation reason: incorrect_content, source_changed, or other_safety_hold');
    if(!reason || !['incorrect_content','source_changed','other_safety_hold'].includes(reason))return;
    if(!window.confirm('Revoke this signed re-review? An already claimed send cannot be stopped.'))return;
    setLoading(true);setErrorMsg(null);
    try {await apiFetch(`/api/admin/publications/${item.publication_id}/rereview/revoke`,'POST',{rereviewId:item.id,reason});await loadJournal();}
    catch(err){setErrorMsg(err instanceof Error?err.message:'Revocation rejected');}finally{setLoading(false);}
  }
  async function proposeFinding(item:JournalItem) {
    const finding=window.prompt('Finding: delivered, not_delivered, or uncertain. These are human attestations, not provider proof.');
    if(!finding || !['delivered','not_delivered','uncertain'].includes(finding))return;
    const reason=window.prompt('Reason: provider_evidence, operator_investigation, or insufficient_evidence');
    if(!reason || !['provider_evidence','operator_investigation','insufficient_evidence'].includes(reason))return;
    const evidenceRef=window.prompt('Enter an opaque evidence reference (8–200 letters, digits, dot, dash, underscore or colon). Do not enter secrets or personal data.');
    if(!evidenceRef)return;
    const messageId=finding==='delivered'?window.prompt('Enter the observed Telegram message ID'):null;
    if(finding==='delivered' && !messageId)return;
    if(!window.confirm('Record this signed attestation? A distinct operator must confirm terminal findings. No retry or status reset is allowed.'))return;
    setLoading(true);setErrorMsg(null);
    try {await apiFetch(`/api/admin/publications/${item.id}/resolution/propose`,'POST',{finding,reason,evidenceRef,messageId});await loadJournal();}
    catch(err){setErrorMsg(err instanceof Error?err.message:'Resolution rejected');}finally{setLoading(false);}
  }
  async function confirmFinding(item:JournalResolution) {
    if(!window.confirm(`Independently confirm ${item.finding} based on ${item.evidence_ref}? This is an attestation, not provider proof, and never permits retry.`))return;
    setLoading(true);setErrorMsg(null);
    try {await apiFetch(`/api/admin/publications/${item.publication_id}/resolution/confirm`,'POST',{proposalId:item.id});await loadJournal();}
    catch(err){setErrorMsg(err instanceof Error?err.message:'Confirmation rejected');}finally{setLoading(false);}
  }
  async function observeMessage(item: JournalItem) {
    if (mode !== 'connected' || item.state !== 'unknown') return;
    const raw=window.prompt('After checking the exact text in the channel, enter the observed Telegram message ID. This is your attestation, not automated proof:');
    if (!raw || !/^[1-9][0-9]{0,15}$/.test(raw) || !Number.isSafeInteger(Number(raw))) { if(raw) setErrorMsg('Invalid Telegram message ID.'); return; }
    if (!window.confirm(`Record your observation of message ${raw} for this unknown attempt? This does not change status or resend.`)) return;
    setLoading(true); setErrorMsg(null);
    try { await apiFetch(`/api/admin/publications/${item.id}/observe`, 'POST', {messageId:Number(raw)}); await loadJournal(); }
    catch (err) { setErrorMsg(err instanceof Error ? err.message : 'Observation rejected'); }
    finally { setLoading(false); }
  }

  function handleSignedReview(update: UpdateItem) {
    if (mode !== 'connected') { setErrorMsg('Review requires an authenticated connection.'); return; }
    const initial = `${update.title}\n\nआधिकारिक सूचना: ${update.official_source_url}`;
    const reviewedText=window.prompt('Review and edit the exact text to approve. Check the official source first:',initial);
    if (!reviewedText || !reviewedText.trim()) return;
    if (!window.confirm(`Approve this exact text for the pending delivery journal? It will not be sent yet.\n\n${reviewedText}`)) return;
    void triggerAction(`/api/admin/updates/${update.id}/review`, {
      expectedContentHash:update.content_hash, expectedSourceUrl:update.official_source_url, reviewedText,
    });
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
  const healthyAgents = agents.filter(a => a.health_status === 'HEALTHY').length;

  return (
    <section className="console-section">
      <div className="shell">
        <div className="console-top">
          <div>
            <span className="kicker">OPERATIONS &amp; MULTI-AGENT CONSOLE <i /></span>
            <h2>Exam Update Hub — Staging &amp; Orchestration</h2>
            <p className="console-sub">
              State: <strong>{mode === 'connected' ? 'Live Authenticated Backend' : mode === 'offline_fixture' ? 'Offline Sample Fixture (Not Live)' : 'Unauthenticated — Connect Admin API'}</strong> · Public Target: <code>-1005639528588</code>
            </p>
          </div>
          <div className="console-auth-box">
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
              <p>Connect with a valid Admin Bearer token to monitor the 14 agents, orchestrator state, approvals, jobs, and Telegram monitoring logs. No secrets are stored in the browser.</p>
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <div>
                  <div className="metric-grid">
                    <div className="metric-card"><Bot size={18} /><b>{healthyAgents} / {agents.length}</b><span>Healthy / Registered Agents</span></div>
                    <div className="metric-card"><Activity size={18} /><b>{orchestratorState?.lifecycle_state ?? 'STOPPED'}</b><span>Orchestrator Lifecycle</span></div>
                    <div className="metric-card"><Database size={18} /><b>{activeCount} / {disabledCount}</b><span>Active / Disabled Sources</span></div>
                    <div className="metric-card"><Clock size={18} /><b>{pendingCount}</b><span>Pending Approvals</span></div>
                    <div className="metric-card"><Send size={18} /><b>{publishedCount}</b><span>Published Updates</span></div>
                    <div className="metric-card"><AlertTriangle size={18} /><b>{failedJobsCount} / {failedDelivCount}</b><span>Failed Jobs / Deliveries</span></div>
                  </div>

                  {systemStatus ? (
                    <div>
                      <div className="metric-grid" style={{ marginTop: '14px' }}>
                        <div className="metric-card"><Shield size={18} /><b>{systemStatus.releaseReadiness}</b><span>Release Readiness</span></div>
                        <div className="metric-card"><Database size={18} /><b>{systemStatus.migration.version ?? (systemStatus.migration.applied ? 'applied' : 'NOT APPLIED')}</b><span>Database Migration Version</span></div>
                        <div className="metric-card"><FileCheck2 size={18} /><b style={{ color: systemStatus.journalIntegrity.status === 'PROTECTED' ? '#1a7f37' : '#b42318' }}>{systemStatus.journalIntegrity.status}</b><span>Journal Integrity ({systemStatus.journalIntegrity.guardsPresent}/{systemStatus.journalIntegrity.guardsExpected} guards)</span></div>
                        <div className="metric-card"><Clock size={18} /><b>{systemStatus.scheduler.lifecycle}</b><span>Scheduler Status</span></div>
                        <div className="metric-card"><RefreshCw size={18} /><b>{systemStatus.scheduler.lastExecution ? `${systemStatus.scheduler.lastExecution.agent_id} · ${systemStatus.scheduler.lastExecution.status}` : 'No execution recorded'}</b><span>Last Execution {systemStatus.scheduler.lastExecution ? `(${systemStatus.scheduler.lastExecution.started_at})` : ''}</span></div>
                        <div className="metric-card"><AlertTriangle size={18} /><b style={{ color: systemStatus.scheduler.lastError ? '#b42318' : '#1a7f37' }}>{systemStatus.scheduler.lastError ? 'ERROR RECORDED' : 'No error'}</b><span>Last Error{systemStatus.scheduler.lastError ? `: ${systemStatus.scheduler.lastError}` : ''}</span></div>
                        <div className="metric-card"><Settings size={18} /><b>{systemStatus.environment === 'production' ? 'Production' : systemStatus.environment === 'staging' ? 'Staging' : 'Local'}</b><span>Environment ({systemStatus.environment})</span></div>
                        <div className="metric-card"><Lock size={18} /><b style={{ color: systemStatus.collection.enabled ? '#1a7f37' : '#b42318' }}>{systemStatus.collection.status}</b><span>Source Collection · {systemStatus.collection.reason}</span></div>
                      </div>

                      <div className="metric-grid" style={{ marginTop: '14px' }}>
                        <div className="metric-card"><Bot size={18} /><b>{systemStatus.telegram.publicPublishing}</b><span>Public Telegram Publishing</span></div>
                        <div className="metric-card"><Send size={18} /><b>{systemStatus.telegram.privateStaging}</b><span>Private Staging Preview</span></div>
                        <div className="metric-card"><Sliders size={18} /><b>{systemStatus.telegram.destination}</b><span>Configured Destination</span></div>
                      </div>

                      <h3 style={{ margin: '22px 0 8px', fontSize: '15px' }}>Security &amp; Operations — Release Gates</h3>
                      <div className="table-wrap">
                        <table className="console-table">
                          <thead><tr><th>Gate</th><th>Status</th><th>Detail</th></tr></thead>
                          <tbody>
                            {systemStatus.gates.map(g => (
                              <tr key={g.gate}>
                                <td><code>{g.gate}</code></td>
                                <td><b style={{ color: g.status === 'PASS' || g.status === 'DISABLED' ? '#1a7f37' : '#b42318' }}>{g.status}</b></td>
                                <td>{g.detail}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <h3 style={{ margin: '22px 0 8px', fontSize: '15px' }}>Unresolved Security Findings</h3>
                      <div className="table-wrap">
                        <table className="console-table">
                          <thead><tr><th>ID</th><th>Severity</th><th>Status</th><th>Summary</th></tr></thead>
                          <tbody>
                            {systemStatus.unresolvedFindings.map(f => (
                              <tr key={f.id}>
                                <td><code>{f.id}</code></td>
                                <td>{f.severity}</td>
                                <td><b style={{ color: '#b42318' }}>{f.status}</b></td>
                                <td>{f.summary}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="console-alert" style={{ marginTop: '14px' }}>
                      <AlertTriangle size={16} />
                      <span>System overview requires a live authenticated backend connection (GET /api/admin/system-status).</span>
                    </div>
                  )}
                </div>
              )}


              {tab === 'live_model_a' && (
                <div>
                  {!liveObs ? (
                    <div className="console-alert">
                      <AlertTriangle size={16} />
                      <span>
                        Live Model A observability status: <strong>{liveObsStatus}</strong>. Connect to a live Worker with migrations 0034–0035 applied (<code>GET /api/live/observability</code>). Fake zeroes are never displayed.
                      </span>
                    </div>
                  ) : (
                    <div>
                      <p className="console-sub" style={{ marginBottom: '12px' }}>
                        Measured At: <code>{liveObs.measured_at}</code> · IST Date: <code>{liveObs.today_ist}</code>
                      </p>
                      <div className="metric-grid">
                        <div className="metric-card"><Database size={18} /><b>{String(liveObs.portals.total_enabled)} / {String(liveObs.portals.total_configured)}</b><span>Enabled / Configured Live Portals</span></div>
                        <div className="metric-card"><CheckCircle2 size={18} /><b>{String(liveObs.portals.succeeded_today)} / {String(liveObs.portals.scanned_today)}</b><span>Succeeded / Scanned Today (IST)</span></div>
                        <div className="metric-card"><AlertTriangle size={18} /><b>{String(liveObs.portals.failed_count)}</b><span>Portals With Errors</span></div>
                        <div className="metric-card"><Activity size={18} /><b>{String(liveObs.notices.discovered_today)}</b><span>Notices Discovered Today</span></div>
                        <div className="metric-card"><Clock size={18} /><b>{liveObs.notices.oldest_pending_age_seconds === null ? 'none' : `${liveObs.notices.oldest_pending_age_seconds}s`}</b><span>Oldest Pending Queue Age</span></div>
                      </div>

                      <h3 style={{ margin: '20px 0 8px', fontSize: '15px' }}>Durable Queue Status (live_pending_notices)</h3>
                      {liveObs.notices.queue_by_status === 'not_migrated' ? (
                        <div className="console-alert"><AlertTriangle size={16} /><span>Queue table not migrated (apply migration 0034).</span></div>
                      ) : (
                        <div className="metric-grid">
                          {Object.entries(liveObs.notices.queue_by_status).length === 0 ? (
                            <div className="metric-card"><Clock size={18} /><b>0</b><span>Queue Empty</span></div>
                          ) : Object.entries(liveObs.notices.queue_by_status).map(([st, cnt]) => (
                            <div className="metric-card" key={st}><Send size={18} /><b>{cnt}</b><span>{st}</span></div>
                          ))}
                        </div>
                      )}

                      <h3 style={{ margin: '20px 0 8px', fontSize: '15px' }}>Portal Authorization Governance (live_portal_governance)</h3>
                      {liveObs.portals.governance_by_status === 'not_migrated' ? (
                        <div className="console-alert"><AlertTriangle size={16} /><span>Governance table not migrated (apply migration 0035).</span></div>
                      ) : (
                        <div className="metric-grid">
                          {Object.entries(liveObs.portals.governance_by_status).map(([st, cnt]) => (
                            <div className="metric-card" key={st}><Shield size={18} /><b>{cnt}</b><span>{st}</span></div>
                          ))}
                        </div>
                      )}

                      <h3 style={{ margin: '20px 0 8px', fontSize: '15px' }}>Telegram Delivery &amp; Dispatch Metrics</h3>
                      {liveObs.telegram_delivery.events_by_type === 'not_migrated' ? (
                        <div className="console-alert"><AlertTriangle size={16} /><span>Metrics table not migrated.</span></div>
                      ) : (
                        <div className="metric-grid">
                          {Object.entries(liveObs.telegram_delivery.events_by_type).length === 0 ? (
                            <div className="metric-card"><Activity size={18} /><b>0</b><span>No Delivery Events Yet</span></div>
                          ) : Object.entries(liveObs.telegram_delivery.events_by_type).map(([ev, cnt]) => (
                            <div className="metric-card" key={ev}><Activity size={18} /><b>{cnt}</b><span>{ev}</span></div>
                          ))}
                        </div>
                      )}

                      <h3 style={{ margin: '20px 0 8px', fontSize: '15px' }}>Portals With Active Failures</h3>
                      {liveObs.portals.failed_portals === 'unavailable' ? (
                        <div className="console-alert"><AlertTriangle size={16} /><span>Portal health unavailable.</span></div>
                      ) : (
                        <div className="table-wrap">
                          <table className="console-table">
                            <thead><tr><th>Portal</th><th>Status</th><th>Consecutive Failures</th><th>Last Checked</th><th>Last Error</th></tr></thead>
                            <tbody>
                              {liveObs.portals.failed_portals.length === 0 ? (
                                <tr><td colSpan={5}>No failing portals recorded.</td></tr>
                              ) : liveObs.portals.failed_portals.map(fp => (
                                <tr key={fp.portal_id}>
                                  <td><code>{fp.portal_id}</code></td>
                                  <td>{fp.last_status ?? 'unknown'}</td>
                                  <td>{fp.consecutive_failures}</td>
                                  <td>{fp.last_checked_at ?? 'never'}</td>
                                  <td>{fp.last_error ?? ''}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <h3 style={{ margin: '20px 0 8px', fontSize: '15px' }}>Recent Model A Scheduler Runs</h3>
                      {liveObs.scheduler.recent_runs === 'not_migrated' ? (
                        <div className="console-alert"><AlertTriangle size={16} /><span>Scheduler runs table not migrated.</span></div>
                      ) : (
                        <div className="table-wrap">
                          <table className="console-table">
                            <thead><tr><th>Run ID</th><th>Started</th><th>Status</th><th>Portals (Ok/Fail)</th><th>Discovered / Enqueued</th><th>Dispatched</th><th>Held Unauth</th></tr></thead>
                            <tbody>
                              {liveObs.scheduler.recent_runs.length === 0 ? (
                                <tr><td colSpan={7}>No scheduler runs recorded yet.</td></tr>
                              ) : liveObs.scheduler.recent_runs.map(run => (
                                <tr key={run.run_id}>
                                  <td><code>{run.run_id.slice(0, 14)}</code></td>
                                  <td>{run.started_at}</td>
                                  <td>{run.status}</td>
                                  <td>{run.portals_succeeded} / {run.portals_failed} (sel {run.portals_selected})</td>
                                  <td>{run.notices_discovered} / {run.notices_enqueued}</td>
                                  <td>{run.notices_dispatched}</td>
                                  <td>{run.notices_held_unauthorized}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tab === 'agents' && (
                <div>
                  <div className="row-actions" style={{ marginBottom: '14px', flexWrap: 'wrap' }}>
                    <button type="button" className="nav-console-btn" onClick={() => triggerAction('/api/admin/orchestrator/start')}>Start Staging Orchestrator</button>
                    <button type="button" className="nav-console-btn" onClick={() => triggerAction('/api/admin/orchestrator/pause')}>Pause Orchestrator</button>
                    <button type="button" className="nav-console-btn" onClick={() => triggerAction('/api/admin/orchestrator/resume')}>Resume Orchestrator</button>
                    <button type="button" className="button primary console-btn" onClick={() => triggerAction('/api/admin/orchestrator/synthetic-cycle')}>Run Synthetic Test Cycle</button>
                  </div>

                  {selectedAgent && (
                    <div className="console-alert" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <strong>{selectedAgent.agent_name}</strong> (<code>{selectedAgent.agent_id}</code>): {selectedAgent.role} · Deps: {selectedAgent.dependencies.join(', ') || 'None'} · Last Result: {selectedAgent.last_result ?? 'None'} · Last Error: {selectedAgent.last_error ?? 'None'}
                      </div>
                      <button type="button" className="nav-console-btn" onClick={() => setSelectedAgent(null)}>Close</button>
                    </div>
                  )}

                  <div className="table-wrap">
                    <table className="console-table">
                      <thead><tr><th>Agent ID</th><th>Name</th><th>Health</th><th>Exec Status</th><th>Runs (OK/Fail)</th><th>Last Result</th><th>Actions</th></tr></thead>
                      <tbody>
                        {agents.length === 0 ? (
                          <tr><td colSpan={7}>No agent rows loaded. Connect live backend to register and inspect all 14 agents.</td></tr>
                        ) : agents.map(a => (
                          <tr key={a.agent_id}>
                            <td><code>{a.agent_id}</code></td>
                            <td>{a.agent_name}</td>
                            <td><span className="pill">{a.health_status}</span></td>
                            <td>{a.execution_status}</td>
                            <td>{a.execution_count} ({a.success_count}/{a.failure_count})</td>
                            <td>{a.last_error ?? a.last_result ?? '-'}</td>
                            <td className="row-actions">
                              <button type="button" onClick={() => setSelectedAgent(a)} title="View Details">Details</button>
                              <button type="button" onClick={() => triggerAction(`/api/admin/agents/${a.agent_id}/retry`)} title="Retry"><RefreshCw size={14} /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h3 style={{ marginTop: '20px', fontSize: '14px' }}>Recent Agent Execution History</h3>
                  <div className="table-wrap">
                    <table className="console-table">
                      <thead><tr><th>Agent</th><th>Task</th><th>Status</th><th>Attempt</th><th>Duration</th><th>Summary / Error</th><th>Started</th></tr></thead>
                      <tbody>
                        {executions.length === 0 ? (
                          <tr><td colSpan={7}>No agent executions recorded yet.</td></tr>
                        ) : executions.map(ex => (
                          <tr key={ex.id}>
                            <td><code>{ex.agent_id}</code></td><td>{ex.task_name}</td><td>{ex.status}</td><td>{ex.attempt}</td><td>{ex.duration_ms ?? '-'}ms</td><td>{ex.error_summary ?? ex.result_summary ?? '-'}</td><td>{ex.started_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(tab === 'source_health' || tab === 'registry') && (
                <div>
                  {mode === 'offline_fixture' && (
                    <p role="note" style={{ marginBottom: '10px', fontSize: '12px' }}>
                      <strong>OFFLINE FIXTURE (NOT LIVE)</strong> · FIXTURE_ONLY · OFFLINE_FIXTURE_NOT_LIVE — synthetic rows for layout only; not real official sources and no health or collection is implied.
                    </p>
                  )}
                  <div className="table-wrap">
                  <table className="console-table">
                    <thead><tr><th>ID</th><th>Organization</th><th>Jurisdiction</th><th>Official Domain</th><th>Type / Origin</th><th>Verification</th><th>Collection / Health</th><th>Last Verified</th><th>State</th><th>Actions</th></tr></thead>
                    <tbody>
                      {sources.length === 0 ? (
                        <tr><td colSpan={10}>No source profiles returned from backend.</td></tr>
                      ) : sources.map(s => {
                        const fixture = s.fixture_only === true || mode === 'offline_fixture';
                        const typeLabel = s.is_expansion
                          ? `${s.record_type ?? 'expansion'}${s.parent_authority_id ? ` · parent ${s.parent_authority_id}` : ''} · ${s.origin ?? 'existing'}${s.group ? ` · ${s.group}` : ''}`
                          : fixture
                            ? 'OFFLINE FIXTURE (NOT LIVE) · FIXTURE_ONLY'
                            : 'protected/existing';
                        return (
                        <tr key={s.id}>
                          <td><code>{s.id}</code></td>
                          <td>{s.organization}</td>
                          <td>{s.jurisdiction}</td>
                          <td>{s.official_domain ?? 'UNVERIFIED'}</td>
                          <td>{typeLabel}</td>
                          <td>
                            <span className="pill">{s.verification_status}</span>
                            {s.db_verification_status && s.db_verification_status !== s.verification_status && (
                              <div style={{ fontSize: '11px' }}>DB: {s.db_verification_status}</div>
                            )}
                          </td>
                          <td>
                            <div><strong>{s.display_status ?? (s.enabled === 1 ? 'ENABLED_CONFIG_ONLY' : 'DISABLED')}</strong></div>
                            <div style={{ fontSize: '11px' }}>{s.health_status ?? 'NO_HEALTH_TELEMETRY'} · {s.collection_status ?? 'COLLECTION_BLOCKED'}</div>
                            <div style={{ fontSize: '11px' }}>Rights: {s.rights_approval_status ?? 'not_approved'} · {s.rights_review_status ?? 'pending_independent_review'}</div>
                            {fixture && <div style={{ fontSize: '11px' }}>{s.dashboard_label ?? 'OFFLINE FIXTURE (NOT LIVE)'} · {s.fixture_label ?? 'FIXTURE_ONLY'} · OFFLINE_FIXTURE_NOT_LIVE</div>}
                          </td>
                          <td>{s.last_verified_at ?? 'Never'}</td>
                          <td>{s.enabled === 1 ? 'DB Enabled' : 'Disabled'}</td>
                          <td className="row-actions">
                            <button type="button" onClick={() => triggerAction(`/api/admin/sources/${s.id}/pause`)} title="Pause"><PauseCircle size={14} /></button>
                            <span title="Controlled egress and source rights are not verified">Resume held</span>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}

              {(tab === 'discovered' || tab === 'pending_approval' || tab === 'published') && (
                <div>
                  <p style={{ marginBottom: '12px', fontSize: '13px' }}>
                    Signed human review requires Cloudflare Access. Approval records a pending delivery; live sending remains disabled.
                  </p>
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
                                <button type="button" disabled={mode !== 'connected' || u.verification_status !== 'VERIFICATION_PENDING'} onClick={() => handleSignedReview(u)} title="Review exact text and approve"><CheckCircle2 size={14} /></button>
                                <button type="button" onClick={() => triggerAction(`/api/admin/updates/${u.id}/reject`)} title="Reject"><AlertTriangle size={14} /></button>
                                <button type="button" onClick={() => handleEditSummary(u.id)} title="Edit Summary"><Edit3 size={14} /></button>
                                <button type="button" disabled={mode !== 'connected' || u.verification_status !== 'VERIFIED'} onClick={() => triggerAction(`/api/admin/updates/${u.id}/publish`, { target: 'public', dryRun: true })} title="Preview only; no live message"><Send size={14} /></button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === 'publication_journal' && (
                <div>
                  <p>Unknown means delivery could not be confirmed. Observations are signed human claims, not automated proof; no resend occurs. Showing up to 100 entries with unresolved states first, and up to 200 latest observations.</p>
                  {journalTruncated && <p role="alert">More journal entries exist than this view displays.</p>}
                  {observationsTruncated && <p role="alert">More observations exist than this view displays.</p>}
                  {resolutionsTruncated && <p role="alert">More resolution records exist than this view displays.</p>}
                  {rereviewsTruncated && <p role="alert">More re-reviews exist than this view displays; inspect paged history.</p>}
                  {successorsTruncated && <p role="alert">More successor records exist than this view displays; inspect paged history.</p>}
                  {journalHealth && Object.values(journalHealth).some(Boolean) && <p role="alert">
                    Attention: {[
                      journalHealth.agedPending && 'approved publication pending over 5 minutes',
                      journalHealth.staleSending && 'send in flight over 2 minutes',
                      journalHealth.unknown && 'unknown delivery',
                      journalHealth.rejected && 'rejected delivery',
                    ].filter(Boolean).join(' · ')}. Pending age indicates backlog, not proof of loss; never blindly resend.
                  </p>}
                  <button type="button" className="nav-console-btn" disabled={mode !== 'connected' || loading} onClick={loadJournal}>Load publication journal</button>
                  {historyView && <section><h3>Publication history (paged)</h3><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{historyView}</pre>{historyNext !== null && historyId && <button type="button" disabled={loading} onClick={()=>loadHistory(historyId,historyNext)}>Next history page</button>}</section>}
                  {!journalLoaded ? <p>Journal has not been loaded.</p> : journal.length === 0 ? <p>No journal entries found.</p> : journal.map(item => (
                    <article key={item.id} className="metric-card" style={{marginTop:'12px'}}>
                      <b>{item.title}</b><button type="button" disabled={mode !== 'connected' || loading} onClick={()=>loadHistory(item.id)}>Inspect full history</button><span>State: {item.state} · Outcome: {item.outcome_code ?? 'pending'} · {item.updated_at}</span>
                      {item.cancellation_reason && !successors.some(n=>n.parent_id===item.id) && <button type="button" disabled={mode !== 'connected'||loading} onClick={()=>proposeSuccessor(item)}>Fresh review for one successor</button>}
                      {successorProposals.filter(p=>p.parent_id===item.id).map(p=><div key={p.id}><span>Successor review {p.reviewer_id} · {p.reviewed_at} · evidence {p.evidence_ref}</span>
                        {!successors.some(n=>n.parent_id===item.id) && <button type="button" disabled={mode !== 'connected'||loading} onClick={()=>confirmSuccessor(p)}>Independently authorize successor</button>}</div>)}
                      {successors.filter(n=>n.parent_id===item.id).map(n=><div key={n.id}><span>Successor {n.id}: {n.state} · {n.outcome_code??'no outcome'} · authorized by {n.confirmer_id}{n.cancellation_reason?` · cancelled: ${n.cancellation_reason}`:''}</span>
                        {n.state==='pending' && !n.cancellation_reason && <button type="button" disabled={mode !== 'connected'||loading} onClick={()=>cancelSuccessor(n)}>Permanently cancel successor</button>}</div>)}
                      {item.cancellation_reason && <span role="status">Permanently cancelled: {item.cancellation_reason} · {item.cancelled_by} · {item.cancelled_at}. No reactivation or resend.</span>}
                      {item.state === 'pending' && !item.cancellation_reason && <button type="button" className="nav-console-btn" disabled={mode !== 'connected' || loading} onClick={()=>cancelPending(item)}>Permanently cancel pending intent</button>}
                      <span>Original review: {item.reviewed_at}{item.revoked_at ? ` · revoked ${item.revoked_at}` : ''}; expires after 24 hours.</span>
                      {rereviews.filter(r=>r.publication_id===item.id).map(r=><div key={r.id}><span>Re-review {r.reviewer_id} · {r.reviewed_at} · evidence {r.evidence_ref}{r.revoked_at?` · revoked ${r.revoked_at} by ${r.revoked_by}`:''}</span>
                        {!r.revoked_at && item.state==='pending' && !item.cancellation_reason && <button type="button" disabled={loading || mode !== 'connected'} onClick={()=>revokeRereview(r)}>Revoke re-review</button>}</div>)}
                      {item.state==='pending' && !item.cancellation_reason && <button type="button" disabled={loading || mode !== 'connected'} onClick={()=>rereview(item)}>Re-review expired or revoked text</button>}
                      <span>Reviewed text:</span><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{item.reviewed_text}</pre>
                      <a href={item.source_url} target="_blank" rel="noreferrer">Open official source</a>
                      {observations.filter(o=>o.publication_id===item.id).map(o=><span key={`${o.external_message_id}-${o.observer_id}`}>Human observation: message {o.external_message_id} · {o.observer_id} · {o.observed_at}</span>)}
                      {resolutions.filter(r=>r.publication_id===item.id).map(r=><div key={r.id}>
                        <span>Attested {r.finding} · {r.reason} · evidence {r.evidence_ref} · {r.proposer_id} · {r.proposed_at}{r.external_message_id ? ` · message ${r.external_message_id}` : ''}</span>
                        {r.confirmer_id ? <span> independently confirmed by {r.confirmer_id} · {r.confirmed_at}</span> : r.finding !== 'uncertain' && <button type="button" disabled={mode !== 'connected' || loading} onClick={()=>confirmFinding(r)}>Independently confirm</button>}
                      </div>)}
                      {item.state === 'unknown' && !resolutions.some(r=>r.publication_id===item.id && r.confirmer_id) && <button type="button" disabled={mode !== 'connected' || loading} onClick={()=>proposeFinding(item)}>Propose signed finding</button>}
                      {item.state === 'unknown' && <button type="button" className="nav-console-btn" disabled={mode !== 'connected' || loading} onClick={()=>observeMessage(item)}>Record observation</button>}
                    </article>
                  ))}
                </div>
              )}

              {tab === 'failed_deliveries' && (
                <div>
                  <h3 style={{ fontSize: '14px' }}>Student Channel Deliveries</h3>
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
                  <h3 style={{ marginTop: '20px', fontSize: '14px' }}>Private Monitoring Notifications Log</h3>
                  <div className="table-wrap">
                    <table className="console-table">
                      <thead><tr><th>Type</th><th>Severity</th><th>Destination</th><th>Status</th><th>Msg ID</th><th>Timestamp</th></tr></thead>
                      <tbody>
                        {monitoringLogs.length === 0 ? (
                          <tr><td colSpan={6}>No monitoring notifications recorded.</td></tr>
                        ) : monitoringLogs.map(m => (
                          <tr key={m.id}><td>{m.notification_type}</td><td>{m.severity}</td><td>{m.chat_id}</td><td>{m.status}</td><td>{m.telegram_message_id ?? '-'}</td><td>{m.created_at}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(tab === 'job_queue' || tab === 'scheduler') && (
                <div>
                  <p>Manual tick and replay are unavailable until safe recovery and staging verification are implemented.</p>
                  <div className="table-wrap">
                    <table className="console-table">
                      <thead><tr><th>Job ID</th><th>Type</th><th>Status</th><th>Attempts</th><th>Error Code</th><th>Updated</th></tr></thead>
                      <tbody>
                        {jobs.length === 0 ? (
                          <tr><td colSpan={6}>No jobs recorded.</td></tr>
                        ) : jobs.map(j => (
                          <tr key={j.id}>
                            <td><code>{j.id}</code></td><td>{j.job_type}</td><td>{j.status}</td><td>{j.attempts}/{j.max_attempts}</td><td>{j.error_code ?? '-'}</td><td>{j.updated_at}</td>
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
