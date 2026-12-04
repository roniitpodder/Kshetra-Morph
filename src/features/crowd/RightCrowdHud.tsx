import React, { useState } from 'react';
import {
  ArrowRightCircle,
  ChevronLeft,
  ChevronRight,
  DoorClosed,
  DoorOpen,
  Monitor,
  MoveRight,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { getDisplayForZone } from '../../domain/ledSignage';
import { classifyOccupancyBand, formatPlainCrowdStatus } from '../../simulation/crowdEngine';
import { useKshetraStore } from '../../store/useKshetraStore';

export const RightCrowdHud: React.FC = () => {
  const rightHudOpen = useKshetraStore((s) => s.rightHudOpen);
  const setRightHudOpen = useKshetraStore((s) => s.setRightHudOpen);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const selectedZoneId = useKshetraStore((s) => s.selectedZoneId);
  const setSelectedZoneId = useKshetraStore((s) => s.setSelectedZoneId);

  const simRunning = useKshetraStore((s) => s.simRunning);
  const setSimRunning = useKshetraStore((s) => s.setSimRunning);
  const simSpeed = useKshetraStore((s) => s.simSpeed);
  const setSimSpeed = useKshetraStore((s) => s.setSimSpeed);
  const surgeLevel = useKshetraStore((s) => s.surgeLevel);
  const setSurgeLevel = useKshetraStore((s) => s.setSurgeLevel);
  const resetDemoScenario = useKshetraStore((s) => s.resetDemoScenario);
  const toggleGateOpen = useKshetraStore((s) => s.toggleGateOpen);
  const toggleZoneRestrictionOverride = useKshetraStore((s) => s.toggleZoneRestrictionOverride);
  const updateLedDisplayMessage = useKshetraStore((s) => s.updateLedDisplayMessage);
  const toggleStageEntryClosed = useKshetraStore((s) => s.toggleStageEntryClosed);
  const toggleStageEvacuation = useKshetraStore((s) => s.toggleStageEvacuation);
  const toggleFoodStallsRelocated = useKshetraStore((s) => s.toggleFoodStallsRelocated);
  const updateZoneOccupancyManual = useKshetraStore((s) => s.updateZoneOccupancyManual);

  const approveInterventionAction = useKshetraStore((s) => s.approveInterventionAction);
  const rejectInterventionAction = useKshetraStore((s) => s.rejectInterventionAction);
  const emergencyStopInterventionAction = useKshetraStore((s) => s.emergencyStopInterventionAction);
  const triggerCrowdReliefOption = useKshetraStore((s) => s.triggerCrowdReliefOption);

  const [ledDraft, setLedDraft] = useState('');

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const zone = ws.zones.find((z) => z.id === selectedZoneId) ?? ws.zones[0];
  const band = classifyOccupancyBand(
    zone.occupancyPercentage,
    ws.event.warningThresholdPct,
    ws.event.interventionThresholdPct
  );

  const isIncidentLocked = Boolean(zone.incidentRestricted && !zone.restrictionOverridden);
  const isGateClosed = Boolean(zone.isGate && !zone.gateOpen);
  const isGateAAutoSuspended = Boolean(zone.id === 'gate-a' && zone.autoEntrySuspended && zone.gateOpen);
  const isOverCapacity = zone.occupancyPercentage > 100;
  const gateBZone = ws.zones.find((z) => z.id === 'gate-b');
  const gateAZone = ws.zones.find((z) => z.id === 'gate-a');
  const connectedRouteQueues = ws.routes
    .filter((r) => (r.fromZoneId === zone.id || r.toZoneId === zone.id) && (r.waitingQueue ?? 0) > 0);
  const totalConnectedWaiting = connectedRouteQueues.reduce((sum, r) => sum + (r.waitingQueue ?? 0), 0);

  const plainStatus = isIncidentLocked
    ? 'Restricted Until Fixed'
    : isGateClosed
      ? 'Closed — Nobody Entering'
      : isOverCapacity
        ? `OVER CAPACITY (${zone.occupancyPercentage.toFixed(1)}%)`
        : isGateAAutoSuspended
          ? 'Auto-Suspended (Exit Protection)'
          : zone.id === 'gate-b' && zone.congestionRisk && zone.congestionRisk !== 'normal'
            ? `Exit ${zone.congestionRisk.toUpperCase()} (${zone.occupancyPercentage.toFixed(1)}%)`
            : formatPlainCrowdStatus(
              zone.occupancyPercentage,
              ws.event.warningThresholdPct,
              ws.event.interventionThresholdPct
            );

  const barColor =
    isIncidentLocked || isGateClosed || isOverCapacity
      ? 'bg-rose-500'
      : isGateAAutoSuspended
        ? 'bg-amber-400'
        : zone.id === 'gate-b' && zone.congestionRisk === 'critical'
          ? 'bg-rose-500'
          : zone.id === 'gate-b' && (zone.congestionRisk === 'high' || zone.congestionRisk === 'elevated')
            ? 'bg-amber-400'
            : band === 'intervention_review'
              ? 'bg-rose-500'
              : band === 'warning'
                ? 'bg-amber-400'
                : 'bg-emerald-400';

  const statusPillClass =
    isIncidentLocked || isGateClosed || isOverCapacity
      ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
      : isGateAAutoSuspended
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
        : zone.id === 'gate-b' && zone.congestionRisk === 'critical'
          ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
          : zone.id === 'gate-b' && (zone.congestionRisk === 'high' || zone.congestionRisk === 'elevated')
            ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
            : band === 'intervention_review'
              ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
              : band === 'warning'
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50';

  const stageEvacActive = Boolean(ws.zones.find((z) => z.id === 'main-stage')?.stageEvacuating);
  const activeGateBIntervention = ws.interventions.find(
    (i) =>
      (i.status === 'approved' || i.status === 'modified') &&
      i.zoneId === zone.id &&
      i.targetZoneId !== 'emergency-corridor' &&
      i.actuationProgressPct < 100
  );
  const activeCorridorIntervention = ws.interventions.find(
    (i) =>
      (i.status === 'approved' || i.status === 'modified') &&
      (i.zoneId === zone.id || (zone.id === 'central-plaza' && i.targetZoneId === 'emergency-corridor')) &&
      i.targetZoneId === 'emergency-corridor' &&
      i.actuationProgressPct < 100
  );
  const activeInterventionsForZone = [activeGateBIntervention, activeCorridorIntervention].filter(Boolean) as typeof ws.interventions;

  const proposedForSelected = ws.interventions.filter(
    (i) =>
      i.status === 'proposed' &&
      i.zoneId === zone.id
  );
  const fallbackProposed = ws.interventions.find(
    (i) => i.status === 'proposed'
  );
  const pendingIntervention = proposedForSelected[0] ?? fallbackProposed;

  const targetReliefZoneId = pendingIntervention?.zoneId ?? (zone.id === 'main-stage' || zone.id === 'central-plaza' ? zone.id : undefined);
  const pendingInterventionsForCard = ws.interventions.filter(
    (i) => i.status === 'proposed' && (i.zoneId === targetReliefZoneId || (!targetReliefZoneId && i.id === pendingIntervention?.id))
  );
  const pendingGateBOption = pendingInterventionsForCard.find(
    (i) => i.targetZoneId !== 'emergency-corridor'
  );
  const pendingCorridorOption = pendingInterventionsForCard.find(
    (i) => i.targetZoneId === 'emergency-corridor'
  );
  const emergencyCorridorActive = ws.interventions.some(
    (i) =>
      (i.status === 'approved' || i.status === 'modified') &&
      i.targetZoneId === 'emergency-corridor' &&
      i.actuationProgressPct < 100
  );

  const handleApproveGateB = () => {
    if (pendingGateBOption) {
      approveInterventionAction(pendingGateBOption.id);
    } else if (pendingIntervention?.zoneId === 'main-stage' || pendingIntervention?.zoneId === 'central-plaza') {
      triggerCrowdReliefOption(pendingIntervention.zoneId, 'gate-b');
    } else if (zone.id === 'main-stage' || zone.id === 'central-plaza') {
      triggerCrowdReliefOption(zone.id, 'gate-b');
    }
  };

  const handleApproveCorridor = () => {
    if (pendingCorridorOption) {
      approveInterventionAction(pendingCorridorOption.id);
    } else if (pendingIntervention?.zoneId === 'main-stage' || pendingIntervention?.zoneId === 'central-plaza') {
      triggerCrowdReliefOption(pendingIntervention.zoneId, 'emergency-corridor');
    } else if (zone.id === 'main-stage' || zone.id === 'central-plaza') {
      triggerCrowdReliefOption(zone.id, 'emergency-corridor');
    }
  };

  const handleDismissPrompt = () => {
    for (const item of pendingInterventionsForCard) {
      rejectInterventionAction(item.id);
    }
    if (pendingInterventionsForCard.length === 0 && pendingIntervention) {
      rejectInterventionAction(pendingIntervention.id);
    }
  };

  const zoneLed = getDisplayForZone(ws.ledDisplays, zone.id);
  const ledDotColor =
    zoneLed?.tone === 'crimson'
      ? 'bg-rose-500 animate-pulse'
      : zoneLed?.tone === 'amber'
        ? 'bg-amber-400'
        : zoneLed?.tone === 'cyan'
          ? 'bg-cyan-400'
          : 'bg-emerald-400';
  const ledBorderClass =
    zoneLed?.tone === 'crimson'
      ? 'border-rose-500/60 bg-rose-950/35'
      : zoneLed?.tone === 'amber'
        ? 'border-amber-400/50 bg-amber-950/25'
        : zoneLed?.tone === 'cyan'
          ? 'border-cyan-400/50 bg-cyan-950/25'
          : 'border-emerald-400/45 bg-emerald-950/25';

  const handleApplyLedDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledDraft.trim()) return;
    updateLedDisplayMessage(zone.id, ledDraft.trim(), 'cyan');
    setLedDraft('');
  };

  if (!rightHudOpen) {
    return (
      <div className="no-print fixed right-3 top-[88px] z-50 pointer-events-auto max-w-[calc(50%-18px)]">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              useKshetraStore.getState().setLeftHudOpen(false);
            }
            setRightHudOpen(true);
          }}
          aria-label="Open Selected Area Controls"
          className="hud-surface max-w-full rounded-2xl px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-100 hover:border-white/30 inline-flex items-center gap-1.5 sm:gap-2"
        >
          <ChevronLeft className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="truncate">
            {zone.name}: {zone.id === 'gate-b' ? zone.occupancyPercentage.toFixed(1) : Math.round(zone.occupancyPercentage)}%
          </span>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Selected Area Controls"
      className="no-print fixed right-3 top-[88px] bottom-14 z-50 w-[calc(100%-24px)] md:w-[320px] hud-surface rounded-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Selected Area Controls
          </h2>
          <p className="text-xs text-slate-300">Click any area on the 3D map or pick below</p>
        </div>
        <button
          type="button"
          onClick={() => setRightHudOpen(false)}
          aria-label="Hide Selected Area Controls"
          className="p-1.5 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-3.5 space-y-3">
        {/* Area Picker */}
        <div className="space-y-2.5">
          <div>
            <label htmlFor="hud-zone-select" className="sr-only">
              Selected Area
            </label>
            <select
              id="hud-zone-select"
              value={zone.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedZoneId(nextId);
                const triggerCameraPreset = useKshetraStore.getState().triggerCameraPreset;
                if (nextId === 'gate-a') triggerCameraPreset('gate_a');
                else if (nextId === 'gate-b') triggerCameraPreset('gate_b');
                else if (nextId === 'main-stage') triggerCameraPreset('main_stage');
                else if (nextId === 'central-plaza') triggerCameraPreset('central_plaza');
                else if (nextId === 'emergency-corridor') triggerCameraPreset('emergency_corridor');
                else triggerCameraPreset('isometric');
              }}
              className="w-full bg-slate-950/80 border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-cyan-400"
            >
              {ws.zones.map((z) => (
                <option key={z.id} value={z.id} className="bg-slate-900 text-white">
                  {z.name} ({z.id === 'gate-b' ? z.occupancyPercentage.toFixed(1) : Math.round(z.occupancyPercentage)}%)
                </option>
              ))}
            </select>
          </div>

          {/* Occupancy Progress Bar + Plain Status */}
          <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                {zone.id === 'gate-b' ? 'Crossing Exit Gate B' : 'How Full It Is'}
              </span>
              <span className="text-xs font-bold text-white tabular-nums">
                {zone.currentOccupants} / {zone.configuredCapacity} people ({zone.occupancyPercentage.toFixed(1)}%)
              </span>
            </div>

            <div className="h-2.5 rounded-full bg-slate-950/80 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                style={{ width: `${Math.min(100, Math.max(3, zone.occupancyPercentage))}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${statusPillClass}`}
              >
                {plainStatus}
              </span>
              <span
                title="Crowd flow in this demo runs in the local browser physics engine; real venues plug in gate/camera counters."
                className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${zone.dataQuality === 'stale'
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/40'
                  : zone.dataSource === 'synthetic_simulation'
                    ? 'bg-slate-900/70 text-slate-300 border-white/15'
                    : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40'
                  }`}
              >
                {zone.dataQuality === 'stale'
                  ? 'Stale reading'
                  : zone.dataSource === 'synthetic_simulation'
                    ? 'Simulated flow'
                    : zone.dataSource === 'volunteer_headcount'
                      ? 'Volunteer count'
                      : 'Manual count'}
              </span>
            </div>

            {isOverCapacity && (
              <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-[11px] font-semibold text-rose-100">
                OVER CAPACITY (&gt;100%): Inbound crowd transfers are blocked until occupancy drops below capacity.
              </div>
            )}

            {(zone.externalWaitingQueue ?? 0) > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-medium text-amber-100">
                ~{Math.round(zone.externalWaitingQueue ?? 0)} visitors waiting outside {zone.id === 'gate-a' ? 'Entry Gate A' : 'this gate'}
              </div>
            )}

            {totalConnectedWaiting > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-100 space-y-0.5">
                <div className="font-medium">
                  Route Queue: ~{Math.round(totalConnectedWaiting)} people waiting on connected walkways
                </div>
                {connectedRouteQueues.slice(0, 2).map((r) => (
                  <div key={r.id} className="text-[10px] text-amber-200/90">
                    • {r.name}: {Math.round(r.waitingQueue ?? 0)} queued
                  </div>
                ))}
              </div>
            )}

            {isGateAAutoSuspended && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-100 leading-snug">
                New arrivals paused automatically to protect Exit Gate B. Will auto-restore once exit clears.
              </div>
            )}

            <p className="text-[11px] text-slate-300 leading-snug">{zone.forecastRationale}</p>
          </div>

          {/* Live Exit Monitoring (Gate B) */}
          {zone.id === 'gate-b' && (
            <div className="p-3 rounded-xl bg-slate-950/65 border border-cyan-400/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-cyan-200">
                  Live Exit Monitoring (Exit-Only)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${zone.congestionRisk === 'critical'
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                    : zone.congestionRisk === 'high' || zone.congestionRisk === 'elevated'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                      : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                    }`}
                >
                  Risk: {zone.congestionRisk ?? 'normal'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Crossing / Cap</div>
                  <div className="font-mono font-bold text-white tabular-nums">
                    {zone.currentOccupants} / {zone.configuredCapacity} ({zone.occupancyPercentage.toFixed(1)}%)
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Last Tick Exits</div>
                  <div className="font-mono font-bold text-emerald-300 tabular-nums">
                    {zone.lastStepDepartures ?? 0} departed
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Rolling Exit Rate</div>
                  <div className="font-mono font-bold text-cyan-300 tabular-nums">
                    {Math.round(zone.rollingExitThroughputPerMin ?? 0)} / min
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Total Exited</div>
                  <div className="font-mono font-bold text-white tabular-nums">
                    {zone.cumulativeDepartedCount ?? 0} people
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Upstream Queue</div>
                  <div className="font-mono font-bold text-amber-300 tabular-nums">
                    {Math.round(zone.upstreamWaitingQueue ?? 0)} waiting
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Incoming Flow</div>
                  <div className="font-mono font-bold text-slate-100 tabular-nums">
                    {Math.round(zone.incomingInternalFlowPerMin ?? 0)} / min
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Exit Utilization</div>
                  <div className="font-mono font-bold text-cyan-200 tabular-nums">
                    {(zone.throughputUtilizationPct ?? 0).toFixed(1)}%
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-slate-400">Queue Clearance</div>
                  <div className="font-mono font-bold text-slate-100 tabular-nums">
                    {zone.estimatedQueueClearanceMin !== null &&
                      zone.estimatedQueueClearanceMin !== undefined
                      ? `${zone.estimatedQueueClearanceMin} min`
                      : 'Inflow ≥ Out'}
                  </div>
                </div>
              </div>

              <div className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] space-y-1">
                <div className="flex items-center justify-between text-slate-200">
                  <span>Plaza Release Rate</span>
                  <span className="font-mono font-semibold text-cyan-300">
                    {zone.upstreamReleaseRatePct ?? 100}% ({zone.regulationStatus ?? 'normal'})
                  </span>
                </div>
                {gateAZone?.autoEntrySuspended && (
                  <div className="text-amber-300 font-medium">
                    Entry Gate A auto-suspended until Gate B clears.
                  </div>
                )}
                {(zone.congestionReasons ?? []).slice(0, 2).map((reason, idx) => (
                  <div key={idx} className="text-slate-300 leading-snug">
                    • {reason}
                  </div>
                ))}
              </div>

              <p className="text-[10px] text-slate-400 leading-snug">
                Simulation Data — Real-world live monitoring requires a validated people-counting data source.
              </p>
            </div>
          )}

          {/* Upstream Regulation Link when inspecting Central Plaza or Main Stage */}
          {(zone.id === 'central-plaza' || zone.id === 'main-stage') &&
            gateBZone &&
            (gateBZone.regulationStatus === 'metering' || gateBZone.regulationStatus === 'suspended') && (
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-200">
                  <span>Upstream Exit Regulation Active</span>
                  <span className="font-mono">{gateBZone.upstreamReleaseRatePct ?? 100}%</span>
                </div>
                <p className="text-[11px] text-slate-200 leading-snug">
                  Flow toward Exit Gate B ({gateBZone.occupancyPercentage.toFixed(1)}%) is being metered safely.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedZoneId('gate-b');
                    useKshetraStore.getState().triggerCameraPreset('gate_b');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-[11px] font-semibold text-cyan-200"
                >
                  Inspect Live Gate B Exit Telemetry
                </button>
              </div>
            )}

          {/* Active Incident Auto-Restriction Banner + 1-Click Coordinator Override */}
          {zone.incidentRestricted && (
            <div
              className={`p-3 rounded-xl border space-y-2 ${zone.restrictionOverridden
                ? 'bg-amber-500/15 border-amber-400/45'
                : 'bg-rose-500/15 border-rose-400/50'
                }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                  <ShieldAlert
                    className={`w-4 h-4 ${zone.restrictionOverridden ? 'text-amber-300' : 'text-rose-300'
                      }`}
                  />
                  <span>
                    {zone.restrictionOverridden
                      ? 'Kept Open (Coordinator Override)'
                      : 'Restricted Until Fixed'}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-slate-200 leading-snug">
                {zone.restrictionOverridden
                  ? 'Visitors may walk carefully while the volunteer team repairs the reported issue.'
                  : 'Hazard barrier active in 3D. New crowd flow is blocked until the issue is marked fixed.'}
              </p>
              <button
                type="button"
                onClick={() => toggleZoneRestrictionOverride(zone.id)}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${zone.restrictionOverridden
                  ? 'bg-rose-500 hover:bg-rose-400 border-rose-400 text-white'
                  : 'bg-slate-900/90 hover:bg-slate-800 border-white/20 text-slate-100'
                  }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {zone.restrictionOverridden
                    ? 'Restore Closure Until Fixed'
                    : 'Keep Open / Override Closure'}
                </span>
              </button>
            </div>
          )}

          {/* Plain-English 1-Click Action Buttons for Selected Area */}
          <div className="space-y-2">
            {zone.id === 'gate-a' && (
              <button
                type="button"
                onClick={() => toggleGateOpen('gate-a')}
                className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${zone.gateOpen
                  ? 'bg-rose-500 hover:bg-rose-400 border-rose-400 text-white'
                  : 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950'
                  }`}
              >
                {zone.gateOpen ? (
                  <>
                    <DoorClosed className="w-4 h-4" />
                    <span>Close Entry Gate</span>
                  </>
                ) : (
                  <>
                    <DoorOpen className="w-4 h-4" />
                    <span>Open Entry Gate</span>
                  </>
                )}
              </button>
            )}

            {zone.id === 'gate-b' && (
              <button
                type="button"
                onClick={() => toggleGateOpen('gate-b')}
                className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${zone.gateOpen
                  ? 'bg-slate-800 hover:bg-slate-700 border-white/15 text-slate-100'
                  : 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950'
                  }`}
              >
                {zone.gateOpen ? (
                  <>
                    <DoorClosed className="w-4 h-4" />
                    <span>Close Exit Gate B</span>
                  </>
                ) : (
                  <>
                    <DoorOpen className="w-4 h-4" />
                    <span>Open Exit Gate B</span>
                  </>
                )}
              </button>
            )}

            {zone.id === 'main-stage' && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => toggleStageEntryClosed()}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${zone.stageEntryClosed
                    ? 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 border-white/15 text-white'
                    }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>{zone.stageEntryClosed ? 'Allow Stage Entry' : 'Stop Stage Entry'}</span>
                </button>

                {/* Option 1: Gate B Outflow */}
                <button
                  type="button"
                  onClick={() => {
                    if (zone.stageEvacuating) {
                      toggleStageEvacuation();
                    } else {
                      triggerCrowdReliefOption('main-stage', 'gate-b');
                    }
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${zone.stageEvacuating
                    ? 'bg-rose-500 hover:bg-rose-400 border-rose-400 text-white'
                    : 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950'
                    }`}
                >
                  <MoveRight className="w-4 h-4 shrink-0" />
                  <span>
                    {zone.stageEvacuating
                      ? 'Stop Moving Crowd Out (Gate B)'
                      : 'Option 1: Move Crowd Out -> Exit Gate B'}
                  </span>
                </button>

                {/* Option 2: Move Crowd to Emergency Corridor */}
                <button
                  type="button"
                  onClick={() => {
                    const activeCorridor = ws.interventions.find(
                      (i) => (i.status === 'approved' || i.status === 'modified') && i.targetZoneId === 'emergency-corridor' && i.zoneId === 'main-stage'
                    );
                    if (activeCorridor) {
                      emergencyStopInterventionAction(activeCorridor.id);
                    } else {
                      triggerCrowdReliefOption('main-stage', 'emergency-corridor');
                    }
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${emergencyCorridorActive
                    ? 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950'
                    : 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-slate-950'
                    }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {emergencyCorridorActive
                      ? 'Stop Emergency Corridor Diversion'
                      : 'Option 2: Move Crowd to Emergency Corridor'}
                  </span>
                </button>

                {zone.occupancyPercentage < 85 && !zone.stageEvacuating && (
                  <button
                    type="button"
                    onClick={() =>
                      updateZoneOccupancyManual(
                        'main-stage',
                        Math.round(zone.configuredCapacity * 0.94),
                        'manual_update'
                      )
                    }
                    className="w-full px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200"
                  >
                    Simulate Full Stage (94%)
                  </button>
                )}
              </div>
            )}

            {zone.id === 'central-plaza' && (
              <div className="space-y-2">
                {/* Option 1: Move Crowd Out -> Exit Gate B */}
                <button
                  type="button"
                  onClick={() => {
                    if (activeGateBIntervention) {
                      emergencyStopInterventionAction(activeGateBIntervention.id);
                    } else {
                      triggerCrowdReliefOption('central-plaza', 'gate-b');
                    }
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                    activeGateBIntervention
                      ? 'bg-rose-500 hover:bg-rose-400 border-rose-400 text-white'
                      : 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950'
                  }`}
                >
                  <ArrowRightCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {activeGateBIntervention
                      ? 'Stop Moving Crowd Out (Gate B)'
                      : 'Option 1: Move Crowd Out \u2192 Exit Gate B'}
                  </span>
                </button>

                {/* Option 2: Move Crowd to Emergency Corridor */}
                <button
                  type="button"
                  onClick={() => {
                    const activeCorridor = ws.interventions.find(
                      (i) => (i.status === 'approved' || i.status === 'modified') && i.targetZoneId === 'emergency-corridor'
                    );
                    if (activeCorridor) {
                      emergencyStopInterventionAction(activeCorridor.id);
                    } else {
                      triggerCrowdReliefOption('central-plaza', 'emergency-corridor');
                    }
                  }}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${emergencyCorridorActive
                    ? 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950'
                    : 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-slate-950'
                    }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {emergencyCorridorActive
                      ? 'Stop Emergency Corridor Diversion'
                      : 'Option 2: Move Crowd to Emergency Corridor'}
                  </span>
                </button>

                {zone.occupancyPercentage < 85 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateZoneOccupancyManual(
                        'central-plaza',
                        Math.round(zone.configuredCapacity * 0.92),
                        'manual_update'
                      )
                    }
                    className="w-full px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200"
                  >
                    Simulate Plaza Crowd Surge (92%)
                  </button>
                )}
              </div>
            )}

            {zone.id === 'vendor-dock' && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => useKshetraStore.getState().setActiveModule('vendor-deliveries')}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border bg-cyan-400 hover:bg-cyan-300 border-cyan-300 text-slate-950 transition-colors"
                >
                  <Store className="w-4 h-4" />
                  <span>Manage Vendor Deliveries ({(ws.vendorDeliveries ?? []).filter((d) => d.status !== 'delivered').length} active)</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFoodStallsRelocated()}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${zone.stallsRelocated
                    ? 'bg-slate-800 hover:bg-slate-700 border-white/15 text-white'
                    : 'bg-amber-400 hover:bg-amber-300 border-amber-300 text-slate-950'
                    }`}
                >
                  <Store className="w-4 h-4" />
                  <span>
                    {zone.stallsRelocated
                      ? 'Return Stalls to Main Spot'
                      : 'Move Stalls to Quieter Area'}
                  </span>
                </button>

                {zone.occupancyPercentage < 70 && !zone.stallsRelocated && (
                  <button
                    type="button"
                    onClick={() =>
                      updateZoneOccupancyManual(
                        'vendor-dock',
                        Math.round(zone.configuredCapacity * 0.84),
                        'manual_update'
                      )
                    }
                    className="w-full px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200"
                  >
                    Simulate Busy Stalls (84%)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Live 3D LED Board Preview + Quick Notice Edit */}
        {zoneLed && (
          <div className={`p-3 rounded-xl border space-y-2 ${ledBorderClass}`}>
            <div className="flex items-center justify-between gap-2">
              <span
                title="Displays live text on the 3D venue LED gantry in this simulation; physical venue LED signboards require a hardware display bridge."
                className="text-[11px] font-semibold text-slate-100 inline-flex items-center gap-1.5"
              >
                <Monitor className="w-3.5 h-3.5 text-cyan-300" />
                <span>3D LED Board (Simulated)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-slate-300">
                <span className={`w-2 h-2 rounded-full ${ledDotColor}`} />
                <span>{zoneLed.label.replace(' LED Board', '')}</span>
              </span>
            </div>

            <div className="px-2.5 py-2 rounded-lg bg-slate-950/90 border border-white/10 text-[11px] font-semibold text-white leading-snug break-words">
              {zoneLed.message}
            </div>

            <form onSubmit={handleApplyLedDraft} className="flex items-center gap-1.5">
              <input
                type="text"
                value={ledDraft}
                onChange={(e) => setLedDraft(e.target.value)}
                placeholder="Type custom LED notice…"
                aria-label="Custom LED board notice"
                className="flex-1 min-w-0 bg-slate-950/80 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
              />
              <button
                type="submit"
                disabled={!ledDraft.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 text-[11px] font-semibold shrink-0"
              >
                Update
              </button>
            </form>
          </div>
        )}

        {/* Suggested Crowd Relief Card when crowded — shows BOTH Exit Gate B and Emergency Corridor options */}
        {pendingIntervention && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-amber-200">
                {pendingIntervention.zoneName} is getting full
              </div>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-semibold text-amber-200">
                Approve Crowd Relief
              </span>
            </div>

            {pendingIntervention.zoneId === 'main-stage' || pendingIntervention.zoneId === 'central-plaza' ? (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-200 leading-snug">
                  Choose how to relieve {pendingIntervention.zoneName} (both cases can be activated together):
                </p>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handleApproveGateB}
                    title="Approve standard crowd relief routing visitors out through Exit Gate B."
                    className={`w-full inline-flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                      activeGateBIntervention
                        ? 'bg-emerald-500/25 border border-emerald-400 text-emerald-200'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowRightCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Option 1: Exit through Gate B (Standard Outflow)</span>
                    </span>
                    {activeGateBIntervention && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/40 text-emerald-100 font-mono">
                        Active
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleApproveCorridor}
                    title="Divert crowd overflow into the Emergency Corridor under volunteer supervision."
                    className={`w-full inline-flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                      activeCorridorIntervention
                        ? 'bg-amber-500/25 border border-amber-400 text-amber-200'
                        : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>Option 2: Move Crowd to Emergency Corridor</span>
                    </span>
                    {activeCorridorIntervention && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/40 text-amber-100 font-mono">
                        Active
                      </span>
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleDismissPrompt}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-[11px] text-slate-300"
                >
                  Dismiss Relief Prompt
                </button>
              </div>
            ) : (
              <>
                <p className="text-[11px] text-slate-200 leading-snug">
                  {pendingIntervention.recommendedAction}
                </p>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => approveInterventionAction(pendingIntervention.id)}
                    title="Human coordinator approval updates simulated LED signs, PA caption, and crowd routing."
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                  >
                    <ArrowRightCircle className="w-3.5 h-3.5" />
                    <span>Approve Relief (Sim PA/LED)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => rejectInterventionAction(pendingIntervention.id)}
                    className="px-2.5 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/15 text-xs text-slate-300"
                  >
                    Dismiss
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {activeInterventionsForZone.length > 0 && (
          <div className="space-y-2">
            {activeInterventionsForZone.length > 1 && (
              <div className="px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500/20 to-amber-500/20 border border-emerald-400/50 flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-200 inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Dual Evacuation Cases Active Together
                </span>
                <span className="text-[10px] text-amber-200 font-mono">Gate B + Corridor</span>
              </div>
            )}

            {activeInterventionsForZone.map((act) => (
              <div
                key={act.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  act.targetZoneId === 'emergency-corridor'
                    ? 'bg-amber-500/15 border-amber-400/45'
                    : 'bg-emerald-500/15 border-emerald-400/40'
                }`}
              >
                <div
                  className={`flex items-center justify-between text-xs font-semibold ${
                    act.targetZoneId === 'emergency-corridor' ? 'text-amber-200' : 'text-emerald-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {act.targetZoneId === 'emergency-corridor' ? (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
                        <span>Option 2: Emergency Corridor</span>
                      </>
                    ) : (
                      <>
                        <ArrowRightCircle className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Option 1: Outflow to Exit Gate B</span>
                      </>
                    )}
                  </span>
                  <span className="tabular-nums font-mono">{act.actuationProgressPct}%</span>
                </div>
                <p className="text-[11px] text-slate-200 leading-snug">
                  {act.targetZoneId === 'emergency-corridor'
                    ? 'Amber floor chevrons and LED boards are routing crowd overflow into the supervised Emergency Corridor.'
                    : 'Green floor chevrons and LED boards are guiding crowd out through Central Plaza to Exit Gate B.'}
                </p>
                <button
                  type="button"
                  onClick={() => emergencyStopInterventionAction(act.id)}
                  className="w-full px-3 py-1.5 rounded-xl bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                >
                  {act.targetZoneId === 'emergency-corridor'
                    ? 'Stop Emergency Corridor Redirect'
                    : 'Stop Gate B Outflow'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Simple Crowd Speed & Visitor Flow Slider */}
        <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200 inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
              <span>Crowd Flow</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSimRunning(!simRunning)}
                aria-label={simRunning ? 'Pause movement' : 'Resume movement'}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10"
              >
                {simRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              {[1, 2, 4].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSimSpeed(sp)}
                  className={`px-1.5 py-0.5 rounded-lg text-[11px] font-medium border ${simSpeed === sp
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-slate-900/70 border-white/10 text-slate-400'
                    }`}
                >
                  {sp}x
                </button>
              ))}
              <button
                type="button"
                onClick={() => void resetDemoScenario()}
                aria-label="Reset venue"
                title="Reset crowd and issues"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-white/10"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
              <label htmlFor="crowd-surge-slider">Incoming Visitors</label>
              <span className="font-semibold text-amber-300 tabular-nums">{surgeLevel}%</span>
            </div>
            <input
              id="crowd-surge-slider"
              type="range"
              min={0}
              max={100}
              value={surgeLevel}
              onChange={(e) => setSurgeLevel(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
        </div>
      </div>
    </aside>
  );
};
