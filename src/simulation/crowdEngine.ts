import {
  evaluateExitCongestionAndRegulation,
  type ExitCongestionThresholds,
} from '../domain/exitIntelligence';
import type {
  CrowdAgent,
  DataQuality,
  Intervention,
  MovementEvent,
  Point2D,
  VenueRoute,
  VenueZone,
} from '../domain/types';
import { isRouteEligibleForAgent } from './routing';

export const GATE_B_TRAVERSAL_SLOTS = 12; // slot 0 = traversal complete (ready to exit), slots 1..11 = 1s transit steps

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimulationStepConfig {
  dtSeconds: number;
  arrivalPressureMultiplier: number; // 0.5..5.0 controlled by crowd slider
  departureRateMultiplier: number; // 0.5..1.8
  warningThresholdPct: number;
  interventionThresholdPct: number;
  activeInterventions: Intervention[];
  seed: number;
  nowIso: string;
  staleCutoffMs?: number;
  enableUpstreamRegulation?: boolean;
  exitThresholds?: Partial<ExitCongestionThresholds>;
}

export interface SimulationStepOutput {
  zones: VenueZone[];
  routes: VenueRoute[];
  movementEvents: MovementEvent[];
  netExternalArrivals: number;
  netExternalDepartures: number;
  totalOccupants: number;
}

export function calculateZoneMetrics(
  occupants: number,
  usableAreaSqm: number,
  configuredCapacity: number
): { occupancyPercentage: number; densityPerSqm: number } {
  const safeCap = Math.max(1, configuredCapacity);
  const safeArea = Math.max(1, usableAreaSqm);
  return {
    occupancyPercentage: Number(((occupants / safeCap) * 100).toFixed(1)),
    densityPerSqm: Number((occupants / safeArea).toFixed(2)),
  };
}

export function classifyOccupancyBand(
  occupancyPct: number,
  warningPct = 60,
  interventionPct = 75
): 'normal' | 'warning' | 'intervention_review' {
  if (occupancyPct >= interventionPct) return 'intervention_review';
  if (occupancyPct >= warningPct) return 'warning';
  return 'normal';
}

export function formatPlainCrowdStatus(
  occupancyPct: number,
  warningPct = 60,
  interventionPct = 75
): string {
  const rounded = Math.round(occupancyPct);
  if (occupancyPct >= interventionPct) {
    return `Too Full — Action Needed (${rounded}%)`;
  }
  if (occupancyPct >= warningPct) {
    return `Getting Crowded (${rounded}%)`;
  }
  return `Safe (${rounded}%)`;
}

export function evaluateDataFreshness(
  lastUpdatedIso: string,
  nowMs: number,
  staleMs = 120_000
): DataQuality {
  const parsed = Date.parse(lastUpdatedIso);
  if (Number.isNaN(parsed)) return 'insufficient';
  if (nowMs - parsed > staleMs) return 'stale';
  return 'high';
}

export function isZoneBlockedForCrowd(zone: VenueZone): boolean {
  if (zone.isGate && !zone.gateOpen) return true;
  if (zone.incidentRestricted && !zone.restrictionOverridden) return true;
  return false;
}

export function computeZoneForecast(
  zone: VenueZone,
  netTransferPerMin: number,
  _warningPct = 60,
  interventionPct = 75,
  nowMs = Date.now(),
  staleCutoffMs = 120_000
): Pick<
  VenueZone,
  | 'forecast5mOccupants'
  | 'forecast5mPercentage'
  | 'estimatedThresholdCrossMin'
  | 'forecastConfidence'
  | 'forecastRationale'
> {
  if (zone.usableAreaSqm <= 0 || zone.configuredCapacity <= 0) {
    return {
      forecast5mOccupants: null,
      forecast5mPercentage: null,
      estimatedThresholdCrossMin: null,
      forecastConfidence: 'insufficient',
      forecastRationale: 'Insufficient data for reliable forecast.',
    };
  }

  const freshness = evaluateDataFreshness(zone.lastUpdatedIso, nowMs, staleCutoffMs);
  if (freshness === 'insufficient') {
    return {
      forecast5mOccupants: null,
      forecast5mPercentage: null,
      estimatedThresholdCrossMin: null,
      forecastConfidence: 'insufficient',
      forecastRationale: 'Insufficient data for reliable forecast.',
    };
  }

  const netPerMin = zone.entryRatePerMin - zone.exitRatePerMin + netTransferPerMin;
  // Unclamped physical 5-minute projection (bounded only below at 0)
  const futureOccupants = Math.max(0, Math.round(zone.currentOccupants + netPerMin * 5));
  const futurePct = Number(((futureOccupants / zone.configuredCapacity) * 100).toFixed(1));

  const targetCount = Math.ceil((interventionPct / 100) * zone.configuredCapacity);
  let crossMin: number | null = null;
  if (zone.currentOccupants >= targetCount) {
    crossMin = 0;
  } else if (netPerMin > 0.5) {
    crossMin = Number(((targetCount - zone.currentOccupants) / netPerMin).toFixed(1));
  }

  const confidence: DataQuality =
    freshness === 'stale'
      ? 'stale'
      : zone.dataSource === 'synthetic_simulation'
      ? 'moderate'
      : 'high';

  let rationale: string;
  if (zone.incidentRestricted && !zone.restrictionOverridden) {
    rationale = 'Temporarily closed until reported issue is fixed.';
  } else if (zone.isGate && !zone.gateOpen) {
    const waiting = zone.externalWaitingQueue ?? 0;
    rationale =
      waiting > 0
        ? `Gate is closed — nobody can enter (${waiting} waiting outside).`
        : 'Gate is closed — nobody can enter or pass through here.';
  } else if (confidence === 'stale') {
    rationale = 'Reading is older than 2 minutes — refresh count for live certainty.';
  } else if (zone.stageEvacuating) {
    rationale = `Moving crowd out through Central Plaza to Exit Gate B (~${futurePct.toFixed(0)}% in 5 min).`;
  } else if (netPerMin > 3) {
    rationale = `More people are arriving than leaving — could reach ${futurePct.toFixed(0)}% in 5 minutes.`;
  } else if (netPerMin < -3) {
    rationale = `Crowd is clearing out — likely down to ${futurePct.toFixed(0)}% in 5 minutes.`;
  } else {
    rationale = `Crowd level is steady at about ${futurePct.toFixed(0)}% over the next 5 minutes.`;
  }

  return {
    forecast5mOccupants: futureOccupants,
    forecast5mPercentage: futurePct,
    estimatedThresholdCrossMin: crossMin,
    forecastConfidence: confidence,
    forecastRationale: rationale,
  };
}

function reconcileTraversalBuckets(occupants: number, existing?: number[]): number[] {
  const safeOcc = Math.max(0, Math.round(occupants));
  if (
    Array.isArray(existing) &&
    existing.length === GATE_B_TRAVERSAL_SLOTS &&
    existing.reduce((s, n) => s + n, 0) === safeOcc
  ) {
    return [...existing];
  }
  const buckets = new Array<number>(GATE_B_TRAVERSAL_SLOTS).fill(0);
  if (safeOcc === 0) return buckets;
  const base = Math.floor(safeOcc / GATE_B_TRAVERSAL_SLOTS);
  const rem = safeOcc % GATE_B_TRAVERSAL_SLOTS;
  for (let i = 0; i < GATE_B_TRAVERSAL_SLOTS; i++) {
    buckets[i] = base + (i < rem ? 1 : 0);
  }
  return buckets;
}

