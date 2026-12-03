import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  FileBarChart2,
  FlaskConical,
  HelpCircle,
  Layers,
  MapPin,
  MessageSquare,
  Play,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useKshetraStore, type ActiveModule, type TestCaseId } from '../../store/useKshetraStore';

const FIVE_STEP_LOOP = [
  {
    step: '01. Sense',
    title: 'Field Reports & Gate Counts',
    detail:
      'Collects multilingual reports (real mic voice capture or simulated WhatsApp/SMS composer) and zone crowd counts—queuing offline when network drops.',
  },
  {
    step: '02. Understand',
    title: 'Translate & Pin on 3D Map',
    detail:
      'Converts Hindi, Odia, Bengali, or English field notes/voice via server-side Gemini (or local fallback) into structured alerts pinned to the exact venue zone.',
  },
  {
    step: '03. Predict',
    title: '5-Minute Surge Forecast',
    detail:
      'Simulates arrival and exit flows with population conservation and <=100% capacity capping to warn coordinators before bottlenecks form.',
  },
  {
    step: '04. Act',
    title: 'Human-Approved Guidance',
    detail:
      'Proposes simulated LED sign & PA relief nudges and safe non-emergency vendor reroutes. Nothing actuates without coordinator approval.',
  },
  {
    step: '05. Learn',
    title: 'After-Action Report & Audit Chain',
    detail:
      'Tests alternate decisions from the same baseline, exports printable/JSON/CSV After-Action Reports, and records every event in a SHA-256 hash chain.',
  },
];

interface ProblemSolutionRow {
  area: string;
  failureAddressed: string;
  paperGap: string;
  kshetraFeature: string;
  actionLabel: string;
  targetModule?: ActiveModule;
  openMobilePwa?: boolean;
  inspectServices?: boolean;
}

const TX_MGT_02_MAPPING: ProblemSolutionRow[] = [
  {
    area: '1. Venue Setup & Readiness',
    failureAddressed: 'Information Gaps',
    paperGap: 'Paper checklists scattered across coordinators hide blocked gates or missing medical water supplies until guests arrive.',
    kshetraFeature: 'Digital Readiness & Pre-Event Checklist linked directly to live vendor delivery completion & gate status.',
    actionLabel: 'Open Readiness Checklist',
    targetModule: 'readiness',
  },
  {
    area: '2. Real-Time Crowd Management',
    failureAddressed: 'Information Gaps & Delayed Response',
    paperGap: 'Verbal crowd estimates miss surging queues between Entry Gate A, Central Plaza, Main Stage, and Exit Gate B.',
    kshetraFeature: '3D Digital Twin (plus 2D fallback) with conserved crowd simulation, <=100% zone caps, 5-minute forecast, and 1-click stage evacuation.',
    actionLabel: 'Inspect Live Twin',
    targetModule: 'command-center',
  },
  {
    area: '3. Vendor Delivery & Gate Logistics',
    failureAddressed: 'Information Gaps & Delayed Response',
    paperGap: 'Vendor trucks get lost or enter restricted zones, delaying medical/water stalls without notifying gate volunteers.',
    kshetraFeature: 'Vendor Delivery Tracker with gate check-in, delayed alerts, auto-completion of readiness tasks, and safe non-emergency lane rerouting.',
    actionLabel: 'Open Vendor Deliveries',
    targetModule: 'vendor-deliveries',
  },
  {
    area: '4. Multilingual Field Intake & Voice',
    failureAddressed: 'Information Gaps',
    paperGap: 'Fragmented WhatsApp/voice notes in Odia, Hindi, Bengali, and English are buried in group chats with no zone pin.',
    kshetraFeature: 'Real browser microphone voice capture + multilingual Virtual WhatsApp/PWA parser with Gemini fallback chain and 3D map pin drop.',
    actionLabel: 'Open Virtual WhatsApp',
    targetModule: 'channels',
  },
  {
    area: '5. Emergency Response & 60s SLA',
    failureAddressed: 'Delayed Incident Response',
    paperGap: 'No structured dispatch timer, clear responder routing, or protected ambulance corridor during dense festivals.',
    kshetraFeature: 'Full 8-state incident lifecycle with 60s SLA countdowns, nearest responder scoring, Mobile Volunteer PWA (offline queue), and locked Emergency Corridor.',
    actionLabel: 'Open Mobile Volunteer PWA',
    openMobilePwa: true,
  },
  {
    area: '6. Human-in-the-Loop Intervention & Safety',
    failureAddressed: 'Delayed Incident Response',
    paperGap: 'Unverified broadcasts can cause panic; coordinators need explicit approval, cooldowns, and emergency stop controls.',
    kshetraFeature: 'Coordinator-approved simulated LED boards & PA captions, 120s per-zone cooldown, and instant Emergency Stop.',
    actionLabel: 'Run What-If Replay Lab',
    targetModule: 'replay',
  },
  {
    area: '7. Post-Event Accountability',
    failureAddressed: 'No Post-Event Accountability',
    paperGap: 'Verbal debriefs leave zero verifiable record of response times, SLA breaches, or who approved overrides.',
    kshetraFeature: 'Printable/JSON/CSV After-Action Report + tamper-evident SHA-256 hash-chained audit ledger + transparent Real vs Simulated service matrix.',
    actionLabel: 'Open After-Action & Audit',
    targetModule: 'reports',
  },
];

