import { findShortestRoutePath } from '../simulation/routing';
import type {
  VendorDelivery,
  VendorDeliveryStatus,
  VenueRoute,
  VenueZone,
} from './types';

export const ALLOWED_VENDOR_DELIVERY_TRANSITIONS: Record<
  VendorDeliveryStatus,
  VendorDeliveryStatus[]
> = {
  scheduled: ['dispatched', 'at_gate', 'delayed', 'delivered', 'rejected'],
  dispatched: ['at_gate', 'unloading', 'delayed', 'delivered', 'rejected'],
  delayed: ['dispatched', 'at_gate', 'unloading', 'delivered', 'rejected'],
  at_gate: ['unloading', 'delivered', 'delayed', 'rejected'],
  unloading: ['delivered', 'delayed', 'rejected'],
  delivered: [],
  rejected: ['scheduled', 'dispatched'],
};

export interface VendorRerouteResult {
  reachable: boolean;
  routeIds: string[];
  zoneIds: string[];
  etaMinutes: number;
  usedEmergencyCorridor: boolean;
  warning?: string;
}

export function resolveRouteIdsForZonePath(
  zoneIds: string[],
  routes: VenueRoute[]
): string[] {
  const ids: string[] = [];
  for (let i = 0; i < zoneIds.length - 1; i++) {
    const a = zoneIds[i];
    const b = zoneIds[i + 1];
    const match = routes.find(
      (r) =>
        r.status !== 'blocked' &&
        r.category !== 'emergency_only' &&
        ((r.fromZoneId === a && r.toZoneId === b) ||
          (r.bidirectional && r.fromZoneId === b && r.toZoneId === a))
    );
    if (match) ids.push(match.id);
  }
  return ids;
}

/**
 * Computes shortest vendor delivery route strictly excluding emergency_only lanes.
 */
export function findVendorReroutePath(
  originZoneId: string,
  destinationZoneId: string,
  routes: VenueRoute[],
  zones: VenueZone[]
): VendorRerouteResult {
  const result = findShortestRoutePath(
    originZoneId,
    destinationZoneId,
    routes,
    'vendor',
    zones
  );
  if (!result.reachable) {
    return {
      reachable: false,
      routeIds: [],
      zoneIds: [],
      etaMinutes: 0,
      usedEmergencyCorridor: false,
      warning:
        result.warning ??
        'No vendor-safe route open (Emergency Lane remains reserved for responders).',
    };
  }
  const routeIds = resolveRouteIdsForZonePath(result.zoneIds, routes);
  const etaMinutes = Math.max(2, Math.ceil(result.estimatedTravelTimeSec / 35) + 2);
  return {
    reachable: true,
    routeIds,
    zoneIds: result.zoneIds,
    etaMinutes,
    usedEmergencyCorridor: result.usedEmergencyCorridor,
  };
}

/**
 * Automatically detects delayed deliveries when an assigned route is blocked/emergency-reserved
 * or when current time exceeds scheduledArrivalIso before unloading/delivery.
 */
export function evaluateVendorDeliveries(
  deliveries: VendorDelivery[],
  routes: VenueRoute[],
  nowMs: number
): { deliveries: VendorDelivery[]; newlyDelayed: VendorDelivery[] } {
  const routeById = new Map(routes.map((r) => [r.id, r]));
  const newlyDelayed: VendorDelivery[] = [];
  const nowIso = new Date(nowMs).toISOString();

  const updated = deliveries.map((delivery) => {
    if (delivery.status === 'delivered' || delivery.status === 'rejected') {
      return delivery;
    }

    const blockedRoute = delivery.assignedRouteIds
      .map((id) => routeById.get(id))
      .find((r) => r && (r.status === 'blocked' || r.category === 'emergency_only'));

    if (blockedRoute) {
      const reason =
        blockedRoute.category === 'emergency_only'
          ? `Route ${blockedRoute.name} is restricted to emergency vehicles only.`
          : `Assigned route "${blockedRoute.name}" is blocked — coordinator reroute needed.`;
      if (delivery.status !== 'delayed' || delivery.delayReason !== reason) {
        const next: VendorDelivery = {
          ...delivery,
          status: 'delayed',
          delayReason: reason,
          etaMinutes: Math.max(delivery.etaMinutes, 12),
          updatedAtIso: nowIso,
        };
        if (delivery.status !== 'delayed') newlyDelayed.push(next);
        return next;
      }
      return delivery;
    }

    const scheduledMs = Date.parse(delivery.scheduledArrivalIso);
    const isPastDue =
      Number.isFinite(scheduledMs) &&
      nowMs > scheduledMs &&
      (delivery.status === 'scheduled' || delivery.status === 'dispatched');

    if (isPastDue) {
      const lateMin = Math.max(1, Math.round((nowMs - scheduledMs) / 60_000));
      const reason = `Past scheduled arrival by ${lateMin} min — awaiting gate check-in.`;
      if (delivery.status !== 'delayed') {
        const next: VendorDelivery = {
          ...delivery,
          status: 'delayed',
          delayReason: reason,
          etaMinutes: Math.max(delivery.etaMinutes, lateMin + 4),
          updatedAtIso: nowIso,
        };
        newlyDelayed.push(next);
        return next;
      }
    }

    return delivery;
  });

  return { deliveries: updated, newlyDelayed };
}

export function applyVendorDeliveryTransition(
  delivery: VendorDelivery,
  nextStatus: VendorDeliveryStatus,
  actorName: string,
  nowIso: string,
  note?: string
): { ok: true; updated: VendorDelivery } | { ok: false; conflict?: boolean; error: string } {
  if (delivery.status === nextStatus) {
    return {
      ok: false,
      conflict: true,
      error: `${delivery.vendorName} is already marked "${nextStatus}".`,
    };
  }
  const allowed = ALLOWED_VENDOR_DELIVERY_TRANSITIONS[delivery.status] ?? [];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      conflict: delivery.status === 'delivered' || delivery.status === 'rejected',
      error: `Cannot change delivery from "${delivery.status}" to "${nextStatus}".`,
    };
  }
  return {
    ok: true,
    updated: {
      ...delivery,
      status: nextStatus,
      delayReason:
        nextStatus === 'delivered' || nextStatus === 'at_gate' || nextStatus === 'unloading'
          ? undefined
          : note || delivery.delayReason,
      actualArrivalIso: nextStatus === 'delivered' ? nowIso : delivery.actualArrivalIso,
      etaMinutes: nextStatus === 'delivered' ? 0 : nextStatus === 'at_gate' ? 2 : delivery.etaMinutes,
      receivedBy: nextStatus === 'delivered' ? actorName : delivery.receivedBy,
      evidenceNote: note ?? delivery.evidenceNote,
      updatedAtIso: nowIso,
    },
  };
}
