import type { AgentCategory, VenueRoute, VenueZone } from '../domain/types';

export interface RoutePathResult {
  reachable: boolean;
  zoneIds: string[];
  routeIds: string[];
  totalDistanceMeters: number;
  estimatedTravelTimeSec: number;
  usedEmergencyCorridor: boolean;
  warning?: string;
}

const SPEED_METERS_PER_SEC: Record<AgentCategory, number> = {
  attendee: 1.25,
  vendor: 1.45,
  responder: 2.6,
};

export function isRouteEligibleForAgent(route: VenueRoute, category: AgentCategory): boolean {
  if (route.status === 'blocked') return false;
  if (route.category === 'emergency_only' && category !== 'responder') return false;
  if (route.category === 'service' && category === 'attendee') return false;
  return route.allowedAgentCategories.includes(category);
}

export function findShortestRoutePath(
  fromZoneId: string,
  toZoneId: string,
  routes: VenueRoute[],
  category: AgentCategory,
  zones?: VenueZone[]
): RoutePathResult {
  if (fromZoneId === toZoneId) {
    return {
      reachable: true,
      zoneIds: [fromZoneId],
      routeIds: [],
      totalDistanceMeters: 0,
      estimatedTravelTimeSec: 0,
      usedEmergencyCorridor: false,
    };
  }

  const eligibleRoutes = routes.filter((r) => isRouteEligibleForAgent(r, category));
  const adjacency = new Map<string, { nextZone: string; route: VenueRoute; cost: number }[]>();

  const zoneOccupancyPenalty = (zoneId: string): number => {
    if (!zones) return 1;
    const z = zones.find((item) => item.id === zoneId);
    if (!z) return 1;
    return z.occupancyPercentage >= 75 ? 1.35 : z.occupancyPercentage >= 60 ? 1.15 : 1.0;
  };

  for (const r of eligibleRoutes) {
    const congestionFactor =
      category === 'responder' && r.category === 'emergency_only'
        ? 0.8
        : 1 + (r.currentUtilizationPct / 100) * 0.6;
    const forwardCost = r.lengthMeters * congestionFactor * zoneOccupancyPenalty(r.toZoneId);

    const listFwd = adjacency.get(r.fromZoneId) ?? [];
    listFwd.push({ nextZone: r.toZoneId, route: r, cost: forwardCost });
    adjacency.set(r.fromZoneId, listFwd);

    if (r.bidirectional) {
      const revCost = r.lengthMeters * congestionFactor * zoneOccupancyPenalty(r.fromZoneId);
      const listRev = adjacency.get(r.toZoneId) ?? [];
      listRev.push({ nextZone: r.fromZoneId, route: r, cost: revCost });
      adjacency.set(r.toZoneId, listRev);
    }
  }

  const dist = new Map<string, number>();
  const prevZone = new Map<string, string>();
  const prevRoute = new Map<string, VenueRoute>();
  const visited = new Set<string>();
  const queue = new Set<string>([fromZoneId]);
  dist.set(fromZoneId, 0);

  while (queue.size > 0) {
    let current: string | null = null;
    let bestDist = Infinity;
    for (const node of queue) {
      const d = dist.get(node) ?? Infinity;
      if (d < bestDist) {
        bestDist = d;
        current = node;
      }
    }
    if (!current || bestDist === Infinity) break;
    queue.delete(current);
    visited.add(current);
    if (current === toZoneId) break;

    for (const edge of adjacency.get(current) ?? []) {
      if (visited.has(edge.nextZone)) continue;
      const alt = bestDist + edge.cost;
      if (alt < (dist.get(edge.nextZone) ?? Infinity)) {
        dist.set(edge.nextZone, alt);
        prevZone.set(edge.nextZone, current);
        prevRoute.set(edge.nextZone, edge.route);
        queue.add(edge.nextZone);
      }
    }
  }

  if (!prevZone.has(toZoneId)) {
    return {
      reachable: false,
      zoneIds: [],
      routeIds: [],
      totalDistanceMeters: 0,
      estimatedTravelTimeSec: Infinity,
      usedEmergencyCorridor: false,
      warning: `No safe ${category}-eligible route exists from ${fromZoneId} to ${toZoneId} under current blockages.`,
    };
  }

  const zoneIds: string[] = [];
  const routeIds: string[] = [];
  let totalDistanceMeters = 0;
  let usedEmergencyCorridor = false;

  let cursor: string | undefined = toZoneId;
  while (cursor) {
    zoneIds.unshift(cursor);
    const r = prevRoute.get(cursor);
    if (r) {
      routeIds.unshift(r.id);
      totalDistanceMeters += r.lengthMeters;
      if (r.category === 'emergency_only' || r.emergencyReserved) {
        usedEmergencyCorridor = true;
      }
    }
    cursor = prevZone.get(cursor);
  }

  const speed = SPEED_METERS_PER_SEC[category];
  return {
    reachable: true,
    zoneIds,
    routeIds,
    totalDistanceMeters: Math.round(totalDistanceMeters),
    estimatedTravelTimeSec: Math.max(5, Math.round(totalDistanceMeters / speed)),
    usedEmergencyCorridor,
  };
}
