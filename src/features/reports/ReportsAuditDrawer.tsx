import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileBarChart2,
  Printer,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { buildIsolatedTamperTestDataset, verifyAuditChain } from '../../domain/auditLedger';
import { useKshetraStore } from '../../store/useKshetraStore';

export const ReportsAuditDrawer: React.FC = () => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);

  const [auditFilter, setAuditFilter] = useState('');
  const [verifyNonce, setVerifyNonce] = useState(0);
  const [lastVerifiedCount, setLastVerifiedCount] = useState<number | null>(null);
  const [tamperCheckMsg, setTamperCheckMsg] = useState<string | null>(null);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const auditCheck = useMemo(
    () => verifyAuditChain(ws.auditEvents),
    [ws.auditEvents, verifyNonce]
  );
  const hasNewUnstampedRecords =
    lastVerifiedCount !== null && ws.auditEvents.length > lastVerifiedCount;

  if (activeModule !== 'reports') return null;

  const totalOccupants = ws.zones.reduce((sum, z) => sum + z.currentOccupants, 0);
  const peakZone = [...ws.zones].sort((a, b) => b.occupancyPercentage - a.occupancyPercentage)[0];
  const resolvedCount = ws.incidents.filter(
    (i) => i.status === 'resolved' || i.status === 'closed'
  ).length;
  const breachedCount = ws.incidents.filter((i) => i.slaBreached).length;
  const approvedInterventions = ws.interventions.filter(
    (i) => i.status === 'approved' || i.status === 'modified' || i.status === 'completed'
  ).length;

  const filteredAudit = [...ws.auditEvents]
    .reverse()
    .filter((a) => {
      if (!auditFilter.trim()) return true;
      const q = auditFilter.toLowerCase();
      return (
        a.action.toLowerCase().includes(q) ||
        a.entityType.toLowerCase().includes(q) ||
        a.newState.toLowerCase().includes(q)
      );
    });

  const exportCsv = () => {
    const rows = [
      ['Sequence', 'Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'PreviousState', 'NewState', 'Hash'],
      ...ws.auditEvents.map((e) => [
        String(e.sequence),
        e.timestampIso,
        e.actorId,
        e.actorRole,
        e.action,
        `${e.entityType}:${e.entityId}`,
        e.previousState.replace(/"/g, '""'),
        e.newState.replace(/"/g, '""'),
        e.hash,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kshetra-audit-${ws.event.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Operational Reports and Audit Ledger"
      className="absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      <div className="no-print px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <FileBarChart2 className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Operational Impact &amp; SHA-256 Audit Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Live metrics computed strictly from operational state · Verified hash-chained audit records
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('command-center')}
            aria-label="Close Reports and Audit panel"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-5 space-y-5">
        {/* Summary KPI Grid */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Venue Occupants</div>
            <div className="text-xl font-mono font-bold text-slate-50 mt-0.5">{totalOccupants}</div>
            <div className="text-[11px] text-slate-400">Busiest: {peakZone?.name} ({Math.round(peakZone?.occupancyPercentage ?? 0)}%)</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Total Incidents</div>
            <div className="text-xl font-mono font-bold text-cyan-300 mt-0.5">{ws.incidents.length}</div>
            <div className="text-[11px] text-emerald-300">{resolvedCount} resolved/closed</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">SLA Breaches</div>
            <div className={`text-xl font-mono font-bold mt-0.5 ${breachedCount > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
              {breachedCount}
            </div>
            <div className="text-[11px] text-slate-400">60s Response Timer</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Crowd Relief Actions</div>
            <div className="text-xl font-mono font-bold text-amber-300 mt-0.5">
              {approvedInterventions}
            </div>
            <div className="text-[11px] text-slate-400">{ws.paAnnouncements.length} PA captions</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Audit Chain Status</div>
            <div
              className={`text-sm font-semibold mt-1 inline-flex items-center gap-1.5 ${
                auditCheck.valid ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {auditCheck.valid ? (
                <>
                  <ShieldCheck className="w-4 h-4" /> Verified ({auditCheck.checkedCount})
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4" /> Integrity Broken
                </>
              )}
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
              {hasNewUnstampedRecords
                ? `+${ws.auditEvents.length - (lastVerifiedCount ?? 0)} new since manual check · ${auditCheck.latestHash.slice(0, 12)}…`
                : `${auditCheck.latestHash.slice(0, 18)}…`}
            </div>
          </div>
        </div>

        {/* Audit Chain Verification Banner & Filter */}
        <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle2 className={`w-4 h-4 ${auditCheck.valid ? 'text-emerald-400' : 'text-rose-400'}`} />
              <span className="font-medium text-slate-100">{auditCheck.reason}</span>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const latestCheck = verifyAuditChain(ws.auditEvents);
                  setVerifyNonce((n) => n + 1);
                  setLastVerifiedCount(latestCheck.checkedCount);
                  const { intact, tampered } = buildIsolatedTamperTestDataset(ws.event.id);
                  const okRes = verifyAuditChain(intact);
                  const badRes = verifyAuditChain(tampered);
                  setTamperCheckMsg(
                    `Live chain ${latestCheck.valid ? 'OK' : 'BROKEN'} (${latestCheck.checkedCount} entries) · Sandbox intact=${okRes.valid} · Tamper caught: ${badRes.reason}`
                  );
                }}
                className="px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-[11px] font-semibold text-cyan-200"
              >
                Re-Verify + Tamper Check
              </button>
              <label htmlFor="audit-search-input" className="sr-only">
                Filter audit records
              </label>
              <input
                id="audit-search-input"
                type="text"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="Filter action or entity..."
                className="bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-slate-100"
              />
            </div>
          </div>

          {tamperCheckMsg && (
            <div className="px-3 py-2 rounded-lg bg-slate-950/85 border border-emerald-500/35 text-[11px] font-mono text-emerald-200">
              {tamperCheckMsg}
            </div>
          )}

          <div className="space-y-1.5 max-h-80 overflow-y-auto hud-scroll">
            {filteredAudit.map((entry) => (
              <div
                key={`${entry.id}-${entry.sequence}`}
                className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs flex flex-col md:flex-row md:items-center justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-cyan-300">#{entry.sequence}</span>
                    <span className="font-semibold text-slate-100">{entry.action}</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {entry.entityType}:{entry.entityId}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">
                    {entry.previousState} → {entry.newState}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] font-mono text-slate-400">
                    {new Date(entry.timestampIso).toLocaleTimeString()} · {entry.actorRole}
                  </div>
                  <div className="text-[10px] font-mono text-emerald-400">
                    sha256:{entry.hash.slice(0, 14)}…
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