interface TestCaseSpec {
  id: TestCaseId;
  badge: string;
  title: string;
  goal: string;
  steps: string[];
  expectedOutcome: string;
}

const INTERACTIVE_TEST_CASES: TestCaseSpec[] = [
  {
    id: 'case_a',
    badge: 'Case A',
    title: 'Close Entry Gate A Test',
    goal: 'Verify closing Entry Gate A immediately stops new people from entering and blocks anyone from walking through Gate A.',
    steps: [
      'Click "Load Case Setup" to focus the 3D camera on Entry Gate A.',
      'In the right panel ("Selected Area Controls"), click "Close Entry Gate".',
      'Watch Entry Gate A lower its barrier ("CLOSED · NO ENTRY"), stop new entries, and keep people out of Gate A.',
    ],
    expectedOutcome: 'Zero 3D people spawn at or walk through closed Entry Gate A.',
  },
  {
    id: 'case_b',
    badge: 'Case B',
    title: 'Main Stage Overflow & Evacuation Test',
    goal: 'Verify Main Stage can stop new entry and walk the crowd out through Central Plaza to Exit Gate B.',
    steps: [
      'Click "Load Case Setup" to focus Main Stage.',
      'In "Selected Area Controls", click "Simulate Full Stage (94%)" or slide Entry Speed up.',
      'Click "Move Crowd Out: Stage -> Plaza -> Exit B" and watch glowing floor arrows guide people out to Exit Gate B.',
    ],
    expectedOutcome: 'Main Stage crowd level drops down toward ~40% while Emergency Lane stays clear for ambulances.',
  },
  {
    id: 'case_c',
    badge: 'Case C',
    title: 'Virtual WhatsApp Report to Volunteer Fix',
    goal: 'Verify EN/HI/OR/BN message or voice parsing, pin drop on the 3D map, 3D volunteer walking, and audit record.',
    steps: [
      'Click "Virtual WhatsApp" in the top bar.',
      'Pick a sample message (EN/HI/OR/BN), record a mic clip, or type your own and click "Send".',
      'Watch the 3D volunteer walk to the map pin and mark the issue fixed, then check "More -> Reports & Audit Log".',
    ],
    expectedOutcome: 'Volunteer visibly walks to the pin on the 3D map and every action is recorded cleanly.',
  },
];

interface TourStop {
  id: number;
  title: string;
  targetName: string;
  whyItMatters: string;
  whatToDo: string;
  positionClass: string;
}

