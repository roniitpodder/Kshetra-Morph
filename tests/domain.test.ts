import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createSeedWorkspace } from '../src/domain/seedData';
import {
  calculateZoneMetrics,
  computeZoneForecast,
  formatPlainCrowdStatus,
  isZoneBlockedForCrowd,
  stepCrowdSimulation,
  syncAgentsWithZones,
} from '../src/simulation/crowdEngine';
import {
  buildGateAEntrySuspendedLedMessage,
  buildGateBCongestionLedMessage,
  buildGateBNormalLedMessage,
  buildGateBRestoredLedMessage,
  buildGateClosedLedMessage,
  buildIncidentActiveLedMessage,
  buildIncidentResolvedLedMessage,
  buildNormalLedMessage,
  buildPlazaRegulatedEvacuationLedMessage,
  buildStageEvacuationLedMessage,
  toPolitePaCaption,
} from '../src/domain/ledSignage';
import { evaluateExitCongestionAndRegulation } from '../src/domain/exitIntelligence';
import { findShortestRoutePath, isRouteEligibleForAgent } from '../src/simulation/routing';
import {
  applyIncidentTransition,
  canTransitionIncidentStatus,
  evaluateSLAStatus,
  rankRespondersForIncident,
} from '../src/domain/incidentMachine';
import { parseIncidentLocally } from '../src/domain/localIncidentParser';
import {
  approveIntervention,
  generateInterventionRecommendation,
  getZoneCooldownRemainingSec,
  triggerEmergencyStop,
} from '../src/domain/interventionEngine';
import {
  advanceBountyStatus,
  validateAndDispatchResource,
} from '../src/domain/resourceEngine';
import {
  DEFAULT_COUNTERFACTUAL_SCENARIOS,
  runCounterfactualComparison,
} from '../src/domain/counterfactualEngine';
import {
  buildIsolatedTamperTestDataset,
  createAuditRecord,
  sha256Hex,
  verifyAuditChain,
} from '../src/domain/auditLedger';
import {
  counterfactualRunRequestSchema,
  createEventSchema,
  ingestReportRequestSchema,
} from '../src/domain/schemas';
import {
  evaluateVendorDeliveries,
  findVendorReroutePath,
} from '../src/domain/vendorDeliveryEngine';
import { ingestIncidentWithGeminiOrFallback } from '../server/geminiIngest';
import type { Incident } from '../src/domain/types';

test('SHA-256 implementation matches Node crypto and detects tampered records', () => {
  const sample = 'kshetra-morph-canonical-payload-2026';
  const expected = crypto.createHash('sha256').update(sample).digest('hex');
  assert.equal(sha256Hex(sample), expected);

  const { intact, tampered } = buildIsolatedTamperTestDataset('test-event');
  const okRes = verifyAuditChain(intact);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.checkedCount, 3);

  const badRes = verifyAuditChain(tampered);
  assert.equal(badRes.valid, false);
  assert.equal(badRes.brokenAtSequence, 2);

  // Also test sequence gap detection
  const gapped = [intact[0], intact[2]];
  assert.equal(verifyAuditChain(gapped).valid, false);
});

test('Crowd simulation strictly conserves population across zone transfers', () => {
  const ws = createSeedWorkspace();
  const initialTotal = ws.zones.reduce((s, z) => s + z.currentOccupants, 0);

  const result = stepCrowdSimulation(ws.zones, ws.routes, {
    dtSeconds: 30,
    arrivalPressureMultiplier: 1.3,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: ws.event.simSeed,
    nowIso: new Date().toISOString(),
  });

  const expectedTotal = initialTotal + result.netExternalArrivals - result.netExternalDepartures;
  assert.equal(result.totalOccupants, expectedTotal);

  const metrics = calculateZoneMetrics(700, 1000, 1000);
  assert.equal(metrics.occupancyPercentage, 70);
  assert.equal(metrics.densityPerSqm, 0.7);
});

test('Forecast returns insufficient data when zone capacity or timestamp is invalid', () => {
  const ws = createSeedWorkspace();
  const badZone = { ...ws.zones[0], configuredCapacity: 0 };
  const forecast = computeZoneForecast(badZone, 0, 60, 75, Date.now());
  assert.equal(forecast.forecastConfidence, 'insufficient');
  assert.equal(forecast.forecastRationale, 'Insufficient data for reliable forecast.');
});

test('Routing respects emergency corridor protection and blocked routes', () => {
  const ws = createSeedWorkspace();
  const emergRoute = ws.routes.find((r) => r.category === 'emergency_only')!;
  assert.equal(isRouteEligibleForAgent(emergRoute, 'attendee'), false);
  assert.equal(isRouteEligibleForAgent(emergRoute, 'vendor'), false);
  assert.equal(isRouteEligibleForAgent(emergRoute, 'responder'), true);

  // Responder from medical-station to main-stage uses emergency corridor
  const respPath = findShortestRoutePath('medical-station', 'main-stage', ws.routes, 'responder', ws.zones);
  assert.equal(respPath.reachable, true);
  assert.equal(respPath.usedEmergencyCorridor, true);

  // Blocking all routes into medical-station leaves no invented route
  const blockedRoutes = ws.routes.map((r) =>
    r.fromZoneId === 'medical-station' || r.toZoneId === 'medical-station'
      ? { ...r, status: 'blocked' as const }
      : r
  );
  const blockedResult = findShortestRoutePath('medical-station', 'main-stage', blockedRoutes, 'responder', ws.zones);
  assert.equal(blockedResult.reachable, false);
  assert.ok(blockedResult.warning);
});

test('Multilingual local parser handles English, Hindi, Odia, Bengali and review triggers', () => {
  const ws = createSeedWorkspace();
  const en = parseIncidentLocally({
    text: 'A water pipe has burst near Gate A, and the crowd is increasing.',
    zones: ws.zones,
  });
  assert.equal(en.detectedLanguage, 'en');
  assert.equal(en.resolvedZoneId, 'gate-a');
  assert.equal(en.category, 'water_supply_issue');

  const hi = parseIncidentLocally({
    text: 'गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है। कृपया सहायता भेजें।',
    zones: ws.zones,
  });
  assert.equal(hi.detectedLanguage, 'hi');
  assert.equal(hi.resolvedZoneId, 'gate-a');

  const or = parseIncidentLocally({
    text: 'ଗେଟ୍ ଏ ପାଖରେ ପାଣି ପାଇପ୍ ଫାଟିଯାଇଛି, ଭିଡ଼ ବଢୁଛି। ଦୟାକରି ସହାୟତା ପଠାନ୍ତୁ।',
    zones: ws.zones,
  });
  assert.equal(or.detectedLanguage, 'or');
  assert.equal(or.resolvedZoneId, 'gate-a');

  const bn = parseIncidentLocally({
    text: 'গেট এ-এর কাছে পানির পাইপ ফেটে গেছে এবং ভিড় বাড়ছে। অনুগ্রহ করে সাহায্য পাঠান।',
    zones: ws.zones,
  });
  assert.equal(bn.detectedLanguage, 'bn');
  assert.equal(bn.resolvedZoneId, 'gate-a');

  const ambiguous = parseIncidentLocally({
    text: 'Help needed',
    zones: ws.zones,
  });
  assert.equal(ambiguous.requiresHumanReview, true);
});

test('Incident state machine, SLA deadlines, and responder ranking work correctly', () => {
  const ws = createSeedWorkspace();
  const nowIso = '2026-11-30T09:00:00.000Z';
  const incident: Incident = {
    id: 'inc-test-1',
    eventId: ws.event.id,
    title: 'Burst water pipe near Gate A',
    originalMessage: 'Water pipe burst near Gate A',
    translatedMessage: 'Water pipe burst near Gate A',
    detectedLanguage: 'en',
    category: 'water_supply_issue',
    locationReference: 'Gate A',
    zoneId: 'gate-a',
    coordinates: { x: -24, z: 22 },
    severity: 'high',
    urgencyScore: 78,
    confidence: 0.9,
    requiredSkills: ['maintenance', 'plumbing'],
    suggestedResponse: 'Send maintenance',
    evidenceSummary: 'Keyword match',
    missingInformation: [],
    requiresHumanReview: false,
    reviewReasons: [],
    aiSource: 'local-fallback',
    status: 'triaged',
    slaBreached: false,
    notes: [],
    reportedByUid: 'coord-1',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    history: [{ status: 'triaged', timestampIso: nowIso, actorId: 'coord-1', actorRole: 'coordinator' }],
  };

  // Invalid jump directly from triaged to resolved must fail
  assert.equal(canTransitionIncidentStatus('triaged', 'resolved', 'fixed').allowed, false);

  // Ranking should pick maintenance engineer R. Das first
  const ranking = rankRespondersForIncident(incident, ws.responders, ws.routes, ws.zones);
  assert.equal(ranking.requiresCoordinatorEscalation, false);
  assert.equal(ranking.recommendations[0].responderId, 'resp-maint-1');

  // If maintenance engineer goes offline, ranking changes
  const modifiedResponders = ws.responders.map((r) =>
    r.id === 'resp-maint-1' ? { ...r, availability: 'offline' as const } : r
  );
  const ranking2 = rankRespondersForIncident(incident, modifiedResponders, ws.routes, ws.zones);
  assert.notEqual(ranking2.recommendations[0].responderId, 'resp-maint-1');

  // SLA evaluation
  const assigned = applyIncidentTransition(incident, 'assigned', 'coord-1', 'coordinator', nowIso, {
    assignedResponderId: 'resp-maint-1',
  });
  const baseMs = Date.parse(nowIso);
  assert.equal(evaluateSLAStatus(assigned, baseMs + 20_000).remainingSec, 40);
  assert.equal(evaluateSLAStatus(assigned, baseMs + 65_000).breached, true);

  // Resolution requires notes
  const ack = applyIncidentTransition(assigned, 'acknowledged', 'vol-1', 'volunteer', nowIso);
  const enRoute = applyIncidentTransition(ack, 'en_route', 'vol-1', 'volunteer', nowIso);
  const onScene = applyIncidentTransition(enRoute, 'on_scene', 'vol-1', 'volunteer', nowIso);
  assert.throws(() => applyIncidentTransition(onScene, 'resolved', 'vol-1', 'volunteer', nowIso));
  const resolved = applyIncidentTransition(onScene, 'resolved', 'vol-1', 'volunteer', nowIso, {
    resolutionNotes: 'Valve isolated and floor barrier placed.',
  });
  assert.equal(resolved.status, 'resolved');
});

