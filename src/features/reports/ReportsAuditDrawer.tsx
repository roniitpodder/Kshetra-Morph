import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileBarChart2,
  FileJson,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Truck,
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

  const approvedInterventionsList = ws.interventions.filter(
    (i) => i.status === 'approved' || i.status === 'modified' || i.status === 'completed'
  );
  const rejectedOrStoppedInterventions = ws.interventions.filter(
    (i) => i.status === 'rejected' || i.status === 'emergency_stopped'
  );

  const readinessDone = ws.readinessChecklist.filter((r) => r.completed).length;
  const readinessPending = ws.readinessChecklist.length - readinessDone;

  const deliveries = ws.vendorDeliveries ?? [];
  const deliveriesCompleted = deliveries.filter((d) => d.status === 'delivered').length;
  const deliveriesDelayed = deliveries.filter((d) => d.status === 'delayed').length;

  const incidentTimeline = ws.incidents.map((inc) => {
    const createdMs = Date.parse(inc.createdAtIso);
    const ackMs = inc.acknowledgedAtIso ? Date.parse(inc.acknowledgedAtIso) : null;
    const resMs = inc.resolvedAtIso ? Date.parse(inc.resolvedAtIso) : null;
    return {
      id: inc.id,
      title: inc.title,
      zone: inc.locationReference,
      status: inc.status,
      slaBreached: inc.slaBreached,
      ackSec: ackMs !== null ? Math.max(0, Math.round((ackMs - createdMs) / 1000)) : null,
      resSec: resMs !== null ? Math.max(0, Math.round((resMs - createdMs) / 1000)) : null,
      createdAtIso: inc.createdAtIso,
      aiSource: inc.modelUsed ?? inc.aiSource,
    };
  });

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
    a.download = `kshetra-after-action-audit-${ws.event.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportAfterActionJson = () => {
    const report = {
      generatedAtIso: new Date().toISOString(),
      event: {
        id: ws.event.id,
        name: ws.event.name,
        venue: ws.event.venueName,
        city: ws.event.city,
        dateLabel: ws.event.dateLabel,
      },
      venueSetupReadiness: {
        completed: readinessDone,
        total: ws.readinessChecklist.length,
        pending: readinessPending,
      },
      crowdPeakMetrics: {
        currentTotalOccupants: totalOccupants,
        peakZoneName: peakZone?.name ?? null,
        peakZoneOccupancyPct: Number((peakZone?.occupancyPercentage ?? 0).toFixed(1)),
        zones: ws.zones.map((z) => ({
          id: z.id,
          name: z.name,
          occupants: z.currentOccupants,
          capacity: z.configuredCapacity,
          occupancyPct: Number(z.occupancyPercentage.toFixed(1)),
        })),
      },
      vendorDeliveryPunctuality: {
        total: deliveries.length,
        delivered: deliveriesCompleted,
        delayed: deliveriesDelayed,
        items: deliveries.map((d) => ({
          id: d.id,
          vendorName: d.vendorName,
          itemSummary: d.itemSummary,
          status: d.status,
          originZoneId: d.originZoneId,
          destinationZoneId: d.destinationZoneId,
          scheduledArrivalIso: d.scheduledArrivalIso,
          actualArrivalIso: d.actualArrivalIso ?? null,
          assignedRouteIds: d.assignedRouteIds,
        })),
      },
      incidentResponseTimeline: incidentTimeline,
      coordinatorInterventions: {
        approvedCount: approvedInterventionsList.length,
        rejectedOrStoppedCount: rejectedOrStoppedInterventions.length,
        entries: ws.interventions.map((i) => ({
          id: i.id,
          zoneName: i.zoneName,
          status: i.status,
          recommendedAction: i.recommendedAction,
          approvedBy: i.approvedByLabel ?? i.approvedByUid ?? null,
          approvedAtIso: i.approvedByUid || i.approvedByLabel ? i.updatedAtIso : null,
        })),
      },
      auditChainVerification: {
        valid: auditCheck.valid,
        checkedCount: auditCheck.checkedCount,
        latestHash: auditCheck.latestHash,
        reason: auditCheck.reason,
      },
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kshetra-after-action-${ws.event.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Operational Reports and Audit Ledger"
      className="absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      <div className="no-print px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <FileBarChart2 className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              After-Action Report &amp; SHA-256 Audit Ledger
            </h2>
            <p className="text-xs text-slate-400">
              Post-event accountability report computed from operational state · Verified hash-chained audit records
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportAfterActionJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-xs font-semibold text-cyan-200"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Download JSON</span>
          </button>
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
            <div className="text-[11px] text-slate-400">
              Peak: {peakZone?.name} ({Math.round(peakZone?.occupancyPercentage ?? 0)}%)
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Incidents &amp; SLA</div>
            <div className="text-xl font-mono font-bold text-cyan-300 mt-0.5">
              {resolvedCount}/{ws.incidents.length}
            </div>
            <div className={`text-[11px] ${breachedCount > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
              {breachedCount} SLA breach(es) (60s)
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Vendor Punctuality</div>
            <div className="text-xl font-mono font-bold text-amber-300 mt-0.5">
              {deliveriesCompleted}/{deliveries.length}
            </div>
            <div className="text-[11px] text-slate-400">{deliveriesDelayed} delayed</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
            <div className="text-[11px] text-slate-400">Interventions</div>
            <div className="text-xl font-mono font-bold text-emerald-300 mt-0.5">
              {approvedInterventionsList.length}
            </div>
            <div className="text-[11px] text-slate-400">
              {rejectedOrStoppedInterventions.length} rejected/stopped
            </div>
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

        {/* Post-Event After-Action Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Incident Timeline & SLA Breaches */}
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-cyan-400" />
                <span>Incident Timeline &amp; SLA Performance</span>
              </span>
              <span className="text-[10px] text-slate-400">
                Setup Ready: {readinessDone}/{ws.readinessChecklist.length} ({readinessPending} pending)
              </span>
            </div>
            {incidentTimeline.length === 0 ? (
              <p className="text-[11px] text-slate-400">No incidents recorded in this session yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto hud-scroll">
                {incidentTimeline.map((row) => (
                  <div
                    key={row.id}
                    className="p-2 rounded-lg bg-slate-950/75 border border-slate-800 text-[11px] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">{row.title}</div>
                      <div className="text-[10px] text-slate-400">
                        {row.zone} · {row.status} · {row.aiSource}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-[10px]">
                      <div className={row.slaBreached ? 'text-rose-300' : 'text-emerald-300'}>
                        {row.slaBreached ? 'SLA BREACH' : 'SLA OK'}
                      </div>
                      <div className="text-slate-400">
                        Ack: {row.ackSec !== null ? `${row.ackSec}s` : '—'} · Res: {row.resSec !== null ? `${row.resSec}s` : '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Vendor Delivery & Coordinator Decision Summary */}
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-amber-400" />
                <span>Vendor Punctuality &amp; Coordinator Decisions</span>
              </span>
              <span className="text-[10px] text-slate-400">
                {approvedInterventionsList.length} approved · {rejectedOrStoppedInterventions.length} halted
              </span>
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto hud-scroll">
              {deliveries.map((d) => (
                <div
                  key={d.id}
                  className="p-2 rounded-lg bg-slate-950/75 border border-slate-800 text-[11px] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate">{d.itemSummary}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {d.vendorName} · {d.originZoneId} &rarr; {d.destinationZoneId}
                      {d.receivedBy ? ` · Signed: ${d.receivedBy}` : ` · ETA ${d.etaMinutes}m`}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase shrink-0 ${
                      d.status === 'delivered'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : d.status === 'delayed'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-cyan-500/15 text-cyan-300'
                    }`}
                  >
                    {d.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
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
                    {entry.previousState} &rarr; {entry.newState}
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

