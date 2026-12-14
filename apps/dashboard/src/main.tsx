import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownRight, ArrowRight, BellRing, BookOpen, Check, CircleCheck, ClipboardList, FileCheck2, Globe2, GraduationCap, Layers3, Newspaper, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { OperationsConsole } from './Console';
import './styles.css';

const features = [
  { icon: Newspaper, title: 'Morning student digest', text: 'Daily 10-card Hindi + English current affairs from PIB, GNews & Serper with rights gating.', index: '01', badge: 'MODE B ACTIVE' },
  { icon: BellRing, title: 'All-India job alerts', text: 'Automated monitoring across UPSC, SSC, UPPSC, UPSSSC, UPPRPB, IBPS, RRB, NTA & Bihar PSCs.', index: '02', badge: '18+ PORTALS' },
  { icon: FileCheck2, title: 'Admit card & PDF relay', text: 'Direct official notice cards and verified .gov.in PDF attachments delivered to Telegram.', index: '03', badge: 'PDF + CARDS' },
  { icon: ClipboardList, title: 'Result & answer keys', text: 'Verified timelines, deduplicated content hashes, and human-approval gates.', index: '04', badge: 'D1 DEDUPED' },
  { icon: Globe2, title: 'Court & PIB intelligence', text: 'High Court / Supreme Court recruitment case tracking and official PIB updates.', index: '05', badge: 'LIVE WATCH' },
  { icon: BookOpen, title: 'Operations console', text: '14-agent orchestration, D1 outbox queues, audit logs, and Telegram delivery tracking.', index: '06', badge: 'CONSOLE READY' },
];
const steps = [
  { n: '01', title: 'Collect', body: 'All-India portal watchers & PIB/news collectors poll verified public sources.' },
  { n: '02', title: 'Verify & Dedup', body: 'Deduplicate against D1 hashes, extract official PDFs, and run AI/deterministic checks.' },
  { n: '03', title: 'Approve', body: 'Route critical notices through the authenticated Admin Console & monitoring alerts.' },
  { n: '04', title: 'Publish', body: 'Deliver formatted Hindi + English updates & visual cards to @examupdatehub1.' },
];
const roadmap = [
  ['01', 'Foundation & D1 Outbox', 'Schema 0001-0007, idempotency & recovery'],
  ['02', 'Source Intelligence', '38+ verified official profiles & SSRF guards'],
  ['03', 'Multi-Agent Orchestrator', '14 specialized agents & Admin Console'],
  ['04', 'All-India Collectors', '18+ exam portals, court tracker & 10-card digest'],
  ['05', 'CI/CD & Staging Gates', 'Automated tests, Gitleaks & Wrangler staging'],
  ['06', 'Public Scale & Quizzes', 'Scheduled publishing, quiz polls & analytics'],
];
const technologies = ['Cloudflare Workers', 'Cloudflare D1', 'Telegram Bot API', 'GitHub Actions', 'Python & Pillow', 'React & TypeScript'];
function App() {
  const [view, setView] = useState<'landing' | 'console'>('landing');
  return <>
    <header className="header"><div className="shell nav">
      <a className="brand" href="#top" onClick={() => setView('landing')} aria-label="Exam Update Hub home"><span className="brand-mark"><BookOpen size={19} strokeWidth={2}/></span><span><b>EXAM UPDATE HUB</b><small>BY AGRI LEARNING POINT</small></span></a>
      <nav aria-label="Main navigation">
        <a href="#features" onClick={() => setView('landing')}>What we do</a>
        <a href="#process" onClick={() => setView('landing')}>How it works</a>
        <a href="#roadmap" onClick={() => setView('landing')}>Roadmap</a>
      </nav>
      <div className="nav-controls">
        <button type="button" className="nav-console-btn" onClick={() => setView(v => v === 'landing' ? 'console' : 'landing')}>
          {view === 'landing' ? 'Console' : 'Vision'}
        </button>
        <a className="nav-action" href="https://github.com/upsssc360-byte/exam-update-hub">View project <ArrowRight size={15}/></a>
      </div>
    </div></header>
    {view === 'console' ? <main id="top"><OperationsConsole /></main> : <main id="top">
      <section className="hero"><div className="shell hero-inner"><div className="hero-copy">
        <div className="eyebrow"><span className="dot"/> A BETTER WAY TO STAY INFORMED</div>
        <h1>For every exam.<br/><em>For every ambition.</em></h1>
        <p className="hero-subtitle">Right Information. Right Time. Every Student.</p>
        <p className="hero-text">A thoughtfully designed student intelligence hub, bringing exam updates, current affairs and learning resources closer to you.</p>
        <div className="hero-actions"><button type="button" className="button primary" onClick={() => setView('console')}>Open Operations Console <ArrowRight size={17}/></button><a className="text-link" href="#features">Platform capabilities <ArrowRight size={15}/></a></div>
        <div className="hero-note"><ShieldCheck size={17}/><span>Built around trusted sources, D1 outbox reliability &amp; student-first thinking</span></div>
      </div><div className="hero-visual"><div className="image-frame"><img src="/hero.png" alt="An open book and newspaper on a study desk"/><span className="image-label"><Sparkles size={15}/> 14-AGENT INTELLIGENCE</span></div><div className="visual-caption"><span>INFORMATION WITH PURPOSE</span><ArrowDownRight size={20}/></div></div></div>
      <div className="shell"><div className="status"><span className="status-icon"><Layers3 size={18}/></span><p><strong>Central backend &amp; multi-agent platform operational.</strong> 14 agents, D1 migrations 0001–0007, live All-India collectors, and staging CI/CD are wired for controlled activation.</p><span className="status-phase">STAGING READY</span></div></div></section>
      <section id="features" className="section features"><div className="shell"><div className="section-heading"><div><span className="kicker">WHAT WE BUILT <i/></span><h2>Everything you need.<br/><em>Nothing you don't.</em></h2></div><p>From the first recruitment advertisement to the final merit list and daily current affairs, all connected through one verified pipeline.</p></div>
        <div className="feature-grid">{features.map(({icon: Icon, title, text, index, badge}) => <article className="feature-card" key={title}><div className="feature-top"><span className="feature-icon"><Icon size={21}/></span><span className="card-number">{index}</span></div><h3>{title}</h3><p>{text}</p><span className="planned">{badge}</span></article>)}</div>
        <div className="feature-foot"><span><CircleCheck size={17}/> Designed for clarity, not information overload.</span><a href="#process">See how it works <ArrowRight size={15}/></a></div>
      </div></section>
      <section id="process" className="section process"><div className="shell"><div className="section-heading light"><div><span className="kicker">THE PIPELINE <i/></span><h2>From official source<br/><em>to Telegram alert.</em></h2></div><p>An end-to-end architecture connecting official portals, deduplication, AI summaries, and admin oversight.</p></div><div className="steps">{steps.map(s=><article className="step" key={s.n}><div className="step-number">{s.n}<ArrowRight size={15}/></div><h3>{s.title}</h3><p>{s.body}</p></article>)}</div><div className="architecture"><div><span className="arch-icon"><Radio size={19}/></span><span><b>A connected system, built with care.</b><small>Cloudflare Workers, D1 Outbox, Python collectors and Telegram publishing work together seamlessly.</small></span></div><div className="arch-flow" aria-label="Sources to checks to Telegram"><span>Portals</span><ArrowRight size={14}/><span>D1 &amp; AI</span><ArrowRight size={14}/><span>@examupdatehub1</span></div></div></div></section>
      <section id="roadmap" className="section roadmap"><div className="shell"><div className="section-heading"><div><span className="kicker">PLATFORM PHASES <i/></span><h2>Built step by step.<br/><em>Wired end to end.</em></h2></div><p>Phases 01–05 are implemented and tested; Phase 06 activates controlled live scheduling and channel growth.</p></div><div className="roadmap-grid">{roadmap.map(([n,title,sub])=><article key={n} className="roadmap-item"><span>{n}</span><div><h3>{title}</h3><p>{sub}</p></div>{n === '06' ? <span className="current">ACTIVE</span> : <Check size={18}/>}</article>)}</div></div></section>
      <section className="stack"><div className="shell stack-inner"><div><span className="kicker">THE TOOLKIT <i/></span><h2>Thoughtful technology.<br/><em>Student-first purpose.</em></h2></div><div><p>Designed as a cost-conscious serverless and CI-driven system using tools chosen for the work they do best.</p><div className="tech-list">{technologies.map(t=><span key={t}><Check size={13}/>{t}</span>)}</div></div></div></section>
      <section className="closing"><div className="shell closing-inner"><div><span className="kicker">THE MISSION <i/></span><h2>Good information can<br/><em>change a student's journey.</em></h2><p>Join @examupdatehub1 or manage live agents from the Operations Console.</p></div><button type="button" className="button cream" onClick={() => setView('console')}>Open Operations Console <ArrowRight size={17}/></button></div></section>
    </main>}
    <footer><div className="shell footer-main"><a className="brand footer-brand" href="#top"><span className="brand-mark"><GraduationCap size={19}/></span><span><b>EXAM UPDATE HUB</b><small>BY AGRI LEARNING POINT</small></span></a><p>A student-first intelligence platform, powered by Agri Learning Point.</p><a href="https://t.me/examupdatehub1">@examupdatehub1 on Telegram <ArrowRight size={14}/></a></div><div className="shell footer-bottom"><span>© Agri Learning Point</span><span>14-Agent Backend · Operations Console</span><a href="#top">Back to top ↑</a></div></footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