test('Intervention cooldown prevents repeated normal actuation while Emergency Stop stays available', () => {
  const ws = createSeedWorkspace();
  const nowMs = Date.UTC(2026, 10, 30, 9, 0, 0);
  const proposal = {
    id: 'int-1',
    eventId: ws.event.id,
    zoneId: 'central-plaza',
    zoneName: 'Central Plaza',
    type: 'led_reroute' as const,
    triggeringEvidence: 'High occupancy',
    currentOccupancyPct: 76,
    forecastOccupancyPct: 82,
    recommendedAction: 'Redirect crowd',
    estimatedImpact: 'Ease pressure',
    confidence: 0.85,
    assumptions: [],
    routeCapacityNote: 'Open',
    safetyChecks: [],
    implementationDurationSec: 60,
    status: 'proposed' as const,
    actuationProgressPct: 0,
    ledMessage: 'USE GATE B',
    paAnnouncementText: 'Please use Gate B',
    createdAtIso: new Date(nowMs).toISOString(),
    updatedAtIso: new Date(nowMs).toISOString(),
  };

  const first = approveIntervention(proposal, [], 'coord-1', 'Coordinator', nowMs);
  assert.equal(first.allowed, true);
  assert.ok(first.updated);

  // Second approval 10s later on same zone must be blocked by 120s cooldown
  const rem = getZoneCooldownRemainingSec('central-plaza', [first.updated!], nowMs + 10_000);
  assert.equal(rem, 110);

  const second = approveIntervention(
    { ...proposal, id: 'int-2' },
    [first.updated!],
    'coord-1',
    'Coordinator',
    nowMs + 10_000
  );
  assert.equal(second.allowed, false);

  // Emergency Stop remains available during cooldown
  const stopped = triggerEmergencyStop(first.updated!, nowMs + 15_000);
  assert.equal(stopped.status, 'emergency_stopped');
});

