import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownRight, ArrowRight, BellRing, BookOpen, Check, CircleCheck, ClipboardList, FileCheck2, Globe2, GraduationCap, Layers3, Newspaper, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { OperationsConsole } from './Console';
import './styles.css';

const features = [
  { icon: Newspaper, title: 'Student current affairs', text: 'A planned original digest focused on topics useful for examinations.', index: '01', badge: 'PLANNED' },
  { icon: BellRing, title: 'Exam notifications', text: 'A planned review workflow for updates from verified official sources.', index: '02', badge: 'IN DEVELOPMENT' },
  { icon: FileCheck2, title: 'Official notices', text: 'Aiming to link students to original notices rather than unverified copies.', index: '03', badge: 'PLANNED' },
  { icon: ClipboardList, title: 'Results & answer keys', text: 'A proposed way to track relevant official announcements after review.', index: '04', badge: 'PLANNED' },
  { icon: Globe2, title: 'Source verification', text: 'Source ownership, access terms and update accuracy require independent checks.', index: '05', badge: 'IN DEVELOPMENT' },
  { icon: BookOpen, title: 'Responsible delivery', text: 'Duplicate prevention, human approval and delivery recovery are being developed.', index: '06', badge: 'IN DEVELOPMENT' },
];
const steps = [
  { n: '01', title: 'Collect', body: 'Identify relevant updates from independently reviewed official sources.' },
  { n: '02', title: 'Verify', body: 'Check source ownership, accuracy and changes before an update is considered.' },
  { n: '03', title: 'Review', body: 'A human reviewer checks the exact message and its official link.' },
  { n: '04', title: 'Deliver', body: 'The planned system records delivery and flags uncertain outcomes for review.' },
];
const roadmap = [
  ['01', 'Foundation', 'Database, audit and reliability components'],
  ['02', 'Source verification', 'Review official sources and access terms'],
  ['03', 'Human review', 'Connect authenticated review and approval'],
  ['04', 'Safe delivery', 'Test queue, deduplication and recovery'],
  ['05', 'Staging validation', 'Verify resources, permissions and costs'],
  ['06', 'Controlled launch', 'Activate only after checks are complete'],
];
const technologies = ['Cloudflare Workers', 'Cloudflare D1', 'Telegram Bot API', 'GitHub Actions', 'Python & Pillow', 'React & TypeScript'];
function App() {
  const [view, setView] = useState<'landing' | 'console'>(window.location.pathname === '/admin' ? 'console' : 'landing');
  return <>
    <header className="header"><div className="shell nav">
      <a className="brand" href="#top" onClick={() => setView('landing')} aria-label="Exam Update Hub home"><span className="brand-mark"><BookOpen size={19} strokeWidth={2}/></span><span><b>EXAM UPDATE HUB</b><small>BY AGRI LEARNING POINT</small></span></a>
      <nav aria-label="Main navigation">
        <a href="#features" onClick={() => setView('landing')}>What we do</a>
        <a href="#process" onClick={() => setView('landing')}>How it works</a>
        <a href="#roadmap" onClick={() => setView('landing')}>Roadmap</a>
      </nav>
      <div className="nav-controls">
        <a className="nav-action" href="https://github.com/upsssc360-byte/exam-update-hub">View project <ArrowRight size={15}/></a>
      </div>
    </div></header>
    {view === 'console' ? <main id="top"><OperationsConsole /></main> : <main id="top">
      <section className="hero"><div className="shell hero-inner"><div className="hero-copy">
        <div className="eyebrow"><span className="dot"/> A BETTER WAY TO STAY INFORMED</div>
        <h1>For every exam.<br/><em>For every ambition.</em></h1>
        <p className="hero-subtitle">Right Information. Right Time. Every Student.</p>
        <p className="hero-text">A thoughtfully designed student intelligence hub, bringing exam updates, current affairs and learning resources closer to you.</p>
        <div className="hero-actions"><a className="button primary" href="https://t.me/examupdatehubindia">View Telegram channel <ArrowRight size={17}/></a><a className="text-link" href="#features">Explore the vision <ArrowRight size={15}/></a></div>
        <div className="hero-note"><ShieldCheck size={17}/><span>Designed for reliable information and student-first thinking</span></div>
      </div><div className="hero-visual"><div className="image-frame"><img src="/hero.png" alt="An open book and newspaper on a study desk"/><span className="image-label"><Sparkles size={15}/> STUDENT-FIRST INFORMATION</span></div><div className="visual-caption"><span>INFORMATION WITH PURPOSE</span><ArrowDownRight size={20}/></div></div></div>
      <div className="shell"><div className="status"><span className="status-icon"><Layers3 size={18}/></span><p><strong>Automation is in development.</strong> Source checks, human review and delivery safeguards are being tested before activation.</p><span className="status-phase">IN DEVELOPMENT</span></div></div></section>
      <section id="features" className="section features"><div className="shell"><div className="section-heading"><div><span className="kicker">WHAT WE ARE BUILDING <i/></span><h2>Everything you need.<br/><em>Nothing you don't.</em></h2></div><p>From the first recruitment advertisement to the final merit list and daily current affairs, with a focus on official information and careful review.</p></div>
        <div className="feature-grid">{features.map(({icon: Icon, title, text, index, badge}) => <article className="feature-card" key={title}><div className="feature-top"><span className="feature-icon"><Icon size={21}/></span><span className="card-number">{index}</span></div><h3>{title}</h3><p>{text}</p><span className="planned">{badge}</span></article>)}</div>
        <div className="feature-foot"><span><CircleCheck size={17}/> Designed for clarity, not information overload.</span><a href="#process">See how it works <ArrowRight size={15}/></a></div>
      </div></section>
      <section id="process" className="section process"><div className="shell"><div className="section-heading light"><div><span className="kicker">THE PLANNED PROCESS <i/></span><h2>From official source<br/><em>to Telegram alert.</em></h2></div><p>The intended process, from a reviewed source to a student-friendly update.</p></div><div className="steps">{steps.map(s=><article className="step" key={s.n}><div className="step-number">{s.n}<ArrowRight size={15}/></div><h3>{s.title}</h3><p>{s.body}</p></article>)}</div><div className="architecture"><div><span className="arch-icon"><Radio size={19}/></span><span><b>A connected system, built with care.</b><small>The components are being developed and tested in stages.</small></span></div><div className="arch-flow" aria-label="Sources to checks to Telegram"><span>Portals</span><ArrowRight size={14}/><span>Review</span><ArrowRight size={14}/><span>@examupdatehubindia</span></div></div></div></section>
      <section id="roadmap" className="section roadmap"><div className="shell"><div className="section-heading"><div><span className="kicker">DEVELOPMENT ROADMAP <i/></span><h2>Built step by step.<br/><em>Reviewed at every step.</em></h2></div><p>These steps describe the planned route to a controlled launch; they are not live-service guarantees.</p></div><div className="roadmap-grid">{roadmap.map(([n,title,sub])=><article key={n} className="roadmap-item"><span>{n}</span><div><h3>{title}</h3><p>{sub}</p></div><span className="current">PLANNED</span></article>)}</div></div></section>
      <section className="stack"><div className="shell stack-inner"><div><span className="kicker">THE TOOLKIT <i/></span><h2>Thoughtful technology.<br/><em>Student-first purpose.</em></h2></div><div><p>Designed as a cost-conscious serverless and CI-driven system using tools chosen for the work they do best.</p><div className="tech-list">{technologies.map(t=><span key={t}><Check size={13}/>{t}</span>)}</div></div></div></section>
      <section className="closing"><div className="shell closing-inner"><div><span className="kicker">THE MISSION <i/></span><h2>Good information can<br/><em>change a student's journey.</em></h2><p>Follow the project and visit the Telegram channel for existing updates.</p></div><a className="button cream" href="https://t.me/examupdatehubindia">View Telegram channel <ArrowRight size={17}/></a></div></section>
    </main>}
    <footer><div className="shell footer-main"><a className="brand footer-brand" href="#top"><span className="brand-mark"><GraduationCap size={19}/></span><span><b>EXAM UPDATE HUB</b><small>BY AGRI LEARNING POINT</small></span></a><p>A student-first intelligence platform, powered by Agri Learning Point.</p><a href="https://t.me/examupdatehubindia">@examupdatehubindia on Telegram <ArrowRight size={14}/></a></div><div className="shell footer-bottom"><span>© Agri Learning Point</span><span>An independent student information project</span><a href="#top">Back to top ↑</a></div></footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
