import React, { useState } from 'react';
import {
  AlertOctagon,
  Ambulance,
  ArrowRight,
  CheckCircle2,
  Coins,
  Navigation,
  Package,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { BountyStatus } from '../../domain/types';
import { findShortestRoutePath } from '../../simulation/routing';
import { useKshetraStore } from '../../store/useKshetraStore';

const NEXT_BOUNTY_STEP: Partial<Record<BountyStatus, { next: BountyStatus; label: string }>> = {
  proposed: { next: 'offered', label: 'Send Offer' },
  offered: { next: 'accepted', label: 'Accept Task' },
  accepted: { next: 'en_route', label: 'Mark En Route' },
  en_route: { next: 'delivered', label: 'Mark Delivered' },
  delivered: { next: 'verified', label: 'Verify Delivery' },
};

export const ResourcesCorridorDrawer: React.FC = () => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const session = useKshetraStore((s) => s.session);

  const dispatchResourceUnit = useKshetraStore((s) => s.dispatchResourceUnit);
  const advanceResourceBountyAction = useKshetraStore((s) => s.advanceResourceBountyAction);
  const toggleRouteStatus = useKshetraStore((s) => s.toggleRouteStatus);

  const [destZoneId, setDestZoneId] = useState('central-plaza');
  const [dispatchQty, setDispatchQty] = useState(30);
  const [bountyAmount, setBountyAmount] = useState(150);
  const [pathTestStart, setPathTestStart] = useState('gate-a');
  const [pathTestEnd, setPathTestEnd] = useState('medical-station');
  const [pathTestAgent, setPathTestAgent] = useState<'attendee' | 'responder' | 'vendor'>('attendee');

  if (activeModule !== 'resources') return null;

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const pathCheck = findShortestRoutePath(pathTestStart, pathTestEnd, ws.routes, pathTestAgent, ws.zones);

  return (
    <section
      aria-label="Resource Operations and Emergency Corridor Protection"
      className="no-print absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <Package className="w-5 h-5 text-amber-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Dynamic Micro-Bounty Resources &amp; Emergency Corridors
            </h2>
            <p className="text-xs text-slate-400">
              All ₹ incentives are simulated event dispatch credits · Emergency corridors stay isolated from crowd &amp; vendor paths
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveModule('command-center')}
          aria-label="Close Resources and Corridors panel"
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 cols: Micro-Bounty Resource Units & Ledger */}
        <div className="lg:col-span-7 space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="res-dest-zone" className="block text-[11px] text-slate-400 mb-1">
                Target Zone
              </label>
              <select
                id="res-dest-zone"
                value={destZoneId}
                onChange={(e) => setDestZoneId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                {ws.zones.filter((z) => z.kind !== 'corridor').map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.occupancyPercentage}%)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="res-qty-input" className="block text-[11px] text-slate-400 mb-1">
                Units
              </label>
              <input
                id="res-qty-input"
                type="number"
                min={1}
                max={200}
                value={dispatchQty}
                onChange={(e) => setDispatchQty(Number(e.target.value))}
                className="w-20 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="res-bounty-input" className="block text-[11px] text-slate-400 mb-1">
                Simulated Bounty (₹)
              </label>
              <input
                id="res-bounty-input"
                type="number"
                min={0}
                max={2000}
                step={25}
                value={bountyAmount}
                onChange={(e) => setBountyAmount(Number(e.target.value))}
                className="w-24 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-amber-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ws.resources.map((res) => {
              const step = NEXT_BOUNTY_STEP[res.bountyStatus];
              return (
                <div
                  key={res.id}
                  className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100">{res.name}</h3>
                        <p className="text-[11px] text-slate-400">
                          Zone: {res.currentZoneId} · Stock: {res.availableQuantity} {res.unitLabel}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono text-amber-300 uppercase">
                        {res.bountyStatus}
                      </span>
                    </div>

                    {res.routeNote && (
                      <p className="text-[11px] text-cyan-300">{res.routeNote}</p>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span className="inline-flex items-center gap-1 font-mono text-amber-300">
                        <Coins className="w-3.5 h-3.5" /> ₹{res.proposedBountyInr} (Simulated)
                      </span>
                      <span className="capitalize text-slate-400">{res.availability}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-800">
                    {res.availability === 'available' && session.role === 'coordinator' && (
                      <button
                        type="button"
                        onClick={() =>
                          dispatchResourceUnit(res.id, destZoneId, dispatchQty, bountyAmount)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                      >
                        <span>Propose Dispatch</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {step && (
                      <button
                        type="button"
                        onClick={() =>
                          advanceResourceBountyAction(
                            res.id,
                            step.next,
                            step.next === 'verified' ? 'Coordinator confirmed on-site stock' : undefined
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{step.label}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Simulated Bounty Ledger */}
          <div className="p-3.5 rounded-xl bg-slate-950/75 border border-slate-800 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Simulated Micro-Bounty Dispatch Ledger ({ws.bountyLedger.length})
            </h3>
            {ws.bountyLedger.length === 0 ? (
              <p className="text-xs text-slate-500">No dispatches proposed yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto hud-scroll">
                {ws.bountyLedger.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded bg-slate-900 border border-slate-800"
                  >
                    <span className="text-slate-200 truncate">
                      {entry.resourceName} → {entry.destinationZoneId}
                    </span>
                    <span className="font-mono text-amber-300 shrink-0">
                      ₹{entry.amountInr} · {entry.status} (Simulated)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right 5 cols: Emergency Corridor Protection & Route Controls */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-3">
            <div className="flex items-center gap-2">
              <Ambulance className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-emerald-200">
                Emergency Corridor Protection &amp; Path Verification
              </h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Ordinary attendees and commercial vendors are strictly blocked from{' '}
              <span className="font-mono text-emerald-300">emergency_only</span> corridors in Dijkstra routing.
            </p>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="path-agent-type" className="block text-[10px] text-slate-400 mb-1">
                  Agent Role
                </label>
                <select
                  id="path-agent-type"
                  value={pathTestAgent}
                  onChange={(e) =>
                    setPathTestAgent(e.target.value as 'attendee' | 'responder' | 'vendor')
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                >
                  <option value="attendee">Attendee</option>
                  <option value="vendor">Vendor</option>
                  <option value="responder">Responder</option>
                </select>
              </div>
              <div>
                <label htmlFor="path-start-zone" className="block text-[10px] text-slate-400 mb-1">
                  From
                </label>
                <select
                  id="path-start-zone"
                  value={pathTestStart}
                  onChange={(e) => setPathTestStart(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                >
                  {ws.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.shortCode}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="path-end-zone" className="block text-[10px] text-slate-400 mb-1">
                  To
                </label>
                <select
                  id="path-end-zone"
                  value={pathTestEnd}
                  onChange={(e) => setPathTestEnd(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                >
                  {ws.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.shortCode}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 text-xs space-y-1">
              {pathCheck.reachable ? (
                <>
                  <div className="flex items-center justify-between text-emerald-300 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <Navigation className="w-3.5 h-3.5" />
                      Path Found ({pathCheck.estimatedTravelTimeSec}s ETA)
                    </span>
                    <span className="font-mono text-[11px]">{pathCheck.totalDistanceMeters}m</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-300">
                    {pathCheck.zoneIds.join(' → ')}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {pathCheck.usedEmergencyCorridor
                      ? 'Uses protected emergency corridor (authorized responder only).'
                      : 'Standard corridor (emergency corridor preserved unobstructed).'}
                  </div>
                </>
              ) : (
                <div className="text-rose-300 flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4 shrink-0" />
                  <span>{pathCheck.warning ?? 'No reachable route under current blockages.'}</span>
                </div>
              )}
            </div>
          </div>

          {/* All Venue Corridors & Blockage Controls */}
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Corridor &amp; Pathway Access Controls
            </h3>
            <div className="space-y-2 max-h-72 overflow-y-auto hud-scroll">
              {ws.routes.map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {r.category === 'emergency_only' && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-slate-100 truncate">{r.name}</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {r.category} · {r.lengthMeters}m · {r.capacityPerMin}/min
                    </div>
                  </div>
                  {session.role === 'coordinator' && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleRouteStatus(r.id, r.status === 'blocked' ? 'open' : 'blocked')
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold border shrink-0 ${
                        r.status === 'blocked'
                          ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                      }`}
                    >
                      {r.status === 'blocked' ? 'Blocked (Reopen)' : 'Block Route'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