test('Resource allocation validates inventory, prevents negative stock and duplicate dispatch', () => {
  const ws = createSeedWorkspace();
  const water = ws.resources[0];
  const nowIso = new Date().toISOString();

  const over = validateAndDispatchResource({
    resource: water,
    destinationZoneId: 'central-plaza',
    quantityToDispatch: 999,
    zones: ws.zones,
    routes: ws.routes,
    bountyAmountInr: 50,
    nowIso,
  });
  assert.equal(over.ok, false);

  const ok = validateAndDispatchResource({
    resource: water,
    destinationZoneId: 'central-plaza',
    quantityToDispatch: 40,
    zones: ws.zones,
    routes: ws.routes,
    bountyAmountInr: 50,
    nowIso,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.updatedResource!.availableQuantity, water.availableQuantity - 40);

  // Duplicate dispatch blocked
  const dup = validateAndDispatchResource({
    resource: ok.updatedResource!,
    destinationZoneId: 'central-plaza',
    quantityToDispatch: 10,
    zones: ws.zones,
    routes: ws.routes,
    bountyAmountInr: 50,
    nowIso,
  });
  assert.equal(dup.ok, false);

  // Advance bounty lifecycle
  const offered = advanceBountyStatus(ok.updatedResource!, 'offered', ws.zones);
  assert.equal(offered.ok, true);
});

test('Counterfactual replay runs isolated comparisons without mutating input zones', () => {
  const ws = createSeedWorkspace();
  const beforeOccupants = ws.zones.map((z) => z.currentOccupants);

  const cmpFavorable = runCounterfactualComparison({
    initialZones: ws.zones,
    initialRoutes: ws.routes,
    scenario: DEFAULT_COUNTERFACTUAL_SCENARIOS[0],
    seed: ws.event.simSeed,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
  });
  assert.ok(cmpFavorable.timeline.length > 5);

  const cmpWorse = runCounterfactualComparison({
    initialZones: ws.zones,
    initialRoutes: ws.routes,
    scenario: DEFAULT_COUNTERFACTUAL_SCENARIOS[1],
    seed: ws.event.simSeed,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
  });
  assert.ok(cmpWorse.alternativePeakOccupancyPct >= cmpFavorable.alternativePeakOccupancyPct);

  // Original zones must remain untouched
  assert.deepEqual(
    ws.zones.map((z) => z.currentOccupants),
    beforeOccupants
  );
});

test('Zod schemas validate valid inputs and reject invalid payloads', () => {
  assert.equal(
    createEventSchema.safeParse({
      name: 'X',
      eventType: 'Government & Institutional Summit',
      venueName: 'Hall',
      city: 'Bhubaneswar',
      dateLabel: 'Tomorrow',
    }).success,
    false
  );
  assert.equal(
    ingestReportRequestSchema.safeParse({
      eventId: 'bhubaneswar-summit-2026',
      text: 'Water pipe burst near Gate A',
      preferredLanguage: 'en',
      channel: 'manual_text',
    }).success,
    true
  );
  const auditRec = createAuditRecord({
    id: 'a-1',
    existingChain: [],
    eventId: 'ev-1',
    timestampIso: new Date().toISOString(),
    actorId: 'u-1',
    actorRole: 'coordinator',
    action: 'TEST',
    entityType: 'event',
    entityId: 'ev-1',
    previousState: 'a',
    newState: 'b',
  });
  assert.equal(auditRec.hash.length, 64);
});

test('Gate A closure enforces zero inflow and excludes 3D crowd particles from closed gate', () => {
  const ws = createSeedWorkspace();
  // Seed initial agents while Gate A is open
  const openAgents = syncAgentsWithZones(
    [],
    ws.zones,
    ws.routes,
    ws.event.representationRatio,
    ws.event.simSeed,
    0.2,
    []
  );
  assert.ok(openAgents.some((a) => a.zoneId === 'gate-a' || a.targetZoneId === 'gate-a'));

  // Close Gate A
  const closedZones = ws.zones.map((z) =>
    z.id === 'gate-a' ? { ...z, gateOpen: false, entryRatePerMin: 0, exitRatePerMin: 0 } : z
  );

  const stepRes = stepCrowdSimulation(closedZones, ws.routes, {
    dtSeconds: 10,
    arrivalPressureMultiplier: 2.5,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: ws.event.simSeed,
    nowIso: new Date().toISOString(),
  });

  const gateA = stepRes.zones.find((z) => z.id === 'gate-a')!;
  const gateB = stepRes.zones.find((z) => z.id === 'gate-b')!;
  const gateARoute = stepRes.routes.find((r) => r.fromZoneId === 'gate-a' || r.toZoneId === 'gate-a')!;

  assert.equal(gateA.entryRatePerMin, 0);
  assert.equal(gateA.exitRatePerMin, 0);
  assert.equal(gateARoute.currentUtilizationPct, 0);
  assert.equal(gateB.entryRatePerMin, 0, 'Exit Gate B never accepts external arrivals');

  const closedAgents = syncAgentsWithZones(
    openAgents,
    stepRes.zones,
    stepRes.routes,
    ws.event.representationRatio,
    ws.event.simSeed + 1,
    0.2,
    []
  );
  assert.equal(
    closedAgents.some(
      (a) =>
        a.zoneId === 'gate-a' ||
        a.targetZoneId === 'gate-a' ||
        a.routeId === 'route-gatea-plaza'
    ),
    false,
    'No 3D attendee particle should spawn at, linger in, or walk through closed Gate A'
  );
});

test('Main Stage overflow relief drains occupancy across surge rates while keeping emergency corridor isolated', () => {
  for (const arrivalMult of [1.0, 2.0, 4.5]) {
    const ws = createSeedWorkspace();
    let zones = ws.zones.map((z) => {
      if (z.id !== 'main-stage') return z;
      const nextOcc = Math.round(z.configuredCapacity * 0.78);
      const m = calculateZoneMetrics(nextOcc, z.usableAreaSqm, z.configuredCapacity);
      return {
        ...z,
        currentOccupants: nextOcc,
        occupancyPercentage: m.occupancyPercentage,
        densityPerSqm: m.densityPerSqm,
        entryRatePerMin: 32,
        exitRatePerMin: 8,
      };
    });
    let routes = ws.routes;

    const mainStageBefore = zones.find((z) => z.id === 'main-stage')!;
    const proposal = generateInterventionRecommendation({
      eventId: ws.event.id,
      zone: mainStageBefore,
      allZones: zones,
      existingInterventions: [],
      warningPct: 60,
      interventionPct: 75,
      nowIso: new Date().toISOString(),
    });
    assert.ok(proposal, `Main Stage should generate relief recommendation at ${arrivalMult}x`);
    assert.match(proposal!.recommendedAction, /Gate B/i);

    const approved = approveIntervention(proposal!, [], 'coord-1', 'Coordinator', Date.now());
    assert.equal(approved.allowed, true);
    const activeInterventions = [approved.updated!];

    let totalBefore = zones.reduce((s, z) => s + z.currentOccupants, 0);
    let netArr = 0;
    let netDep = 0;
    for (let tick = 0; tick < 15; tick++) {
      const stepRes = stepCrowdSimulation(zones, routes, {
        dtSeconds: 4,
        arrivalPressureMultiplier: arrivalMult,
        departureRateMultiplier: 1.0,
        warningThresholdPct: 60,
        interventionThresholdPct: 75,
        activeInterventions,
        seed: ws.event.simSeed + tick,
        nowIso: new Date().toISOString(),
      });
      zones = stepRes.zones;
      routes = stepRes.routes;
      netArr += stepRes.netExternalArrivals;
      netDep += stepRes.netExternalDepartures;
    }

    const totalAfter = zones.reduce((s, z) => s + z.currentOccupants, 0);
    assert.equal(totalAfter, totalBefore + netArr - netDep, 'Population conservation must hold');

    const mainStageAfter = zones.find((z) => z.id === 'main-stage')!;
    assert.ok(
      mainStageAfter.occupancyPercentage < mainStageBefore.occupancyPercentage,
      `Main Stage occupancy should drop under relief at ${arrivalMult}x (was ${mainStageBefore.occupancyPercentage}%, now ${mainStageAfter.occupancyPercentage}%)`
    );

    const emergRoute = routes.find((r) => r.category === 'emergency_only')!;
    assert.equal(emergRoute.currentUtilizationPct, 0, 'Emergency corridor must stay closed to crowds');

    const reliefAgents = syncAgentsWithZones(
      [],
      zones,
      routes,
      ws.event.representationRatio,
      ws.event.simSeed,
      0.5,
      activeInterventions
    );
    assert.equal(
      reliefAgents.some((a) => a.routeId === emergRoute.id),
      false,
      'Attendee agents must never enter emergency corridor'
    );
  }
});

test('Plain crowd status labels and strict spawn/evacuation rules work cleanly', () => {
  assert.equal(formatPlainCrowdStatus(42), 'Safe (42%)');
  assert.equal(formatPlainCrowdStatus(68), 'Getting Crowded (68%)');
  assert.equal(formatPlainCrowdStatus(92), 'Too Full — Action Needed (92%)');

  const ws = createSeedWorkspace();
  const initialAgents = syncAgentsWithZones(
    [],
    ws.zones,
    ws.routes,
    ws.event.representationRatio,
    ws.event.simSeed,
    0.2,
    []
  );
  // Attendees never spawn in Medical Tent, Volunteer Hub, or Emergency Lane, and never walk Vendor -> Stage
  assert.equal(
    initialAgents.some(
      (a) =>
        a.zoneId === 'medical-station' ||
        a.targetZoneId === 'medical-station' ||
        a.zoneId === 'volunteer-cp' ||
        a.targetZoneId === 'volunteer-cp' ||
        a.zoneId === 'emergency-corridor' ||
        a.targetZoneId === 'emergency-corridor' ||
        a.routeId === 'route-vendor-stage'
    ),
    false
  );

  // Stop Stage Entry turns around Plaza -> Stage walkers and stops Stage inflow
  const stageLockedZones = ws.zones.map((z) =>
    z.id === 'main-stage' ? { ...z, stageEntryClosed: true } : z
  );
  const walkingIntoStage = [
    {
      id: 'agent-test',
      category: 'attendee' as const,
      zoneId: 'central-plaza',
      targetZoneId: 'main-stage',
      routeId: 'route-plaza-stage',
      progress: 0.4,
      position: { x: 0, z: -8 },
      representedCount: 15,
    },
  ];
  const turnedAgents = syncAgentsWithZones(
    walkingIntoStage,
    stageLockedZones,
    ws.routes,
    ws.event.representationRatio,
    ws.event.simSeed,
    0.25,
    []
  );
  assert.equal(turnedAgents[0].targetZoneId, 'central-plaza');

  // Evacuate Main Stage from 94% drops Stage occupancy down toward ~40% via Plaza -> Exit Gate B
  let evacZones = ws.zones.map((z) => {
    if (z.id !== 'main-stage') return z;
    const occ = Math.round(z.configuredCapacity * 0.94);
    const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
    return {
      ...z,
      currentOccupants: occ,
      occupancyPercentage: m.occupancyPercentage,
      densityPerSqm: m.densityPerSqm,
      stageEntryClosed: true,
      stageEvacuating: true,
    };
  });
  let evacRoutes = ws.routes;
  const startTotal = evacZones.reduce((s, z) => s + z.currentOccupants, 0);
  let netArr = 0;
  let netDep = 0;
  for (let tick = 0; tick < 25; tick++) {
    const res = stepCrowdSimulation(evacZones, evacRoutes, {
      dtSeconds: 4,
      arrivalPressureMultiplier: 1.0,
      departureRateMultiplier: 1.2,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: ws.event.simSeed + tick,
      nowIso: new Date().toISOString(),
    });
    evacZones = res.zones;
    evacRoutes = res.routes;
    netArr += res.netExternalArrivals;
    netDep += res.netExternalDepartures;
  }
  const endTotal = evacZones.reduce((s, z) => s + z.currentOccupants, 0);
  assert.equal(endTotal, startTotal + netArr - netDep);
  const stageEnd = evacZones.find((z) => z.id === 'main-stage')!;
  assert.ok(
    stageEnd.occupancyPercentage <= 45,
    `Stage occupancy should evacuate down toward ~40% (got ${stageEnd.occupancyPercentage}%)`
  );
});

test('Food & Water Stalls gains real crowd under surge via Gate A and Plaza routes and clears when relocated', () => {
  const ws = createSeedWorkspace();
  const gateAVendorRoute = ws.routes.find((r) => r.id === 'route-gatea-vendor');
  assert.ok(gateAVendorRoute, 'Gate A -> Food & Water Stalls route must exist');
  assert.equal(gateAVendorRoute.status, 'open');

  let zones = ws.zones;
  let routes = ws.routes;
  const startStalls = zones.find((z) => z.id === 'vendor-dock')!.currentOccupants;
  const startTotal = zones.reduce((s, z) => s + z.currentOccupants, 0);
  let netArr = 0;
  let netDep = 0;

  for (let tick = 0; tick < 12; tick++) {
    const res = stepCrowdSimulation(zones, routes, {
      dtSeconds: 4,
      arrivalPressureMultiplier: 3.5,
      departureRateMultiplier: 0.7,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: ws.event.simSeed + tick,
      nowIso: new Date().toISOString(),
    });
    zones = res.zones;
    routes = res.routes;
    netArr += res.netExternalArrivals;
    netDep += res.netExternalDepartures;
  }

  const endTotal = zones.reduce((s, z) => s + z.currentOccupants, 0);
  assert.equal(endTotal, startTotal + netArr - netDep, 'Population conservation must hold');

  const stallsHigh = zones.find((z) => z.id === 'vendor-dock')!;
  assert.ok(
    stallsHigh.currentOccupants > startStalls + 30,
    `Food & Water Stalls should grow under high crowd surge (was ${startStalls}, now ${stallsHigh.currentOccupants})`
  );

  // Relocating stalls moves crowd out to quieter Plaza/East Lawn
  let relocZones = zones.map((z) =>
    z.id === 'vendor-dock' ? { ...z, stallsRelocated: true } : z
  );
  let relocRoutes = routes;
  for (let tick = 0; tick < 8; tick++) {
    const res = stepCrowdSimulation(relocZones, relocRoutes, {
      dtSeconds: 4,
      arrivalPressureMultiplier: 1.0,
      departureRateMultiplier: 1.2,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: ws.event.simSeed + 100 + tick,
      nowIso: new Date().toISOString(),
    });
    relocZones = res.zones;
    relocRoutes = res.routes;
  }
  const stallsAfterReloc = relocZones.find((z) => z.id === 'vendor-dock')!;
  assert.ok(
    stallsAfterReloc.currentOccupants < stallsHigh.currentOccupants,
    `Relocating stalls should reduce vendor-dock crowd (${stallsAfterReloc.currentOccupants} < ${stallsHigh.currentOccupants})`
  );
});

test('Incident zone auto-restriction blocks crowd entry while override restores flow and keeps responders moving', () => {
  const ws = createSeedWorkspace();
  const restrictedZones = ws.zones.map((z) =>
    z.id === 'vendor-dock'
      ? { ...z, incidentRestricted: true, restrictionOverridden: false }
      : z
  );
  const stallsRestricted = restrictedZones.find((z) => z.id === 'vendor-dock')!;
  assert.equal(isZoneBlockedForCrowd(stallsRestricted), true);

  // Responder can still reach restricted zone to fix the issue
  const respPath = findShortestRoutePath('volunteer-cp', 'vendor-dock', ws.routes, 'responder', restrictedZones);
  assert.equal(respPath.reachable, true);
  assert.ok(respPath.zoneIds.length >= 2);

  // Override closure allows crowd back in
  const overriddenZone = { ...stallsRestricted, restrictionOverridden: true };
  assert.equal(isZoneBlockedForCrowd(overriddenZone), false);
});

test('Dynamic LED board messages and polite PA captions reflect venue state transitions', () => {
  const gateA = { id: 'gate-a', shortCode: 'Gate A' };
  assert.equal(
    buildNormalLedMessage(),
    'WELCOME TO BHUBANESWAR SUMMIT 2026 — ALL GATES OPEN'
  );
  assert.match(buildGateClosedLedMessage(gateA), /TEMPORARILY CLOSED/i);
  assert.match(buildIncidentActiveLedMessage(gateA), /TEMPORARY MAINTENANCE AT GATE A/i);
  assert.match(buildStageEvacuationLedMessage(), /MAIN STAGE AT CAPACITY/i);
  assert.match(buildIncidentResolvedLedMessage(gateA), /GATE A REOPENED — ISSUE RESOLVED/i);

  const pa = toPolitePaCaption(buildIncidentActiveLedMessage(gateA), 'Entry Gate A');
  assert.match(pa, /Entry Gate A notice/i);
  assert.match(pa, /Gate A/i);
});

test('Empty venue produces zero 3D crowd particles with no phantom floor', () => {
  const ws = createSeedWorkspace();
  const emptyZones = ws.zones.map((z) => ({
    ...z,
    currentOccupants: 0,
    occupancyPercentage: 0,
    densityPerSqm: 0,
  }));
  const agents = syncAgentsWithZones(
    [],
    emptyZones,
    ws.routes,
    ws.event.representationRatio,
    ws.event.simSeed,
    0.2,
    []
  );
  assert.equal(agents.length, 0);
});

test('LED signage distinguishes responder status and never directs visitors to a closed Gate B', () => {
  const gateA = { id: 'gate-a', shortCode: 'Gate A' };
  const dispatched = buildIncidentActiveLedMessage(gateA, {
    responderOnScene: false,
    alternateGateOpen: true,
  });
  assert.match(dispatched, /TEAM DISPATCHED/i);
  assert.match(dispatched, /USE GATE B/i);

  const onSiteGateBClosed = buildIncidentActiveLedMessage(gateA, {
    responderOnScene: true,
    alternateGateOpen: false,
  });
  assert.match(onSiteGateBClosed, /TEAM ON SITE/i);
  assert.doesNotMatch(onSiteGateBClosed, /USE GATE B/i);

  const gateAClosedNoGateB = buildGateClosedLedMessage(gateA, { alternateGateOpen: false });
  assert.doesNotMatch(gateAClosedNoGateB, /USE GATE B/i);
  assert.match(gateAClosedNoGateB, /VOLUNTEER GUIDANCE/i);
});

test('Evacuation strictly obeys route capacity bottlenecks and tracks waitingQueue without artificial floor', () => {
  const ws = createSeedWorkspace();
  const bottleneckRoutes = ws.routes.map((r) =>
    r.id === 'route-plaza-stage' ? { ...r, capacityPerMin: 60 } : r
  );
  const fullStageZones = ws.zones.map((z) => {
    if (z.id !== 'main-stage') return z;
    const occ = 900;
    const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
    return {
      ...z,
      currentOccupants: occ,
      occupancyPercentage: m.occupancyPercentage,
      densityPerSqm: m.densityPerSqm,
      stageEntryClosed: true,
      stageEvacuating: true,
    };
  });

  const stageBefore = fullStageZones.find((z) => z.id === 'main-stage')!.currentOccupants;
  const res = stepCrowdSimulation(fullStageZones, bottleneckRoutes, {
    dtSeconds: 60,
    arrivalPressureMultiplier: 1.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: ws.event.simSeed,
    nowIso: new Date().toISOString(),
  });
  const stageAfter = res.zones.find((z) => z.id === 'main-stage')!.currentOccupants;
  const stageRoute = res.routes.find((r) => r.id === 'route-plaza-stage')!;

  assert.equal(stageBefore - stageAfter, 60, 'Evacuation transfer must strictly obey 60/min route capacity');
  assert.ok((stageRoute.waitingQueue ?? 0) > 0, 'Excess demand above route capacity must register as waitingQueue');
});

test('Forecast allows unclamped percentage above 135% and flags >2m manual counts as stale', () => {
  const ws = createSeedWorkspace();
  const nowMs = Date.UTC(2026, 10, 30, 10, 0, 0);
  const surgingZone = {
    ...ws.zones.find((z) => z.id === 'gate-a')!,
    dataSource: 'manual_gate_counter' as const,
    lastUpdatedIso: new Date(nowMs - 30_000).toISOString(),
    currentOccupants: 300,
    configuredCapacity: 250,
    entryRatePerMin: 80,
    exitRatePerMin: 10,
  };
  const liveForecast = computeZoneForecast(surgingZone, 0, 60, 75, nowMs);
  assert.ok((liveForecast.forecast5mPercentage ?? 0) > 135);
  assert.equal(liveForecast.forecastConfidence, 'high');

  const staleZone = {
    ...surgingZone,
    lastUpdatedIso: new Date(nowMs - 180_000).toISOString(),
  };
  const staleForecast = computeZoneForecast(staleZone, 0, 60, 75, nowMs);
  assert.equal(staleForecast.forecastConfidence, 'stale');
});

test('Counterfactual engine reports throughput/queue metrics and handles empty zones cleanly', () => {
  const ws = createSeedWorkspace();
  const emptyZones = ws.zones.map((z) => ({
    ...z,
    currentOccupants: 0,
    occupancyPercentage: 0,
    densityPerSqm: 0,
  }));
  const emptyRun = runCounterfactualComparison({
    initialZones: emptyZones,
    initialRoutes: ws.routes,
    scenario: DEFAULT_COUNTERFACTUAL_SCENARIOS[0],
    seed: ws.event.simSeed,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
  });
  assert.equal(Number.isNaN(emptyRun.peakOccupancyDeltaPct), false);
  assert.equal(typeof emptyRun.baselineTotalDeparted, 'number');
  assert.equal(typeof emptyRun.alternativePeakWaitingQueue, 'number');
});

test('Counterfactual request Zod schema rejects invalid arrival multiplier', () => {
  const bad = counterfactualRunRequestSchema.safeParse({
    horizonMinutes: 15,
    scenario: {
      ...DEFAULT_COUNTERFACTUAL_SCENARIOS[0],
      gateAArrivalMultiplier: 9.5,
    },
  });
  assert.equal(bad.success, false);

  const ok = counterfactualRunRequestSchema.safeParse({
    horizonMinutes: 15,
    scenario: DEFAULT_COUNTERFACTUAL_SCENARIOS[0],
  });
  assert.equal(ok.success, true);
});

test('stepCrowdSimulation emits MovementEvents consumed by syncAgentsWithZones without Gate B entry recycling or phantom stage exits', () => {
  const ws = createSeedWorkspace();
  const stageQuietZones = ws.zones.map((z) =>
    z.id === 'main-stage'
      ? {
          ...z,
          stageEvacuating: true,
          stageEntryClosed: true,
          currentOccupants: 0,
          occupancyPercentage: 0,
          densityPerSqm: 0,
        }
      : z
  );

  const stepRes = stepCrowdSimulation(stageQuietZones, ws.routes, {
    dtSeconds: 4,
    arrivalPressureMultiplier: 1.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: ws.event.simSeed,
    nowIso: new Date().toISOString(),
  });

  assert.ok(Array.isArray(stepRes.movementEvents));
  const stageExitEvent = stepRes.movementEvents.find((m) => m.sourceZoneId === 'main-stage');
  assert.equal(stageExitEvent, undefined, 'Empty main stage must not emit phantom evacuation transfer');

  const agents = syncAgentsWithZones(
    [],
    stepRes.zones,
    stepRes.routes,
    ws.event.representationRatio,
    ws.event.simSeed,
    0.2,
    [],
    stepRes.movementEvents
  );
  assert.equal(
    agents.some((a) => a.zoneId === 'gate-b' && a.targetZoneId === 'gate-a'),
    false,
    'Exit Gate B agents must never recycle straight to Gate A'
  );
});

test('Gate B allowsEntry: false stops Gate A closure LED notice from diverting arriving guests to Exit Gate B', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const wsBefore = useKshetraStore.getState().getActiveWorkspace();
  const gateB = wsBefore.zones.find((z) => z.id === 'gate-b')!;
  assert.equal(gateB.allowsEntry, false);
  assert.equal(gateB.gateOpen, true);

  useKshetraStore.getState().toggleGateOpen('gate-a');
  const wsAfter = useKshetraStore.getState().getActiveWorkspace();
  const gateALed = wsAfter.ledDisplays.find((l) => l.zoneId === 'gate-a')!;
  assert.match(gateALed.message, /TEMPORARILY CLOSED/i);
  assert.doesNotMatch(gateALed.message, /USE GATE B/i);
  assert.match(gateALed.message, /VOLUNTEER GUIDANCE/i);
});

