import type {
  ExitCongestionRisk,
  UpstreamRegulationStatus,
  VenueZone,
} from './types';

export interface ExitCongestionThresholds {
  elevatedOccupancyPct: number;
  highOccupancyPct: number;
  criticalOccupancyPct: number;
  elevatedDensityPerSqm: number;
  highDensityPerSqm: number;
  criticalDensityPerSqm: number;
  highQueueCount: number;
  criticalQueueCount: number;
  elevatedForecastPct: number;
  criticalForecastPct: number;
  gateARestoreExitPct: number;
  gateARestorePlazaPct: number;
}

export const DEFAULT_EXIT_THRESHOLDS: ExitCongestionThresholds = {
  elevatedOccupancyPct: 55,
  highOccupancyPct: 72,
  criticalOccupancyPct: 85,
  elevatedDensityPerSqm: 0.85,
  highDensityPerSqm: 1.12,
  criticalDensityPerSqm: 1.35,
  highQueueCount: 40,
  criticalQueueCount: 95,
  elevatedForecastPct: 68,
  criticalForecastPct: 90,
  gateARestoreExitPct: 55,
  gateARestorePlazaPct: 65,
};

export interface ExitEvaluationInput {
  gateB: VenueZone;
  plaza?: VenueZone;
  mainStage?: VenueZone;
  gateA?: VenueZone;
  maxPhysicalExitPerMin: number;
  incomingInternalFlowPerMin: number;
  effectiveExitRatePerMin: number;
  upstreamWaitingQueue: number;
  queueGrowthPerMin: number;
  exitObstructed: boolean;
  activeEvacuation: boolean;
  enableUpstreamRegulation: boolean;
  thresholds?: Partial<ExitCongestionThresholds>;
}

export interface ExitEvaluationResult {
  congestionRisk: ExitCongestionRisk;
  reasons: string[];
  throughputUtilizationPct: number;
  estimatedQueueClearanceMin: number | null;
  plazaToGateBReleaseFactor: number; // 0.2..1.0 feedback metering multiplier
  plazaToGateBMaxFlowPerMin: number; // feedback-regulated receiving budget
  stageToPlazaThrottleFactor: number; // 0.35..1.0
  upstreamReleaseRatePct: number;
  shouldSuspendGateA: boolean;
  shouldRestoreGateA: boolean;
  regulationStatus: UpstreamRegulationStatus;
  plazaHasHoldingHeadroom: boolean;
}

/**
 * Multi-factor Exit Gate B congestion evaluator and feedback-based upstream crowd controller.
 * Never relies solely on occupancy %; evaluates occupancy, density, flow imbalance,
 * available exit capacity, queue growth, 5-minute forecast, and exit obstruction status.
 */