const TOUR_STOPS: TourStop[] = [
  {
    id: 0,
    title: '1 of 5 · Live 3D Venue Twin',
    targetName: 'Center 3D Venue Map',
    whyItMatters:
      'Gives coordinators instant spatial awareness of crowd density, active incidents, vendor zones, and protected emergency lanes.',
    whatToDo:
      'Click any zone in the 3D scene (Gate A, Main Stage, Central Plaza, Vendor Dock) or use the top camera presets to inspect live status.',
    positionClass: 'bottom-24 left-1/2 -translate-x-1/2',
  },
  {
    id: 1,
    title: '2 of 5 · Issues & Volunteers',
    targetName: 'Left Card — Active Issues & Nearby Volunteers',
    whyItMatters:
      'Field helpers report issues via text or mic in Hindi, Odia, Bengali, or English. Quick volunteer dispatch keeps small problems from blocking gates.',
    whatToDo:
      'Click "Virtual WhatsApp" in the top bar to send a sample or voice message, or click "Send Volunteer" on any issue.',
    positionClass: 'top-20 left-4 md:left-[372px]',
  },
  {
    id: 2,
    title: '3 of 5 · Deliveries, WhatsApp & Volunteer PWA',
    targetName: 'Top Bar -> Deliveries, Virtual WhatsApp & More Menu',
    whyItMatters:
      'Unifies vendor gate logistics, multilingual field intake, and offline-capable mobile volunteer workflows in one platform.',
    whatToDo:
      'Open "Deliveries" or "Virtual WhatsApp" at the top, or open "More" for the Volunteer Mobile View.',
    positionClass: 'top-20 right-6',
  },
  {
    id: 3,
    title: '4 of 5 · Selected Area Controls',
    targetName: 'Right Card — Gate & Stage Actions',
    whyItMatters:
      'Lets you close Entry Gate A, stop Stage entry, or evacuate Main Stage out through Central Plaza to Exit Gate B in one click.',
    whatToDo:
      'Select Main Stage on the right card, click "Simulate Full Stage (94%)", then click "Move Crowd Out: Stage -> Plaza -> Exit B".',
    positionClass: 'top-20 right-4 md:right-[372px]',
  },
  {
    id: 4,
    title: '5 of 5 · After-Action Report, Audit Log & Tech Matrix',
    targetName: 'More Menu (Top Right)',
    whyItMatters:
      'Provides printable post-event accountability, SHA-256 ledger verification, and transparent labeling of real vs simulated services.',
    whatToDo:
      'Open "More" at the top right for Reports & Audit Log, What-If Replay, or Tech & Services.',
    positionClass: 'bottom-24 left-1/2 -translate-x-1/2',
  },
];

