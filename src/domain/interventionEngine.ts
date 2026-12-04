import type { Intervention, VenueZone } from '../domain/types';

export const NORMAL_ACTUATION_COOLDOWN_MS = 120_000;
export const ACTUATION_DURATION_SEC = 60;

export function getZoneCooldownRemainingSec(
  zoneId: string,
  interventions: Intervention[],
  nowMs: number,
  targetDestination?: string
): number {
  let maxCooldownUntil = 0;
  for (const item of interventions) {
    if (item.zoneId !== zoneId) continue;
    if (item.status === 'emergency_stopped' || item.status === 'rejected' || item.status === 'cancelled') {
      continue;
    }
    if (targetDestination) {
      const isCorridor = targetDestination === 'emergency-corridor';
      const itemIsCorridor = item.targetZoneId === 'emergency-corridor';
      if (isCorridor !== itemIsCorridor) continue;
    }
    if (item.cooldownUntilMs && item.cooldownUntilMs > maxCooldownUntil) {
      maxCooldownUntil = item.cooldownUntilMs;
    }
  }
  if (maxCooldownUntil <= nowMs) return 0;
  return Math.ceil((maxCooldownUntil - nowMs) / 1000);
}

export function generateInterventionRecommendation(params: {
  eventId: string;
  zone: VenueZone;
  allZones: VenueZone[];
  existingInterventions: Intervention[];
  warningPct: number;
  interventionPct: number;
  nowIso: string;
}): Intervention | null {
  const { zone, allZones } = params;
  const forecastPct = zone.forecast5mPercentage ?? zone.occupancyPercentage;
  if (
    zone.occupancyPercentage < params.warningPct &&
    (zone.occupancyPercentage < 45 || forecastPct < params.interventionPct)
  ) {
    return null;
  }

  const alreadyOpen = params.existingInterventions.some(
    (i) =>
      i.zoneId === zone.id &&
      ((i.status === 'proposed' && i.targetZoneId !== 'emergency-corridor') ||
        (i.status === 'approved' && i.actuationProgressPct < 100))
  );
  if (alreadyOpen) return null;

  const gateB = allZones.find((z) => z.id === 'gate-b');
  const candidateReceivers = allZones
    .filter(
      (z) =>
        z.id !== zone.id &&
        z.kind !== 'corridor' &&
        z.kind !== 'medical' &&
        z.kind !== 'volunteer' &&
        z.occupancyPercentage < 75
    )
    .sort((a, b) => a.occupancyPercentage - b.occupancyPercentage);
  const receiver =
    (zone.id === 'main-stage' || zone.id === 'central-plaza') && gateB && gateB.occupancyPercentage < 75
      ? gateB
      : candidateReceivers[0];

  let type: Intervention['type'] = 'led_reroute';
  let recommendedAction = `${zone.name} is getting full. Guide visitors toward ${receiver ? receiver.name : 'Exit Gate B'}.`;
  let ledMessage = `FOLLOW ARROWS TOWARD ${receiver ? receiver.shortCode.toUpperCase() : 'EXIT GATE B'}`;
  let paAnnouncementText = `Attention visitors near ${zone.name}: please follow the floor arrows toward ${receiver ? receiver.name : 'Exit Gate B'} for more space.`;

  if (gateB && !gateB.gateOpen) {
    type = 'open_alternate_gate';
    recommendedAction = `Option 1: Open Exit Gate B and guide visitors out from ${zone.name}.`;
    ledMessage = `EXIT GATE B NOW OPEN · FOLLOW ARROWS`;
    paAnnouncementText = `Attention visitors: Exit Gate B is now open. Please follow the glowing floor arrows.`;
  } else if (zone.id === 'main-stage') {
    type = 'led_reroute';
    recommendedAction =
      'Option 1: Pause Main Stage entry and move crowd out toward Exit Gate B (Standard Outflow).';
    ledMessage =
      'MAIN STAGE AT CAPACITY — PLEASE FOLLOW GREEN ARROWS TO PLAZA & EXIT GATE B. THANK YOU FOR YOUR PATIENCE.';
    paAnnouncementText =
      'Attention Main Stage visitors: please follow the green arrows through Central Plaza to Exit Gate B. Thank you for your patience.';
  } else if (zone.id === 'central-plaza') {
    type = 'led_reroute';
    recommendedAction =
      'Option 1: Move crowd from Central Plaza -> Exit Gate B / North Plaza (Standard Outflow).';
    ledMessage = 'CENTRAL PLAZA SURGE · FOLLOW GREEN ARROWS TO EXIT GATE B';
    paAnnouncementText = 'Attention visitors in Central Plaza: please follow the green arrows toward Exit Gate B.';
  } else if (zone.id === 'gate-b') {
    type = 'regulate_arrivals';
    recommendedAction =
      'Regulate Central Plaza -> Exit Gate B release rate and pace Gate A intake while Gate B clears.';
    ledMessage = 'PLEASE PROCEED SLOWLY — FOLLOW VOLUNTEER GUIDANCE';
    paAnnouncementText =
      'Attention Exit Gate B guests: please proceed slowly and follow volunteer guidance while outbound lanes clear.';
  } else if (zone.isGate) {
    type = 'regulate_arrivals';
    recommendedAction = `Slow down new arrivals at ${zone.name} so Central Plaza can clear.`;
    ledMessage = `PLEASE WAIT · ENTRY PACING AT ${zone.shortCode.toUpperCase()}`;
    paAnnouncementText = `Entry at ${zone.name} is being paced briefly to keep walkways comfortable.`;
  }

  return {
    id: `int-${zone.id}-${Date.now()}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    eventId: params.eventId,
    zoneId: zone.id,
    zoneName: zone.name,
    type,
    triggeringEvidence: `${zone.name} reached ${Math.round(zone.occupancyPercentage)}% capacity.`,
    currentOccupancyPct: zone.occupancyPercentage,
    forecastOccupancyPct: forecastPct,
    recommendedAction,
    estimatedImpact:
      zone.id === 'main-stage'
        ? `Moves crowd out from Main Stage through Central Plaza to Exit Gate B, bringing occupancy down toward 40%.`
        : zone.id === 'central-plaza'
        ? `Relieves central plaza congestion via standard outflow toward Exit Gate B.`
        : receiver
        ? `Guides visitors smoothly toward ${receiver.name} (currently ${Math.round(receiver.occupancyPercentage)}% full).`
        : 'Eases crowding in this area over the next minute.',
    confidence: zone.forecastConfidence === 'high' ? 0.86 : 0.78,
    assumptions: [
      'Walkways to Exit Gate B are open.',
      'Emergency Lane remains clear for medical teams.',
    ],
    targetZoneId: receiver?.id ?? 'gate-b',
    targetZoneOccupancyPct: receiver?.occupancyPercentage,
    routeCapacityNote: 'Walkways clear and ready; Emergency Lane kept separate.',
    safetyChecks: [
      'Emergency Lane stays clear for medical teams.',
      'Walkway to Exit Gate B has plenty of space.',
      'Requires team approval before starting.',
    ],
    implementationDurationSec: ACTUATION_DURATION_SEC,
    status: 'proposed',
    actuationProgressPct: 0,
    ledMessage,
    paAnnouncementText,
    createdAtIso: params.nowIso,
    updatedAtIso: params.nowIso,
  };
}

export function generateInterventionRecommendations(params: {
  eventId: string;
  zone: VenueZone;
  allZones: VenueZone[];
  existingInterventions: Intervention[];
  warningPct: number;
  interventionPct: number;
  nowIso: string;
}): Intervention[] {
  const { zone, allZones, existingInterventions } = params;
  const list: Intervention[] = [];

  // Propose Option 1: Gate B relief if not already proposed or active
  const hasGateB = existingInterventions.some(
    (i) =>
      i.zoneId === zone.id &&
      (i.status === 'proposed' ||
        ((i.status === 'approved' || i.status === 'modified') && i.actuationProgressPct < 100)) &&
      i.targetZoneId !== 'emergency-corridor'
  );
  if (!hasGateB) {
    const primary = generateInterventionRecommendation(params);
    if (primary) list.push(primary);
  }

  // For main-stage and central-plaza, ALSO propose Option 2: Move Crowd to Emergency Corridor if not already proposed or active
  if (zone.id === 'main-stage' || zone.id === 'central-plaza') {
    const forecastPct = zone.forecast5mPercentage ?? zone.occupancyPercentage;
    const shouldRelieve =
      zone.occupancyPercentage >= params.warningPct ||
      forecastPct >= params.interventionPct ||
      zone.occupancyPercentage >= 45;

    const hasCorridor = existingInterventions.some(
      (i) =>
        i.zoneId === zone.id &&
        (i.status === 'proposed' ||
          ((i.status === 'approved' || i.status === 'modified') && i.actuationProgressPct < 100)) &&
        i.targetZoneId === 'emergency-corridor'
    );

    if (shouldRelieve && !hasCorridor) {
      const emergCorridorZone = allZones.find((z) => z.id === 'emergency-corridor');
      list.push({
        id: `int-${zone.id}-corridor-${Date.now()}-${Math.floor(Math.random() * 1e6).toString(36)}`,
        eventId: params.eventId,
        zoneId: zone.id,
        zoneName: zone.name,
        type: 'led_reroute',
        triggeringEvidence: `${zone.name} reached ${Math.round(zone.occupancyPercentage)}% capacity.`,
        currentOccupancyPct: zone.occupancyPercentage,
        forecastOccupancyPct: forecastPct,
        recommendedAction:
          zone.id === 'main-stage'
            ? 'Option 2: Move Crowd to Emergency Corridor (Supervised Route).'
            : 'Option 2: Move Crowd to Emergency Corridor (Supervised Route).',
        estimatedImpact: `Diverts crowd overflow into the supervised Emergency Corridor, reducing congestion in ${zone.name}.`,
        confidence: zone.forecastConfidence === 'high' ? 0.88 : 0.82,
        assumptions: [
          'Volunteer marshals active at corridor junctions.',
          'Emergency Corridor kept clear for priority response.',
        ],
        targetZoneId: 'emergency-corridor',
        targetZoneOccupancyPct: emergCorridorZone?.occupancyPercentage ?? 0,
        routeCapacityNote: 'Emergency Corridor open for supervised visitor diversion.',
        safetyChecks: [
          'Volunteer marshals supervising corridor entrance.',
          'Corridor gates unlocked and clear of obstruction.',
          'Requires coordinator approval before activating.',
        ],
        implementationDurationSec: ACTUATION_DURATION_SEC,
        status: 'proposed',
        actuationProgressPct: 0,
        ledMessage: 'EMERGENCY CORRIDOR OPEN FOR OVERFLOW · FOLLOW AMBER ARROWS',
        paAnnouncementText:
          zone.id === 'main-stage'
            ? 'Attention Main Stage visitors: please follow the amber arrows into the supervised Emergency Corridor for safe movement.'
            : 'Attention Central Plaza visitors: please follow the amber arrows into the supervised Emergency Corridor.',
        createdAtIso: params.nowIso,
        updatedAtIso: params.nowIso,
      });
    }
  }

  return list;
}



export function approveIntervention(
  intervention: Intervention,
  existingInterventions: Intervention[],
  actorUid: string,
  actorLabel: string,
  nowMs: number,
  isSimulatedJudgeApproval = false,
  modifiedAction?: string
): { allowed: boolean; reason?: string; updated?: Intervention } {
  const cooldownRem = getZoneCooldownRemainingSec(
    intervention.zoneId,
    existingInterventions,
    nowMs,
    intervention.targetZoneId
  );
  if (cooldownRem > 0) {
    return {
      allowed: false,
      reason: `Please wait ${cooldownRem}s before repeating this action for ${intervention.zoneName}.`,
    };
  }
  const nowIso = new Date(nowMs).toISOString();
  return {
    allowed: true,
    updated: {
      ...intervention,
      status: modifiedAction ? 'modified' : 'approved',
      recommendedAction: modifiedAction ?? intervention.recommendedAction,
      approvedByUid: actorUid,
      approvedByLabel: actorLabel,
      isSimulatedJudgeApproval,
      actuationStartedAtMs: nowMs,
      actuationProgressPct: 5,
      cooldownUntilMs: nowMs + NORMAL_ACTUATION_COOLDOWN_MS,
      updatedAtIso: nowIso,
    },
  };
}

export function triggerEmergencyStop(
  intervention: Intervention,
  nowMs: number
): Intervention {
  return {
    ...intervention,
    status: 'emergency_stopped',
    outcomeNote: 'Stopped by operator. Venue signs returned to normal.',
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export function stepActuationProgress(
  interventions: Intervention[],
  zones: VenueZone[],
  nowMs: number
): Intervention[] {
  return interventions.map((item) => {
    if (item.status !== 'approved' && item.status !== 'modified') return item;
    if (!item.actuationStartedAtMs) return item;

    const elapsedSec = Math.max(0, (nowMs - item.actuationStartedAtMs) / 1000);
    const pct = Math.min(100, Math.round((elapsedSec / Math.max(1, item.implementationDurationSec)) * 100));
    const sourceZone = zones.find((z) => z.id === item.zoneId);
    const targetZone = item.targetZoneId ? zones.find((z) => z.id === item.targetZoneId) : undefined;

    let outcomeNote = item.outcomeNote;
    let status: Intervention['status'] = item.status;

    if (pct >= 100) {
      status = 'completed';
      if (targetZone && targetZone.occupancyPercentage >= 75) {
        outcomeNote = `Finished: ${targetZone.name} is now at ${Math.round(targetZone.occupancyPercentage)}%.`;
      } else if (sourceZone) {
        outcomeNote = `Finished: ${sourceZone.name} is now at ${Math.round(sourceZone.occupancyPercentage)}%.`;
      }
    }

    return {
      ...item,
      status,
      actuationProgressPct: pct,
      outcomeNote,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
  });
}
