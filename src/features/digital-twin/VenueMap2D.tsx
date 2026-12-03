import React from 'react';
import { useKshetraStore } from '../../store/useKshetraStore';
import { classifyOccupancyBand, isZoneBlockedForCrowd } from '../../simulation/crowdEngine';

export const VenueMap2D: React.FC = () => {
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const agents = useKshetraStore((s) => s.agents);
  const selectedZoneId = useKshetraStore((s) => s.selectedZoneId);
  const setSelectedZoneId = useKshetraStore((s) => s.setSelectedZoneId);
  const setSelectedIncidentId = useKshetraStore((s) => s.setSelectedIncidentId);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const zoneMap = new Map(ws.zones.map((z) => [z.id, z]));

  // Map world coordinates [-42..42, -36..36] to SVG [0..840, 0..640]
  const toSvg = (x: number, z: number) => ({
    x: ((x + 44) / 88) * 840,
    y: ((z + 36) / 72) * 640,
  });

  return (
    <div
      data-testid="venue-2d-fallback"
      className="w-full h-full bg-[#DCE8F5] flex items-center justify-center p-4 overflow-hidden select-none"
    >
      <svg
        viewBox="0 0 840 640"
        className="w-full h-full max-w-[1160px] max-h-[820px]"
        role="img"
        aria-label="2D Venue Map"
      >
        <defs>
          <pattern id="grid2d" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(15,23,42,0.08)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="840" height="640" fill="#E7E5DF" rx="16" />
        <rect width="840" height="640" fill="url(#grid2d)" rx="16" />

        {/* Routes */}
        {ws.routes.map((route) => {
          const from = zoneMap.get(route.fromZoneId);
          const to = zoneMap.get(route.toZoneId);
          if (!from || !to) return null;
          const pts = [from.center, ...route.waypoints, to.center].map((p) => toSvg(p.x, p.z));
          const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
          const blockedByGate =
            (from.isGate && isZoneBlockedForCrowd(from)) || (to.isGate && isZoneBlockedForCrowd(to));
          const stroke =
            route.status === 'blocked' || blockedByGate
              ? '#EF4444'
              : route.category === 'emergency_only'
              ? '#059669'
              : route.category === 'service'
              ? '#D97706'
              : '#0284C7';
          return (
            <path
              key={route.id}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={route.category === 'emergency_only' ? 4 : 2.5}
              strokeOpacity={route.status === 'blocked' || blockedByGate ? 0.9 : 0.45}
              strokeDasharray={
                route.status === 'blocked' || blockedByGate
                  ? '6 5'
                  : route.category === 'emergency_only'
                  ? '10 4'
                  : undefined
              }
            />
          );
        })}

        {/* Zones */}
        {ws.zones.map((zone) => {
          const tl = toSvg(zone.center.x - zone.size.width / 2, zone.center.z - zone.size.depth / 2);
          const br = toSvg(zone.center.x + zone.size.width / 2, zone.center.z + zone.size.depth / 2);
          const w = br.x - tl.x;
          const h = br.y - tl.y;
          const band = classifyOccupancyBand(
            zone.occupancyPercentage,
            ws.event.warningThresholdPct,
            ws.event.interventionThresholdPct
          );
          const isRestricted = Boolean(zone.incidentRestricted && !zone.restrictionOverridden);
          const isBlocked = isZoneBlockedForCrowd(zone);
          const gateB = zoneMap.get('gate-b');
          const isGateAAutoSuspended = Boolean(zone.id === 'gate-a' && zone.autoEntrySuspended && zone.gateOpen && !isBlocked);
          const isPlazaRegulated = Boolean(
            zone.id === 'central-plaza' &&
              gateB &&
              (gateB.regulationStatus === 'metering' || gateB.regulationStatus === 'suspended')
          );
          const isGateBCongested = Boolean(
            zone.id === 'gate-b' && (zone.congestionRisk === 'high' || zone.congestionRisk === 'critical')
          );

          const isOverCapacity = zone.occupancyPercentage > 100;
          const color = isBlocked || isOverCapacity
            ? '#EF4444'
            : zone.kind === 'corridor'
            ? '#10B981'
            : zone.id === 'gate-b'
            ? zone.congestionRisk === 'critical'
              ? '#EF4444'
              : zone.congestionRisk === 'high' || zone.congestionRisk === 'elevated'
              ? '#F59E0B'
              : '#10B981'
            : isGateAAutoSuspended || isPlazaRegulated
            ? '#F59E0B'
            : band === 'intervention_review'
            ? '#EF4444'
            : band === 'warning'
            ? '#F59E0B'
            : '#10B981';
          const isSelected = selectedZoneId === zone.id;

          return (
            <g
              key={zone.id}
              onClick={() => setSelectedZoneId(zone.id)}
              className="cursor-pointer"
            >
              <rect
                x={tl.x}
                y={tl.y}
                width={w}
                height={h}
                rx="8"
                fill={color}
                fillOpacity={isBlocked || isOverCapacity ? 0.25 : isSelected ? 0.28 : 0.14}
                stroke={isSelected ? '#0284C7' : color}
                strokeWidth={isRestricted || isOverCapacity || isGateBCongested || isGateAAutoSuspended || isPlazaRegulated ? 3 : isSelected ? 2.5 : 1.5}
                strokeDasharray={isRestricted || isGateAAutoSuspended || isPlazaRegulated ? '6 4' : undefined}
              />
              <text
                x={tl.x + w / 2}
                y={tl.y + h / 2 - 4}
                textAnchor="middle"
                className="fill-slate-900 text-[11px] font-bold"
              >
                {zone.shortCode}
              </text>
              <text
                x={tl.x + w / 2}
                y={tl.y + h / 2 + 12}
                textAnchor="middle"
                className="fill-slate-700 text-[10px] font-medium"
              >
                {isRestricted
                  ? 'RESTRICTED'
                  : isBlocked
                  ? 'CLOSED'
                  : isOverCapacity
                  ? `OVER CAPACITY (${Math.round(zone.occupancyPercentage)}%)`
                  : isGateAAutoSuspended
                  ? 'HOLD · ENTRY PAUSED'
                  : zone.id === 'gate-b'
                  ? `EXIT ${zone.occupancyPercentage.toFixed(1)}%`
                  : isPlazaRegulated
                  ? `METERED ${Math.round(zone.occupancyPercentage)}%`
                  : `${Math.round(zone.occupancyPercentage)}% Full`}
              </text>
            </g>
          );
        })}

        {/* Crowd agents */}
        {agents.map((a) => {
          const p = toSvg(a.position.x, a.position.z);
          return <circle key={a.id} cx={p.x} cy={p.y} r="2.2" fill="#334155" fillOpacity="0.7" />;
        })}

        {/* Emerald Volunteers */}
        {ws.responders.map((r) => {
          const p = toSvg(r.position.x, r.position.z);
          const shortName = r.name.split('(')[0].trim();
          return (
            <g key={r.id}>
              <circle cx={p.x} cy={p.y} r="6.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.8" />
              <text
                x={p.x}
                y={p.y - 10}
                textAnchor="middle"
                className="fill-emerald-950 text-[9px] font-bold"
              >
                {shortName}
              </text>
            </g>
          );
        })}

        {/* Vendors/Resources */}
        {ws.resources.map((res) => {
          const p = toSvg(res.position.x, res.position.z);
          return <rect key={res.id} x={p.x - 4} y={p.y - 4} width="8" height="8" rx="1.5" fill="#F59E0B" />;
        })}

        {/* Active Incidents */}
        {ws.incidents
          .filter((i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'cancelled')
          .map((inc) => {
            const p = toSvg(inc.coordinates.x, inc.coordinates.z);
            return (
              <g
                key={inc.id}
                onClick={() => {
                  setSelectedIncidentId(inc.id);
                  setSelectedZoneId(inc.zoneId);
                }}
                className="cursor-pointer"
              >
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="8"
                  fill={inc.severity === 'critical' ? '#EF4444' : '#F59E0B'}
                  stroke="#FFFFFF"
                  strokeWidth="1.8"
                />
              </g>
            );
          })}
      </svg>
    </div>
  );
};
