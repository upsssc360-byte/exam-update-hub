import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownRight, ArrowRight, BellRing, BookOpen, Check, CircleCheck, ClipboardList, FileCheck2, Globe2, GraduationCap, Layers3, Newspaper, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { OperationsConsole } from './Console';
import './styles.css';

const features = [
  { icon: Newspaper, title: 'Newspaper intelligence', text: 'Exam-relevant stories and thoughtful briefings, built with copyright in mind.', index: '01' },
  { icon: BellRing, title: 'Government job alerts', text: 'Important recruitment notices, brought together from official sources.', index: '02' },
  { icon: FileCheck2, title: 'Admit card updates', text: 'Timely information and direct links to official admit card pages.', index: '03' },
  { icon: ClipboardList, title: 'Result notifications', text: 'Stay informed about results, merit lists and important next steps.', index: '04' },
  { icon: Globe2, title: 'Current affairs', text: 'The stories that matter, distilled for your examination preparation.', index: '05' },
  { icon: BookOpen, title: 'Daily study resources', text: 'A growing home for useful materials, practice and everyday learning.', index: '06' },
];
const steps = [
  { n: '01', title: 'Collect', body: 'Find updates from carefully selected official and authorized sources.' },
  { n: '02', title: 'Verify', body: 'Check source evidence and flag uncertain information for review.' },
  { n: '03', title: 'Classify', body: 'Organize notices and news by type, relevance and urgency.' },
  { n: '04', title: 'Publish', body: 'Share clear, useful updates with students on Telegram.' },
];
const roadmap = [
  ['01', 'Foundation', 'Project architecture & setup'],
  ['02', 'Notification monitoring', 'Official source coverage'],
  ['03', 'Newspaper intelligence', 'Exam-oriented briefings'],
  ['04', 'Telegram automation', 'Thoughtful publishing'],
  ['05', 'Reliability', 'Monitoring & recovery'],
  ['06', 'Education platform', 'Resources & learning'],
];
const technologies = ['GitHub', 'Cloudflare', 'Telegram', 'Google Drive', 'Python', 'TypeScript'];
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
        <div className="hero-actions"><a className="button primary" href="#features">Explore the vision <ArrowRight size={17}/></a><a className="text-link" href="https://github.com/upsssc360-byte/exam-update-hub">Explore the repository <ArrowRight size={15}/></a></div>
        <div className="hero-note"><ShieldCheck size={17}/><span>Built around trusted sources &amp; student-first thinking</span></div>
      </div><div className="hero-visual"><div className="image-frame"><img src="/hero.png" alt="An open book and newspaper on a study desk"/><span className="image-label"><Sparkles size={15}/> MADE FOR YOUR JOURNEY</span></div><div className="visual-caption"><span>INFORMATION WITH PURPOSE</span><ArrowDownRight size={20}/></div></div></div>
      <div className="shell"><div className="status"><span className="status-icon"><Layers3 size={18}/></span><p><strong>Building the foundation.</strong> This project is in development. The features below describe our vision, not a live service.</p><span className="status-phase">PHASE 00</span></div></div></section>
      <section id="features" className="section features"><div className="shell"><div className="section-heading"><div><span className="kicker">WHAT WE'RE BUILDING <i/></span><h2>Everything you need.<br/><em>Nothing you don't.</em></h2></div><p>From the first notification to the final result, our goal is to make important information easier to find and understand.</p></div>
        <div className="feature-grid">{features.map(({icon: Icon, title, text, index}) => <article className="feature-card" key={title}><div className="feature-top"><span className="feature-icon"><Icon size={21}/></span><span className="card-number">{index}</span></div><h3>{title}</h3><p>{text}</p><span className="planned">PLANNED</span></article>)}</div>
        <div className="feature-foot"><span><CircleCheck size={17}/> Designed for clarity, not information overload.</span><a href="#process">See how it works <ArrowRight size={15}/></a></div>
      </div></section>
      <section id="process" className="section process"><div className="shell"><div className="section-heading light"><div><span className="kicker">THE PROCESS <i/></span><h2>From information<br/><em>to insight.</em></h2></div><p>A considered approach to turning scattered updates into useful information for students.</p></div><div className="steps">{steps.map(s=><article className="step" key={s.n}><div className="step-number">{s.n}<ArrowRight size={15}/></div><h3>{s.title}</h3><p>{s.body}</p></article>)}</div><div className="architecture"><div><span className="arch-icon"><Radio size={19}/></span><span><b>A connected system, built with care.</b><small>Our planned architecture keeps evidence and review at the heart of every update.</small></span></div><div className="arch-flow" aria-label="Sources to checks to Telegram"><span>Sources</span><ArrowRight size={14}/><span>Checks</span><ArrowRight size={14}/><span>Telegram</span></div></div></div></section>
      <section id="roadmap" className="section roadmap"><div className="shell"><div className="section-heading"><div><span className="kicker">THE ROAD AHEAD <i/></span><h2>Built step by step.<br/><em>With purpose.</em></h2></div><p>We're starting with a strong foundation and building each part carefully, one phase at a time.</p></div><div className="roadmap-grid">{roadmap.map(([n,title,sub])=><article key={n} className="roadmap-item"><span>{n}</span><div><h3>{title}</h3><p>{sub}</p></div>{n === '01' ? <span className="current">CURRENT</span> : <ArrowDownRight size={18}/>}</article>)}</div></div></section>
      <section className="stack"><div className="shell stack-inner"><div><span className="kicker">THE TOOLKIT <i/></span><h2>Thoughtful technology.<br/><em>Student-first purpose.</em></h2></div><div><p>Designed as a flexible, cost-conscious system using tools chosen for the work they do best.</p><div className="tech-list">{technologies.map(t=><span key={t}><Check size={13}/>{t}</span>)}</div></div></div></section>
      <section className="closing"><div className="shell closing-inner"><div><span className="kicker">THE MISSION <i/></span><h2>Good information can<br/><em>change a student's journey.</em></h2><p>Follow along as we build something useful, one thoughtful step at a time.</p></div><a className="button cream" href="https://github.com/upsssc360-byte/exam-update-hub">View the project <ArrowRight size={17}/></a></div></section>
    </main>}
    <footer><div className="shell footer-main"><a className="brand footer-brand" href="#top"><span className="brand-mark"><GraduationCap size={19}/></span><span><b>EXAM UPDATE HUB</b><small>BY AGRI LEARNING POINT</small></span></a><p>A student-first initiative, powered by Agri Learning Point.</p><a href="https://github.com/upsssc360-byte/exam-update-hub">GitHub repository <ArrowRight size={14}/></a></div><div className="shell footer-bottom"><span>© Agri Learning Point</span><span>Project information page · Features are planned</span><a href="#top">Back to top ↑</a></div></footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