function advanceTraversalBuckets(
  buckets: number[],
  dtSeconds: number,
  prevRemSec = 0
): { nextBuckets: number[]; nextRemSec: number } {
  const rawSec = Math.max(0, prevRemSec) + Math.max(0, dtSeconds);
  const wholeSec = Math.floor(rawSec);
  const nextRemSec = rawSec - wholeSec;
  const next = [...buckets];

  if (wholeSec >= GATE_B_TRAVERSAL_SLOTS - 1) {
    let total = 0;
    for (let i = 0; i < GATE_B_TRAVERSAL_SLOTS; i++) {
      total += next[i];
      next[i] = 0;
    }
    next[0] = total;
  } else {
    for (let step = 0; step < wholeSec; step++) {
      next[0] += next[1];
      for (let k = 1; k < GATE_B_TRAVERSAL_SLOTS - 1; k++) {
        next[k] = next[k + 1];
      }
      next[GATE_B_TRAVERSAL_SLOTS - 1] = 0;
    }
  }
  return { nextBuckets: next, nextRemSec };
}

/**
 * Advances the venue crowd state by `dtSeconds` while strictly conserving population:
 * sum(next.occupants) === sum(prev.occupants) + netExternalArrivals - netExternalDepartures.
 *
 * Transfers are strictly constrained by `route.capacityPerMin` and upstream exit feedback regulation,
 * zero double-transfer occurs within a step, fractional flows accumulate cleanly across small timesteps,
 * Gate B enforces physical gate traversal time before removal, and closed/suspended gates accumulate
 * unmet external arrival demand in `externalWaitingQueue`.
 */
