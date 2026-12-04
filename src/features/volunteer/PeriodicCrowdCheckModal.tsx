import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useKshetraStore } from '../../store/useKshetraStore';

export const PeriodicCrowdCheckModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  checkIntervalMs: number;
  onToggleInterval: () => void;
}> = ({ isOpen, onClose, checkIntervalMs, onToggleInterval }) => {
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const submitVolunteerCrowdCheck = useKshetraStore((s) => s.submitVolunteerCrowdCheck);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const [reportZoneId, setReportZoneId] = useState<string>(ws.zones[0]?.id ?? 'central-plaza');

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-label="Periodic Crowd Check-In"
      className="no-print fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 max-w-sm w-full space-y-3.5 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-cyan-300">🚨 Periodic Crowd Check-In</div>
            <div className="text-[10px] text-slate-400">SLA Real-Time Field Verification</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded bg-slate-800 text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Frequency Toggle Option */}
        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950 border border-slate-800 text-[11px]">
          <span className="text-slate-300">
            Frequency: <span className="font-mono text-cyan-300">{checkIntervalMs === 2000 ? '2 Seconds (Demo Mode)' : '2 Minutes (Standard)'}</span>
          </span>
          <button
            type="button"
            onClick={onToggleInterval}
            className="px-2 py-0.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[10px]"
          >
            {checkIntervalMs === 120_000 ? 'Switch to 2s' : 'Switch to 2m'}
          </button>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="report-zone-select" className="text-[11px] text-slate-300 block">Select Assigned Zone:</label>
          <select
            id="report-zone-select"
            value={reportZoneId}
            onChange={(e) => setReportZoneId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded p-1.5 text-xs text-slate-100"
          >
            {ws.zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name} ({Math.round(z.occupancyPercentage)}% full)
              </option>
            ))}
          </select>
        </div>

        <div className="text-xs font-semibold text-slate-200 pt-1">
          How is the crowd right now in this zone?
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              submitVolunteerCrowdCheck(reportZoneId, 25, 'Low');
              onClose();
            }}
            className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-left transition-all"
          >
            <div className="text-xs font-bold text-emerald-300">25% · Low</div>
            <div className="text-[10px] text-slate-400">Smooth movement</div>
          </button>

          <button
            type="button"
            onClick={() => {
              submitVolunteerCrowdCheck(reportZoneId, 50, 'Moderate');
              onClose();
            }}
            className="p-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-left transition-all"
          >
            <div className="text-xs font-bold text-cyan-300">50% · Moderate</div>
            <div className="text-[10px] text-slate-400">Steady flow</div>
          </button>

          <button
            type="button"
            onClick={() => {
              submitVolunteerCrowdCheck(reportZoneId, 75, 'High');
              onClose();
            }}
            className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-left transition-all"
          >
            <div className="text-xs font-bold text-amber-300">75% · High</div>
            <div className="text-[10px] text-slate-400">Crowded / Warning</div>
          </button>

          <button
            type="button"
            onClick={() => {
              submitVolunteerCrowdCheck(reportZoneId, 100, 'Extreme');
              onClose();
            }}
            className="p-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-left transition-all"
          >
            <div className="text-xs font-bold text-rose-300">100% · Extreme</div>
            <div className="text-[10px] text-slate-400">Surge / Over capacity</div>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
        >
          Dismiss / Remind Later
        </button>
      </div>
    </div>
  );
};
