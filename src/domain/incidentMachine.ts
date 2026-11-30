import type {
  Assignment,
  Incident,
  IncidentSeverity,
  IncidentStatus,
  Responder,
  ResponderRecommendation,
  UserRole,
  VenueRoute,
  VenueZone,
} from '../domain/types';
import { findShortestRoutePath } from '../simulation/routing';

export const ALLOWED_INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  reported: ['triaged', 'assigned', 'cancelled'],
  triaged: ['assigned', 'cancelled'],
  assigned: ['acknowledged', 'triaged', 'cancelled'],
  acknowledged: ['en_route', 'assigned', 'cancelled'],
  en_route: ['on_scene', 'assigned', 'cancelled'],
  on_scene: ['resolved', 'assigned', 'cancelled'],
  resolved: ['closed', 'triaged'], // reopening transitions back to triaged
  closed: ['triaged'], // explicit reopen
  cancelled: ['triaged'],
};

export const DEFAULT_ACK_SLA_MS = 60_000;

export function canTransitionIncidentStatus(
  from: IncidentStatus,
  to: IncidentStatus,
  resolutionNotes?: string
): { allowed: boolean; reason?: string } {
  if (from === to) return { allowed: false, reason: `Incident is already in ${from} status.` };
  const allowedNext = ALLOWED_INCIDENT_TRANSITIONS[from] ?? [];
  if (!allowedNext.includes(to)) {
    return {
      allowed: false,
      reason: `Invalid transition from '${from}' to '${to}'. Allowed next states: ${allowedNext.join(', ')}.`,
    };
  }
  if ((to === 'resolved' || to === 'closed') && (!resolutionNotes || resolutionNotes.trim().length < 4)) {
    return {
      allowed: false,
      reason: 'Resolution notes (minimum 4 characters) are required before marking an incident resolved or closed.',
    };
  }
  return { allowed: true };
}

export function applyIncidentTransition(
  incident: Incident,
  nextStatus: IncidentStatus,
  actorId: string,
  actorRole: UserRole | 'system',
  nowIso: string,
  options?: { resolutionNotes?: string; note?: string; assignedResponderId?: string; assignmentId?: string }
): Incident {
  const check = canTransitionIncidentStatus(
    incident.status,
    nextStatus,
    options?.resolutionNotes ?? incident.resolutionNotes
  );
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const nowMs = Date.parse(nowIso) || Date.now();
  const isAssign = nextStatus === 'assigned';
  const isAck = nextStatus === 'acknowledged';
  const isResolve = nextStatus === 'resolved';

  return {
    ...incident,
    status: nextStatus,
    assignedResponderId: options?.assignedResponderId ?? incident.assignedResponderId,
    assignmentId: options?.assignmentId ?? incident.assignmentId,
    slaDeadlineMs: isAssign ? nowMs + DEFAULT_ACK_SLA_MS : incident.slaDeadlineMs,
    acknowledgedAtIso: isAck ? nowIso : incident.acknowledgedAtIso,
    resolvedAtIso: isResolve ? nowIso : incident.resolvedAtIso,
    resolutionNotes: options?.resolutionNotes ?? incident.resolutionNotes,
    notes: options?.note ? [...incident.notes, options.note] : incident.notes,
    updatedAtIso: nowIso,
    history: [
      ...incident.history,
      {
        status: nextStatus,
        timestampIso: nowIso,
        actorId,
        actorRole,
        note: options?.note ?? options?.resolutionNotes,
      },
    ],
  };
}

export function evaluateSLAStatus(
  incident: Incident,
  nowMs: number
): {
  active: boolean;
  remainingSec: number;
  breached: boolean;
  label: 'No SLA' | 'Acknowledged' | 'SLA Breached' | 'Escalated' | 'Resolved' | 'Countdown';
} {
  if (incident.status === 'resolved' || incident.status === 'closed') {
    return { active: false, remainingSec: 0, breached: incident.slaBreached, label: 'Resolved' };
  }
  if (
    incident.status === 'acknowledged' ||
    incident.status === 'en_route' ||
    incident.status === 'on_scene'
  ) {
    return { active: false, remainingSec: 0, breached: incident.slaBreached, label: 'Acknowledged' };
  }
  if (incident.status !== 'assigned' || !incident.slaDeadlineMs) {
    return { active: false, remainingSec: 0, breached: false, label: 'No SLA' };
  }
  const remainingMs = incident.slaDeadlineMs - nowMs;
  if (remainingMs <= 0) {
    return {
      active: true,
      remainingSec: 0,
      breached: true,
      label: incident.slaBreached ? 'Escalated' : 'SLA Breached',
    };
  }
  return {
    active: true,
    remainingSec: Math.ceil(remainingMs / 1000),
    breached: false,
    label: 'Countdown',
  };
}

