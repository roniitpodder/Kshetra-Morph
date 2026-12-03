import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Navigation,
  PackageCheck,
  Route,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import type { VendorDelivery, VendorDeliveryStatus } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';

const STATUS_META: Record<
  VendorDeliveryStatus,
  { label: string; badgeClass: string }
> = {
  scheduled: {
    label: 'Scheduled',
    badgeClass: 'bg-slate-800 border-slate-700 text-slate-200',
  },
  dispatched: {
    label: 'En Route',
    badgeClass: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200',
  },
  at_gate: {
    label: 'Arrived at Gate',
    badgeClass: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200',
  },
  unloading: {
    label: 'Unloading',
    badgeClass: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
  },
  delivered: {
    label: 'Delivered',
    badgeClass: 'bg-emerald-500/20 border-emerald-500/45 text-emerald-200',
  },
  delayed: {
    label: 'Delayed / Reroute',
    badgeClass: 'bg-rose-500/20 border-rose-500/50 text-rose-200',
  },
  rejected: {
    label: 'Rejected',
    badgeClass: 'bg-rose-950/60 border-rose-700 text-rose-300',
  },
};

function formatTimeShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const VendorDeliveriesDrawer: React.FC = () => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const session = useKshetraStore((s) => s.session);
  const rerouteVendorDelivery = useKshetraStore((s) => s.rerouteVendorDelivery);
  const updateVendorDeliveryStatus = useKshetraStore((s) => s.updateVendorDeliveryStatus);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const deliveries = ws?.vendorDeliveries ?? [];

  const summary = useMemo(() => {
    const total = deliveries.length;
    const delivered = deliveries.filter((d) => d.status === 'delivered').length;
    const delayed = deliveries.filter((d) => d.status === 'delayed').length;
    const atGate = deliveries.filter((d) => d.status === 'at_gate' || d.status === 'unloading').length;
    return { total, delivered, delayed, atGate };
  }, [deliveries]);

  if (activeModule !== 'vendor-deliveries') return null;

  const zoneNameById = new Map(ws.zones.map((z) => [z.id, z.name]));
  const routeById = new Map(ws.routes.map((r) => [r.id, r]));
  const readinessById = new Map(ws.readinessChecklist.map((c) => [c.id, c]));

  const renderDeliveryCard = (d: VendorDelivery) => {
    const meta = STATUS_META[d.status];
    const originName = zoneNameById.get(d.originZoneId) ?? d.originZoneId;
    const destName = zoneNameById.get(d.destinationZoneId) ?? d.destinationZoneId;
    const linkedCheck = d.linkedReadinessItemId
      ? readinessById.get(d.linkedReadinessItemId)
      : undefined;
    const routeNames = d.assignedRouteIds
      .map((id) => routeById.get(id)?.name ?? id)
      .join(' → ');
    const usesEmergency = d.assignedRouteIds.some(
      (id) => routeById.get(id)?.category === 'emergency_only'
    );

    return (
      <div
        key={d.id}
        className={`p-4 rounded-xl border space-y-3 ${
          d.status === 'delayed'
            ? 'bg-rose-950/20 border-rose-500/45'
            : d.status === 'delivered'
              ? 'bg-emerald-950/15 border-emerald-500/30'
              : 'bg-slate-900/75 border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{d.vendorName}</h3>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300 uppercase">
                {d.category.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              {d.itemSummary} · <span className="font-mono text-amber-300">{d.quantityLabel}</span>
            </p>
          </div>
          <span className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${meta.badgeClass}`}>
            {meta.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-950/70 border border-slate-800/90 rounded-lg p-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Gate → Destination</div>
            <div className="text-slate-200 font-medium mt-0.5">
              {originName} → {destName}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 truncate" title={routeNames}>
              <Route className="w-3 h-3 inline mr-1 text-cyan-400" />
              {routeNames || d.routeZoneIds.join(' → ')}
            </div>
          </div>
          <div className="flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" />
                Scheduled {formatTimeShort(d.scheduledArrivalIso)}
              </span>
              <span className="text-[11px] font-mono text-cyan-300">
                {d.status === 'delivered'
                  ? `Delivered ${formatTimeShort(d.actualArrivalIso)}`
                  : `ETA ~${d.etaMinutes} min`}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {!usesEmergency && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] text-emerald-300">
                  <ShieldCheck className="w-3 h-3" /> Emergency Lane Excluded
                </span>
              )}
              {(d.status === 'at_gate' || d.status === 'unloading') && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-[10px] text-indigo-200">
                  Gate Check-In Active
                </span>
              )}
            </div>
          </div>
        </div>

        {d.delayReason && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{d.delayReason}</span>
          </div>
        )}

        {linkedCheck && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800 text-[11px]">
            <span className="text-slate-300">
              Linked Readiness Check:{' '}
              <span className="font-medium text-slate-100">{linkedCheck.title}</span>
            </span>
            <span
              className={`font-semibold shrink-0 ${
                linkedCheck.completed ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {linkedCheck.completed ? 'Completed' : 'Pending Delivery'}
            </span>
          </div>
        )}

        {d.receivedBy && (
          <div className="text-[11px] text-emerald-300/90">
            Received by {d.receivedBy}
            {d.evidenceNote ? ` — ${d.evidenceNote}` : ''}
          </div>
        )}

        {d.status !== 'delivered' && d.status !== 'rejected' && (
          <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-800/80">
            {session.role === 'coordinator' && (
              <button
                type="button"
                onClick={() => rerouteVendorDelivery(d.id)}
                title="Find shortest open service path that avoids blocked lanes and Emergency Lane"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Reroute Delivery (Safe Service Lane)</span>
              </button>
            )}
            {(d.status === 'scheduled' || d.status === 'dispatched' || d.status === 'delayed') && (
              <button
                type="button"
                onClick={() =>
                  updateVendorDeliveryStatus(d.id, 'at_gate', {
                    note: 'Checked in at venue entry dock',
                  })
                }
                title="Confirm vendor vehicle has arrived at venue gate"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/50 text-indigo-100 text-xs font-semibold"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Mark Arrived at Gate</span>
              </button>
            )}
            {d.status === 'at_gate' && (
              <button
                type="button"
                onClick={() =>
                  updateVendorDeliveryStatus(d.id, 'unloading', {
                    note: 'Vehicle unloading at designated dock',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/45 text-cyan-100 text-xs font-semibold"
              >
                <span>Start Unloading</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                updateVendorDeliveryStatus(d.id, 'delivered', {
                  note: 'Handover inspected and confirmed on site',
                })
              }
              title="Confirm cargo received at destination and auto-check linked readiness item"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold ml-auto"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Mark Received</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Vendor Delivery Operations"
      className="no-print absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <PackageCheck className="w-5 h-5 text-amber-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Vendor Deliveries &amp; Logistics Control
            </h2>
            <p className="text-xs text-slate-400">
              Real-time gate check-in, delayed cargo alerts &amp; safe service routing (Emergency Lane strictly excluded)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveModule('command-center')}
          aria-label="Close Vendor Deliveries drawer"
          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* KPI Strip */}
      <div className="px-5 py-3 border-b border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950/55 shrink-0">
        <div className="p-2.5 rounded-xl bg-slate-900/75 border border-slate-800">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Scheduled &amp; Active</div>
          <div className="text-lg font-display font-bold text-slate-100">{summary.total}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/30">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300">Delivered</div>
          <div className="text-lg font-display font-bold text-emerald-300">{summary.delivered}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-rose-950/25 border border-rose-500/35">
          <div className="text-[10px] uppercase tracking-wider text-rose-300">Delayed / Blocked</div>
          <div className="text-lg font-display font-bold text-rose-300">{summary.delayed}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-indigo-950/25 border border-indigo-500/35">
          <div className="text-[10px] uppercase tracking-wider text-indigo-300">At Gate / Unloading</div>
          <div className="text-lg font-display font-bold text-indigo-200">{summary.atGate}</div>
        </div>
      </div>

      {/* Delivery List */}
      <div className="flex-1 overflow-y-auto hud-scroll p-5 space-y-3">
        {deliveries.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-center text-xs text-slate-400">
            No vendor deliveries registered for this event yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {deliveries.map(renderDeliveryCard)}
          </div>
        )}
      </div>
    </section>
  );
};
