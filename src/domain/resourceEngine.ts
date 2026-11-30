import type { BountyLedgerEntry, BountyStatus, ResourceUnit, VenueRoute, VenueZone } from './types';
import { findShortestRoutePath } from '../simulation/routing';

export const ALLOWED_BOUNTY_TRANSITIONS: Record<BountyStatus, BountyStatus[]> = {
  idle: ['proposed'],
  proposed: ['offered', 'idle'],
  offered: ['accepted', 'idle'],
  accepted: ['en_route'],
  en_route: ['delivered'],
  delivered: ['verified'],
  verified: ['idle'],
};

export function validateAndDispatchResource(params: {
  resource: ResourceUnit;
  destinationZoneId: string;
  quantityToDispatch: number;
  zones: VenueZone[];
  routes: VenueRoute[];
  bountyAmountInr: number;
  nowIso: string;
}): {
  ok: boolean;
  error?: string;
  updatedResource?: ResourceUnit;
  ledgerEntry?: BountyLedgerEntry;
} {
  const { resource, destinationZoneId, quantityToDispatch, zones, routes } = params;

  if (resource.availability === 'dispatched' || resource.bountyStatus === 'en_route' || resource.bountyStatus === 'accepted') {
    return { ok: false, error: `${resource.name} is already actively dispatched (${resource.bountyStatus}). Duplicate dispatch prevented.` };
  }
  if (!Number.isInteger(quantityToDispatch) || quantityToDispatch <= 0) {
    return { ok: false, error: 'Dispatch quantity must be a positive integer.' };
  }
  if (quantityToDispatch > resource.availableQuantity) {
    return {
      ok: false,
      error: `Insufficient inventory for ${resource.name}: requested ${quantityToDispatch}, available ${resource.availableQuantity}.`,
    };
  }

  const destZone = zones.find((z) => z.id === destinationZoneId);
  if (!destZone) {
    return { ok: false, error: 'Destination zone does not exist.' };
  }
  if (destZone.kind === 'corridor') {
    return { ok: false, error: 'Emergency Corridor is reserved for emergency responders; vendor/supply staging is blocked there.' };
  }
  if (destZone.occupancyPercentage >= 95) {
    return { ok: false, error: `${destZone.name} is at ${destZone.occupancyPercentage}% capacity — unsafe for additional resource staging.` };
  }

  const routeCheck = findShortestRoutePath(resource.currentZoneId, destinationZoneId, routes, 'vendor', zones);
  if (!routeCheck.reachable) {
    return {
      ok: false,
      error: routeCheck.warning ?? 'No service-eligible route available to destination zone.',
    };
  }

  const remainingQty = resource.availableQuantity - quantityToDispatch;
  const nextBountyStatus: BountyStatus = 'proposed';

  const updatedResource: ResourceUnit = {
    ...resource,
    targetZoneId: destinationZoneId,
    availability: 'dispatched',
    availableQuantity: remainingQty,
    workload: resource.workload + 1,
    bountyStatus: nextBountyStatus,
    proposedBountyInr: Math.max(0, Math.round(params.bountyAmountInr)),
    estimatedArrivalSec: routeCheck.estimatedTravelTimeSec,
    routeNote: `Service route: ${routeCheck.zoneIds.join(' -> ')} (${routeCheck.totalDistanceMeters}m, ETA ${routeCheck.estimatedTravelTimeSec}s)`,
    taskHistory: [
      ...resource.taskHistory,
      {
        timestampIso: params.nowIso,
        action: `Dispatched ${quantityToDispatch} ${resource.unitLabel} to ${destZone.name}`,
        zoneId: destinationZoneId,
        bountyInr: Math.max(0, Math.round(params.bountyAmountInr)),
      },
    ],
  };

  const ledgerEntry: BountyLedgerEntry = {
    id: `bounty-${resource.id}-${Date.now()}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    eventId: resource.eventId,
    resourceId: resource.id,
    resourceName: resource.name,
    destinationZoneId,
    amountInr: Math.max(0, Math.round(params.bountyAmountInr)),
    status: nextBountyStatus,
    timestampIso: params.nowIso,
    note: `Simulated micro-bounty for ${quantityToDispatch} ${resource.unitLabel} to ${destZone.name}`,
    isSimulated: true,
  };

  return { ok: true, updatedResource, ledgerEntry };
}

export function advanceBountyStatus(
  resource: ResourceUnit,
  nextStatus: BountyStatus,
  zones: VenueZone[],
  completionEvidence?: string
): { ok: boolean; error?: string; updatedResource?: ResourceUnit } {
  const allowed = ALLOWED_BOUNTY_TRANSITIONS[resource.bountyStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Cannot transition bounty from '${resource.bountyStatus}' to '${nextStatus}'.`,
    };
  }

  const destZone = resource.targetZoneId ? zones.find((z) => z.id === resource.targetZoneId) : undefined;

  const updated: ResourceUnit = {
    ...resource,
    bountyStatus: nextStatus,
    availability:
      nextStatus === 'delivered' || nextStatus === 'verified'
        ? 'on_site'
        : nextStatus === 'idle'
        ? 'available'
        : 'dispatched',
    currentZoneId:
      (nextStatus === 'delivered' || nextStatus === 'verified') && resource.targetZoneId
        ? resource.targetZoneId
        : resource.currentZoneId,
    position:
      (nextStatus === 'delivered' || nextStatus === 'verified') && destZone
        ? { ...destZone.center }
        : resource.position,
    completionEvidence: completionEvidence ?? resource.completionEvidence,
  };

  return { ok: true, updatedResource: updated };
}
