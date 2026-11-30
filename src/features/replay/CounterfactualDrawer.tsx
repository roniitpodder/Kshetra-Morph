import React, { useMemo, useState } from 'react';
import {
  Download,
  GitCompare,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_COUNTERFACTUAL_SCENARIOS,
  runCounterfactualComparison,
} from '../../domain/counterfactualEngine';
import type { CounterfactualScenario } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';

export const CounterfactualDrawer: React.FC = () => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);

  const initialPreset =
    DEFAULT_COUNTERFACTUAL_SCENARIOS.find((s) => s.id === 'cf-exit-regulation-compare') ??
    DEFAULT_COUNTERFACTUAL_SCENARIOS[0];
  const [selectedPresetId, setSelectedPresetId] = useState(initialPreset.id);
  const [scenario, setScenario] = useState<CounterfactualScenario>(initialPreset);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>('live');
  const [scrubMinute, setScrubMinute] = useState(15);
  const [playing, setPlaying] = useState(false);
  const [chartMetric, setChartMetric] = useState<'plaza' | 'exit'>('exit');

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];

  React.useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setScrubMinute((m) => (m >= 15 ? 0 : m + 1));
    }, 500);
    return () => window.clearInterval(t);
  }, [playing]);

  const selectedSnapshot =
    selectedSnapshotId === 'live'
      ? undefined
      : ws.snapshots.find((sn) => sn.id === selectedSnapshotId);

  const comparison = useMemo(() => {
    const baseZones = selectedSnapshot
      ? ws.zones.map((z) => {
          const snapZone = selectedSnapshot.zoneOccupancies[z.id];
          if (!snapZone) return z;
          return {
            ...z,
            currentOccupants: snapZone.occupants,
            occupancyPercentage: snapZone.occupancyPct,
            densityPerSqm: snapZone.densityPerSqm,
          };
        })
      : ws.zones;

    const baseRoutes = selectedSnapshot
      ? ws.routes.map((r) => ({
          ...r,
          status: selectedSnapshot.blockedRouteIds.includes(r.id) ? ('blocked' as const) : r.status,
        }))
      : ws.routes;

    return runCounterfactualComparison({
      initialZones: baseZones,
      initialRoutes: baseRoutes,
      scenario,
      seed: selectedSnapshot?.seed ?? ws.event.simSeed,
      warningThresholdPct: ws.event.warningThresholdPct,
      interventionThresholdPct: ws.event.interventionThresholdPct,
      horizonMinutes: 15,
      recordedTimeline: ws.operatorTimeline,
    });
  }, [
    ws.zones,
    ws.routes,
    ws.event.simSeed,
    ws.event.warningThresholdPct,
    ws.event.interventionThresholdPct,
    ws.operatorTimeline,
    selectedSnapshot,
    scenario,
  ]);

  if (activeModule !== 'replay') return null;

  const activePoint =
    comparison.timeline.find((p) => p.minute === scrubMinute) ??
    comparison.timeline[comparison.timeline.length - 1];

  const handlePresetChange = (id: string) => {
    setSelectedPresetId(id);
    const found = DEFAULT_COUNTERFACTUAL_SCENARIOS.find((s) => s.id === id);
    if (found) {
      setScenario(found);
      if (found.compareExitRegulation) {
        setChartMetric('exit');
      }
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ scenario, comparison }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kshetra-counterfactual-${ws.event.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Build SVG polyline paths (viewBox 540x160)
  const w = 540;
  const h = 160;
  const toPt = (min: number, pct: number) => {
    const x = 32 + (min / 15) * (w - 48);
    const y = h - 18 - (Math.min(110, Math.max(0, pct)) / 110) * (h - 32);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const showExitChart = chartMetric === 'exit';
  const baseLinePts = comparison.timeline
    .map((p) =>
      toPt(
        p.minute,
        showExitChart ? (p.baselineExitPct ?? p.baselineCentralPct) : p.baselineCentralPct
      )
    )
    .join(' ');
  const altLinePts = comparison.timeline
    .map((p) =>
      toPt(
        p.minute,
        showExitChart ? (p.alternativeExitPct ?? p.alternativeCentralPct) : p.alternativeCentralPct
      )
    )
    .join(' ');
  const scrubX = 32 + (scrubMinute / 15) * (w - 48);

  return (
    <section
      aria-label="Counterfactual Decision Lab"
      className="no-print absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <GitCompare className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Counterfactual Decision Lab
            </h2>
            <p className="text-xs text-slate-400">
              Isolated replay from identical seed ({comparison.seed}) &amp; initial state · Never mutates live operational records
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Comparison</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('command-center')}
            aria-label="Close Counterfactual Decision Lab"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls (Left 4 cols) */}
        <div className="lg:col-span-4 space-y-3">
          <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div>
              <label htmlFor="cf-snapshot-source" className="block text-xs font-semibold text-slate-200 mb-1">
                Starting Baseline State
              </label>
              <select
                id="cf-snapshot-source"
                value={selectedSnapshotId}
                onChange={(e) => setSelectedSnapshotId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 mb-2.5"
              >
                <option value="live">Current Live Venue State</option>
                {[...ws.snapshots].reverse().map((sn) => (
                  <option key={sn.id} value={sn.id}>
                    Snapshot t+{sn.simTimeSec}s ({sn.totalOccupants} people)
                  </option>
                ))}
              </select>

              <label htmlFor="cf-preset" className="block text-xs font-semibold text-slate-200 mb-1">
                Scenario Preset
              </label>
              <select
                id="cf-preset"
                value={selectedPresetId}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                {DEFAULT_COUNTERFACTUAL_SCENARIOS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="cf-gateb" className="text-slate-300">
                  Open Gate B Earlier
                </label>
                <span className="font-mono text-cyan-300">{scenario.gateBOpenEarlyMin} min</span>
              </div>
              <input
                id="cf-gateb"
                type="range"
                min={0}
                max={15}
                value={scenario.gateBOpenEarlyMin}
                onChange={(e) =>
                  setScenario((s) => ({ ...s, gateBOpenEarlyMin: Number(e.target.value) }))
                }
                className="w-full accent-cyan-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="cf-surge" className="text-slate-300">
                  Gate A Arrival Multiplier
                </label>
                <span className="font-mono text-amber-300">
                  {scenario.gateAArrivalMultiplier.toFixed(2)}x
                </span>
              </div>
              <input
                id="cf-surge"
                type="range"
                min={0.6}
                max={1.6}
                step={0.05}
                value={scenario.gateAArrivalMultiplier}
                onChange={(e) =>
                  setScenario((s) => ({ ...s, gateAArrivalMultiplier: Number(e.target.value) }))
                }
                className="w-full accent-amber-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="cf-vols" className="text-slate-300">
                  Additional Volunteers
                </label>
                <span className="font-mono text-emerald-300">+{scenario.additionalVolunteers}</span>
              </div>
              <input
                id="cf-vols"
                type="range"
                min={0}
                max={10}
                value={scenario.additionalVolunteers}
                onChange={(e) =>
                  setScenario((s) => ({ ...s, additionalVolunteers: Number(e.target.value) }))
                }
                className="w-full accent-emerald-400"
              />
            </div>

            <div className="space-y-1.5 pt-1 text-xs text-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scenario.interventionAccepted}
                  onChange={(e) =>
                    setScenario((s) => ({ ...s, interventionAccepted: e.target.checked }))
                  }
                  className="accent-cyan-400"
                />
                <span>Accept Virtual LED / PA Reroute</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scenario.extraWalkableRouteOpen}
                  onChange={(e) =>
                    setScenario((s) => ({ ...s, extraWalkableRouteOpen: e.target.checked }))
                  }
                  className="accent-cyan-400"
                />
                <span>Expand Walkable Corridor Capacity (+20%)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scenario.upstreamRegulationEnabled ?? true}
                  onChange={(e) =>
                    setScenario((s) => ({ ...s, upstreamRegulationEnabled: e.target.checked }))
                  }
                  className="accent-emerald-400"
                />
                <span>Intelligent Upstream Exit Regulation (Scenario B)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scenario.corridorBlocked}
                  onChange={(e) =>
                    setScenario((s) => ({ ...s, corridorBlocked: e.target.checked }))
                  }
                  className="accent-rose-500"
                />
                <span className="text-rose-300">Simulate Blocked Emergency Corridor</span>
              </label>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
            {comparison.disclaimer}
          </div>
        </div>

        {/* Comparison Metrics & Chart (Right 8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Peak Occupancy Delta</div>
              <div
                className={`text-lg font-mono font-bold mt-0.5 ${
                  comparison.peakOccupancyDeltaPct <= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {comparison.peakOccupancyDeltaPct > 0 ? '+' : ''}
                {comparison.peakOccupancyDeltaPct}%
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {comparison.baselinePeakOccupancyPct}% → {comparison.alternativePeakOccupancyPct}%
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Time Above Threshold</div>
              <div
                className={`text-lg font-mono font-bold mt-0.5 ${
                  comparison.thresholdTimeDeltaPct <= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {comparison.thresholdTimeDeltaPct > 0 ? '+' : ''}
                {comparison.thresholdTimeDeltaPct}%
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {comparison.baselineTimeAboveThresholdMin}m → {comparison.alternativeTimeAboveThresholdMin}m
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Exit Gate B Peak / Queue</div>
              <div className="text-lg font-mono font-bold text-cyan-300 mt-0.5">
                {comparison.alternativePeakExitOccupancyPct ?? 0}% / Q:{comparison.alternativePeakExitQueue ?? 0}
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                Base: {comparison.baselinePeakExitOccupancyPct ?? 0}% / Q:{comparison.baselinePeakExitQueue ?? 0}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Evacuated / Duration</div>
              <div className="text-lg font-mono font-bold text-emerald-300 mt-0.5">
                {comparison.alternativeTotalDeparted ?? 0} out
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                Base: {comparison.baselineTotalDeparted ?? 0} · {comparison.alternativeEvacuationDurationMin ?? 0}m vs {comparison.baselineEvacuationDurationMin ?? 0}m
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Exit Over Threshold</div>
              <div className="text-lg font-mono font-bold text-amber-300 mt-0.5">
                {comparison.alternativeExitThresholdMin ?? 0}m
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                Base: {comparison.baselineExitThresholdMin ?? 0}m · Plaza: {comparison.alternativePeakPlazaOccupancyPct ?? 0}%
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800">
              <div className="text-[11px] text-slate-400">Emergency Corridor</div>
              <div
                className={`text-sm font-semibold mt-1 inline-flex items-center gap-1.5 ${
                  comparison.alternativeEmergencyAccessible ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {comparison.alternativeEmergencyAccessible ? (
                  <>
                    <ShieldCheck className="w-4 h-4" /> Protected
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4" /> Obstructed
                  </>
                )}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Ack {comparison.alternativeAckTimeSec}s · Res {comparison.alternativeResourceArrivalSec}s
              </div>
            </div>
          </div>

          {/* Interactive SVG Timeline Chart + Scrubber */}
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {showExitChart
                    ? 'Exit Gate B Occupancy Trajectory (15-Minute Horizon)'
                    : 'Central Plaza Occupancy Trajectory (15-Minute Horizon)'}
                </h3>
                <p className="text-xs text-slate-400">
                  Minute {activePoint.minute}: Scenario A (Unregulated/Baseline){' '}
                  <span className="font-mono text-amber-300">
                    {showExitChart
                      ? (activePoint.baselineExitPct ?? activePoint.baselineCentralPct)
                      : activePoint.baselineCentralPct}
                    %
                  </span>{' '}
                  vs Scenario B (Regulated/Alt){' '}
                  <span className="font-mono text-cyan-300">
                    {showExitChart
                      ? (activePoint.alternativeExitPct ?? activePoint.alternativeCentralPct)
                      : activePoint.alternativeCentralPct}
                    %
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <div className="inline-flex rounded-lg border border-slate-700 overflow-hidden mr-2">
                  <button
                    type="button"
                    onClick={() => setChartMetric('exit')}
                    className={`px-2 py-1 font-medium ${
                      showExitChart ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-950 text-slate-400'
                    }`}
                  >
                    Exit Gate B %
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMetric('plaza')}
                    className={`px-2 py-1 font-medium ${
                      !showExitChart ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-950 text-slate-400'
                    }`}
                  >
                    Central Plaza %
                  </button>
                </div>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="w-3 h-0.5 bg-amber-400" /> Scenario A
                </span>
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-3 h-0.5 bg-cyan-400" /> Scenario B
                </span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="w-full h-44 bg-slate-950/75 rounded-lg border border-slate-800"
              role="img"
              aria-label="Baseline vs Alternative Occupancy Trajectory Chart"
            >
              {[100, 75, 50, 25].map((pct) => {
                const y = h - 18 - (pct / 110) * (h - 32);
                return (
                  <g key={pct}>
                    <line
                      x1={32}
                      y1={y}
                      x2={w - 16}
                      y2={y}
                      stroke="rgba(148,163,184,0.12)"
                      strokeWidth="1"
                    />
                    <text x={28} y={y + 3} textAnchor="end" className="fill-slate-500 font-mono text-[8px]">
                      {pct}%
                    </text>
                  </g>
                );
              })}
              {[0, 5, 10, 15].map((m) => {
                const x = 32 + (m / 15) * (w - 48);
                return (
                  <text key={m} x={x} y={h - 5} textAnchor="middle" className="fill-slate-500 font-mono text-[8px]">
                    {m}m
                  </text>
                );
              })}
              <line
                x1={32}
                y1={h - 18 - (ws.event.interventionThresholdPct / 110) * (h - 32)}
                x2={w - 16}
                y2={h - 18 - (ws.event.interventionThresholdPct / 110) * (h - 32)}
                stroke="#EF4444"
                strokeDasharray="4 4"
                strokeOpacity="0.6"
              />
              <polyline
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2.5"
                points={baseLinePts}
              />
              <polyline
                fill="none"
                stroke="#22D3EE"
                strokeWidth="2.5"
                points={altLinePts}
              />
              <line
                x1={scrubX}
                y1={10}
                x2={scrubX}
                y2={h - 18}
                stroke="#E2E8F0"
                strokeOpacity="0.5"
                strokeDasharray="2 3"
              />
            </svg>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'Pause counterfactual scrubber' : 'Play counterfactual scrubber'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <label htmlFor="cf-scrub-slider" className="sr-only">
                Timeline minute scrubber
              </label>
              <input
                id="cf-scrub-slider"
                type="range"
                min={0}
                max={15}
                value={scrubMinute}
                onChange={(e) => setScrubMinute(Number(e.target.value))}
                className="flex-1 accent-cyan-400"
              />
              <span className="text-xs font-mono text-slate-300 w-16 text-right">
                t+{scrubMinute} min
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
