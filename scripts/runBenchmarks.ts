import { performance } from 'node:perf_hooks';
import { createAuditRecord, verifyAuditChain } from '../src/domain/auditLedger';
import {
  DEFAULT_COUNTERFACTUAL_SCENARIOS,
  runCounterfactualComparison,
} from '../src/domain/counterfactualEngine';
import { createSeedWorkspace } from '../src/domain/seedData';
import type { AuditEvent, CrowdAgent, VenueRoute, VenueZone } from '../src/domain/types';
import {
  calculateZoneMetrics,
  stepCrowdSimulation,
  syncAgentsWithZones,
} from '../src/simulation/crowdEngine';

const BENCH_SEED = 202611;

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

function runStageSurgeBenchmark(intervention: boolean) {
  const seedWs = createSeedWorkspace();
  let zones = cloneZones(seedWs.zones).map((z) => {
    if (z.id === 'main-stage') {
      const occ = Math.round(z.configuredCapacity * 0.9);
      const m = calculateZoneMetrics(occ, z.usableAreaSqm, z.configuredCapacity);
      return {
        ...z,
        currentOccupants: occ,
        occupancyPercentage: m.occupancyPercentage,
        densityPerSqm: m.densityPerSqm,
        stageEvacuating: intervention,
        stageEntryClosed: intervention,
      };
    }
    if (z.id === 'gate-b' && intervention) {
      return { ...z, gateOpen: true, manualGateClosed: false };
    }
    return z;
  });
  let routes = cloneRoutes(seedWs.routes);

  const startStagePct = zones.find((z) => z.id === 'main-stage')?.occupancyPercentage ?? 0;
  let peakStagePct = startStagePct;
  let peakPlazaPct = zones.find((z) => z.id === 'central-plaza')?.occupancyPercentage ?? 0;
  let maxAnyZonePct = Math.max(...zones.map((z) => z.occupancyPercentage));
  let secAbove75 = 0;
  let totalArrived = 0;
  let totalDeparted = 0;

  for (let t = 0; t < 300; t++) {
    const out = stepCrowdSimulation(zones, routes, {
      dtSeconds: 1,
      arrivalPressureMultiplier: 2.5,
      departureRateMultiplier: intervention ? 1.4 : 1.0,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: BENCH_SEED + t,
      nowIso: new Date(Date.UTC(2026, 11, 3, 9, 0, t)).toISOString(),
      enableUpstreamRegulation: intervention,
    });
    zones = out.zones;
    routes = out.routes;
    totalArrived += out.netExternalArrivals;
    totalDeparted += out.netExternalDepartures;

    const stage = zones.find((z) => z.id === 'main-stage');
    const plaza = zones.find((z) => z.id === 'central-plaza');
    if (stage) {
      peakStagePct = Math.max(peakStagePct, stage.occupancyPercentage);
      if (stage.occupancyPercentage >= 75) secAbove75 += 1;
    }
    if (plaza) {
      peakPlazaPct = Math.max(peakPlazaPct, plaza.occupancyPercentage);
    }
    for (const z of zones) {
      maxAnyZonePct = Math.max(maxAnyZonePct, z.occupancyPercentage);
    }
  }

  const endStagePct = zones.find((z) => z.id === 'main-stage')?.occupancyPercentage ?? 0;
  return {
    startStagePct,
    peakStagePct,
    endStagePct,
    peakPlazaPct,
    maxAnyZonePct,
    secAbove75,
    totalArrived,
    totalDeparted,
  };
}

function runCounterfactualBenchmark() {
  const ws = createSeedWorkspace();
  const baseScenario = DEFAULT_COUNTERFACTUAL_SCENARIOS[0];
  const multipliers = [1.0, 2.0, 3.5];

  return multipliers.map((mult) => {
    const t0 = performance.now();
    const res = runCounterfactualComparison({
      initialZones: ws.zones,
      initialRoutes: ws.routes,
      scenario: { ...baseScenario, gateAArrivalMultiplier: mult },
      seed: BENCH_SEED,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      horizonMinutes: 15,
    });
    const elapsedMs = performance.now() - t0;
    return {
      multiplier: mult,
      res,
      elapsedMs,
    };
  });
}

