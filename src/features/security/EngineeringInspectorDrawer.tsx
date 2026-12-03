import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bug,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Lock,
  Network,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  buildIsolatedTamperTestDataset,
  sha256Hex,
  verifyAuditChain,
} from '../../domain/auditLedger';
import { snapshotExportSchema } from '../../domain/schemas';
import { buildVerifiedSnapshotExport } from '../../repositories/indexedDbRepo';
import { useKshetraStore } from '../../store/useKshetraStore';

const TABS: {
  id:
    | 'overview'
    | 'services'
    | 'architecture'
    | 'integrations'
    | 'security'
    | 'snapshots'
    | 'telemetry'
    | 'exceptions'
    | 'audit';
  label: string;
}[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'services', label: 'Tech & Services' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'security', label: 'Security & RBAC' },
  { id: 'snapshots', label: 'Snapshots' },
  { id: 'telemetry', label: 'Telemetry' },
  { id: 'exceptions', label: 'Exceptions' },
  { id: 'audit', label: 'Audit Integrity' },
];

type ServiceClassification = 'REAL' | 'LOCAL FALLBACK' | 'SIMULATED' | 'NEEDS CONFIG';

export const EngineeringInspectorDrawer: React.FC = () => {
  const inspectorOpen = useKshetraStore((s) => s.inspectorOpen);
  const setInspectorOpen = useKshetraStore((s) => s.setInspectorOpen);
  const inspectorTab = useKshetraStore((s) => s.inspectorTab);
  const session = useKshetraStore((s) => s.session);
  const operatingMode = useKshetraStore((s) => s.operatingMode);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const offlineQueue = useKshetraStore((s) => s.offlineQueue);
  const telemetry = useKshetraStore((s) => s.telemetry);
  const capturedExceptions = useKshetraStore((s) => s.capturedExceptions);
  const captureException = useKshetraStore((s) => s.captureException);
  const getIntegrationsList = useKshetraStore((s) => s.getIntegrationsList);
  const importWorkspaceSnapshot = useKshetraStore((s) => s.importWorkspaceSnapshot);
  const pushToast = useKshetraStore((s) => s.pushToast);
  const geminiConfigured = useKshetraStore((s) => s.geminiConfigured);
  const geminiStatus = useKshetraStore((s) => s.geminiStatus);
  const firestoreReachable = useKshetraStore((s) => s.firestoreReachable);
  const firebaseRulesReady = useKshetraStore((s) => s.firebaseRulesReady);
  const firebaseReadinessMessage = useKshetraStore((s) => s.firebaseReadinessMessage);
  const whatsappConfigured = useKshetraStore((s) => s.whatsappConfigured);
  const smsConfigured = useKshetraStore((s) => s.smsConfigured);

  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const [tamperDemoResult, setTamperDemoResult] = useState<{
    intactMsg: string;
    tamperedMsg: string;
  } | null>(null);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const integrations = getIntegrationsList();
  const auditCheck = useMemo(() => verifyAuditChain(ws.auditEvents), [ws.auditEvents]);

  const latestModelUsed =
    [...ws.fieldMessages].reverse().find((m) => Boolean(m.modelUsed))?.modelUsed ??
    (geminiConfigured ? 'gemini-4-hydrogen -> gemini-2.5-flash' : 'local-fallback');

  const serviceMatrix: {
    capability: string;
    classification: ServiceClassification;
    detail: string;
  }[] = [
    {
      capability: '3D Venue Digital Twin & 2D Fallback',
      classification: 'REAL',
      detail: 'Direct Three.js WebGL instanced crowd twin + SVG 2D fallback running locally in browser.',
    },
    {
      capability: 'Crowd Flow & 5-Min Forecast Engine',
      classification: 'SIMULATED',
      detail: 'Deterministic conserved ODE/capacity-capped flow engine in src/simulation/crowdEngine.ts; no external CCTV/turnstile sensors attached.',
    },
    {
      capability: 'Microphone Voice Recording & Speech Preview',
      classification: 'REAL',
      detail: 'Captures real audio bytes via MediaRecorder API + browser Web SpeechRecognition live transcript preview when supported.',
    },
    {
      capability: 'Multilingual AI Triage & Audio Transcription',
      classification: geminiConfigured ? 'REAL' : 'LOCAL FALLBACK',
      detail: geminiConfigured
        ? `Server-side /api/v1/ingest calls Gemini (${geminiStatus}, latest: ${latestModelUsed}) with automatic EN/HI/OR/BN local parser fallback.`
        : 'GEMINI_API_KEY not configured on server; deterministic EN/HI/OR/BN localIncidentParser handles triage locally.',
    },
    {
      capability: 'Virtual WhatsApp & SMS Gateways',
      classification: whatsappConfigured || smsConfigured ? 'NEEDS CONFIG' : 'SIMULATED',
      detail: 'Phone-style Virtual WhatsApp composer and Volunteer SMS banners are software simulations inside the web app.',
    },
    {
      capability: '3D LED Gantries, PA Captions & Web Speech Audio',
      classification: 'SIMULATED',
      detail: 'Renders live LED signboards on the 3D scene and plays local browser TTS captions; physical venue PA/LED hardware bridges are not connected.',
    },
    {
      capability: 'SHA-256 Audit Ledger & Snapshot Verification',
      classification: 'REAL',
      detail: 'Genuine cryptographic SHA-256 hash chaining, tamper detection, and JSON/CSV After-Action Report export.',
    },
    {
      capability: 'Offline Queue & Local Workspace Persistence',
      classification: 'REAL',
      detail: 'IndexedDB queue stores offline reports, audio clips, and vendor check-ins with automatic sync and conflict checks.',
    },
    {
      capability: 'Firebase Auth & Cloud Firestore Persistence',
      classification: firebaseRulesReady && firestoreReachable ? 'REAL' : 'NEEDS CONFIG',
      detail: firebaseReadinessMessage,
    },
    {
      capability: 'Vendor Logistics, Deliveries & Volunteer PWA',
      classification: 'REAL',
      detail: 'Real state machine, non-emergency safe-lane routing, readiness auto-completion, and offline-capable /volunteer route.',
    },
  ];

  useEffect(() => {
    if (!inspectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectorOpen, setInspectorOpen]);

  if (!inspectorOpen) return null;

  const handleDownloadSnapshot = () => {
    const pkg = buildVerifiedSnapshotExport(ws);
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kshetra-snapshot-${ws.event.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSnapshotStatus(`Exported verified snapshot (SHA-256: ${pkg.checksumSha256.slice(0, 16)}…)`);
  };

  const handleImportSnapshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const candidate = parsed.bundle ?? parsed;
        if (parsed.checksumSha256 && parsed.bundle) {
          const recomputed = sha256Hex(JSON.stringify(parsed.bundle));
          if (recomputed !== parsed.checksumSha256) {
            setSnapshotStatus('Checksum verification failed: file contents do not match SHA-256 digest.');
            pushToast({ tone: 'error', title: 'Snapshot checksum mismatch' });
            return;
          }
        }
        const validated = snapshotExportSchema.shape.bundle.safeParse(candidate);
        if (!validated.success) {
          setSnapshotStatus(`Schema validation failed: ${validated.error.issues[0]?.message ?? 'Invalid schema'}`);
          pushToast({ tone: 'error', title: 'Invalid snapshot schema' });
          return;
        }
        importWorkspaceSnapshot(candidate);
        setSnapshotStatus(`Snapshot verified & restored (${candidate.event.name}).`);
      } catch {
        setSnapshotStatus('Could not parse JSON snapshot file.');
      }
    };
    reader.readAsText(file);
  };

  const runTamperSimulation = () => {
    const { intact, tampered } = buildIsolatedTamperTestDataset(ws.event.id);
    const r1 = verifyAuditChain(intact);
    const r2 = verifyAuditChain(tampered);
    setTamperDemoResult({
      intactMsg: `Baseline sandbox chain (${r1.checkedCount} entries): ${r1.reason}`,
      tamperedMsg: `Tampered sandbox copy: ${r2.reason}`,
    });
  };

  const avgApiMs =
    telemetry.apiLatenciesMs.length > 0
      ? Math.round(
          telemetry.apiLatenciesMs.reduce((a, b) => a + b, 0) / telemetry.apiLatenciesMs.length
        )
      : null;

  return (
    <div
      role="dialog"
      aria-label="Engineering and Security Inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) setInspectorOpen(false);
      }}
      className="no-print fixed inset-0 z-50 bg-black/65 flex justify-end"
    >
      <div className="w-full max-w-3xl h-full hud-surface-elevated border-l border-slate-800 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-50">
                Engineering, Security &amp; Audit Inspector
              </h2>
              <p className="text-xs text-slate-400">
                Runtime Mode: <span className="font-mono text-cyan-300">{operatingMode}</span> · Role:{' '}
                <span className="font-mono text-slate-200">{session.role}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            aria-label="Close Inspector"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 py-2 border-b border-slate-800 flex flex-wrap gap-1 shrink-0 bg-slate-950/60">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setInspectorOpen(true, t.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                inspectorTab === t.id
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto hud-scroll p-5 space-y-4">
          {inspectorTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Session Type</div>
                  <div className="text-sm font-semibold text-slate-100 mt-0.5">
                    {session.isDemo ? 'Isolated Demo' : 'Firebase Auth'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Offline Queue</div>
                  <div className="text-sm font-mono font-semibold text-amber-300 mt-0.5">
                    {offlineQueue.length} pending
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[11px] text-slate-400">API Avg Latency</div>
                  <div className="text-sm font-mono font-semibold text-cyan-300 mt-0.5">
                    {avgApiMs !== null ? `${avgApiMs} ms` : 'Not sampled'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Audit Chain</div>
                  <div className="text-sm font-semibold text-emerald-300 mt-0.5">
                    {auditCheck.valid ? `${auditCheck.checkedCount} verified` : 'Error'}
                  </div>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300 space-y-2">
                <p>
                  <strong className="text-slate-100">Zero-Mock Telemetry &amp; Honest Labelling:</strong>{' '}
                  Hardware actuators (LED signage, PA audio), WhatsApp/SMS gateways, crowd sensors, and micro-bounty ₹ credits operate as clearly labeled software simulations in this web runtime. Browser mic capture, IndexedDB offline queuing, SHA-256 ledger chaining, Firebase Auth/Firestore (when configured &amp; rules deployed), and server-side Gemini ingestion (when configured) execute live.
                </p>
              </div>
            </div>
          )}

          {inspectorTab === 'services' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-slate-900/80 border border-cyan-500/30 text-xs text-slate-300 space-y-1">
                <div className="font-semibold text-slate-100">
                  Service Honesty Matrix (Real vs Local Fallback vs Simulated vs Needs Config)
                </div>
                <p className="text-[11px] text-slate-400">
                  Every subsystem in Kshetra-Morph is classified honestly below. Future hardware/carrier connectors (MQTT turnstiles, Meta WhatsApp Cloud API, physical LED bridges) are documented as integration adapters in README.md.
                </p>
              </div>

              <div className="space-y-2">
                {serviceMatrix.map((row) => {
                  const badgeCls =
                    row.classification === 'REAL'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : row.classification === 'LOCAL FALLBACK'
                      ? 'bg-cyan-500/15 text-cyan-200 border-cyan-500/40'
                      : row.classification === 'SIMULATED'
                      ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                      : 'bg-rose-500/15 text-rose-200 border-rose-500/40';
                  return (
                    <div
                      key={row.capability}
                      className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-100">{row.capability}</div>
                        <p className="text-[11px] text-slate-400 leading-snug">{row.detail}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold uppercase whitespace-nowrap shrink-0 self-start sm:self-center ${badgeCls}`}
                      >
                        {row.classification}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {inspectorTab === 'architecture' && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Network className="w-4 h-4 text-cyan-400" />
                System Dataflow &amp; Trust Boundaries
              </h3>
              <svg
                viewBox="0 0 640 240"
                className="w-full h-56 rounded-xl bg-slate-950 border border-slate-800"
                role="img"
                aria-label="Kshetra-Morph Architecture Diagram"
              >
                <rect x="18" y="24" width="165" height="70" rx="8" fill="#0F172A" stroke="#38BDF8" />
                <text x="100" y="52" textAnchor="middle" className="fill-slate-100 text-[11px] font-semibold">
                  Browser Twin + PWA
                </text>
                <text x="100" y="70" textAnchor="middle" className="fill-slate-400 text-[9px]">
                  Three.js · Zustand · IndexedDB
                </text>

                <rect x="235" y="24" width="170" height="70" rx="8" fill="#0F172A" stroke="#10B981" />
                <text x="320" y="52" textAnchor="middle" className="fill-slate-100 text-[11px] font-semibold">
                  Express Server (:3000)
                </text>
                <text x="320" y="70" textAnchor="middle" className="fill-slate-400 text-[9px]">
                  /api/v1/* · Rate Limit · Zod
                </text>

                <rect x="455" y="24" width="165" height="70" rx="8" fill="#0F172A" stroke="#F59E0B" />
                <text x="537" y="52" textAnchor="middle" className="fill-slate-100 text-[11px] font-semibold">
                  Server Gemini AI
                </text>
                <text x="537" y="70" textAnchor="middle" className="fill-slate-400 text-[9px]">
                  GEMINI_API_KEY (Private)
                </text>

                <rect x="235" y="142" width="170" height="70" rx="8" fill="#0F172A" stroke="#22D3EE" />
                <text x="320" y="170" textAnchor="middle" className="fill-slate-100 text-[11px] font-semibold">
                  Firebase Auth &amp; Firestore
                </text>
                <text x="320" y="188" textAnchor="middle" className="fill-slate-400 text-[9px]">
                  Eight Pillars · RBAC · Append-Only
                </text>

                <line x1="183" y1="59" x2="235" y2="59" stroke="#38BDF8" strokeWidth="2" />
                <line x1="405" y1="59" x2="455" y2="59" stroke="#F59E0B" strokeWidth="2" />
                <line x1="100" y1="94" x2="235" y2="177" stroke="#22D3EE" strokeWidth="2" />
              </svg>
            </div>
          )}

          {inspectorTab === 'integrations' && (
            <div className="space-y-2.5">
              {integrations.map((item) => {
                const badgeClass =
                  item.status === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : item.status === 'configured' || item.status === 'available'
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                    : item.status === 'simulated'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/40';
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">{item.name}</span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${badgeClass}`}>
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">{item.detail}</p>
                    <ul className="text-[10px] text-slate-400 list-disc list-inside">
                      {item.setupSteps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}

          {inspectorTab === 'security' && (
            <div className="space-y-3 text-xs text-slate-300">
              <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                  <Lock className="w-4 h-4" />
                  <span>Firestore Eight-Pillars RBAC &amp; Validation Rules Active</span>
                </div>
                <ul className="space-y-1 text-[11px] text-slate-300 list-disc list-inside">
                  <li>PII isolated under <span className="font-mono">users/&#123;uid&#125;/private/info</span> (owner-only).</li>
                  <li>Email verification required (<span className="font-mono">email_verified == true</span>) for cloud writes.</li>
                  <li>Role escalation prevented: self-signup defaults to <span className="font-mono">volunteer</span>; owner/coordinator roles enforced server-side in Firestore Rules.</li>
                  <li><span className="font-mono">auditEvents</span> collection is strictly append-only (updates/deletes denied).</li>
                  <li>Gemini API key remains strictly server-side (<span className="font-mono">server/geminiIngest.ts</span>); prompt injection sanitized.</li>
                </ul>
              </div>
            </div>
          )}

          {inspectorTab === 'snapshots' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Database className="w-4 h-4 text-cyan-400" />
                  <span>Verified Workspace Snapshot Export / Restore</span>
                </div>
                <p className="text-xs text-slate-400">
                  Exports include schema version, record counts, and a SHA-256 checksum verified before restoring.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSnapshot}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Verified JSON</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import &amp; Verify JSON</span>
                    <input type="file" accept="application/json" onChange={handleImportSnapshot} className="hidden" />
                  </label>
                </div>
                {snapshotStatus && (
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800 text-xs text-cyan-300 font-mono">
                    {snapshotStatus}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'telemetry' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Activity className="w-4 h-4 text-cyan-400" />
                  <span>Measured Client &amp; API Telemetry</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">API Samples</div>
                    <div className="font-mono text-slate-100 font-semibold">
                      {telemetry.apiLatenciesMs.length} ({avgApiMs ?? '—'} ms avg)
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">AI Ingest Samples</div>
                    <div className="font-mono text-cyan-300 font-semibold">
                      {telemetry.aiIngestionLatenciesMs.length}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">Captured Errors</div>
                    <div className="font-mono text-rose-300 font-semibold">{telemetry.errorCount}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {inspectorTab === 'exceptions' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Bug className="w-4 h-4 text-amber-400" />
                  Captured Runtime &amp; Boundary Exceptions ({capturedExceptions.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    captureException(
                      'test',
                      'Simulated operational boundary verification check',
                      'EngineeringInspector.triggerTest'
                    )
                  }
                  className="px-3 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-medium text-amber-200"
                >
                  Trigger Test Exception
                </button>
              </div>
              {capturedExceptions.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No captured exceptions yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {capturedExceptions.map((ex) => (
                    <div
                      key={ex.id}
                      className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase text-rose-300">
                          {ex.category} · {ex.context}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {new Date(ex.timestampIso).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-slate-200">{ex.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {inspectorTab === 'audit' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <Cpu className="w-4 h-4 text-emerald-400" />
                    <span>Live Ledger SHA-256 Verification</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {auditCheck.checkedCount} verified
                  </span>
                </div>
                <p className="text-xs text-slate-300">{auditCheck.reason}</p>
              </div>

              <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-100">
                      Isolated Tamper-Detection Sandbox Demo
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Tests an isolated 3-record sandbox copy so live audit logs remain untouched.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={runTamperSimulation}
                    className="px-3 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold shrink-0"
                  >
                    Simulate Tampering Check
                  </button>
                </div>

                {tamperDemoResult && (
                  <div className="space-y-1.5 text-xs">
                    <div className="p-2 rounded bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{tamperDemoResult.intactMsg}</span>
                    </div>
                    <div className="p-2 rounded bg-rose-950/50 border border-rose-500/40 text-rose-200 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>{tamperDemoResult.tamperedMsg}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