export function stepCrowdSimulation(
  prevZones: VenueZone[],
  prevRoutes: VenueRoute[],
  config: SimulationStepConfig
): SimulationStepOutput {
  const dtSec = Math.max(0, config.dtSeconds);
  const dtMin = dtSec / 60;
  const nowMs = Date.parse(config.nowIso) || Date.now();
  const staleCutoffMs = config.staleCutoffMs ?? 120_000;
  const enableUpstreamRegulation = config.enableUpstreamRegulation ?? true;
  const zones = prevZones.map((z) => ({
    ...z,
    traversalBuckets: z.traversalBuckets ? [...z.traversalBuckets] : undefined,
    throughputHistory: z.throughputHistory ? z.throughputHistory.map((h) => ({ ...h })) : undefined,
    congestionReasons: z.congestionReasons ? [...z.congestionReasons] : undefined,
  }));
  const routes = prevRoutes.map((r) => ({ ...r }));
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const rng = mulberry32(config.seed);

  const reroutedFromZones = new Set(
    config.activeInterventions
      .filter(
        (i) =>
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId !== 'emergency-corridor'
      )
      .map((i) => i.zoneId)
  );
  const emergencyCorridorDiversionFrom = new Set(
    config.activeInterventions
      .filter(
        (i) =>
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId === 'emergency-corridor'
      )
      .map((i) => i.zoneId)
  );
  const emergencyCorridorDiversionActive = emergencyCorridorDiversionFrom.size > 0;
  const arrivalRegulatedZones = new Set(
    config.activeInterventions
      .filter((i) => (i.status === 'approved' || i.status === 'modified') && i.type === 'regulate_arrivals')
      .map((i) => i.zoneId)
  );

  const mainStage = zoneById.get('main-stage');
  const stageEvacuating = Boolean(mainStage?.stageEvacuating || reroutedFromZones.has('main-stage'));
  const stageEntryClosed = Boolean(
    mainStage?.stageEntryClosed ||
      stageEvacuating ||
      emergencyCorridorDiversionFrom.has('main-stage') ||
      (mainStage ? isZoneBlockedForCrowd(mainStage) : false)
  );
  const plazaZone = zoneById.get('central-plaza');
  const gateAZone = zoneById.get('gate-a');
  const gateBZone = zoneById.get('gate-b');
  const gateBOpen = Boolean(gateBZone && !isZoneBlockedForCrowd(gateBZone));
  const plazaEvacuating = Boolean(stageEvacuating || reroutedFromZones.has('central-plaza'));
  const vendorZone = zoneById.get('vendor-dock');
  const stallsRelocated = Boolean(vendorZone?.stallsRelocated || reroutedFromZones.has('vendor-dock'));

  let netExternalArrivals = 0;
  let netExternalDepartures = 0;
  const movementEvents: MovementEvent[] = [];
  const netTransferRatePerMin = new Map<string, number>();
  const inboundTransferRatePerMin = new Map<string, number>();
  for (const z of zones) {
    netTransferRatePerMin.set(z.id, 0);
    inboundTransferRatePerMin.set(z.id, 0);
  }

  let gateBMaxPhysicalExitPerMin = 286;

  // 1. External arrivals ONLY at Entry Gate A; external departures ONLY at Exit Gate B (with traversal delay).
  for (const zone of zones) {
    if (!zone.isGate) continue;
    const jitter = 0.94 + rng() * 0.12;

    if (zone.id === 'gate-a') {
      const regulationFactor = arrivalRegulatedZones.has(zone.id) ? 0.35 : 1.0;
      const baseArrival = stageEvacuating ? 14 : 42;
      const externalDemandRate = baseArrival * config.arrivalPressureMultiplier * regulationFactor * jitter;
      const prevArrRem = zone.arrivalRemainder ?? 0;
      const rawArrivals = externalDemandRate * dtMin + prevArrRem;
      const demandInt = Math.floor(rawArrivals);
      const nextArrRem = rawArrivals - demandInt;
      zone.arrivalRemainder = nextArrRem;

      if (isZoneBlockedForCrowd(zone) || zone.autoEntrySuspended) {
        // Gate A is closed/restricted OR entry-suspended due to critical exit congestion:
        // zero new external arrivals; demand queues outside Gate A
        zone.entryRatePerMin = 0;
        zone.exitRatePerMin = 0;
        zone.externalWaitingQueue = (zone.externalWaitingQueue ?? 0) + demandInt;
        continue;
      }

      const prevQueue = zone.externalWaitingQueue ?? 0;
      const gateThroughputCap = Math.max(
        1,
        Math.floor(Math.max(180, zone.configuredCapacity * 0.45) * dtMin + 0.001)
      );
      const desiredTotalEntry = demandInt + prevQueue;
      const zoneSpaceAvailable = Math.max(0, zone.configuredCapacity - zone.currentOccupants);
      const actualArrivals = Math.min(desiredTotalEntry, zoneSpaceAvailable, Math.max(demandInt, gateThroughputCap));

      zone.currentOccupants += actualArrivals;
      zone.externalWaitingQueue = Math.max(0, desiredTotalEntry - actualArrivals);
      zone.entryRatePerMin = Number((dtMin > 0 ? actualArrivals / dtMin : 0).toFixed(1));
      zone.exitRatePerMin = 0;
      netExternalArrivals += actualArrivals;
      if (actualArrivals > 0) {
        movementEvents.push({
          sourceZoneId: 'external',
          destinationZoneId: 'gate-a',
          routeId: null,
          transferredCount: actualArrivals,
          category: 'external_arrival',
        });
      }
    } else if (zone.id === 'gate-b') {
      // Reconcile and advance physical gate traversal pipeline
      const reconciled = reconcileTraversalBuckets(zone.currentOccupants, zone.traversalBuckets);
      const { nextBuckets, nextRemSec } = advanceTraversalBuckets(
        reconciled,
        dtSec,
        zone.traversalRemainderSec ?? 0
      );
      zone.traversalBuckets = nextBuckets;
      zone.traversalRemainderSec = nextRemSec;

      gateBMaxPhysicalExitPerMin = Math.max(220, Math.round(zone.configuredCapacity * 0.52));

      if (isZoneBlockedForCrowd(zone)) {
        zone.entryRatePerMin = 0;
        zone.exitRatePerMin = 0;
        zone.lastStepDepartures = 0;
        const nextHistory = [...(zone.throughputHistory ?? []), { dtMin, departed: 0 }];
        let sumDt = nextHistory.reduce((s, e) => s + e.dtMin, 0);
        while (nextHistory.length > 1 && sumDt - nextHistory[0].dtMin >= 1.0) {
          sumDt -= nextHistory[0].dtMin;
          nextHistory.shift();
        }
        zone.throughputHistory = nextHistory;
        const sumDep = nextHistory.reduce((s, e) => s + e.departed, 0);
        zone.rollingExitThroughputPerMin = sumDt > 0 ? Number((sumDep / sumDt).toFixed(1)) : 0;
        continue;
      }

      // Physical exit throughput bounded strictly by Gate B geometry/exit lanes AND traversal completion
      const currentOccPct = (zone.currentOccupants / Math.max(1, zone.configuredCapacity)) * 100;
      const baseExitDemandPerMin =
        stageEvacuating || reroutedFromZones.size > 0 || currentOccPct >= 45
          ? gateBMaxPhysicalExitPerMin
          : Math.min(gateBMaxPhysicalExitPerMin, Math.max(95, Math.round(zone.currentOccupants * 1.45)));
      const exitRate = baseExitDemandPerMin * config.departureRateMultiplier * (0.95 + rng() * 0.1);
      const prevDepRem = zone.departureRemainder ?? 0;
      const rawDep = exitRate * dtMin + prevDepRem;
      const possibleDepartures = Math.floor(rawDep);
      const readyToExit = zone.traversalBuckets[0];
      const departures = Math.min(readyToExit, possibleDepartures);
      zone.departureRemainder = Math.max(0, rawDep - possibleDepartures);

      zone.traversalBuckets[0] -= departures;
      zone.currentOccupants = Math.max(0, zone.currentOccupants - departures);
      zone.entryRatePerMin = 0;
      zone.exitRatePerMin = Number((dtMin > 0 ? departures / dtMin : exitRate).toFixed(1));
      zone.lastStepDepartures = departures;
      zone.cumulativeDepartedCount = (zone.cumulativeDepartedCount ?? 0) + departures;

      const nextHistory = [...(zone.throughputHistory ?? []), { dtMin, departed: departures }];
      let sumDt = nextHistory.reduce((s, e) => s + e.dtMin, 0);
      while (nextHistory.length > 1 && sumDt - nextHistory[0].dtMin >= 1.0) {
        sumDt -= nextHistory[0].dtMin;
        nextHistory.shift();
      }
      zone.throughputHistory = nextHistory;
      const sumDep = nextHistory.reduce((s, e) => s + e.departed, 0);
      zone.rollingExitThroughputPerMin = sumDt > 0 ? Number((sumDep / sumDt).toFixed(1)) : 0;

      netExternalDepartures += departures;
      if (departures > 0) {
        movementEvents.push({
          sourceZoneId: 'gate-b',
          destinationZoneId: 'external',
          routeId: null,
          transferredCount: departures,
          category: 'external_departure',
        });
      }
    } else {
      zone.entryRatePerMin = 0;
      zone.exitRatePerMin = 0;
    }
  }

  // Evaluate pre-transfer Gate B congestion & feedback regulation budget
  const routePlazaGateBPrev = routes.find((r) => r.id === 'route-gateb-plaza');
  const preExitEval = gateBZone
    ? evaluateExitCongestionAndRegulation({
        gateB: {
          ...gateBZone,
          ...calculateZoneMetrics(
            gateBZone.currentOccupants,
            gateBZone.usableAreaSqm,
            gateBZone.configuredCapacity
          ),
        },
        plaza: plazaZone,
        mainStage,
        gateA: gateAZone,
        maxPhysicalExitPerMin: gateBMaxPhysicalExitPerMin * config.departureRateMultiplier,
        incomingInternalFlowPerMin: gateBZone.incomingInternalFlowPerMin ?? 0,
        effectiveExitRatePerMin:
          (gateBZone.rollingExitThroughputPerMin ?? 0) > 0
            ? gateBZone.rollingExitThroughputPerMin!
            : gateBZone.exitRatePerMin,
        upstreamWaitingQueue: routePlazaGateBPrev?.waitingQueue ?? gateBZone.upstreamWaitingQueue ?? 0,
        queueGrowthPerMin: gateBZone.queueGrowthPerMin ?? 0,
        exitObstructed:
          !gateBOpen || routePlazaGateBPrev?.status === 'blocked',
        activeEvacuation: stageEvacuating || plazaEvacuating,
        enableUpstreamRegulation,
        thresholds: config.exitThresholds,
      })
    : null;

  // 2. Compute capacity-constrained route requests against a frozen pre-transfer stock snapshot
  //    so no occupant can cross more than one edge in a single step and no zone goes negative.
  const availableStock = new Map<string, number>();
  for (const z of zones) availableStock.set(z.id, z.currentOccupants);

  interface PlannedRouteTransfer {
    route: VenueRoute;
    senderId: string;
    receiverId: string;
    requestedPerMin: number;
    cappedPerMin: number;
    integerUnits: number;
    nextResidual: number;
  }

  const planned: PlannedRouteTransfer[] = [];

  for (const route of routes) {
    const isEmergencyDiversionRoute =
      (emergencyCorridorDiversionFrom.has('main-stage') && route.id === 'route-emerg-corridor-stage') ||
      (emergencyCorridorDiversionFrom.has('central-plaza') && route.id === 'route-emerg-corridor-plaza') ||
      (route.id === 'route-emerg-corridor-plaza' && (zoneById.get('emergency-corridor')?.currentOccupants ?? 0) > 0);

    if (!isRouteEligibleForAgent(route, 'attendee') && !isEmergencyDiversionRoute) {
      route.currentUtilizationPct = 0;
      route.requestedFlowPerMin = 0;
      route.transferredFlowPerMin = 0;
      route.waitingQueue = 0;
      continue;
    }
    const fromZone = zoneById.get(route.fromZoneId);
    const toZone = zoneById.get(route.toZoneId);
    if (!fromZone || !toZone) continue;

    if (
      (fromZone.isGate && isZoneBlockedForCrowd(fromZone)) ||
      (toZone.isGate && isZoneBlockedForCrowd(toZone))
    ) {
      route.currentUtilizationPct = 0;
      route.requestedFlowPerMin = 0;
      route.transferredFlowPerMin = 0;
      route.waitingQueue = 0;
      route.flowResidual = 0;
      continue;
    }

    if (
      fromZone.kind === 'medical' ||
      fromZone.kind === 'volunteer' ||
      toZone.kind === 'medical' ||
      toZone.kind === 'volunteer' ||
      ((fromZone.kind === 'corridor' || toZone.kind === 'corridor') && !isEmergencyDiversionRoute)
    ) {
      route.currentUtilizationPct = 0;
      route.requestedFlowPerMin = 0;
      route.transferredFlowPerMin = 0;
      route.waitingQueue = 0;
      continue;
    }

    let desiredFlowPerMin = 0; // signed: + means fromZone -> toZone, - means toZone -> fromZone
    const fromBlocked = isZoneBlockedForCrowd(fromZone);
    const toBlocked = isZoneBlockedForCrowd(toZone);

    if (route.fromZoneId === 'gate-a' && route.toZoneId === 'central-plaza') {
      if (!fromBlocked && !toBlocked && fromZone.currentOccupants > 0) {
        desiredFlowPerMin = fromZone.currentOccupants * 0.85;
      }
    } else if (route.fromZoneId === 'gate-a' && route.toZoneId === 'vendor-dock') {
      if (!fromBlocked && !toBlocked && !stallsRelocated && fromZone.currentOccupants > 0) {
        const stallRatio = toZone.currentOccupants / Math.max(1, toZone.configuredCapacity);
        const surgeBoost = 0.09 + Math.max(0, config.arrivalPressureMultiplier - 0.65) * 0.16;
        const headroom = Math.max(0.05, 1.0 - stallRatio);
        desiredFlowPerMin = fromZone.currentOccupants * surgeBoost * (0.45 + headroom);
      }
    } else if (route.fromZoneId === 'central-plaza' && route.toZoneId === 'main-stage') {
      if (stageEvacuating || toBlocked) {
        // Evacuate Main Stage -> Central Plaza proportionally to real Main Stage occupants;
        // throughput is bounded strictly by route.capacityPerMin and remaining Main Stage occupants.
        if (toZone.currentOccupants > 0 && !fromBlocked) {
          desiredFlowPerMin = -toZone.currentOccupants * 1.15;
        }
      } else if (stageEntryClosed || fromBlocked) {
        desiredFlowPerMin = 0;
      } else if (fromZone.currentOccupants > 0) {
        const surgePush = 0.14 + Math.max(0, config.arrivalPressureMultiplier - 1) * 0.05;
        desiredFlowPerMin = fromZone.currentOccupants * surgePush;
      }
    } else if (route.fromZoneId === 'gate-b' && route.toZoneId === 'central-plaza') {
      if (plazaEvacuating) {
        if (toZone.currentOccupants > 0) {
          desiredFlowPerMin = -toZone.currentOccupants * 1.15;
        }
      } else if (toZone.currentOccupants > 0) {
        const plazaRatio = toZone.currentOccupants / Math.max(1, toZone.configuredCapacity);
        desiredFlowPerMin = -toZone.currentOccupants * (0.05 + plazaRatio * 0.08);
      }
    } else if (route.fromZoneId === 'central-plaza' && route.toZoneId === 'vendor-dock') {
      const plazaRatio = fromZone.currentOccupants / Math.max(1, fromZone.configuredCapacity);
      const stallRatio = toZone.currentOccupants / Math.max(1, toZone.configuredCapacity);
      if (toBlocked || stallsRelocated) {
        if (!fromBlocked && toZone.currentOccupants > 0) {
          desiredFlowPerMin = -toZone.currentOccupants * 0.65;
        }
      } else if (!stageEvacuating && !fromBlocked) {
        const surgeDemandBonus = Math.max(0, config.arrivalPressureMultiplier - 1.0) * 0.14;
        const targetStallRatio = Math.min(0.95, Math.max(0.28, plazaRatio * 0.92 + surgeDemandBonus));
        if (targetStallRatio > stallRatio + 0.02 && fromZone.currentOccupants > 0) {
          const desiredInflow = (targetStallRatio - stallRatio) * toZone.configuredCapacity * 1.65;
          desiredFlowPerMin = Math.min(desiredInflow, fromZone.currentOccupants * 0.45);
        } else if (stallRatio > targetStallRatio + 0.05 && toZone.currentOccupants > 0) {
          const desiredOutflow = (stallRatio - targetStallRatio) * toZone.configuredCapacity * 1.1;
          desiredFlowPerMin = -Math.min(toZone.currentOccupants * 0.9, desiredOutflow);
        }
      }
    } else if (route.id === 'route-emerg-corridor-stage') {
      // toZone is main-stage, fromZone is emergency-corridor
      if (emergencyCorridorDiversionFrom.has('main-stage') && toZone.currentOccupants > 0 && !fromBlocked) {
        desiredFlowPerMin = -Math.min(toZone.currentOccupants * 0.9, route.capacityPerMin);
      }
    } else if (route.id === 'route-emerg-corridor-plaza') {
      // toZone is central-plaza, fromZone is emergency-corridor
      if (emergencyCorridorDiversionFrom.has('central-plaza') && toZone.currentOccupants > 0 && !fromBlocked) {
        desiredFlowPerMin = -Math.min(toZone.currentOccupants * 0.9, route.capacityPerMin);
      } else if (!emergencyCorridorDiversionActive && fromZone.currentOccupants > 0 && !toBlocked) {
        // When Emergency Corridor diversion ends, gently clear overflow back into Central Plaza
        desiredFlowPerMin = Math.min(fromZone.currentOccupants * 0.9, route.capacityPerMin);
      }
    }

    let effectiveCapPerMin = Math.max(0, route.capacityPerMin);
    if (
      route.id === 'route-gateb-plaza' &&
      desiredFlowPerMin < 0 &&
      preExitEval
    ) {
      effectiveCapPerMin = Math.min(
        effectiveCapPerMin,
        Math.max(0, route.capacityPerMin * preExitEval.plazaToGateBReleaseFactor),
        Math.max(0, preExitEval.plazaToGateBMaxFlowPerMin)
      );
    } else if (
      route.id === 'route-plaza-stage' &&
      preExitEval &&
      preExitEval.stageToPlazaThrottleFactor < 1
    ) {
      effectiveCapPerMin = Math.min(
        effectiveCapPerMin,
        route.capacityPerMin * preExitEval.stageToPlazaThrottleFactor
      );
    }

    const reqAbs = Math.abs(desiredFlowPerMin);
    const cappedAbs = Math.min(reqAbs, effectiveCapPerMin);
    const sign = desiredFlowPerMin >= 0 ? 1 : -1;
    const senderId = sign >= 0 ? route.fromZoneId : route.toZoneId;
    const receiverId = sign >= 0 ? route.toZoneId : route.fromZoneId;

    // Reset residual if flow direction flips
    const prevResSigned = route.flowResidual ?? 0;
    const alignedPrevRes =
      prevResSigned === 0 || Math.sign(prevResSigned) === sign ? Math.abs(prevResSigned) : 0;
    const rawUnits = cappedAbs * dtMin + alignedPrevRes;
    const intUnits = Math.floor(rawUnits);
    const remUnits = rawUnits - intUnits;

    planned.push({
      route,
      senderId,
      receiverId,
      requestedPerMin: reqAbs,
      cappedPerMin: cappedAbs,
      integerUnits: intUnits,
      nextResidual: sign * remUnits,
    });
  }

  // Enforce aggregate outbound capacity from each zone so combined outbound edges never exceed available stock
  const outboundBySender = new Map<string, PlannedRouteTransfer[]>();
  for (const item of planned) {
    const list = outboundBySender.get(item.senderId) ?? [];
    list.push(item);
    outboundBySender.set(item.senderId, list);
  }

  const deltas = new Map<string, number>();
  for (const z of zones) deltas.set(z.id, 0);
  const plannedInbound = new Map<string, number>();
  for (const z of zones) plannedInbound.set(z.id, 0);

  for (const [senderId, items] of outboundBySender.entries()) {
    const stock = Math.max(0, availableStock.get(senderId) ?? 0);
    const totalRequestedInt = items.reduce((sum, it) => sum + it.integerUnits, 0);
    const scale = totalRequestedInt > stock && totalRequestedInt > 0 ? stock / totalRequestedInt : 1;

    let assignedFromSender = 0;
    for (const it of items) {
      const destZone = zoneById.get(it.receiverId);
      const destCap = destZone ? Math.max(0, destZone.configuredCapacity) : Infinity;
      const destStart = destZone ? destZone.currentOccupants : 0;
      const destInboundSoFar = plannedInbound.get(it.receiverId) ?? 0;
      const destHeadroom =
        destZone && destStart <= destCap
          ? Math.max(0, destCap - destStart - destInboundSoFar)
          : destZone && destStart > destCap
            ? 0
            : Infinity;

      let actualTransfer =
        scale < 1
          ? Math.floor(it.integerUnits * scale)
          : it.integerUnits;
      actualTransfer = Math.min(
        actualTransfer,
        Math.max(0, stock - assignedFromSender),
        destHeadroom
      );
      assignedFromSender += actualTransfer;
      plannedInbound.set(it.receiverId, destInboundSoFar + actualTransfer);

      deltas.set(it.senderId, (deltas.get(it.senderId) ?? 0) - actualTransfer);
      deltas.set(it.receiverId, (deltas.get(it.receiverId) ?? 0) + actualTransfer);
      if (actualTransfer > 0) {
        movementEvents.push({
          sourceZoneId: it.senderId,
          destinationZoneId: it.receiverId,
          routeId: it.route.id,
          transferredCount: actualTransfer,
          category: 'internal_transfer',
        });
      }

      const transferredRate = dtMin > 0 ? actualTransfer / dtMin : it.cappedPerMin;
      netTransferRatePerMin.set(
        it.senderId,
        (netTransferRatePerMin.get(it.senderId) ?? 0) - transferredRate
      );
      netTransferRatePerMin.set(
        it.receiverId,
        (netTransferRatePerMin.get(it.receiverId) ?? 0) + transferredRate
      );
      inboundTransferRatePerMin.set(
        it.receiverId,
        (inboundTransferRatePerMin.get(it.receiverId) ?? 0) + transferredRate
      );

      // Push incoming transfers to Gate B's entry traversal slot so dwell time is enforced
      if (it.receiverId === 'gate-b' && actualTransfer > 0) {
        const gb = zoneById.get('gate-b');
        if (gb && gb.traversalBuckets) {
          gb.traversalBuckets[GATE_B_TRAVERSAL_SLOTS - 1] += actualTransfer;
        }
      }

      it.route.requestedFlowPerMin = Number(it.requestedPerMin.toFixed(1));
      it.route.transferredFlowPerMin = Number(transferredRate.toFixed(1));
      const unmetPerMin = Math.max(0, it.requestedPerMin - transferredRate);
      it.route.waitingQueue = Math.round(unmetPerMin * Math.max(dtMin, 0.25));
      it.route.flowResidual = it.nextResidual;
      it.route.currentUtilizationPct = Number(
        Math.min(100, (it.cappedPerMin / Math.max(1, it.route.capacityPerMin)) * 100).toFixed(1)
      );
    }
  }

  // Note if Main Stage / Central Plaza has secondary congestion when Exit Gate B is blocked
  if (!gateBOpen && plazaZone && plazaEvacuating) {
    plazaZone.operationalRestrictions = Array.from(
      new Set([
        ...plazaZone.operationalRestrictions.filter((r) => !r.startsWith('Exit Gate B')),
        'Exit Gate B unavailable — crowd holding in Central Plaza',
      ])
    );
  } else if (plazaZone) {
    plazaZone.operationalRestrictions = plazaZone.operationalRestrictions.filter(
      (r) => !r.startsWith('Exit Gate B unavailable')
    );
  }

  // 3. Apply conserved transfers & recompute metrics/forecasts without forging freshness
  let totalOccupants = 0;
  for (const zone of zones) {
    zone.currentOccupants = Math.max(0, zone.currentOccupants + (deltas.get(zone.id) ?? 0));
    const metrics = calculateZoneMetrics(
      zone.currentOccupants,
      zone.usableAreaSqm,
      zone.configuredCapacity
    );
    zone.occupancyPercentage = metrics.occupancyPercentage;
    zone.densityPerSqm = metrics.densityPerSqm;

    if (zone.occupancyPercentage > 100) {
      const overMsg = `OVER CAPACITY (>100%) — ${zone.currentOccupants}/${zone.configuredCapacity}`;
      zone.operationalRestrictions = Array.from(
        new Set([
          ...zone.operationalRestrictions.filter((r) => !r.startsWith('OVER CAPACITY')),
          overMsg,
        ])
      );
    } else if (zone.operationalRestrictions.some((r) => r.startsWith('OVER CAPACITY'))) {
      zone.operationalRestrictions = zone.operationalRestrictions.filter(
        (r) => !r.startsWith('OVER CAPACITY')
      );
    }

    if (!zone.isGate) {
      const netT = netTransferRatePerMin.get(zone.id) ?? 0;
      zone.entryRatePerMin = Number(Math.max(0, netT).toFixed(1));
      zone.exitRatePerMin = Number(Math.max(0, -netT).toFixed(1));
    }

    if (zone.dataSource === 'synthetic_simulation') {
      zone.lastUpdatedIso = config.nowIso;
      zone.dataQuality = 'moderate';
    } else {
      zone.dataQuality = evaluateDataFreshness(zone.lastUpdatedIso, nowMs, staleCutoffMs);
    }

    const forecast = computeZoneForecast(
      zone,
      zone.isGate ? netTransferRatePerMin.get(zone.id) ?? 0 : 0,
      config.warningThresholdPct,
      config.interventionThresholdPct,
      nowMs,
      staleCutoffMs
    );
    zone.forecast5mOccupants = forecast.forecast5mOccupants;
    zone.forecast5mPercentage = forecast.forecast5mPercentage;
    zone.estimatedThresholdCrossMin = forecast.estimatedThresholdCrossMin;
    zone.forecastConfidence = forecast.forecastConfidence;
    zone.forecastRationale = forecast.forecastRationale;
    totalOccupants += zone.currentOccupants;
  }

  // 4. Recompute authoritative post-transfer Exit Gate B telemetry & update Gate A/Plaza regulation state
  const routePlazaGateBNow = routes.find((r) => r.id === 'route-gateb-plaza');
  if (gateBZone) {
    const incomingToGateB = Number((inboundTransferRatePerMin.get('gate-b') ?? 0).toFixed(1));
    const upstreamWait = Math.round(routePlazaGateBNow?.waitingQueue ?? 0);
    const prevWait = gateBZone.prevUpstreamWaitingQueue ?? upstreamWait;
    const queueGrowthPerMin = dtMin > 0 ? Number(((upstreamWait - prevWait) / dtMin).toFixed(1)) : 0;

    const postEval = evaluateExitCongestionAndRegulation({
      gateB: gateBZone,
      plaza: plazaZone,
      mainStage,
      gateA: gateAZone,
      maxPhysicalExitPerMin: gateBMaxPhysicalExitPerMin * config.departureRateMultiplier,
      incomingInternalFlowPerMin: incomingToGateB,
      effectiveExitRatePerMin:
        (gateBZone.rollingExitThroughputPerMin ?? 0) > 0
          ? gateBZone.rollingExitThroughputPerMin!
          : gateBZone.exitRatePerMin,
      upstreamWaitingQueue: upstreamWait,
      queueGrowthPerMin,
      exitObstructed: !gateBOpen || routePlazaGateBNow?.status === 'blocked',
      activeEvacuation: stageEvacuating || plazaEvacuating,
      enableUpstreamRegulation,
      thresholds: config.exitThresholds,
    });

    const wasActive = Boolean(gateBZone.exitCongestionWasActive);
    const nowActive =
      postEval.congestionRisk === 'elevated' ||
      postEval.congestionRisk === 'high' ||
      postEval.congestionRisk === 'critical';
    const justCleared = wasActive && postEval.congestionRisk === 'normal';

    gateBZone.incomingInternalFlowPerMin = incomingToGateB;
    gateBZone.prevUpstreamWaitingQueue = gateBZone.upstreamWaitingQueue ?? 0;
    gateBZone.upstreamWaitingQueue = upstreamWait;
    gateBZone.queueGrowthPerMin = queueGrowthPerMin;
    gateBZone.throughputUtilizationPct = postEval.throughputUtilizationPct;
    gateBZone.congestionRisk = postEval.congestionRisk;
    gateBZone.congestionReasons = postEval.reasons;
    gateBZone.estimatedQueueClearanceMin = postEval.estimatedQueueClearanceMin;
    gateBZone.upstreamReleaseRatePct = postEval.upstreamReleaseRatePct;
    gateBZone.regulationStatus = postEval.regulationStatus;
    gateBZone.exitCongestionWasActive = nowActive;
    gateBZone.exitCongestionCleared = justCleared;

    if (plazaZone) {
      plazaZone.upstreamReleaseRatePct = postEval.upstreamReleaseRatePct;
      plazaZone.regulationStatus = postEval.regulationStatus;
      plazaZone.upstreamWaitingQueue = upstreamWait;
    }

    if (gateAZone) {
      if (postEval.shouldSuspendGateA) {
        gateAZone.autoEntrySuspended = true;
      } else if (postEval.shouldRestoreGateA) {
        gateAZone.autoEntrySuspended = false;
      }
      gateAZone.regulationStatus = gateAZone.autoEntrySuspended ? 'suspended' : 'normal';
    }
  }

  return {
    zones,
    routes,
    movementEvents,
    netExternalArrivals,
    netExternalDepartures,
    totalOccupants,
  };
}