function runThousandTickEngineBenchmark() {
  const ws = createSeedWorkspace();
  let zones = cloneZones(ws.zones);
  let routes = cloneRoutes(ws.routes);
  let agents: CrowdAgent[] = syncAgentsWithZones(
    [],
    zones,
    routes,
    ws.event.representationRatio,
    BENCH_SEED,
    1
  );

  const stepDurationsMs: number[] = [];
  let maxObservedOccupancyPct = Math.max(...zones.map((z) => z.occupancyPercentage));
  let conservationViolations = 0;

  for (let tick = 0; tick < 1000; tick++) {
    const prevTotal = zones.reduce((s, z) => s + z.currentOccupants, 0);
    const t0 = performance.now();
    const out = stepCrowdSimulation(zones, routes, {
      dtSeconds: 1,
      arrivalPressureMultiplier: 1.6,
      departureRateMultiplier: 1.1,
      warningThresholdPct: 60,
      interventionThresholdPct: 75,
      activeInterventions: [],
      seed: BENCH_SEED + tick,
      nowIso: new Date(Date.UTC(2026, 11, 3, 10, 0, tick)).toISOString(),
      enableUpstreamRegulation: true,
    });
    agents = syncAgentsWithZones(
      agents,
      out.zones,
      out.routes,
      ws.event.representationRatio,
      BENCH_SEED + tick,
      1,
      [],
      out.movementEvents
    );
    const dtMs = performance.now() - t0;
    stepDurationsMs.push(dtMs);

    const expectedTotal = prevTotal + out.netExternalArrivals - out.netExternalDepartures;
    if (out.totalOccupants !== expectedTotal) {
      conservationViolations += 1;
    }

    zones = out.zones;
    routes = out.routes;

    for (const z of zones) {
      maxObservedOccupancyPct = Math.max(maxObservedOccupancyPct, z.occupancyPercentage);
    }
  }

  if (conservationViolations > 0) {
    throw new Error(`Population conservation failed ${conservationViolations} times during 1,000-tick benchmark.`);
  }
  if (maxObservedOccupancyPct > 100.0) {
    throw new Error(`Zone occupancy exceeded 100% cap: ${maxObservedOccupancyPct}%`);
  }

  const sorted = [...stepDurationsMs].sort((a, b) => a - b);
  const avgMs = stepDurationsMs.reduce((s, v) => s + v, 0) / stepDurationsMs.length;
  const p95Ms = sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1];

  return {
    ticks: 1000,
    particleCountEnd: agents.length,
    avgMs,
    p95Ms,
    maxObservedOccupancyPct,
    conservationViolations,
  };
}

function runAuditBenchmarks() {
  const sizes = [50, 200, 500];
  return sizes.map((size) => {
    const chain: AuditEvent[] = [];
    const tGen0 = performance.now();
    for (let i = 0; i < size; i++) {
      chain.push(
        createAuditRecord({
          id: `bench-audit-${i + 1}`,
          existingChain: chain,
          eventId: 'bench-event',
          timestampIso: new Date(Date.UTC(2026, 11, 3, 11, 0, i)).toISOString(),
          actorId: 'coord-bench',
          actorRole: 'coordinator',
          action: 'BENCH_EVENT',
          entityType: 'zone',
          entityId: 'main-stage',
          previousState: `tick-${i}`,
          newState: `tick-${i + 1}`,
        })
      );
    }
    const genMs = performance.now() - tGen0;

    const tVerify0 = performance.now();
    const verification = verifyAuditChain(chain);
    const verifyMs = performance.now() - tVerify0;
    if (!verification.valid) {
      throw new Error(`Audit chain verification failed for size ${size}: ${verification.reason}`);
    }

    return { size, genMs, verifyMs };
  });
}

