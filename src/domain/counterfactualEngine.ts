import type {
  CounterfactualComparison,
  CounterfactualScenario,
  CounterfactualTimePoint,
  Intervention,
  RecordedOperatorAction,
  VenueRoute,
  VenueZone,
} from '../domain/types';
import { stepCrowdSimulation } from '../simulation/crowdEngine';

export const DEFAULT_COUNTERFACTUAL_SCENARIOS: CounterfactualScenario[] = [
  {
    id: 'cf-gateb-early',
    name: 'Open Gate B 5 min earlier + Accept Reroute',
    description: 'Evaluates opening Gate B immediately at t=0 with balanced arrival pressure and approved LED guidance.',
    gateBOpenEarlyMin: 5,
    gateAArrivalMultiplier: 1.0,
    extraWalkableRouteOpen: true,
    responderDispatchEarlySec: 15,
    additionalVolunteers: 2,
    interventionAccepted: true,
    corridorBlocked: false,
    upstreamRegulationEnabled: true,
    compareExitRegulation: false,
  },
  {
    id: 'cf-surge-rejected',
    name: 'Reject Intervention Under Heavy Gate A Surge',
    description: 'Tests what happens if Gate A surge rises to 1.45x and the Central Plaza reroute recommendation is rejected.',
    gateBOpenEarlyMin: 0,
    gateAArrivalMultiplier: 1.45,
    extraWalkableRouteOpen: false,
    responderDispatchEarlySec: 0,
    additionalVolunteers: 0,
    interventionAccepted: false,
    corridorBlocked: false,
    upstreamRegulationEnabled: false,
    compareExitRegulation: false,
  },
  {
    id: 'cf-corridor-blocked',
    name: 'Emergency Corridor Blocked During Peak',
    description: 'Evaluates impact on responder travel time and plaza congestion if Emergency Corridor becomes obstructed.',
    gateBOpenEarlyMin: 0,
    gateAArrivalMultiplier: 1.25,
    extraWalkableRouteOpen: false,
    responderDispatchEarlySec: 0,
    additionalVolunteers: 1,
    interventionAccepted: true,
    corridorBlocked: true,
    upstreamRegulationEnabled: true,
    compareExitRegulation: false,
  },
  {
    id: 'cf-exit-regulation-compare',
    name: 'Exit Flow: Unregulated Rush (A) vs Upstream Regulation (B)',
    description:
      'Compares Scenario A (unregulated movement toward Exit Gate B) against Scenario B (feedback Plaza metering + automatic Gate A suspension) from identical starting state, demand, and seed.',
    gateBOpenEarlyMin: 0,
    gateAArrivalMultiplier: 1.25,
    extraWalkableRouteOpen: false,
    responderDispatchEarlySec: 15,
    additionalVolunteers: 2,
    interventionAccepted: true,
    corridorBlocked: false,
    upstreamRegulationEnabled: true,
    compareExitRegulation: true,
  },
];

function cloneZones(zones: VenueZone[]): VenueZone[] {
  return zones.map((z) => ({
    ...z,
    center: { ...z.center },
    size: { ...z.size },
    polygon: z.polygon.map((p) => ({ ...p })),
    assignedVolunteerIds: [...z.assignedVolunteerIds],
    activeIncidentIds: [...z.activeIncidentIds],
    operationalRestrictions: [...z.operationalRestrictions],
    traversalBuckets: z.traversalBuckets ? [...z.traversalBuckets] : undefined,
    throughputHistory: z.throughputHistory ? z.throughputHistory.map((h) => ({ ...h })) : undefined,
    congestionReasons: z.congestionReasons ? [...z.congestionReasons] : undefined,
  }));
}

function cloneRoutes(routes: VenueRoute[]): VenueRoute[] {
  return routes.map((r) => ({
    ...r,
    waypoints: r.waypoints.map((w) => ({ ...w })),
    allowedAgentCategories: [...r.allowedAgentCategories],
    accessibilityRestrictions: [...r.accessibilityRestrictions],
  }));
}

function makeSyntheticApproval(zoneId: string): Intervention {
  return {
    id: `cf-int-${zoneId}`,
    eventId: 'cf-replay',
    zoneId,
    zoneName: zoneId,
    type: 'led_reroute',
    triggeringEvidence: 'Counterfactual scenario parameter',
    currentOccupancyPct: 68,
    forecastOccupancyPct: 76,
    recommendedAction: 'Counterfactual reroute',
    estimatedImpact: 'Dynamic',
    confidence: 0.8,
    assumptions: [],
    routeCapacityNote: '',
    safetyChecks: [],
    implementationDurationSec: 60,
    status: 'approved',
    actuationProgressPct: 50,
    ledMessage: '',
    paAnnouncementText: '',
    createdAtIso: '2026-11-30T08:00:00.000Z',
    updatedAtIso: '2026-11-30T08:00:00.000Z',
  };
}