test('Stalls relocation updates zone center, polygon, connected route lengths, resources, and operatorTimeline', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const wsBefore = useKshetraStore.getState().getActiveWorkspace();
  const routeBefore = wsBefore.routes.find((r) => r.id === 'route-gateb-vendor')!;
  const resBefore = wsBefore.resources.find((r) => r.currentZoneId === 'vendor-dock')!;

  useKshetraStore.getState().toggleFoodStallsRelocated();

  const wsAfter = useKshetraStore.getState().getActiveWorkspace();
  const stallsAfter = wsAfter.zones.find((z) => z.id === 'vendor-dock')!;
  const routeAfter = wsAfter.routes.find((r) => r.id === 'route-gateb-vendor')!;
  const resAfter = wsAfter.resources.find((r) => r.id === resBefore.id)!;

  assert.equal(stallsAfter.stallsRelocated, true);
  assert.equal(stallsAfter.center.z, 10);
  const polyAvgZ = stallsAfter.polygon.reduce((s, p) => s + p.z, 0) / stallsAfter.polygon.length;
  assert.equal(polyAvgZ, 10);
  assert.notEqual(routeAfter.lengthMeters, routeBefore.lengthMeters);
  assert.equal(resAfter.position.z, resBefore.position.z + 14);
  assert.ok(
    (wsAfter.operatorTimeline ?? []).some((a) => a.action === 'STALLS_RELOCATED'),
    'Relocation must append STALLS_RELOCATED to operatorTimeline'
  );
});

test('Blocking active route dynamically reroutes en_route responders to alternate corridor', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const inc = await useKshetraStore.getState().ingestFieldReport({
    text: 'Water pipe burst near Gate A requiring maintenance check.',
    channel: 'manual_text',
    preferredLanguage: 'en',
    autoDispatch: true,
  });
  assert.ok(inc);

  const wsMid = useKshetraStore.getState().getActiveWorkspace();
  const enRouteResp = wsMid.responders.find((r) => r.targetIncidentId === inc!.id && r.availability === 'en_route');
  assert.ok(enRouteResp, 'Auto-dispatch should place responder en_route');

  // Block Gate A <-> Volunteer Hub direct service link; responder must reroute via Central Plaza
  useKshetraStore.getState().toggleRouteStatus('route-gatea-vol', 'blocked');

  const wsRerouted = useKshetraStore.getState().getActiveWorkspace();
  const reroutedResp = wsRerouted.responders.find((r) => r.id === enRouteResp!.id)!;
  assert.equal(reroutedResp.availability, 'en_route');
  assert.ok(reroutedResp.walkPath && reroutedResp.walkPath.length >= 2);
  assert.equal(reroutedResp.walkWaypointIdx, 0);
  assert.ok(
    (wsRerouted.operatorTimeline ?? []).some((a) => a.action === 'ROUTE_BLOCKED' && a.routeId === 'route-gatea-vol')
  );
});

test('Duplicate concurrent and same-zone-category field reports attach notes without duplicate pins', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const [first, concurrentDup] = await Promise.all([
    useKshetraStore.getState().ingestFieldReport({
      text: 'Medical help needed at Central Plaza near stage steps',
      channel: 'manual_text',
      preferredLanguage: 'en',
      autoDispatch: false,
    }),
    useKshetraStore.getState().ingestFieldReport({
      text: 'Medical help needed at Central Plaza near stage steps',
      channel: 'manual_text',
      preferredLanguage: 'en',
      autoDispatch: false,
    }),
  ]);
  assert.ok(first);
  assert.equal(concurrentDup, null, 'Concurrent identical submission must be deduplicated');

  const followUp = await useKshetraStore.getState().ingestFieldReport({
    text: 'Guest fainted in Central Plaza crowd, ambulance needed urgently',
    channel: 'whatsapp_virtual',
    preferredLanguage: 'en',
    autoDispatch: false,
  });
  assert.ok(followUp);
  assert.equal(followUp!.id, first!.id, 'Same-zone same-category follow-up must merge into active incident');
  const wsAfter = useKshetraStore.getState().getActiveWorkspace();
  assert.equal(wsAfter.incidents.length, 1);
  assert.ok(wsAfter.incidents[0].notes.length >= 1);
});

test('Counterfactual engine applies recorded operatorTimeline actions without mutating live workspace', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  useKshetraStore.getState().toggleStageEvacuation();
  const ws = useKshetraStore.getState().getActiveWorkspace();
  assert.ok((ws.operatorTimeline ?? []).length >= 1);

  const cmp = runCounterfactualComparison({
    initialZones: ws.zones,
    initialRoutes: ws.routes,
    scenario: DEFAULT_COUNTERFACTUAL_SCENARIOS[0],
    seed: ws.event.simSeed,
    warningThresholdPct: ws.event.warningThresholdPct,
    interventionThresholdPct: ws.event.interventionThresholdPct,
    recordedTimeline: ws.operatorTimeline,
  });

  assert.equal(cmp.usedRecordedActionsCount, ws.operatorTimeline!.length);
  assert.match(cmp.disclaimer, /recorded operator action/i);
});

test('Offline drop queues incident, assignment, and readiness updates and flags conflicts on reconnect', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const inc = await useKshetraStore.getState().ingestFieldReport({
    text: 'Slippery ramp at Gate A during rain',
    channel: 'manual_text',
    preferredLanguage: 'en',
    autoDispatch: true,
  });
  assert.ok(inc);

  useKshetraStore.getState().setSimulateNetworkDrop(true);
  const wsOffline = useKshetraStore.getState().getActiveWorkspace();
  const firstCheckId = wsOffline.readinessChecklist[0].id;
  useKshetraStore.getState().toggleReadinessItem(firstCheckId);
  useKshetraStore.getState().transitionIncident(inc!.id, 'on_scene', { note: 'Arrived offline' });

  // Simulate another coordinator closing the incident while this device stayed offline
  useKshetraStore.getState().updateActiveWorkspace((curr) => ({
    ...curr,
    incidents: curr.incidents.map((item) =>
      item.id === inc!.id ? { ...item, status: 'closed' } : item
    ),
  }));

  assert.equal(useKshetraStore.getState().offlineQueue.length, 2);

  // Restore network and sync -> readiness item syncs, closed-incident update marks conflict
  useKshetraStore.setState({ simulateNetworkDrop: false });
  await useKshetraStore.getState().syncOfflineQueue();

  const queueAfter = useKshetraStore.getState().offlineQueue;
  assert.equal(queueAfter.length, 1);
  assert.equal(queueAfter[0].status, 'conflict');
  assert.match(queueAfter[0].errorNote ?? '', /closed/i);
});