const ATTENDEE_VISITOR_ZONES = new Set([
  'gate-a',
  'central-plaza',
  'main-stage',
  'vendor-dock',
  'gate-b',
]);

/**
 * Computes integer target particle allocation across active visitor zones matching
 * zone.currentOccupants proportions strictly via largest-remainder apportionment.
 */
function allocateDesiredParticlesByZone(
  visitorZones: VenueZone[],
  representationRatio: number
): { desiredTotal: number; desiredByZone: Map<string, number> } {
  const totalOcc = visitorZones.reduce((s, z) => s + Math.max(0, z.currentOccupants), 0);
  const desiredByZone = new Map<string, number>();
  if (totalOcc <= 0) return { desiredTotal: 0, desiredByZone };

  const desiredTotal = Math.min(
    400,
    Math.max(1, Math.round(totalOcc / Math.max(1, representationRatio)))
  );

  const remainders: { id: string; rem: number }[] = [];
  let assigned = 0;
  for (const z of visitorZones) {
    const exact = (Math.max(0, z.currentOccupants) / totalOcc) * desiredTotal;
    const floorVal = Math.floor(exact);
    desiredByZone.set(z.id, floorVal);
    assigned += floorVal;
    remainders.push({ id: z.id, rem: exact - floorVal });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < desiredTotal - assigned && i < remainders.length; i++) {
    const id = remainders[i].id;
    desiredByZone.set(id, (desiredByZone.get(id) ?? 0) + 1);
  }
  return { desiredTotal, desiredByZone };
}