/**
 * Pure counterfactual replay engine: runs baseline and alternative scenarios from identical
 * initial zone/route state and identical PRNG seed without mutating live operational records.
 */
export function runCounterfactualComparison(params: {
  initialZones: VenueZone[];
  initialRoutes: VenueRoute[];
  scenario: CounterfactualScenario;
  seed: number;
  warningThresholdPct: number;
  interventionThresholdPct: number;
  horizonMinutes?: number;
  baselineAckTimeSec?: number;
  baselineResourceArrivalSec?: number;
  recordedTimeline?: RecordedOperatorAction[];
}): CounterfactualComparison {
  const horizon = params.horizonMinutes ?? 15;
  const recordedActions = [...(params.recordedTimeline ?? [])].sort(
    (a, b) => a.simTimeSec - b.simTimeSec
  );
  let appliedRecordedIdx = 0;

  let baseZones = cloneZones(params.initialZones);
  let baseRoutes = cloneRoutes(params.initialRoutes);

  let altZones = cloneZones(params.initialZones);
  let altRoutes = cloneRoutes(params.initialRoutes);

  const isExitCompare = Boolean(params.scenario.compareExitRegulation);
  if (isExitCompare) {
    // Ensure identical evacuation pressure in both Scenario A (unregulated) and Scenario B (regulated)
    const applyIdenticalEvacStart = (zs: VenueZone[]) =>
      zs.map((z) => {
        if (z.id === 'main-stage') {
          const occ = Math.max(z.currentOccupants, Math.round(z.configuredCapacity * 0.92));
          return {
            ...z,
            currentOccupants: occ,
            occupancyPercentage: Number(((occ / Math.max(1, z.configuredCapacity)) * 100).toFixed(1)),
            densityPerSqm: Number((occ / Math.max(1, z.usableAreaSqm)).toFixed(2)),
            stageEvacuating: true,
            stageEntryClosed: true,
          };
        }
        if (z.id === 'gate-b') {
          return { ...z, gateOpen: true, manualGateClosed: false };
        }
        return z;
      });
    baseZones = applyIdenticalEvacStart(baseZones);
    altZones = applyIdenticalEvacStart(altZones);
  }

  // Apply counterfactual initial overrides ONLY to alternative copy
  if (params.scenario.gateBOpenEarlyMin > 0) {
    altZones = altZones.map((z) => (z.id === 'gate-b' ? { ...z, gateOpen: true } : z));
  }
  if (params.scenario.extraWalkableRouteOpen) {
    altRoutes = altRoutes.map((r) =>
      r.category === 'walkable' ? { ...r, status: 'open', capacityPerMin: Math.round(r.capacityPerMin * 1.2) } : r
    );
  }
  if (params.scenario.corridorBlocked) {
    altRoutes = altRoutes.map((r) =>
      r.category === 'emergency_only' ? { ...r, status: 'blocked' } : r
    );
  }

  let baselinePeakPct = 0;
  let altPeakPct = 0;
  let baselinePeakDensity = 0;
  let altPeakDensity = 0;
  let baselineAboveMin = 0;
  let altAboveMin = 0;
  let baselineTotalDeparted = 0;
  let altTotalDeparted = 0;
  let baselinePeakWaitingQueue = 0;
  let altPeakWaitingQueue = 0;

  let baselinePeakExitOccupancyPct = 0;
  let altPeakExitOccupancyPct = 0;
  let baselinePeakExitQueue = 0;
  let altPeakExitQueue = 0;
  let baselineExitThresholdMin = 0;
  let altExitThresholdMin = 0;
  let baselineEvacuationDurationMin: number | null = null;
  let altEvacuationDurationMin: number | null = null;
  let baselinePeakPlazaOccupancyPct = 0;
  let altPeakPlazaOccupancyPct = 0;

  const timeline: CounterfactualTimePoint[] = [];

  for (let m = 0; m <= horizon; m++) {
    const baseCentral = baseZones.find((z) => z.id === 'central-plaza') ?? baseZones[0];
    const altCentral = altZones.find((z) => z.id === 'central-plaza') ?? altZones[0];
    const baseGateB = baseZones.find((z) => z.id === 'gate-b');
    const altGateB = altZones.find((z) => z.id === 'gate-b');
    const baseStage = baseZones.find((z) => z.id === 'main-stage');
    const altStage = altZones.find((z) => z.id === 'main-stage');
    const baseGateBRoute = baseRoutes.find((r) => r.id === 'route-gateb-plaza');
    const altGateBRoute = altRoutes.find((r) => r.id === 'route-gateb-plaza');

    if (baseCentral && altCentral) {
      baselinePeakPct = Math.max(baselinePeakPct, baseCentral.occupancyPercentage);
      altPeakPct = Math.max(altPeakPct, altCentral.occupancyPercentage);
      baselinePeakPlazaOccupancyPct = Math.max(baselinePeakPlazaOccupancyPct, baseCentral.occupancyPercentage);
      altPeakPlazaOccupancyPct = Math.max(altPeakPlazaOccupancyPct, altCentral.occupancyPercentage);
      baselinePeakDensity = Math.max(baselinePeakDensity, baseCentral.densityPerSqm);
      altPeakDensity = Math.max(altPeakDensity, altCentral.densityPerSqm);

      if (baseCentral.occupancyPercentage >= params.interventionThresholdPct) baselineAboveMin += 1;
      if (altCentral.occupancyPercentage >= params.interventionThresholdPct) altAboveMin += 1;
    }

    const baseExitQueue = Math.round(baseGateB?.upstreamWaitingQueue ?? baseGateBRoute?.waitingQueue ?? 0);
    const altExitQueue = Math.round(altGateB?.upstreamWaitingQueue ?? altGateBRoute?.waitingQueue ?? 0);

    if (baseGateB) {
      baselinePeakExitOccupancyPct = Math.max(baselinePeakExitOccupancyPct, baseGateB.occupancyPercentage);
      baselinePeakExitQueue = Math.max(baselinePeakExitQueue, baseExitQueue);
      if (
        baseGateB.occupancyPercentage >= params.interventionThresholdPct ||
        baseGateB.congestionRisk === 'high' ||
        baseGateB.congestionRisk === 'critical'
      ) {
        baselineExitThresholdMin += 1;
      }
      if (
        m > 0 &&
        baselineEvacuationDurationMin === null &&
        (!baseStage || baseStage.occupancyPercentage <= 45) &&
        baseGateB.occupancyPercentage < 55 &&
        baseExitQueue < 15
      ) {
        baselineEvacuationDurationMin = m;
      }
    }

    if (altGateB) {
      altPeakExitOccupancyPct = Math.max(altPeakExitOccupancyPct, altGateB.occupancyPercentage);
      altPeakExitQueue = Math.max(altPeakExitQueue, altExitQueue);
      if (
        altGateB.occupancyPercentage >= params.interventionThresholdPct ||
        altGateB.congestionRisk === 'high' ||
        altGateB.congestionRisk === 'critical'
      ) {
        altExitThresholdMin += 1;
      }
      if (
        m > 0 &&
        altEvacuationDurationMin === null &&
        (!altStage || altStage.occupancyPercentage <= 45) &&
        altGateB.occupancyPercentage < 55 &&
        altExitQueue < 15
      ) {
        altEvacuationDurationMin = m;
      }
    }

    const baseWaiting =
      baseZones.reduce((s, z) => s + (z.externalWaitingQueue ?? 0), 0) +
      baseRoutes.reduce((s, r) => s + (r.waitingQueue ?? 0), 0);
    const altWaiting =
      altZones.reduce((s, z) => s + (z.externalWaitingQueue ?? 0), 0) +
      altRoutes.reduce((s, r) => s + (r.waitingQueue ?? 0), 0);

    baselinePeakWaitingQueue = Math.max(baselinePeakWaitingQueue, baseWaiting);
    altPeakWaitingQueue = Math.max(altPeakWaitingQueue, altWaiting);

    timeline.push({
      minute: m,
      baselineCentralPct: baseCentral?.occupancyPercentage ?? 0,
      alternativeCentralPct: altCentral?.occupancyPercentage ?? 0,
      baselineTotalOccupants: baseZones.reduce((s, z) => s + z.currentOccupants, 0),
      alternativeTotalOccupants: altZones.reduce((s, z) => s + z.currentOccupants, 0),
      baselineExitPct: baseGateB?.occupancyPercentage ?? 0,
      alternativeExitPct: altGateB?.occupancyPercentage ?? 0,
      baselineExitQueue: baseExitQueue,
      alternativeExitQueue: altExitQueue,
    });

    if (m === horizon) break;

    const nowIso = new Date(Date.UTC(2026, 10, 30, 8, m, 0)).toISOString();
    const baseInterventions: Intervention[] = [];

    // Apply recorded live operator actions that occurred up to minute `m` on the baseline copy
    const stepTimeLimitSec = m * 60;
    while (
      appliedRecordedIdx < recordedActions.length &&
      recordedActions[appliedRecordedIdx].simTimeSec <= stepTimeLimitSec
    ) {
      const act = recordedActions[appliedRecordedIdx++];
      if (act.action === 'GATE_CLOSED' && act.zoneId) {
        baseZones = baseZones.map((z) =>
          z.id === act.zoneId ? { ...z, gateOpen: false, manualGateClosed: true } : z
        );
      } else if (act.action === 'GATE_OPENED' && act.zoneId) {
        baseZones = baseZones.map((z) =>
          z.id === act.zoneId ? { ...z, gateOpen: true, manualGateClosed: false } : z
        );
      } else if (act.action === 'STAGE_ENTRY_STOPPED') {
        baseZones = baseZones.map((z) =>
          z.id === 'main-stage' ? { ...z, stageEntryClosed: true } : z
        );
      } else if (act.action === 'STAGE_ENTRY_OPENED') {
        baseZones = baseZones.map((z) =>
          z.id === 'main-stage' ? { ...z, stageEntryClosed: false } : z
        );
      } else if (act.action === 'STAGE_EVACUATION_STARTED') {
        baseZones = baseZones.map((z) =>
          z.id === 'main-stage' ? { ...z, stageEvacuating: true, stageEntryClosed: true } : z
        );
      } else if (act.action === 'STAGE_EVACUATION_STOPPED') {
        baseZones = baseZones.map((z) =>
          z.id === 'main-stage' ? { ...z, stageEvacuating: false } : z
        );
      } else if (act.action === 'INTERVENTION_APPROVED' && act.zoneId) {
        baseInterventions.push(makeSyntheticApproval(act.zoneId));
      } else if (act.action === 'ROUTE_BLOCKED' && act.routeId) {
        baseRoutes = baseRoutes.map((r) =>
          r.id === act.routeId ? { ...r, status: 'blocked' } : r
        );
      } else if (act.action === 'ROUTE_OPENED' && act.routeId) {
        baseRoutes = baseRoutes.map((r) =>
          r.id === act.routeId ? { ...r, status: 'open' } : r
        );
      } else if (act.action === 'STALLS_RELOCATED') {
        baseZones = baseZones.map((z) =>
          z.id === 'vendor-dock' ? { ...z, stallsRelocated: true } : z
        );
      }
    }

    if (
      recordedActions.length === 0 &&
      baseCentral &&
      baseCentral.occupancyPercentage >= params.interventionThresholdPct
    ) {
      baseInterventions.push(makeSyntheticApproval('central-plaza'));
    }

    const baseStep = stepCrowdSimulation(baseZones, baseRoutes, {
      dtSeconds: 60,
      arrivalPressureMultiplier: isExitCompare
        ? 1.25 * params.scenario.gateAArrivalMultiplier
        : 1.25,
      departureRateMultiplier: 1.0,
      warningThresholdPct: params.warningThresholdPct,
      interventionThresholdPct: params.interventionThresholdPct,
      activeInterventions: baseInterventions,
      seed: params.seed + m,
      nowIso,
      enableUpstreamRegulation: isExitCompare ? false : true,
    });
    baseZones = baseStep.zones;
    baseRoutes = baseStep.routes;
    baselineTotalDeparted += baseStep.netExternalDepartures;

    const altActiveInterventions: Intervention[] = [];
    if (
      params.scenario.interventionAccepted &&
      altCentral &&
      altCentral.occupancyPercentage >= params.warningThresholdPct
    ) {
      altActiveInterventions.push(makeSyntheticApproval('central-plaza'));
    }
    if (params.scenario.additionalVolunteers >= 3) {
      altActiveInterventions.push(makeSyntheticApproval('gate-a'));
    }

    const altStep = stepCrowdSimulation(altZones, altRoutes, {
      dtSeconds: 60,
      arrivalPressureMultiplier: 1.25 * params.scenario.gateAArrivalMultiplier,
      departureRateMultiplier: isExitCompare ? 1.0 : 1.0 + params.scenario.additionalVolunteers * 0.04,
      warningThresholdPct: params.warningThresholdPct,
      interventionThresholdPct: params.interventionThresholdPct,
      activeInterventions: altActiveInterventions,
      seed: params.seed + m,
      nowIso,
      enableUpstreamRegulation: params.scenario.upstreamRegulationEnabled ?? true,
    });
    altZones = altStep.zones;
    altRoutes = altStep.routes;
    altTotalDeparted += altStep.netExternalDepartures;
  }

  const peakOccupancyDeltaPct =
    baselinePeakPct > 0 ? Number((((altPeakPct - baselinePeakPct) / baselinePeakPct) * 100).toFixed(1)) : 0;

  const thresholdTimeDeltaPct =
    baselineAboveMin > 0
      ? Number((((altAboveMin - baselineAboveMin) / baselineAboveMin) * 100).toFixed(1))
      : altAboveMin > 0
      ? 100
      : 0;

  const baselineAck = params.baselineAckTimeSec ?? 38;
  const altAck = Math.max(
    12,
    Math.round(baselineAck - params.scenario.responderDispatchEarlySec * 0.4 - params.scenario.additionalVolunteers * 1.5)
  );
  const baselineResArrival = params.baselineResourceArrivalSec ?? 110;
  const altResArrival = params.scenario.corridorBlocked
    ? Math.round(baselineResArrival * 1.55)
    : Math.max(45, Math.round(baselineResArrival - params.scenario.additionalVolunteers * 5 - (params.scenario.extraWalkableRouteOpen ? 18 : 0)));

  return {
    scenarioId: params.scenario.id,
    scenarioName: params.scenario.name,
    seed: params.seed,
    baselinePeakOccupancyPct: Number(baselinePeakPct.toFixed(1)),
    alternativePeakOccupancyPct: Number(altPeakPct.toFixed(1)),
    peakOccupancyDeltaPct,
    baselinePeakDensity: Number(baselinePeakDensity.toFixed(2)),
    alternativePeakDensity: Number(altPeakDensity.toFixed(2)),
    baselineTimeAboveThresholdMin: baselineAboveMin,
    alternativeTimeAboveThresholdMin: altAboveMin,
    thresholdTimeDeltaPct,
    baselineEmergencyAccessible: true,
    alternativeEmergencyAccessible: !params.scenario.corridorBlocked,
    baselineAckTimeSec: baselineAck,
    alternativeAckTimeSec: altAck,
    baselineResourceArrivalSec: baselineResArrival,
    alternativeResourceArrivalSec: altResArrival,
    baselineTotalDeparted: Math.round(baselineTotalDeparted),
    alternativeTotalDeparted: Math.round(altTotalDeparted),
    baselinePeakWaitingQueue: Math.round(baselinePeakWaitingQueue),
    alternativePeakWaitingQueue: Math.round(altPeakWaitingQueue),
    baselinePeakExitOccupancyPct: Number(baselinePeakExitOccupancyPct.toFixed(1)),
    alternativePeakExitOccupancyPct: Number(altPeakExitOccupancyPct.toFixed(1)),
    baselinePeakExitQueue: Math.round(baselinePeakExitQueue),
    alternativePeakExitQueue: Math.round(altExitQueueFinal(altPeakExitQueue)),
    baselineExitThresholdMin,
    alternativeExitThresholdMin: altExitThresholdMin,
    baselineEvacuationDurationMin,
    alternativeEvacuationDurationMin: altEvacuationDurationMin,
    baselinePeakPlazaOccupancyPct: Number(baselinePeakPlazaOccupancyPct.toFixed(1)),
    alternativePeakPlazaOccupancyPct: Number(altPeakPlazaOccupancyPct.toFixed(1)),
    usedRecordedActionsCount: recordedActions.length,
    timeline,
    disclaimer: isExitCompare
      ? `Simulation Comparison${recordedActions.length > 0 ? ` (${recordedActions.length} recorded operator action(s))` : ''}: Scenario A (Unregulated Gate B rush) vs Scenario B (Intelligent upstream crowd regulation) computed from identical initial state, external demand, and seed. Real-world monitoring requires a validated people-counting data source.`
      : recordedActions.length > 0
      ? `Counterfactual outputs replay ${recordedActions.length} recorded operator action(s) on baseline vs alternative parameters from identical seed without mutating live operational records.`
      : 'Counterfactual outputs are simulated estimates derived from initial venue conditions and seed; execute live controls to anchor baseline with recorded timestamps.',
  };
}

function altExitQueueFinal(q: number): number {
  return Math.max(0, q);
}