test('Judge Demo preserves pre-demo state on exit and Express API enforces auth/session isolation', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  useKshetraStore.getState().setSimSpeed(4);
  useKshetraStore.getState().setSurgeLevel(60);
  useKshetraStore.getState().setSelectedZoneId('vendor-dock');
  useKshetraStore.getState().startJudgeDemo('hi');

  assert.equal(useKshetraStore.getState().judgeDemo.active, true);
  assert.equal(useKshetraStore.getState().simSpeed, 2);
  useKshetraStore.getState().advanceJudgeDemoTick(16);
  assert.equal(useKshetraStore.getState().judgeDemo.stageIndex, 1);

  useKshetraStore.getState().exitJudgeDemo();
  assert.equal(useKshetraStore.getState().judgeDemo.active, false);
  assert.equal(useKshetraStore.getState().simSpeed, 4);
  assert.equal(useKshetraStore.getState().surgeLevel, 60);
  assert.equal(useKshetraStore.getState().selectedZoneId, 'vendor-dock');

  // Express API contract checks on ephemeral port with listener skipped
  process.env.KSHETRA_SKIP_SERVER_LISTEN = '1';
  const { createKshetraServerApp } = await import('../server');
  const app = createKshetraServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    // Missing eventId -> 400
    const missingIdRes = await fetch(`${base}/api/v1/zones`);
    assert.equal(missingIdRes.status, 400);

    // Anonymous demo session isolation: event created in Session A is forbidden in Session B
    const createRes = await fetch(`${base}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-demo-session-id': 'session-alpha-01',
      },
      body: JSON.stringify({
        name: 'Session Alpha Isolated Event',
        eventType: 'Government & Institutional Summit',
        venueName: 'Campus Hall',
        city: 'Bhubaneswar',
        dateLabel: 'Tomorrow',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as { event: { id: string } };

    const crossSessionRes = await fetch(
      `${base}/api/v1/zones?eventId=${encodeURIComponent(createdJson.event.id)}`,
      { headers: { 'x-demo-session-id': 'session-beta-02' } }
    );
    assert.equal(crossSessionRes.status, 403);

    // Ingest works cleanly with eventId + returns parsed payload
    const ingestRes = await fetch(`${base}/api/v1/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-demo-session-id': 'session-alpha-01' },
      body: JSON.stringify({
        eventId: 'bhubaneswar-summit-2026',
        text: 'Water pipe burst at Gate A',
        preferredLanguage: 'en',
        channel: 'whatsapp_virtual',
      }),
    });
    assert.equal(ingestRes.status, 200);
    const ingestJson = (await ingestRes.json()) as { parsed: { resolvedZoneId: string } };
    assert.equal(ingestJson.parsed.resolvedZoneId, 'gate-a');

    // Audit verify check returns valid verification payload
    const auditRes = await fetch(`${base}/api/v1/audit/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-demo-session-id': 'session-alpha-01' },
      body: JSON.stringify({ eventId: 'bhubaneswar-summit-2026' }),
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { verification: { valid: boolean } };
    assert.equal(auditJson.verification.valid, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Trusted server-side audit append enforces verified auth, rejects fabricated hashes, serializes concurrency, and persists across restart', async () => {
  process.env.KSHETRA_SKIP_SERVER_LISTEN = '1';
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createKshetraServerApp } = await import('../server');

  const tmpAuditFile = path.join(os.tmpdir(), `kshetra-audit-test-${Date.now()}.json`);
  const tokenMap = new Map<string, { uid: string; email: string; emailVerified: boolean }>([
    ['tok-owner', { uid: 'uid-coord-1', email: 'coord@kshetra.test', emailVerified: true }],
    ['tok-other', { uid: 'uid-other-2', email: 'other@kshetra.test', emailVerified: true }],
    ['tok-unverified', { uid: 'uid-unver-3', email: 'unver@kshetra.test', emailVerified: false }],
  ]);

  const verifyTokenMock = async (req: { headers: Record<string, string | string[] | undefined> }) => {
    const auth = req.headers.authorization;
    if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return { status: 'none' as const };
    const tok = auth.slice(7).trim();
    const identity = tokenMap.get(tok);
    return identity ? { status: 'valid' as const, user: identity } : { status: 'invalid' as const };
  };

  let firestoreWrites = 0;
  const startServerInstance = async () => {
    const app = createKshetraServerApp({
      verifyToken: verifyTokenMock as never,
      auditStoreFilePath: tmpAuditFile,
      firestoreAuditWriter: async ({ record }) => {
        firestoreWrites += 1;
        assert.match(record.id, /^seq-\d+$/);
        assert.equal(record.actorId, 'uid-coord-1');
        return { ok: true, status: 200, skipped: false };
      },
    });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    return { server, base: `http://127.0.0.1:${addr.port}` };
  };

  const inst1 = await startServerInstance();
  let connectedEventId = '';

  try {
    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${inst1.base}/api/v1/audit/append`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: 'bhubaneswar-summit-2026',
        action: 'GATE_CLOSED',
        entityType: 'zone',
        entityId: 'gate-a',
        previousState: 'open',
        newState: 'closed',
      }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Unverified email -> 403
    const unverRes = await fetch(`${inst1.base}/api/v1/audit/append`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-unverified' },
      body: JSON.stringify({
        eventId: 'bhubaneswar-summit-2026',
        action: 'GATE_CLOSED',
        entityType: 'zone',
        entityId: 'gate-a',
        previousState: 'open',
        newState: 'closed',
      }),
    });
    assert.equal(unverRes.status, 403);

    // 3. Create connected event owned by uid-coord-1
    const createEvRes = await fetch(`${inst1.base}/api/v1/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-owner' },
      body: JSON.stringify({
        name: 'Audit Persistence Summit',
        eventType: 'Government & Institutional Summit',
        venueName: 'Main Auditorium',
        city: 'Bhubaneswar',
        dateLabel: 'Live Test',
      }),
    });
    assert.equal(createEvRes.status, 201);
    const createdPayload = (await createEvRes.json()) as { event: { id: string; ownerId: string } };
    connectedEventId = createdPayload.event.id;
    assert.equal(createdPayload.event.ownerId, 'uid-coord-1');

    // 4. Cross-owner write -> 403
    const crossOwnerRes = await fetch(`${inst1.base}/api/v1/audit/append`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-other' },
      body: JSON.stringify({
        eventId: connectedEventId,
        action: 'GATE_CLOSED',
        entityType: 'zone',
        entityId: 'gate-a',
        previousState: 'open',
        newState: 'closed',
      }),
    });
    assert.equal(crossOwnerRes.status, 403);

    // 5. Reject client-fabricated hash / sequence / actorId -> 400
    const spoofRes = await fetch(`${inst1.base}/api/v1/audit/append`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-owner' },
      body: JSON.stringify({
        eventId: connectedEventId,
        action: 'GATE_CLOSED',
        entityType: 'zone',
        entityId: 'gate-a',
        previousState: 'open',
        newState: 'closed',
        hash: 'f'.repeat(64),
        actorId: 'spoofed-admin',
        sequence: 99,
      }),
    });
    assert.equal(spoofRes.status, 400);

    // 6. Concurrent valid appends serialize cleanly with consecutive sequences & valid chain
    const concurrentRes = await Promise.all(
      ['ACTION_A', 'ACTION_B', 'ACTION_C', 'ACTION_D'].map((actionName) =>
        fetch(`${inst1.base}/api/v1/audit/append`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-owner' },
          body: JSON.stringify({
            eventId: connectedEventId,
            action: actionName,
            entityType: 'zone',
            entityId: 'gate-a',
            previousState: 'before',
            newState: actionName,
          }),
        })
      )
    );
    for (const r of concurrentRes) {
      assert.equal(r.status, 201);
      const body = (await r.json()) as {
        auditEvent: { id: string; actorId: string; sequence: number };
        verification: { valid: boolean };
        firestoreSynced: boolean;
      };
      assert.equal(body.auditEvent.actorId, 'uid-coord-1');
      assert.equal(body.auditEvent.id, `seq-${body.auditEvent.sequence}`);
      assert.equal(body.verification.valid, true);
      assert.equal(body.firestoreSynced, true);
    }
    assert.equal(firestoreWrites, 4);
  } finally {
    await new Promise<void>((resolve) => inst1.server.close(() => resolve()));
  }

  // 7. Restart persistence: new server instance loads durable audit ledger from disk
  const inst2 = await startServerInstance();
  try {
    const readRes = await fetch(`${inst2.base}/api/v1/audit?eventId=${encodeURIComponent(connectedEventId)}`, {
      headers: { Authorization: 'Bearer tok-owner' },
    });
    assert.equal(readRes.status, 200);
    const readJson = (await readRes.json()) as {
      auditEvents: Array<{ action: string; sequence: number }>;
      verification: { valid: boolean; checkedCount: number };
    };
    assert.equal(readJson.verification.valid, true);
    assert.ok(readJson.auditEvents.length >= 5);
    assert.equal(readJson.auditEvents[readJson.auditEvents.length - 1].sequence, readJson.auditEvents.length);
  } finally {
    await new Promise<void>((resolve) => inst2.server.close(() => resolve()));
    try {
      if (fs.existsSync(tmpAuditFile)) fs.unlinkSync(tmpAuditFile);
    } catch {
      // Ignore temp cleanup failure
    }
  }
});

test('Repeated 90-second Judge Demo execution preserves LEDs, relief, audit integrity, and post-exit manual controls', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  // Run 1: Stage skip fast-forward path
  useKshetraStore.getState().startJudgeDemo('en');
  useKshetraStore.getState().skipJudgeDemoStage(); // -> 15s (Gate A incident + crimson LED + PA + audit)
  const wsAfterSkip2 = useKshetraStore.getState().getActiveWorkspace();
  const gateAAfterSkip = wsAfterSkip2.zones.find((z) => z.id === 'gate-a');
  const gateALedAfterSkip = wsAfterSkip2.ledDisplays.find((l) => l.zoneId === 'gate-a');
  assert.equal(gateAAfterSkip?.gateOpen, false);
  assert.equal(gateAAfterSkip?.incidentRestricted, true);
  assert.equal(gateALedAfterSkip?.tone, 'crimson');

  useKshetraStore.getState().skipJudgeDemoStage(); // -> 35s (Stage surge + relief)
  useKshetraStore.getState().skipJudgeDemoStage(); // -> 55s (Resolution + Gate A reopen)
  useKshetraStore.getState().skipJudgeDemoStage(); // -> 75s (Replay)
  useKshetraStore.getState().skipJudgeDemoStage(); // -> 90s (Complete + audit check)
  assert.equal(useKshetraStore.getState().judgeDemo.elapsedSec, 90);
  const wsRun1 = useKshetraStore.getState().getActiveWorkspace();
  assert.equal(verifyAuditChain(wsRun1.auditEvents).valid, true);
  assert.equal(wsRun1.zones.find((z) => z.id === 'gate-a')?.gateOpen, true);

  useKshetraStore.getState().exitJudgeDemo();
  assert.equal(useKshetraStore.getState().judgeDemo.active, false);

  // Run 2: Full 1-second timeline in Bengali
  useKshetraStore.getState().startJudgeDemo('bn');
  for (let sec = 0; sec < 90; sec += 1) {
    useKshetraStore.getState().tickSimulation(1);
    useKshetraStore.getState().advanceJudgeDemoTick(1);
  }
  assert.equal(useKshetraStore.getState().judgeDemo.elapsedSec, 90);
  assert.equal(useKshetraStore.getState().judgeDemo.paused, true);
  const wsRun2 = useKshetraStore.getState().getActiveWorkspace();
  assert.equal(verifyAuditChain(wsRun2.auditEvents).valid, true);
  assert.equal(wsRun2.zones.find((z) => z.id === 'gate-a')?.gateOpen, true);
  assert.ok(wsRun2.zones.find((z) => z.id === 'main-stage')?.stageEvacuating);

  useKshetraStore.getState().exitJudgeDemo();
  assert.equal(useKshetraStore.getState().judgeDemo.active, false);

  // Post-exit manual controls continue working cleanly
  const gateOpenBefore = useKshetraStore.getState().getActiveWorkspace().zones.find((z) => z.id === 'gate-a')?.gateOpen;
  useKshetraStore.getState().toggleGateOpen('gate-a');
  const gateOpenAfter = useKshetraStore.getState().getActiveWorkspace().zones.find((z) => z.id === 'gate-a')?.gateOpen;
  assert.equal(gateOpenAfter, !gateOpenBefore);
  useKshetraStore.getState().setSurgeLevel(55);
  assert.equal(useKshetraStore.getState().surgeLevel, 55);
});