export const HowItWorksModal: React.FC = () => {
  const open = useKshetraStore((s) => s.howItWorksOpen);
  const setOpen = useKshetraStore((s) => s.setHowItWorksOpen);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const setMobilePreviewOpen = useKshetraStore((s) => s.setMobilePreviewOpen);
  const setInspectorOpen = useKshetraStore((s) => s.setInspectorOpen);
  const startGuidedTour = useKshetraStore((s) => s.startGuidedTour);
  const loadTestCase = useKshetraStore((s) => s.loadTestCase);
  const activeTestCase = useKshetraStore((s) => s.activeTestCase);

  const [tab, setTab] = useState<'problem_solution' | 'guide'>('problem_solution');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const jumpToRowAction = (row: ProblemSolutionRow) => {
    setOpen(false);
    if (row.openMobilePwa) {
      setMobilePreviewOpen(true);
    } else if (row.inspectServices) {
      setInspectorOpen(true, 'services');
    } else if (row.targetModule) {
      setActiveModule(row.targetModule);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Problem to Solution and Interactive Guide"
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[88vh] hud-surface-elevated rounded-2xl flex flex-col overflow-hidden border border-slate-700/80">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-50">
                Problem &rarr; Solution &amp; Interactive Guide (TX-MGT-02)
              </h2>
              <p className="text-xs text-slate-400">
                Unified Odisha Event Operations · Venue Setup, Crowd Safety, Vendor Logistics &amp; Emergency Response
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => startGuidedTour()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Compass className="w-4 h-4 text-cyan-400" />
              <span>5-Stop UI Tour</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Guide and Test Cases"
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Tabs */}
        <div className="px-6 py-2.5 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('problem_solution')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              tab === 'problem_solution'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Problem &rarr; Solution (TX-MGT-02)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('guide')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              tab === 'guide'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-100'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Guide &amp; Test Cases (Cases A/B/C)</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto hud-scroll p-6 space-y-6">
          {tab === 'problem_solution' ? (
            <>
              {/* Problem Statement Summary */}
              <div className="p-4 rounded-xl bg-slate-900/80 border border-cyan-500/30 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    TX-MGT-02 Institutional Event Operations Context
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setInspectorOpen(true, 'services');
                    }}
                    className="text-[11px] font-semibold text-amber-300 hover:underline"
                  >
                    Inspect Real vs Simulated Services Matrix &rarr;
                  </button>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Odisha institutional events—university convocations, state sports meets, Rath Yatra, Mukteshwar Dance Festival, and government summits—traditionally rely on fragmented WhatsApp groups, paper checklists, and verbal coordination. That fragmentation creates <strong className="text-white">information gaps</strong>, <strong className="text-white">delayed incident response</strong>, and <strong className="text-white">no post-event accountability</strong>. Kshetra-Morph unifies all four domains below in real time:
                </p>
              </div>

              {/* 7-Row Mapping Grid */}
              <div className="space-y-2.5">
                {TX_MGT_02_MAPPING.map((row) => (
                  <div
                    key={row.area}
                    className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                  >
                    <div className="md:col-span-3 space-y-1">
                      <div className="text-xs font-semibold text-white">{row.area}</div>
                      <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[10px] font-medium text-amber-200">
                        Fixes: {row.failureAddressed}
                      </span>
                    </div>
                    <div className="md:col-span-4 text-[11px] text-slate-400 leading-snug">
                      <span className="font-semibold text-slate-300">Fragmented Gap: </span>
                      {row.paperGap}
                    </div>
                    <div className="md:col-span-3 text-[11px] text-emerald-100/90 leading-snug">
                      <span className="font-semibold text-emerald-300">Kshetra-Morph: </span>
                      {row.kshetraFeature}
                    </div>
                    <div className="md:col-span-2 flex md:justify-end">
                      <button
                        type="button"
                        onClick={() => jumpToRowAction(row)}
                        className="w-full md:w-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold transition-colors"
                      >
                        <span>{row.actionLabel}</span>
                        <ArrowRight className="w-3 h-3 shrink-0" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* Runnable Test Cases (Case A, B, C) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                    <FlaskConical className="w-4 h-4" />
                    <span>Runnable Verification Test Cases (Click &ldquo;Load Case Setup&rdquo; to Start)</span>
                  </h3>
                  {activeTestCase && (
                    <button
                      type="button"
                      onClick={() => void loadTestCase(null)}
                      className="text-[11px] text-slate-400 hover:text-slate-200 underline"
                    >
                      Clear active case
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {INTERACTIVE_TEST_CASES.map((tc) => {
                    const isRunning = activeTestCase === tc.id;
                    return (
                      <div
                        key={tc.id}
                        className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                          isRunning
                            ? 'bg-cyan-950/30 border-cyan-400/60'
                            : 'bg-slate-900/75 border-slate-800'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-[10px] font-mono font-semibold text-cyan-300">
                              {tc.badge}
                            </span>
                            {isRunning && (
                              <span className="text-[10px] font-mono text-emerald-300">Active Coach</span>
                            )}
                          </div>
                          <div className="text-sm font-semibold text-slate-100 leading-snug">
                            {tc.title}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">{tc.goal}</p>

                          <ol className="space-y-1 pt-1 list-decimal list-inside text-[11px] text-slate-300">
                            {tc.steps.map((stepText, idx) => (
                              <li key={idx} className="leading-snug">
                                {stepText}
                              </li>
                            ))}
                          </ol>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-800/80">
                          <div className="text-[10px] text-emerald-300/90 leading-snug">
                            <span className="font-semibold">Pass Check: </span>
                            {tc.expectedOutcome}
                          </div>
                          <button
                            type="button"
                            onClick={() => void loadTestCase(tc.id)}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Load Case Setup</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* What It Solves */}
              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-cyan-400" />
                  <span>How Kshetra-Morph Works (Plain-English Overview)</span>
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Kshetra-Morph combines a 3D venue digital twin, vendor delivery logistics, real browser mic voice + Virtual WhatsApp reporting (English, Hindi, Odia, Bengali), conserved gate-to-stage crowd movement, and one-click crowd relief—while keeping Emergency Lane strictly clear for ambulances.
                </p>
              </div>

              {/* 5-Step Loop */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  The 5-Step Operational Loop
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
                  {FIVE_STEP_LOOP.map((item) => (
                    <div
                      key={item.step}
                      className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1"
                    >
                      <div className="text-[11px] font-mono font-semibold text-cyan-300">
                        {item.step}
                      </div>
                      <div className="text-xs font-semibold text-slate-100">{item.title}</div>
                      <p className="text-[11px] text-slate-400 leading-snug">{item.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Safety Guarantees */}
              <div className="p-4 rounded-xl bg-emerald-950/25 border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-emerald-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Human-in-the-Loop Safety &amp; Zero-Cost Architecture</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Simulated LED signs, PA captions, and evacuation routes only change when a human coordinator approves (with a 120s per-zone safety pause and an instant Emergency Stop button). Works right away in local Demo Mode with zero paid API keys required.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const ActiveCaseCoachOverlay: React.FC = () => {
  const activeTestCase = useKshetraStore((s) => s.activeTestCase);
  const loadTestCase = useKshetraStore((s) => s.loadTestCase);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const selectedZoneId = useKshetraStore((s) => s.selectedZoneId);
  const surgeLevel = useKshetraStore((s) => s.surgeLevel);
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const setMobilePreviewOpen = useKshetraStore((s) => s.setMobilePreviewOpen);

  if (!activeTestCase) return null;

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const gateA = ws.zones.find((z) => z.id === 'gate-a');
  const gateB = ws.zones.find((z) => z.id === 'gate-b');
  const mainStage = ws.zones.find((z) => z.id === 'main-stage');

  let title = '';
  let steps: { label: string; done: boolean }[] = [];
  let footerAction: React.ReactNode = null;

  if (activeTestCase === 'case_a') {
    const gateClosed = Boolean(gateA && !gateA.gateOpen);
    const inflowZero = Boolean(gateA && !gateA.gateOpen && gateA.entryRatePerMin === 0);
    title = 'Case A · Entry Gate A Closure Check';
    steps = [
      { label: 'Select Entry Gate A', done: selectedZoneId === 'gate-a' || gateClosed },
      { label: 'Click "Close Entry Gate" on right card', done: gateClosed },
      {
        label: `Verify Entry Gate A stopped (${gateA?.entryRatePerMin.toFixed(0) ?? 0} entering)`,
        done: inflowZero,
      },
    ];
  } else if (activeTestCase === 'case_b') {
    const stageEvac = Boolean(mainStage?.stageEvacuating);
    const stageDraining = Boolean(stageEvac && mainStage && mainStage.occupancyPercentage < 75);
    title = 'Case B · Main Stage Evacuation Check';
    steps = [
      { label: 'Main Stage selected', done: selectedZoneId === 'main-stage' || stageEvac },
      {
        label: 'Click "Simulate Full Stage (94%)" or raise Entry Speed',
        done: Boolean(mainStage && mainStage.occupancyPercentage >= 75) || stageEvac,
      },
      { label: 'Click "Move Crowd Out: Stage -> Plaza -> Exit B"', done: stageEvac },
      {
        label: `Watch Stage crowd drop toward 40% (${Math.round(mainStage?.occupancyPercentage ?? 0)}%)`,
        done: stageDraining,
      },
    ];
  } else {
    const reported = ws.auditEvents.some((a) => a.action === 'INCIDENT_REPORTED');
    const assigned = ws.auditEvents.some((a) => a.action === 'INCIDENT_ASSIGNED');
    const resolved = ws.incidents.some(
      (i) => i.status === 'resolved' || i.status === 'closed'
    );
    const audited = ws.auditEvents.some((a) => a.action === 'INCIDENT_STATUS_CHANGED') && activeModule === 'reports';
    title = 'Case C · Virtual WhatsApp to Fixed';
    steps = [
      { label: 'Open Virtual WhatsApp & send a message', done: reported },
      { label: 'Watch volunteer walk to the map pin', done: assigned },
      { label: 'Mark the issue Fixed (Left Card or Mobile View)', done: resolved },
      { label: 'Check Reports & Audit Log in More menu', done: audited },
    ];
    footerAction = (
      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => setMobilePreviewOpen(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-cyan-200"
        >
          <Smartphone className="w-3 h-3" />
          <span>Open Mobile PWA</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveModule('reports')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-emerald-300"
        >
          <FileBarChart2 className="w-3 h-3" />
          <span>Open Audit Ledger</span>
        </button>
      </div>
    );
  }

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <aside
      aria-label={title}
      className="no-print fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[390px] max-w-[calc(100vw-1.5rem)] hud-surface-elevated rounded-xl p-3 border border-cyan-500/45 shadow-2xl space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FlaskConical className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">{title}</span>
          <span className="text-[10px] font-mono text-cyan-300 shrink-0">
            {completedCount}/{steps.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadTestCase(null)}
          aria-label="Close active test case coach"
          className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <ul className="space-y-1">
        {steps.map((st, idx) => (
          <li
            key={idx}
            className={`flex items-center gap-1.5 text-[11px] ${
              st.done ? 'text-emerald-300' : 'text-slate-300'
            }`}
          >
            {st.done ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Circle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span className={st.done ? 'line-through opacity-85' : ''}>{st.label}</span>
          </li>
        ))}
      </ul>

      {footerAction}
    </aside>
  );
};

export const GuidedTourOverlay: React.FC = () => {
  const step = useKshetraStore((s) => s.guidedTourStep);
  const setStep = useKshetraStore((s) => s.setGuidedTourStep);
  const startJudgeDemo = useKshetraStore((s) => s.startJudgeDemo);

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStep(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, setStep]);

  if (step === null) return null;
  const current = TOUR_STOPS[step] ?? TOUR_STOPS[0];

  const StopIcon =
    step === 0
      ? MapPin
      : step === 1
      ? Users
      : step === 2
      ? MessageSquare
      : step === 3
      ? Sliders
      : Sparkles;

  return (
    <div
      role="dialog"
      aria-label={`Guided Tour: ${current.title}`}
      className={`no-print fixed ${current.positionClass} z-50 w-[350px] max-w-[calc(100vw-2rem)] hud-surface-elevated rounded-2xl p-4 border border-cyan-400/60 shadow-2xl space-y-2.5`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 shrink-0">
            <StopIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-mono font-semibold text-cyan-300">
              {current.title}
            </div>
            <div className="text-xs font-semibold text-slate-50 truncate">
              {current.targetName}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setStep(null)}
          aria-label="Close Guided Tour"
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100 shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-[11px] text-slate-300 leading-relaxed">
        <span className="font-semibold text-slate-100">Why it matters: </span>
        {current.whyItMatters}
      </p>
      <p className="text-[11px] text-cyan-100/90 leading-relaxed bg-slate-900/80 border border-slate-800 rounded-lg p-2">
        <span className="font-semibold text-cyan-300">Try it: </span>
        {current.whatToDo}
      </p>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-xs text-slate-200"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-1.5">
          {step === TOUR_STOPS.length - 1 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setStep(null);
                  startJudgeDemo('en');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                <Sparkles className="w-3 h-3" />
                <span>Start 90s Demo</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(null)}
                className="px-3 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
              >
                Finish
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              <span>Next</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