/**
 * Generates and steps instanced CrowdAgent particles derived strictly from visitor zones
 * and conserved MovementEvents.
 * Rules enforced:
 * - Empty venue (0 total active visitor occupants) -> returns [] (zero crowd particles).
 * - Closed or incident-restricted Gate A/B: zero new spawns, zero particles lingering in/walking across closed gates.
 * - Any non-gate zone blocked mid-walk turns walking particles back toward their origin zone instead of teleporting.
 * - Zero Exit Gate B -> Entry Gate A particle recycling.
 * - Zero phantom Stage evacuations when Main Stage has no excess occupants to move.
 */
export function syncAgentsWithZones(
  prevAgents: CrowdAgent[],
  zones: VenueZone[],
  routes: VenueRoute[],
  representationRatio: number,
  seed: number,
  dtSec: number,
  activeInterventions: Intervention[] = [],
  movementEvents: MovementEvent[] = []
): CrowdAgent[] {
  const rng = mulberry32(seed);
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const gateA = zoneMap.get('gate-a');
  const gateAClosed = Boolean(gateA && isZoneBlockedForCrowd(gateA));
  const mainStage = zoneMap.get('main-stage');
  const emergencyCorridorDiversionActive = activeInterventions.some(
    (i) => (i.status === 'approved' || i.status === 'modified') && i.targetZoneId === 'emergency-corridor'
  );
  const emergencyCorridorOccupants = zoneMap.get('emergency-corridor')?.currentOccupants ?? 0;
  const includeEmergencyCorridorForVisitors =
    emergencyCorridorDiversionActive || emergencyCorridorOccupants > 0;

  const visitorZoneSet = new Set(ATTENDEE_VISITOR_ZONES);
  if (includeEmergencyCorridorForVisitors) {
    visitorZoneSet.add('emergency-corridor');
  }

  const stageEvacuating = Boolean(
    mainStage?.stageEvacuating ||
      activeInterventions.some(
        (i) =>
          i.zoneId === 'main-stage' &&
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId !== 'emergency-corridor'
      )
  );
  const stageEntryClosed = Boolean(
    mainStage?.stageEntryClosed ||
      stageEvacuating ||
      activeInterventions.some(
        (i) =>
          i.zoneId === 'main-stage' &&
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId === 'emergency-corridor'
      ) ||
      (mainStage ? isZoneBlockedForCrowd(mainStage) : false)
  );

  const gateB = zoneMap.get('gate-b');
  const gateBReleaseScale = Math.max(0.32, Math.min(1.0, (gateB?.upstreamReleaseRatePct ?? 100) / 100));
  const gateASuspended = Boolean(gateA?.autoEntrySuspended);

  const blockedGateIds = new Set(
    zones.filter((z) => z.isGate && isZoneBlockedForCrowd(z)).map((z) => z.id)
  );
  const blockedZoneIds = new Set(
    zones.filter((z) => isZoneBlockedForCrowd(z)).map((z) => z.id)
  );

  const activeVisitorZones = zones.filter(
    (z) => visitorZoneSet.has(z.id) && !blockedGateIds.has(z.id)
  );

  const { desiredTotal, desiredByZone } = allocateDesiredParticlesByZone(
    activeVisitorZones,
    representationRatio
  );

  if (desiredTotal <= 0) {
    return [];
  }

  const eligibleWalkRoutes = routes.filter((r) => {
    const isEmergencyVisitorWalk =
      includeEmergencyCorridorForVisitors &&
      (r.id === 'route-emerg-corridor-stage' || r.id === 'route-emerg-corridor-plaza');
    if (!isRouteEligibleForAgent(r, 'attendee') && !isEmergencyVisitorWalk) return false;
    if (blockedGateIds.has(r.fromZoneId) || blockedGateIds.has(r.toZoneId)) return false;
    if (!visitorZoneSet.has(r.fromZoneId) || !visitorZoneSet.has(r.toZoneId)) return false;
    return zoneMap.has(r.fromZoneId) && zoneMap.has(r.toZoneId);
  });

  const routeById = new Map(eligibleWalkRoutes.map((r) => [r.id, r]));
  const routePlazaStage = eligibleWalkRoutes.find((r) => r.id === 'route-plaza-stage') ?? null;
  const routePlazaGateB = eligibleWalkRoutes.find((r) => r.id === 'route-gateb-plaza') ?? null;
  const safePlazaZone = zoneMap.get('central-plaza') ?? activeVisitorZones[0] ?? zones[0];
  const effectiveRatio = Math.max(
    1,
    activeVisitorZones.reduce((s, z) => s + Math.max(0, z.currentOccupants), 0) / desiredTotal
  );

  // Initial population snapshot when prevAgents is empty: spawn strictly per desiredByZone
  if (prevAgents.length === 0) {
    const initialAgents: CrowdAgent[] = [];
    let idCounter = 0;
    for (const z of activeVisitorZones) {
      const targetN = desiredByZone.get(z.id) ?? 0;
      for (let k = 0; k < targetN; k++) {
        initialAgents.push({
          id: `agent-${idCounter++}`,
          category: 'attendee',
          zoneId: z.id,
          targetZoneId: z.id,
          routeId: null,
          progress: 0,
          position: {
            x: z.center.x + (rng() - 0.5) * Math.max(3, z.size.width * 0.7),
            z: z.center.z + (rng() - 0.5) * Math.max(3, z.size.depth * 0.7),
          },
          representedCount: effectiveRatio,
          evacuating: false,
        });
      }
    }
    return initialAgents;
  }

  // Advance existing valid agents, turning around smoothly if a target non-gate zone/route blocks
  const workingAgents: CrowdAgent[] = [];
  for (let i = 0; i < prevAgents.length; i++) {
    const existing = prevAgents[i];
    if (
      !visitorZoneSet.has(existing.zoneId) ||
      !visitorZoneSet.has(existing.targetZoneId)
    ) {
      continue;
    }

    // Closed gates show no lingering/walking attendee particles behind closed gate barriers
    if (blockedGateIds.has(existing.zoneId) || blockedGateIds.has(existing.targetZoneId)) {
      continue;
    }

    const agent = {
      ...existing,
      position: { ...existing.position },
      representedCount: effectiveRatio,
    };

    // If agent's current route was blocked mid-walk, turn agent back in-place toward origin zone
    if (agent.routeId && !routeById.has(agent.routeId)) {
      agent.routeId = null;
      agent.targetZoneId = agent.zoneId;
      agent.progress = 0;
      agent.evacuating = false;
    }

    if (
      agent.routeId &&
      agent.targetZoneId !== agent.zoneId &&
      blockedZoneIds.has(agent.targetZoneId)
    ) {
      const prevOrig = agent.zoneId;
      agent.zoneId = agent.targetZoneId;
      agent.targetZoneId = prevOrig;
      agent.progress = Math.max(0.05, 1 - agent.progress);
    }

    if (
      (stageEntryClosed || stageEvacuating) &&
      agent.targetZoneId === 'main-stage' &&
      agent.routeId === 'route-plaza-stage'
    ) {
      agent.zoneId = 'main-stage';
      agent.targetZoneId = 'central-plaza';
      agent.progress = Math.max(0.05, 1 - agent.progress);
      agent.evacuating = stageEvacuating;
    }

    const activeRoute = agent.routeId ? routeById.get(agent.routeId) : undefined;
    if (activeRoute) {
      const forward = activeRoute.fromZoneId === agent.zoneId;
      const fromZ = zoneMap.get(agent.zoneId);
      const toZ = zoneMap.get(agent.targetZoneId);
      if (fromZ && toZ) {
        const evacBoost = agent.evacuating ? 2.2 : 1.0;
        const regulationThrottle =
          activeRoute.id === 'route-gateb-plaza' || activeRoute.id === 'route-plaza-stage'
            ? gateBReleaseScale
            : 1.0;
        const speedNorm = (2.1 * evacBoost * regulationThrottle * dtSec) / Math.max(8, activeRoute.lengthMeters);
        agent.progress += speedNorm;

        if (agent.progress >= 1) {
          agent.zoneId = agent.targetZoneId;
          agent.routeId = null;
          agent.progress = 0;

          if (agent.zoneId === 'gate-b') {
            // Reached Exit Gate B: start near inner threshold and traverse outward before departing
            agent.evacuating = false;
            agent.position = {
              x: toZ.center.x + (rng() - 0.5) * toZ.size.width * 0.5,
              z: toZ.center.z - toZ.size.depth * 0.35,
            };
          } else if (agent.zoneId === 'central-plaza' && agent.evacuating && routePlazaGateB && gateBReleaseScale >= 0.45) {
            agent.routeId = routePlazaGateB.id;
            agent.targetZoneId = 'gate-b';
            agent.progress = 0.02;
          } else {
            agent.evacuating = false;
            agent.position = {
              x: toZ.center.x + (rng() - 0.5) * toZ.size.width * 0.62,
              z: toZ.center.z + (rng() - 0.5) * toZ.size.depth * 0.62,
            };
          }
        } else {
          const t = agent.progress;
          const orderedWaypoints = forward ? activeRoute.waypoints : [...activeRoute.waypoints].reverse();
          const pts: Point2D[] = [fromZ.center, ...orderedWaypoints, toZ.center];
          const segFloat = t * (pts.length - 1);
          const idx = Math.min(pts.length - 2, Math.floor(segFloat));
          const localT = segFloat - idx;
          const p0 = pts[idx];
          const p1 = pts[idx + 1];
          const lateralJitter = Math.sin(i * 1.7 + t * 8) * 1.05;
          agent.position = {
            x: p0.x + (p1.x - p0.x) * localT + lateralJitter,
            z: p0.z + (p1.z - p0.z) * localT + lateralJitter * 0.55,
          };
        }
      }
    } else {
      // Gentle circulation within the current zone; attendees crossing Gate B move steadily outward
      const currentZone = zoneMap.get(agent.zoneId) ?? safePlazaZone;
      if (agent.zoneId === 'gate-b') {
        agent.position.x += (rng() - 0.5) * 0.2 * Math.min(2, dtSec * 3);
        agent.position.z += 0.55 * Math.min(2, dtSec);
      } else {
        agent.position.x += (rng() - 0.5) * 0.35 * Math.min(2, dtSec * 3);
        agent.position.z += (rng() - 0.5) * 0.35 * Math.min(2, dtSec * 3);
      }
      const halfW = currentZone.size.width * 0.38;
      const halfD = currentZone.size.depth * 0.38;
      agent.position.x = Math.max(
        currentZone.center.x - halfW,
        Math.min(currentZone.center.x + halfW, agent.position.x)
      );
      agent.position.z = Math.max(
        currentZone.center.z - halfD,
        Math.min(currentZone.center.z + halfD, agent.position.z)
      );
    }

    workingAgents.push(agent);
  }

  // Apply real simulation MovementEvents so 3D walking streams match numeric flows
  if (movementEvents.length > 0) {
    for (const ev of movementEvents) {
      const particleDelta = Math.max(0, Math.round(ev.transferredCount / effectiveRatio));
      if (ev.category === 'external_arrival' && !gateAClosed && !gateASuspended && gateA) {
        for (let k = 0; k < particleDelta && workingAgents.length < desiredTotal; k++) {
          workingAgents.push({
            id: `agent-arr-${seed}-${k}`,
            category: 'attendee',
            zoneId: 'gate-a',
            targetZoneId: 'gate-a',
            routeId: null,
            progress: 0,
            position: {
              x: gateA.center.x + (rng() - 0.5) * 4,
              z: gateA.center.z + (rng() - 0.5) * 3,
            },
            representedCount: effectiveRatio,
            evacuating: false,
          });
        }
      } else if (ev.category === 'internal_transfer' && ev.routeId && routeById.has(ev.routeId)) {
        const r = routeById.get(ev.routeId)!;
        let dispatched = 0;
        for (const agent of workingAgents) {
          if (dispatched >= Math.max(1, particleDelta)) break;
          if (!agent.routeId && agent.zoneId === ev.sourceZoneId) {
            agent.routeId = r.id;
            agent.targetZoneId = ev.destinationZoneId;
            agent.progress = 0.02;
            agent.evacuating =
              (stageEvacuating &&
                ((ev.sourceZoneId === 'main-stage' && ev.destinationZoneId === 'central-plaza') ||
                  (ev.sourceZoneId === 'central-plaza' && ev.destinationZoneId === 'gate-b'))) ||
              (emergencyCorridorDiversionActive && ev.destinationZoneId === 'emergency-corridor');
            dispatched += 1;
          }
        }
      } else if (ev.category === 'external_departure') {
        let removed = 0;
        for (let idx = workingAgents.length - 1; idx >= 0 && removed < Math.max(1, particleDelta); idx--) {
          if (workingAgents[idx].zoneId === 'gate-b' && !workingAgents[idx].routeId) {
            workingAgents.splice(idx, 1);
            removed += 1;
          }
        }
      }
    }
  } else if (stageEvacuating && routePlazaStage) {
    // Static stage evacuation sync only if Main Stage actually holds excess resident particles
    const desiredStageParticles = desiredByZone.get('main-stage') ?? 0;
    let stageResidentCount = workingAgents.filter(
      (a) => a.zoneId === 'main-stage' && !a.evacuating
    ).length;
    let needStageEvacuateCount = Math.max(0, stageResidentCount - desiredStageParticles);
    for (const agent of workingAgents) {
      if (needStageEvacuateCount <= 0) break;
      if (agent.zoneId === 'main-stage' && !agent.evacuating) {
        agent.evacuating = true;
        agent.routeId = routePlazaStage.id;
        agent.targetZoneId = 'central-plaza';
        agent.progress = 0.02;
        needStageEvacuateCount -= 1;
      }
    }
  }

  // Strictly reconcile idle per-zone counts to match desiredByZone (conservation & zero drift)
  const countZoneAssigned = (zId: string) =>
    workingAgents.filter((a) => (a.routeId ? a.targetZoneId === zId : a.zoneId === zId)).length;

  // Trim any excess idle agents in zones above target (never move them to Plaza or recycle Gate B -> Gate A)
  for (const z of activeVisitorZones) {
    const targetN = desiredByZone.get(z.id) ?? 0;
    let excess = countZoneAssigned(z.id) - targetN;
    for (let idx = workingAgents.length - 1; idx >= 0 && excess > 0; idx--) {
      const a = workingAgents[idx];
      if (!a.routeId && a.zoneId === z.id) {
        workingAgents.splice(idx, 1);
        excess -= 1;
      }
    }
  }

  // Add missing idle agents in zones below target
  for (const z of activeVisitorZones) {
    const targetN = desiredByZone.get(z.id) ?? 0;
    let missing = targetN - countZoneAssigned(z.id);
    while (missing > 0 && workingAgents.length < desiredTotal) {
      workingAgents.push({
        id: `agent-reconcile-${z.id}-${workingAgents.length}`,
        category: 'attendee',
        zoneId: z.id,
        targetZoneId: z.id,
        routeId: null,
        progress: 0,
        position: {
          x: z.center.x + (rng() - 0.5) * Math.max(3, z.size.width * 0.65),
          z: z.center.z + (rng() - 0.5) * Math.max(3, z.size.depth * 0.65),
        },
        representedCount: effectiveRatio,
        evacuating: false,
      });
      missing -= 1;
    }
  }

  return workingAgents.slice(0, desiredTotal).map((a, idx) => ({ ...a, id: `agent-${idx}` }));
}