export function evaluateExitCongestionAndRegulation(
  input: ExitEvaluationInput
): ExitEvaluationResult {
  const th: ExitCongestionThresholds = {
    ...DEFAULT_EXIT_THRESHOLDS,
    ...(input.thresholds ?? {}),
  };

  const { gateB, plaza, mainStage, gateA } = input;
  const occPct = gateB.occupancyPercentage;
  const density = gateB.usableAreaSqm > 0 ? gateB.densityPerSqm : 0;
  const forecastPct = gateB.forecast5mPercentage ?? occPct;
  const availableCap = Math.max(0, gateB.configuredCapacity - gateB.currentOccupants);
  const availableCapPct =
    gateB.configuredCapacity > 0
      ? (availableCap / gateB.configuredCapacity) * 100
      : 0;
  const maxExit = Math.max(1, input.maxPhysicalExitPerMin);
  const effectiveOut = Math.max(0, input.effectiveExitRatePerMin);
  const incoming = Math.max(0, input.incomingInternalFlowPerMin);
  const flowImbalanceRatio =
    effectiveOut > 1 ? incoming / effectiveOut : incoming > 5 ? 2.0 : 1.0;

  const throughputUtilizationPct = Number(
    Math.min(100, (effectiveOut / maxExit) * 100).toFixed(1)
  );

  const reasons: string[] = [];
  let score = 0;

  if (input.exitObstructed) {
    reasons.push('Exit Gate B obstructed or closed');
    score += 100;
  }

  // Factor 1: Occupancy %
  if (occPct >= th.criticalOccupancyPct) {
    score += 38;
    reasons.push(`Gate B occupancy ${occPct.toFixed(1)}% >= ${th.criticalOccupancyPct}%`);
  } else if (occPct >= th.highOccupancyPct) {
    score += 24;
    reasons.push(`Gate B occupancy ${occPct.toFixed(1)}% >= ${th.highOccupancyPct}%`);
  } else if (occPct >= th.elevatedOccupancyPct) {
    score += 12;
  }

  // Factor 2: Pedestrian density where usable area is configured
  if (gateB.usableAreaSqm > 0) {
    if (density >= th.criticalDensityPerSqm) {
      score += 32;
      reasons.push(`High pedestrian density (${density.toFixed(2)} p/m²)`);
    } else if (density >= th.highDensityPerSqm) {
      score += 20;
      reasons.push(`Dense gate flow (${density.toFixed(2)} p/m²)`);
    } else if (density >= th.elevatedDensityPerSqm) {
      score += 10;
    }
  }

  // Factor 3: Incoming vs outgoing flow imbalance
  if (incoming > maxExit * 0.95 && flowImbalanceRatio >= 1.15) {
    score += 22;
    reasons.push(`Inflow (${Math.round(incoming)}/m) exceeds exit outflow (${Math.round(effectiveOut)}/m)`);
  } else if (flowImbalanceRatio >= 1.08 && incoming > 60) {
    score += 10;
  }

  // Factor 4: Available exit capacity headroom
  if (availableCapPct <= 15) {
    score += 18;
    reasons.push(`Low remaining Gate B space (${availableCap} spots)`);
  } else if (availableCapPct <= 30) {
    score += 8;
  }

  // Factor 5: Upstream queue size & growth rate
  if (input.upstreamWaitingQueue >= th.criticalQueueCount) {
    score += 24;
    reasons.push(`Upstream exit queue (${Math.round(input.upstreamWaitingQueue)} waiting)`);
  } else if (input.upstreamWaitingQueue >= th.highQueueCount) {
    score += 14;
    reasons.push(`Queue forming upstream (${Math.round(input.upstreamWaitingQueue)} waiting)`);
  }
  if (input.queueGrowthPerMin > 12) {
    score += 10;
    reasons.push(`Queue growing (+${Math.round(input.queueGrowthPerMin)}/min)`);
  }

  // Factor 6: Predicted 5-minute congestion
  if (forecastPct >= th.criticalForecastPct) {
    score += 14;
    reasons.push(`5m forecast ${forecastPct.toFixed(0)}%`);
  } else if (forecastPct >= th.elevatedForecastPct) {
    score += 6;
  }

  let congestionRisk: ExitCongestionRisk = 'normal';
  if (input.exitObstructed || score >= 75) {
    congestionRisk = 'critical';
  } else if (score >= 48) {
    congestionRisk = 'high';
  } else if (score >= 22) {
    congestionRisk = 'elevated';
  }

  if (reasons.length === 0) {
    reasons.push('Outbound exit flow balanced within safe thresholds');
  }

  // Estimated queue clearance time when calculable
  let estimatedQueueClearanceMin: number | null = null;
  if (input.exitObstructed || effectiveOut <= 1) {
    estimatedQueueClearanceMin = null;
  } else {
    const totalToClear = gateB.currentOccupants + input.upstreamWaitingQueue;
    if (totalToClear <= 0) {
      estimatedQueueClearanceMin = 0;
    } else {
      const netDrainPerMin = effectiveOut - incoming;
      if (netDrainPerMin > 2) {
        estimatedQueueClearanceMin = Number((totalToClear / netDrainPerMin).toFixed(1));
      } else {
        // Estimate clearance once incoming pressure subsides at current exit throughput
        estimatedQueueClearanceMin = null;
      }
    }
  }

  // Feedback-controlled upstream crowd regulation
  const plazaRatio = plaza ? plaza.currentOccupants / Math.max(1, plaza.configuredCapacity) : 0;
  const plazaDensity = plaza ? plaza.densityPerSqm : 0;
  const plazaHasHoldingHeadroom = Boolean(
    plaza && plazaRatio < 0.88 && plazaDensity < 1.35 && !(plaza.incidentRestricted && !plaza.restrictionOverridden)
  );

  let plazaToGateBReleaseFactor = 1.0;
  let plazaToGateBMaxFlowPerMin = 9999;
  let stageToPlazaThrottleFactor = 1.0;

  if (input.enableUpstreamRegulation && !input.exitObstructed) {
    // Feedback target: keep Gate B operating around 72% capacity so outbound departures never stall
    const targetGateBOcc = gateB.configuredCapacity * 0.72;
    const capacityError = targetGateBOcc - gateB.currentOccupants;
    const feedbackReceivingBudget = Math.max(
      40,
      maxExit + capacityError * 1.45
    );

    if (congestionRisk === 'critical') {
      plazaToGateBReleaseFactor = Math.max(0.28, Math.min(0.58, availableCap / Math.max(1, gateB.configuredCapacity * 0.45)));
      plazaToGateBMaxFlowPerMin = Math.min(feedbackReceivingBudget, maxExit * 0.85);
      stageToPlazaThrottleFactor = plazaHasHoldingHeadroom ? 0.62 : 0.35;
    } else if (congestionRisk === 'high') {
      plazaToGateBReleaseFactor = 0.65;
      plazaToGateBMaxFlowPerMin = Math.min(feedbackReceivingBudget, maxExit * 0.98);
      stageToPlazaThrottleFactor = plazaRatio >= 0.78 ? 0.55 : 0.82;
    } else if (congestionRisk === 'elevated') {
      plazaToGateBReleaseFactor = 0.84;
      plazaToGateBMaxFlowPerMin = Math.max(feedbackReceivingBudget, maxExit * 1.05);
      stageToPlazaThrottleFactor = plazaRatio >= 0.82 ? 0.7 : 1.0;
    }
  } else if (input.exitObstructed) {
    plazaToGateBReleaseFactor = 0;
    plazaToGateBMaxFlowPerMin = 0;
    stageToPlazaThrottleFactor = plazaHasHoldingHeadroom ? 0.5 : 0.25;
  }

  const upstreamReleaseRatePct = Math.round(plazaToGateBReleaseFactor * 100);

  const stageStillHigh = Boolean(
    mainStage && (mainStage.stageEvacuating || mainStage.occupancyPercentage >= 70)
  );
  const gateAWasAutoSuspended = Boolean(gateA?.autoEntrySuspended);

  const shouldSuspendGateA =
    input.enableUpstreamRegulation &&
    !input.exitObstructed &&
    congestionRisk === 'critical';

  const canRestoreConditionsMet =
    !input.activeEvacuation &&
    !stageStillHigh &&
    congestionRisk === 'normal' &&
    occPct < th.gateARestoreExitPct &&
    (!plaza || plaza.occupancyPercentage < th.gateARestorePlazaPct) &&
    input.upstreamWaitingQueue < 15;

  const shouldRestoreGateA = gateAWasAutoSuspended && canRestoreConditionsMet;

  let regulationStatus: UpstreamRegulationStatus = 'normal';
  if (input.enableUpstreamRegulation) {
    if (shouldSuspendGateA || (gateAWasAutoSuspended && !shouldRestoreGateA)) {
      regulationStatus = 'suspended';
    } else if (congestionRisk === 'elevated' || congestionRisk === 'high' || congestionRisk === 'critical') {
      regulationStatus = 'metering';
    } else if (gateB.exitCongestionWasActive && canRestoreConditionsMet) {
      regulationStatus = 'restoring';
    }
  }

  return {
    congestionRisk,
    reasons,
    throughputUtilizationPct,
    estimatedQueueClearanceMin,
    plazaToGateBReleaseFactor,
    plazaToGateBMaxFlowPerMin,
    stageToPlazaThrottleFactor,
    upstreamReleaseRatePct,
    shouldSuspendGateA,
    shouldRestoreGateA,
    regulationStatus,
    plazaHasHoldingHeadroom,
  };
}