function main() {
  const baselineSurge = runStageSurgeBenchmark(false);
  const interventionSurge = runStageSurgeBenchmark(true);
  const cfRuns = runCounterfactualBenchmark();
  const engineBench = runThousandTickEngineBenchmark();
  const auditRuns = runAuditBenchmarks();

  console.log(`# Kshetra-Morph Benchmarks (seed = ${BENCH_SEED})`);
  console.log('');
  console.log('## A. 5-Minute Stage Surge Physics Benchmark (dt=1s, 300s, arrivalPressureMultiplier=2.5, Main Stage 90%)');
  console.log('| Condition | Start Stage % | Peak Stage % | End Stage % | Peak Plaza % | Max Zone % | Time Stage >= 75% | Total Arrived | Total Departed (Exit B) |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  console.log(
    `| Baseline (No Stage Relief) | ${baselineSurge.startStagePct.toFixed(1)}% | ${baselineSurge.peakStagePct.toFixed(1)}% | ${baselineSurge.endStagePct.toFixed(1)}% | ${baselineSurge.peakPlazaPct.toFixed(1)}% | ${baselineSurge.maxAnyZonePct.toFixed(1)}% | ${(baselineSurge.secAbove75 / 60).toFixed(2)} min | ${baselineSurge.totalArrived} | ${baselineSurge.totalDeparted} |`
  );
  console.log(
    `| Intervention (stageEvacuating + Gate B Open) | ${interventionSurge.startStagePct.toFixed(1)}% | ${interventionSurge.peakStagePct.toFixed(1)}% | ${interventionSurge.endStagePct.toFixed(1)}% | ${interventionSurge.peakPlazaPct.toFixed(1)}% | ${interventionSurge.maxAnyZonePct.toFixed(1)}% | ${(interventionSurge.secAbove75 / 60).toFixed(2)} min (${interventionSurge.secAbove75}s) | ${interventionSurge.totalArrived} | ${interventionSurge.totalDeparted} |`
  );
  console.log('');
  console.log('## B. 15-Minute Counterfactual Decision Lab Benchmark (DEFAULT_COUNTERFACTUAL_SCENARIOS[0])');
  console.log('| Gate A Arrival Multiplier | Baseline Peak Plaza % | Intervention Peak Plaza % | Baseline Peak Waiting Queue | Intervention Peak Waiting Queue | Baseline Departed | Intervention Departed | Replay Compute Time |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const run of cfRuns) {
    console.log(
      `| ${run.multiplier.toFixed(1)}x | ${run.res.baselinePeakOccupancyPct.toFixed(1)}% | ${run.res.alternativePeakOccupancyPct.toFixed(1)}% | ${run.res.baselinePeakWaitingQueue ?? 0} | ${run.res.alternativePeakWaitingQueue ?? 0} | ${run.res.baselineTotalDeparted ?? 0} | ${run.res.alternativeTotalDeparted ?? 0} | ${run.elapsedMs.toFixed(2)} ms |`
    );
  }
  console.log('');
  console.log('## C. 1,000-Tick Engine & Cryptographic Audit Compute Latency');
  console.log(
    `- Crowd Engine + 3D Particle Sync (1,000 ticks, end particles=${engineBench.particleCountEnd}, conservationViolations=${engineBench.conservationViolations}, maxObservedZonePct=${engineBench.maxObservedOccupancyPct.toFixed(1)}%): avg ${engineBench.avgMs.toFixed(3)} ms / p95 ${engineBench.p95Ms.toFixed(3)} ms`
  );
  for (const a of auditRuns) {
    console.log(
      `- Audit Chain (${a.size} events): create ${a.genMs.toFixed(2)} ms / verify ${a.verifyMs.toFixed(2)} ms`
    );
  }
}

main();