const SEVERITY_WEIGHT: Record<IncidentSeverity, number> = {
  low: 1,
  medium: 1.15,
  high: 1.3,
  critical: 1.5,
};

export function rankRespondersForIncident(
  incident: Incident,
  responders: Responder[],
  routes: VenueRoute[],
  zones: VenueZone[]
): {
  recommendations: ResponderRecommendation[];
  requiresCoordinatorEscalation: boolean;
  escalationReason?: string;
} {
  const eligible = responders.filter(
    (r) => r.availability === 'available' || (r.availability === 'assigned' && r.activeWorkload < 2)
  );

  if (eligible.length === 0) {
    return {
      recommendations: [],
      requiresCoordinatorEscalation: true,
      escalationReason: 'All field responders are currently offline or at maximum active workload.',
    };
  }

  const recommendations: ResponderRecommendation[] = [];

  for (const responder of eligible) {
    const routeResult = findShortestRoutePath(
      responder.currentZoneId,
      incident.zoneId,
      routes,
      'responder',
      zones
    );
    if (!routeResult.reachable) continue;

    const required = incident.requiredSkills.map((s) => s.toLowerCase());
    const respSkills = responder.skills.map((s) => s.toLowerCase());
    const matchedSkills = required.filter((req) => respSkills.some((sk) => sk.includes(req) || req.includes(sk)));
    const skillRatio = required.length > 0 ? matchedSkills.length / required.length : 0.7;

    const availabilityScore = responder.availability === 'available' ? 30 : 12;
    const skillScore = skillRatio * 40;
    const travelPenalty = Math.min(25, routeResult.estimatedTravelTimeSec / 4);
    const workloadPenalty = responder.activeWorkload * 12;
    const sameZoneBonus = responder.currentZoneId === incident.zoneId ? 10 : 0;

    const rawScore =
      (availabilityScore + skillScore + sameZoneBonus - travelPenalty - workloadPenalty) *
      SEVERITY_WEIGHT[incident.severity];
    const score = Math.max(1, Math.min(100, Math.round(rawScore)));

    const rationaleParts = [
      matchedSkills.length > 0
        ? `Matches skills (${matchedSkills.join(', ')})`
        : `Generalist backup (${responder.roleTitle})`,
      `ETA ${routeResult.estimatedTravelTimeSec}s via ${routeResult.zoneIds.join(' -> ')}`,
      responder.availability === 'available' ? 'Currently available' : `Workload ${responder.activeWorkload}`,
    ];
    if (routeResult.usedEmergencyCorridor) rationaleParts.push('Uses protected emergency corridor');

    recommendations.push({
      responderId: responder.id,
      responderName: responder.name,
      score,
      estimatedTravelTimeSec: routeResult.estimatedTravelTimeSec,
      routeZoneIds: routeResult.zoneIds,
      routeAccessible: true,
      rationale: rationaleParts.join(' · '),
    });
  }

  recommendations.sort((a, b) => b.score - a.score || a.estimatedTravelTimeSec - b.estimatedTravelTimeSec);

  if (recommendations.length === 0) {
    return {
      recommendations: [],
      requiresCoordinatorEscalation: true,
      escalationReason: `No eligible responder has an unblocked route to ${incident.zoneId}. Coordinator override required.`,
    };
  }

  return {
    recommendations,
    requiresCoordinatorEscalation: false,
  };
}

export function createAssignmentRecord(params: {
  id: string;
  eventId: string;
  incidentId: string;
  responder: Responder;
  nowIso: string;
}): Assignment {
  const nowMs = Date.parse(params.nowIso) || Date.now();
  return {
    id: params.id,
    eventId: params.eventId,
    incidentId: params.incidentId,
    responderId: params.responder.id,
    assignedUid: params.responder.assignedUid,
    status: 'assigned',
    assignedAtIso: params.nowIso,
    slaDeadlineMs: nowMs + DEFAULT_ACK_SLA_MS,
  };
}