test('Permanent Gate A entry-only / Gate B exit-only config prevents external arrivals through Gate B', () => {
  const ws = createSeedWorkspace();
  const gateA = ws.zones.find((z) => z.id === 'gate-a');
  const gateB = ws.zones.find((z) => z.id === 'gate-b');
  assert.equal(gateA?.allowsEntry, true);
  assert.equal(gateA?.gateOpen, true);
  assert.equal(gateB?.allowsEntry, false);
  assert.equal(gateB?.gateOpen, true);

  // Even when Gate A is manually closed under high surge, zero external_arrival events occur at Gate B
  const closedGateAZones = ws.zones.map((z) =>
    z.id === 'gate-a' ? { ...z, gateOpen: false, manualGateClosed: true } : z
  );
  const res = stepCrowdSimulation(closedGateAZones, ws.routes, {
    dtSeconds: 10,
    arrivalPressureMultiplier: 3.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: 101,
    nowIso: '2026-11-30T10:00:00.000Z',
  });
  const gateBArrivals = res.movementEvents.filter(
    (e) => e.category === 'external_arrival' && e.destinationZoneId === 'gate-b'
  );
  assert.equal(gateBArrivals.length, 0);
});

test('Gate B enforces physical traversal delay and exact integer conservation before external departure', () => {
  const ws = createSeedWorkspace();
  let zones = ws.zones.map((z) => {
    if (z.id === 'gate-b') {
      const m = calculateZoneMetrics(0, z.usableAreaSqm, z.configuredCapacity);
      return {
        ...z,
        currentOccupants: 0,
        occupancyPercentage: m.occupancyPercentage,
        densityPerSqm: m.densityPerSqm,
        traversalBuckets: Array.from({ length: 12 }, () => 0),
        cumulativeDepartedCount: 0,
      };
    }
    if (z.id === 'central-plaza') {
      const m = calculateZoneMetrics(900, z.usableAreaSqm, z.configuredCapacity);
      return { ...z, currentOccupants: 900, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
    }
    return z;
  });

  // First 1-second tick: people enter Gate B from Plaza, stay inside Gate B traversal buffer (0 immediate exit)
  const step1 = stepCrowdSimulation(zones, ws.routes, {
    dtSeconds: 1,
    arrivalPressureMultiplier: 1.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: 202,
    nowIso: '2026-11-30T10:00:01.000Z',
  });
  const gb1 = step1.zones.find((z) => z.id === 'gate-b')!;
  assert.ok(gb1.currentOccupants > 0, 'People entering Gate B should remain accounted inside Gate B during traversal');
  assert.equal(
    (gb1.traversalBuckets ?? []).reduce((a, b) => a + b, 0),
    gb1.currentOccupants
  );

  // Advance 14 more 1-second ticks so traversal queue completes exit
  zones = step1.zones;
  let totalDepartedObserved = step1.netExternalDepartures;
  for (let i = 0; i < 14; i++) {
    const stepN = stepCrowdSimulation(zones, ws.routes, {
      dtSeconds: 1,
      arrivalPressureMultiplier: 1.0,
      departureRateMultiplier: 1.0,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: 203 + i,
      nowIso: '2026-11-30T10:00:15.000Z',
    });
    zones = stepN.zones;
    totalDepartedObserved += stepN.netExternalDepartures;
    const gbNow = zones.find((z) => z.id === 'gate-b')!;
    assert.equal(
      (gbNow.traversalBuckets ?? []).reduce((a, b) => a + b, 0),
      gbNow.currentOccupants,
      'Gate B traversal buckets must exactly conserve Gate B currentOccupants'
    );
  }
  const gbFinal = zones.find((z) => z.id === 'gate-b')!;
  assert.ok(totalDepartedObserved > 0, 'Departures should occur after traversal delay');
  assert.equal(gbFinal.cumulativeDepartedCount, totalDepartedObserved);
  assert.ok((gbFinal.rollingExitThroughputPerMin ?? 0) > 0);
  assert.ok((gbFinal.throughputUtilizationPct ?? 0) > 0);
});

test('Multi-factor exit congestion intelligence evaluates density, flow imbalance, and obstruction beyond occupancy %', () => {
  const ws = createSeedWorkspace();
  const baseGateB = ws.zones.find((z) => z.id === 'gate-b')!;

  // Moderate occupancy (58%) but high pedestrian density + severe inflow/outflow imbalance -> elevated/high risk
  const modGateB = {
    ...baseGateB,
    currentOccupants: Math.round(baseGateB.configuredCapacity * 0.58),
    occupancyPercentage: 58.0,
    densityPerSqm: 1.25,
    forecast5mPercentage: 82,
  };
  const evalImbalance = evaluateExitCongestionAndRegulation({
    gateB: modGateB,
    plaza: ws.zones.find((z) => z.id === 'central-plaza'),
    mainStage: ws.zones.find((z) => z.id === 'main-stage'),
    gateA: ws.zones.find((z) => z.id === 'gate-a'),
    maxPhysicalExitPerMin: 286,
    incomingInternalFlowPerMin: 340,
    effectiveExitRatePerMin: 180,
    upstreamWaitingQueue: 48,
    queueGrowthPerMin: 16,
    exitObstructed: false,
    activeEvacuation: false,
    enableUpstreamRegulation: true,
  });
  assert.ok(
    evalImbalance.congestionRisk === 'high' || evalImbalance.congestionRisk === 'critical',
    `Expected multi-factor high/critical risk at 58% occupancy under dense inflow imbalance, got ${evalImbalance.congestionRisk}`
  );

  // Obstructed exit gate -> immediate critical risk regardless of low occupancy
  const evalObstructed = evaluateExitCongestionAndRegulation({
    gateB: { ...baseGateB, currentOccupants: 20, occupancyPercentage: 3.6, densityPerSqm: 0.05 },
    maxPhysicalExitPerMin: 286,
    incomingInternalFlowPerMin: 40,
    effectiveExitRatePerMin: 0,
    upstreamWaitingQueue: 0,
    queueGrowthPerMin: 0,
    exitObstructed: true,
    activeEvacuation: false,
    enableUpstreamRegulation: true,
  });
  assert.equal(evalObstructed.congestionRisk, 'critical');
});

test('Intelligent upstream regulation meters Plaza->Gate B, suspends Gate A at critical congestion, keeps Gate B open & corridor free, and auto-restores respecting manual closure', () => {
  const ws = createSeedWorkspace();
  let zones = ws.zones.map((z) => {
    if (z.id === 'gate-b') {
      const occ = Math.round(z.configuredCapacity * 0.9);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return { ...z, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
    }
    if (z.id === 'central-plaza') {
      const occ = Math.round(z.configuredCapacity * 0.72);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return { ...z, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
    }
    if (z.id === 'main-stage') {
      const occ = Math.round(z.configuredCapacity * 0.85);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return {
        ...z,
        stageEvacuating: true,
        stageEntryClosed: true,
        currentOccupants: occ,
        occupancyPercentage: m.occupancyPercentage,
        densityPerSqm: m.densityPerSqm,
      };
    }
    return z;
  });

  // Step under critical exit load
  const resCrit = stepCrowdSimulation(zones, ws.routes, {
    dtSeconds: 4,
    arrivalPressureMultiplier: 2.2,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: 303,
    nowIso: '2026-11-30T10:01:00.000Z',
    enableUpstreamRegulation: true,
  });
  const gbCrit = resCrit.zones.find((z) => z.id === 'gate-b')!;
  const gaCrit = resCrit.zones.find((z) => z.id === 'gate-a')!;
  const corrCrit = resCrit.zones.find((z) => z.id === 'emergency-corridor')!;
  assert.equal(gbCrit.congestionRisk, 'critical');
  assert.equal(gbCrit.gateOpen, true, 'Exit Gate B must stay open for outbound departures');
  assert.ok((gbCrit.upstreamReleaseRatePct ?? 100) < 100, 'Plaza -> Gate B release rate must be metered');
  assert.equal(gaCrit.autoEntrySuspended, true, 'Gate A new external arrivals must auto-suspend on critical exit congestion');
  assert.equal(corrCrit.currentOccupants, 0, 'Emergency corridor must stay unobstructed during crowd regulation');

  // Now clear evacuation & drain Gate B / Plaza -> Gate A auto-restores
  let drainedZones = resCrit.zones.map((z) => {
    if (z.id === 'main-stage') return { ...z, stageEvacuating: false, stageEntryClosed: false, currentOccupants: 200, occupancyPercentage: 25 };
    if (z.id === 'central-plaza') return { ...z, currentOccupants: 240, occupancyPercentage: 20 };
    if (z.id === 'gate-b') {
      return {
        ...z,
        currentOccupants: 60,
        occupancyPercentage: Number(((60 / z.configuredCapacity) * 100).toFixed(1)),
        densityPerSqm: Number((60 / z.usableAreaSqm).toFixed(2)),
        traversalBuckets: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
        upstreamWaitingQueue: 0,
      };
    }
    return z;
  });
  const resRestored = stepCrowdSimulation(drainedZones, ws.routes, {
    dtSeconds: 2,
    arrivalPressureMultiplier: 1.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: 304,
    nowIso: '2026-11-30T10:02:00.000Z',
    enableUpstreamRegulation: true,
  });
  const gaRestored = resRestored.zones.find((z) => z.id === 'gate-a')!;
  assert.equal(gaRestored.autoEntrySuspended, false, 'Gate A should auto-restore once Gate B and Plaza clear');

  // Verify independent manualGateClosed is strictly respected even when autoEntrySuspended clears
  const manualClosedZones = drainedZones.map((z) =>
    z.id === 'gate-a' ? { ...z, gateOpen: false, manualGateClosed: true, autoEntrySuspended: true } : z
  );
  const resManual = stepCrowdSimulation(manualClosedZones, ws.routes, {
    dtSeconds: 2,
    arrivalPressureMultiplier: 1.0,
    departureRateMultiplier: 1.0,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    activeInterventions: [],
    seed: 305,
    nowIso: '2026-11-30T10:02:05.000Z',
    enableUpstreamRegulation: true,
  });
  const gaManual = resManual.zones.find((z) => z.id === 'gate-a')!;
  assert.equal(gaManual.autoEntrySuspended, false);
  assert.equal(gaManual.gateOpen, false, 'Auto-restore must never override manualGateClosed');
});

test('Dynamic LED messages match required strings and store syncs LEDs & audit on exit regulation transitions', async () => {
  assert.equal(buildGateBNormalLedMessage(), 'EXIT OPEN — PLEASE PROCEED');
  assert.equal(buildGateBCongestionLedMessage(), 'PLEASE PROCEED SLOWLY — FOLLOW VOLUNTEER GUIDANCE');
  assert.equal(
    buildPlazaRegulatedEvacuationLedMessage(),
    'PLEASE WAIT FOR VOLUNTEER GUIDANCE — EXIT FLOW BEING REGULATED'
  );
  assert.equal(buildGateAEntrySuspendedLedMessage(), 'ENTRY TEMPORARILY SUSPENDED — PLEASE WAIT');
  assert.equal(buildGateBRestoredLedMessage(), 'EXIT FLOW RESTORED — PLEASE PROCEED');

  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();
  // Seed critical Gate B state and tick store simulation
  useKshetraStore.getState().updateActiveWorkspace((ws) => ({
    ...ws,
    zones: ws.zones.map((z) => {
      if (z.id === 'gate-b') {
        const occ = Math.round(z.configuredCapacity * 0.91);
        const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
        return { ...z, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
      }
      if (z.id === 'central-plaza') {
        const occ = Math.round(z.configuredCapacity * 0.75);
        const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
        return { ...z, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
      }
      return z;
    }),
  }));
  useKshetraStore.getState().setSimRunning(true);
  useKshetraStore.getState().tickSimulation(2);

  const wsAfter = useKshetraStore.getState().getActiveWorkspace();
  assert.equal(
    wsAfter.ledDisplays.find((l) => l.zoneId === 'gate-b')?.message,
    'PLEASE PROCEED SLOWLY — FOLLOW VOLUNTEER GUIDANCE'
  );
  assert.equal(
    wsAfter.ledDisplays.find((l) => l.zoneId === 'central-plaza')?.message,
    'PLEASE WAIT FOR VOLUNTEER GUIDANCE — EXIT FLOW BEING REGULATED'
  );
  assert.equal(
    wsAfter.ledDisplays.find((l) => l.zoneId === 'gate-a')?.message,
    'ENTRY TEMPORARILY SUSPENDED — PLEASE WAIT'
  );
  assert.ok(wsAfter.auditEvents.some((a) => a.action === 'EXIT_CONGESTION_DETECTED'));
  assert.ok(wsAfter.auditEvents.some((a) => a.action === 'GATE_A_ENTRY_SUSPENDED'));
  assert.equal(verifyAuditChain(wsAfter.auditEvents).valid, true);
});

test('Counterfactual exit comparison dynamically evaluates Scenario A (unregulated) vs Scenario B (regulated) from identical initial state', () => {
  const ws = createSeedWorkspace();
  // Start with a heavy crowd in Main Stage & Central Plaza evacuating toward Exit Gate B
  const heavyZones = ws.zones.map((z) => {
    if (z.id === 'main-stage') {
      const occ = Math.round(z.configuredCapacity * 0.92);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return { ...z, stageEvacuating: true, stageEntryClosed: true, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
    }
    if (z.id === 'central-plaza') {
      const occ = Math.round(z.configuredCapacity * 0.78);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return { ...z, currentOccupants: occ, occupancyPercentage: m.occupancyPercentage, densityPerSqm: m.densityPerSqm };
    }
    return z;
  });

  const scenario = DEFAULT_COUNTERFACTUAL_SCENARIOS.find((s) => s.id === 'cf-exit-regulation-compare')!;
  assert.ok(scenario);

  const comparison = runCounterfactualComparison({
    initialZones: heavyZones,
    initialRoutes: ws.routes,
    scenario,
    seed: 777,
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
    horizonMinutes: 15,
  });

  assert.equal(comparison.timeline.length, 16);
  assert.ok((comparison.baselinePeakExitOccupancyPct ?? 0) > 0);
  assert.ok((comparison.alternativePeakExitOccupancyPct ?? 0) > 0);
  assert.ok(
    (comparison.alternativePeakExitOccupancyPct ?? 100) <= (comparison.baselinePeakExitOccupancyPct ?? 0) + 0.1,
    'Regulated Scenario B should hold Exit Gate B peak occupancy <= unregulated Scenario A'
  );
  assert.ok(
    (comparison.alternativeTotalDeparted ?? 0) > 0 && (comparison.baselineTotalDeparted ?? 0) > 0,
    'Both scenarios must dynamically compute evacuated totals'
  );
});

test('Vendor delivery engine flags blocked/late deliveries and blocks emergency_only routes from rerouting', () => {
  const ws = createSeedWorkspace();
  const baseNowMs = Date.parse(ws.event.createdAtIso);

  // Delivery with an assigned route blocked
  const blockedRoutes = ws.routes.map((r) =>
    r.id === 'route-gatea-plaza' ? { ...r, status: 'blocked' as const } : r
  );
  const evalBlocked = evaluateVendorDeliveries(
    ws.vendorDeliveries.map((d) =>
      d.id === 'bhubaneswar-summit-2026-vd-med-water'
        ? { ...d, status: 'dispatched' as const, scheduledArrivalIso: new Date(baseNowMs + 600_000).toISOString() }
        : d
    ),
    blockedRoutes,
    baseNowMs
  );
  const medWater = evalBlocked.deliveries.find((d) => d.id === 'bhubaneswar-summit-2026-vd-med-water')!;
  assert.equal(medWater.status, 'delayed');
  assert.ok(medWater.delayReason?.toLowerCase().includes('blocked'));

  // Reroute from gate-a to vendor-dock must avoid emergency_only routes
  const rerouteSafe = findVendorReroutePath('gate-a', 'vendor-dock', ws.routes, ws.zones);
  assert.equal(rerouteSafe.reachable, true);
  assert.equal(rerouteSafe.usedEmergencyCorridor, false);
  for (const rId of rerouteSafe.routeIds) {
    const r = ws.routes.find((rt) => rt.id === rId);
    assert.ok(r && r.category !== 'emergency_only', `Vendor reroute must not include emergency_only route ${rId}`);
  }

  // If ONLY an emergency_only route connects origin to destination, reroute must refuse it
  const onlyEmergencyRoutes = ws.routes.map((r) =>
    r.category === 'emergency_only' ? { ...r, status: 'open' as const } : { ...r, status: 'blocked' as const }
  );
  const rerouteBlocked = findVendorReroutePath('gate-a', 'medical-station', onlyEmergencyRoutes, ws.zones);
  assert.equal(rerouteBlocked.reachable, false);
  assert.equal(rerouteBlocked.usedEmergencyCorridor, false);
});

test('Vendor delivery completion auto-completes linked readiness task, preserves audit chain, and flags offline sync conflict', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  const deliveryId = 'bhubaneswar-summit-2026-vd-med-water';
  const before = useKshetraStore.getState().getActiveWorkspace();
  const chkBefore = before.readinessChecklist.find((c) => c.id === 'chk-water-med');
  assert.ok(chkBefore && !chkBefore.completed, 'Seed readiness item chk-water-med should start incomplete');

  // Deliver live -> auto-completes chk-water-med
  useKshetraStore.getState().updateVendorDeliveryStatus(deliveryId, 'delivered', {
    note: '40 crates checked in at Medical Tent',
  });
  const afterDelivered = useKshetraStore.getState().getActiveWorkspace();
  const dAfter = afterDelivered.vendorDeliveries.find((d) => d.id === deliveryId)!;
  const chkAfter = afterDelivered.readinessChecklist.find((c) => c.id === 'chk-water-med')!;
  assert.equal(dAfter.status, 'delivered');
  assert.equal(chkAfter.completed, true, 'Delivering linked medical water must auto-complete chk-water-med');
  assert.equal(verifyAuditChain(afterDelivered.auditEvents).valid, true);

  // Queue an offline vendor delivery update on bhubaneswar-summit-2026-vd-stage-av while offline
  const stageAvId = 'bhubaneswar-summit-2026-vd-stage-av';
  useKshetraStore.getState().setSimulateNetworkDrop(true);
  useKshetraStore.getState().updateVendorDeliveryStatus(stageAvId, 'at_gate', {
    note: 'Delayed offline gate ping',
  });
  const queued = useKshetraStore
    .getState()
    .offlineQueue.filter((q) => q.kind === 'vendor_delivery_update' && q.status === 'pending');
  assert.equal(queued.length, 1);

  // Simulate another coordinator marking stage-av as delivered on server state before reconnect
  useKshetraStore.getState().updateActiveWorkspace((ws) => ({
    ...ws,
    vendorDeliveries: ws.vendorDeliveries.map((d) =>
      d.id === stageAvId ? { ...d, status: 'delivered' as const } : d
    ),
  }));

  useKshetraStore.getState().setSimulateNetworkDrop(false);
  await useKshetraStore.getState().syncOfflineQueue();
  const conflictItems = useKshetraStore
    .getState()
    .offlineQueue.filter((q) => q.kind === 'vendor_delivery_update' && q.status === 'conflict');
  assert.equal(conflictItems.length, 1, 'Offline stale vendor update against delivered record must flag conflict');
});

test('Multilingual local parser classifies EN/HI/OR/BN + romanized & vendor issues without placeholder strings', () => {
  const ws = createSeedWorkspace();
  const cases: Array<{
    text: string;
    hint: 'auto' | 'en' | 'hi' | 'or' | 'bn';
    expectedLang: 'en' | 'hi' | 'or' | 'bn';
    expectedZone: string;
    expectedCategory?: string;
  }> = [
    {
      text: 'Water pipe burst near Gate A and queue crowding is increasing rapidly',
      hint: 'en',
      expectedLang: 'en',
      expectedZone: 'gate-a',
      expectedCategory: 'water_supply_issue',
    },
    {
      text: 'Main Stage speaker scaffolding spark and smoke hazard near sound booth',
      hint: 'en',
      expectedLang: 'en',
      expectedZone: 'main-stage',
      expectedCategory: 'fire_or_smoke',
    },
    {
      text: 'गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है।',
      hint: 'auto',
      expectedLang: 'hi',
      expectedZone: 'gate-a',
      expectedCategory: 'water_supply_issue',
    },
    {
      text: 'मुख्य मंच के पास एक व्यक्ति बेहोश हो गया है तुरंत मेडिकल मदद भेजें।',
      hint: 'auto',
      expectedLang: 'hi',
      expectedZone: 'main-stage',
      expectedCategory: 'medical_emergency',
    },
    {
      text: 'Main stage ke paas bahut bheed badh rahi hai jaldi madad bhejo',
      hint: 'auto',
      expectedLang: 'hi',
      expectedZone: 'main-stage',
      expectedCategory: 'crowd_congestion',
    },
    {
      text: 'ଗେଟ୍ ଏ ପାଖରେ ପାଣି ପାଇପ୍ ଫାଟିଯାଇଛି ଏବଂ ଭିଡ଼ ବଢ଼ୁଛି।',
      hint: 'auto',
      expectedLang: 'or',
      expectedZone: 'gate-a',
      expectedCategory: 'water_supply_issue',
    },
    {
      text: 'Gate A pakhare bhida bahut badhuchi dayakari sahajya pathantu',
      hint: 'auto',
      expectedLang: 'or',
      expectedZone: 'gate-a',
      expectedCategory: 'crowd_congestion',
    },
    {
      text: 'গেট এ এর কাছে পানির পাইপ ফেটে গেছে এবং ভিড় বাড়ছে।',
      hint: 'auto',
      expectedLang: 'bn',
      expectedZone: 'gate-a',
      expectedCategory: 'water_supply_issue',
    },
    {
      text: 'মেডিকেল স্টেশনের কাছে একজন অজ্ঞান হয়ে গেছে, অ্যাম্বুলেন্স পাঠান।',
      hint: 'auto',
      expectedLang: 'bn',
      expectedZone: 'medical-station',
      expectedCategory: 'medical_emergency',
    },
    {
      text: 'Vendor water supply truck delayed at Gate A service road',
      hint: 'en',
      expectedLang: 'en',
      expectedZone: 'gate-a',
      expectedCategory: 'vendor_delivery_issue',
    },
  ];

  for (const c of cases) {
    const res = parseIncidentLocally({
      text: c.text,
      preferredLanguage: c.hint,
      zones: ws.zones,
    });
    assert.equal(res.detectedLanguage, c.expectedLang, `Language mismatch for "${c.text}"`);
    assert.equal(res.resolvedZoneId, c.expectedZone, `Zone mismatch for "${c.text}"`);
    if (c.expectedCategory) {
      assert.equal(res.category, c.expectedCategory, `Category mismatch for "${c.text}"`);
    }
    assert.ok(
      !res.englishTranslation.includes('[Local '),
      `englishTranslation must not contain raw placeholder tag: ${res.englishTranslation}`
    );
  }
});

test('ingestReportRequestSchema supports audio-only uploads and rejects missing or oversized audio', () => {
  const validAudioOnly = ingestReportRequestSchema.safeParse({
    eventId: 'bhubaneswar-summit-2026',
    text: '',
    preferredLanguage: 'or',
    channel: 'voice_note',
    audioBase64: Buffer.from('mock-audio-payload-123456').toString('base64'),
    audioMimeType: 'audio/mp4',
    senderName: 'Field Volunteer',
  });
  assert.equal(validAudioOnly.success, true);

  const missingBoth = ingestReportRequestSchema.safeParse({
    eventId: 'bhubaneswar-summit-2026',
    text: ' ',
    preferredLanguage: 'auto',
  });
  assert.equal(missingBoth.success, false);

  const oversizedAudio = ingestReportRequestSchema.safeParse({
    eventId: 'bhubaneswar-summit-2026',
    text: '',
    audioBase64: 'A'.repeat(2_800_000),
    audioMimeType: 'audio/webm',
  });
  assert.equal(oversizedAudio.success, false);
});

test('Gemini ingestion retries primary model transient 503 then falls back cleanly to secondary model and local fallback', async () => {
  const ws = createSeedWorkspace();
  const calls: string[] = [];

  const mockAiWithFallback = {
    models: {
      async generateContent(req: unknown) {
        const model = (req as { model: string }).model;
        calls.push(model);
        if (model === 'gemini-4-hydrogen') {
          throw new Error('503 Service Unavailable');
        }
        return {
          text: JSON.stringify({
            originalMessage: 'ଗେଟ୍ ଏ ପାଖରେ ଭିଡ଼',
            detectedLanguage: 'or',
            transcription: 'ଗେଟ୍ ଏ ପାଖରେ ଭିଡ଼',
            englishTranslation: 'Heavy crowding near Entry Gate A.',
            category: 'crowd_congestion',
            locationReference: 'Entry Gate A',
            resolvedZoneId: 'gate-a',
            severity: 'high',
            urgencyScore: 82,
            confidence: 0.91,
            requiredSkills: ['crowd-control'],
            suggestedResponse: 'Deploy Gate A crowd marshals',
            relevantEvidence: 'Audio & text verified by secondary Gemini model',
            missingInformation: [],
            requiresHumanReview: false,
            reviewReasons: [],
          }),
        };
      },
    },
  };

  const fallbackRes = await ingestIncidentWithGeminiOrFallback({
    text: '',
    preferredLanguage: 'or',
    zones: ws.zones,
    audioBase64: Buffer.from('odia-audio-clip-bytes-12345').toString('base64'),
    audioMimeType: 'audio/webm',
    aiClientOverride: mockAiWithFallback,
    retryBackoffMs: 0,
    timeoutMs: 2000,
  });

  // Primary attempted twice (1 initial + 1 transient retry) before secondary succeeded
  assert.deepEqual(calls, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-2.5-flash']);
  assert.equal(fallbackRes.parsed.aiSource, 'gemini');
  assert.equal(fallbackRes.modelUsed, 'gemini-2.5-flash (fallback)');
  assert.equal(fallbackRes.parsed.modelUsed, 'gemini-2.5-flash (fallback)');

  // When all Gemini models fail, gracefully drop to deterministic local-fallback
  const mockAiAlwaysFail = {
    models: {
      async generateContent() {
        throw new Error('503 All Gemini endpoints overloaded');
      },
    },
  };
  const localRes = await ingestIncidentWithGeminiOrFallback({
    text: 'Water pipe burst near Gate A',
    preferredLanguage: 'en',
    zones: ws.zones,
    aiClientOverride: mockAiAlwaysFail,
    retryBackoffMs: 0,
    timeoutMs: 2000,
  });
  assert.equal(localRes.parsed.aiSource, 'local-fallback');
  assert.equal(localRes.modelUsed, 'local-fallback');
  assert.equal(localRes.parsed.resolvedZoneId, 'gate-a');
});

test('Crowd simulation caps zone occupancy at <= 100% under 5.0x surge while conserving population', () => {
  const ws = createSeedWorkspace();
  let zones = ws.zones;
  let routes = ws.routes;

  for (let tick = 0; tick < 300; tick++) {
    const prevTotal = zones.reduce((s, z) => s + z.currentOccupants, 0);
    const out = stepCrowdSimulation(zones, routes, {
      dtSeconds: 1,
      arrivalPressureMultiplier: 5.0,
      departureRateMultiplier: 0.6,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: 9001 + tick,
      nowIso: new Date(Date.UTC(2026, 11, 3, 12, 0, tick)).toISOString(),
    });
    assert.equal(
      out.totalOccupants,
      prevTotal + out.netExternalArrivals - out.netExternalDepartures,
      `Population conservation violated at tick ${tick}`
    );
    for (const z of out.zones) {
      assert.ok(
        z.occupancyPercentage <= 100.0,
        `Zone ${z.id} exceeded 100% capacity cap (${z.occupancyPercentage}%) at tick ${tick}`
      );
    }
    zones = out.zones;
    routes = out.routes;
  }
});

test('Complete reset clears store simulation, offline queue, custom workspaces, UI state, and server session via POST /api/v1/reset', async () => {
  const { useKshetraStore } = await import('../src/store/useKshetraStore');
  await useKshetraStore.getState().resetDemoScenario();

  // Mutate simulation, custom event, offline queue, and UI panels
  useKshetraStore.getState().setSimRunning(true);
  useKshetraStore.getState().setSurgeLevel(88);
  useKshetraStore.getState().setActiveModule('reports');
  useKshetraStore.getState().setSimulateNetworkDrop(true);
  useKshetraStore.getState().toggleReadinessItem('chk-1');
  useKshetraStore.getState().createEvent({
    name: 'Temp Custom Event',
    eventType: 'University Convocation & Festival',
    venueName: 'North Ground',
    city: 'Cuttack',
    dateLabel: 'Today',
    warningThresholdPct: 60,
    interventionThresholdPct: 75,
  });
  assert.equal(useKshetraStore.getState().workspaces.length, 3);
  assert.ok(useKshetraStore.getState().offlineQueue.length > 0);

  await useKshetraStore.getState().resetAllProjectData({ hardReload: false });
  const resetState = useKshetraStore.getState();
  assert.equal(resetState.workspaces.length, 2, 'Custom workspaces must be cleared back to 2 seed events');
  assert.equal(resetState.activeEventId, 'bhubaneswar-summit-2026');
  assert.equal(resetState.simRunning, false);
  assert.equal(resetState.surgeLevel, 25);
  assert.equal(resetState.arrivalMultiplier, 1.0);
  assert.equal(resetState.simulateNetworkDrop, false);
  assert.equal(resetState.offlineQueue.length, 0);
  assert.equal(resetState.activeModule, 'command-center');

  // Verify Express POST /api/v1/reset clears demo session workspaces
  process.env.KSHETRA_SKIP_SERVER_LISTEN = '1';
  const { createKshetraServerApp } = await import('../server');
  const app = createKshetraServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;
    const sessHeader = { 'Content-Type': 'application/json', 'x-demo-session-id': 'reset-sess-99' };

    const createdRes = await fetch(`${base}/api/v1/events`, {
      method: 'POST',
      headers: sessHeader,
      body: JSON.stringify({
        name: 'Session Reset Target Event',
        eventType: 'Government & Institutional Summit',
        venueName: 'Main Hall',
        city: 'Bhubaneswar',
        dateLabel: 'Today',
      }),
    });
    assert.equal(createdRes.status, 201);
    const created = (await createdRes.json()) as { event: { id: string } };

    const resetRes = await fetch(`${base}/api/v1/reset`, {
      method: 'POST',
      headers: sessHeader,
    });
    assert.equal(resetRes.status, 200);
    const resetJson = (await resetRes.json()) as { ok: boolean; hadDemoSession: boolean };
    assert.equal(resetJson.ok, true);
    assert.equal(resetJson.hadDemoSession, true);

    const checkDeleted = await fetch(
      `${base}/api/v1/zones?eventId=${encodeURIComponent(created.event.id)}`,
      { headers: { 'x-demo-session-id': 'reset-sess-99' } }
    );
    assert.equal(checkDeleted.status, 404, 'Custom session workspace should no longer exist after POST /api/v1/reset');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

