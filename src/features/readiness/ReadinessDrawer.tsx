import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  PhoneCall,
  Sliders,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useKshetraStore } from '../../store/useKshetraStore';

export const ReadinessDrawer: React.FC<{ onOpenCreateEvent: () => void }> = ({
  onOpenCreateEvent,
}) => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const session = useKshetraStore((s) => s.session);
  const toggleReadinessItem = useKshetraStore((s) => s.toggleReadinessItem);
  const updateThresholds = useKshetraStore((s) => s.updateThresholds);
  const setOnboardingOpen = useKshetraStore((s) => s.setOnboardingOpen);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const [warnPct, setWarnPct] = useState(ws.event.warningThresholdPct);
  const [intPct, setIntPct] = useState(ws.event.interventionThresholdPct);

  useEffect(() => {
    setWarnPct(ws.event.warningThresholdPct);
    setIntPct(ws.event.interventionThresholdPct);
  }, [ws.event.id, ws.event.warningThresholdPct, ws.event.interventionThresholdPct]);

  if (activeModule !== 'readiness') return null;

  const doneCount = ws.readinessChecklist.filter((i) => i.completed).length;
  const readinessPct =
    ws.readinessChecklist.length > 0
      ? Math.round((doneCount / ws.readinessChecklist.length) * 100)
      : 0;

  return (
    <section
      aria-label="Pre-Event Setup and Operational Readiness"
      className="no-print absolute inset-x-3 md:inset-x-6 top-16 bottom-24 z-25 hud-surface-elevated rounded-2xl flex flex-col overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Pre-Event Setup &amp; Readiness — {ws.event.name}
            </h2>
            <p className="text-xs text-slate-400">
              {ws.event.venueName}, {ws.event.city} · Readiness Score:{' '}
              <span className="font-mono text-emerald-300">{readinessPct}%</span> ({doneCount}/
              {ws.readinessChecklist.length})
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Setup Wizard</span>
          </button>
          {session.role === 'coordinator' && (
            <button
              type="button"
              onClick={onOpenCreateEvent}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              New Event
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveModule('command-center')}
            aria-label="Close Readiness panel"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Readiness Checklist (6 cols) */}
        <div className="lg:col-span-6 space-y-3">
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Operational Readiness Checklist
              </h3>
              <span className="font-mono text-xs text-emerald-300">{readinessPct}% Complete</span>
            </div>
            <div className="h-2 rounded-full bg-slate-950 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${readinessPct}%` }}
              />
            </div>

            <div className="space-y-2">
              {ws.readinessChecklist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleReadinessItem(item.id)}
                  className="w-full text-left p-2.5 rounded-lg bg-slate-950/75 hover:bg-slate-800/80 border border-slate-800 flex items-start gap-2.5"
                >
                  {item.completed ? (
                    <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-medium ${
                        item.completed ? 'text-slate-300 line-through' : 'text-slate-100'
                      }`}
                    >
                      {item.title}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      {item.category.toUpperCase()} · Owner: {item.owner}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Thresholds, Schedule & Emergency Contacts (6 cols) */}
        <div className="lg:col-span-6 space-y-4">
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Configurable Demo Occupancy Thresholds
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              Simulation alert bands are calibrated for venue demonstration and can be adjusted per event.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="warn-pct-input" className="block text-[11px] text-slate-400 mb-1">
                  Warning Band (%)
                </label>
                <input
                  id="warn-pct-input"
                  type="number"
                  min={40}
                  max={85}
                  value={warnPct}
                  onChange={(e) => setWarnPct(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-amber-300"
                />
              </div>
              <div>
                <label htmlFor="int-pct-input" className="block text-[11px] text-slate-400 mb-1">
                  Intervention Review (%)
                </label>
                <input
                  id="int-pct-input"
                  type="number"
                  min={50}
                  max={98}
                  value={intPct}
                  onChange={(e) => setIntPct(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-rose-300"
                />
              </div>
            </div>
            {session.role === 'coordinator' && (
              <button
                type="button"
                onClick={() => updateThresholds(warnPct, Math.max(warnPct + 5, intPct))}
                className="px-3 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
              >
                Save Thresholds
              </button>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">Event Schedule &amp; Risk Notes</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{ws.event.riskAssessmentSummary}</p>
            <div className="space-y-1.5">
              {ws.event.schedule.map((item) => (
                <div
                  key={item.id}
                  className="p-2 rounded bg-slate-950/75 border border-slate-800 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-mono text-cyan-300 mr-2">{item.timeLabel}</span>
                    <span className="text-slate-100">{item.title}</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    ~{item.expectedAttendance} people
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">Emergency Protocol Contacts</h3>
            </div>
            <div className="space-y-1.5">
              {ws.event.emergencyContacts.map((c) => (
                <div
                  key={c.id}
                  className="p-2 rounded bg-slate-950/75 border border-slate-800 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-100">{c.role}</div>
                    <div className="text-[11px] text-slate-400">
                      {c.name} · Scope: {c.zoneScope}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-300">{c.channel}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
