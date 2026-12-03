import React, { useMemo, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { useKshetraStore } from '../../store/useKshetraStore';

export const CommandPalette: React.FC = () => {
  const open = useKshetraStore((s) => s.commandPaletteOpen);
  const setOpen = useKshetraStore((s) => s.setCommandPaletteOpen);
  const triggerCameraPreset = useKshetraStore((s) => s.triggerCameraPreset);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const setInspectorOpen = useKshetraStore((s) => s.setInspectorOpen);
  const setMobilePreviewOpen = useKshetraStore((s) => s.setMobilePreviewOpen);
  const setHowItWorksOpen = useKshetraStore((s) => s.setHowItWorksOpen);
  const startGuidedTour = useKshetraStore((s) => s.startGuidedTour);
  const startJudgeDemo = useKshetraStore((s) => s.startJudgeDemo);
  const resetAllProjectData = useKshetraStore((s) => s.resetAllProjectData);
  const setSelectedZoneId = useKshetraStore((s) => s.setSelectedZoneId);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);

  const loadTestCase = useKshetraStore((s) => s.loadTestCase);
  const [query, setQuery] = useState('');
  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];

  const actions = useMemo(() => {
    const base = [
      { id: 'how-it-works', label: 'Open Guide & Test Cases (Cases A, B, C)', run: () => setHowItWorksOpen(true) },
      { id: 'case-a', label: 'Run Test Case A: Closed Gate & Reroute', run: () => void loadTestCase('case_a') },
      { id: 'case-b', label: 'Run Test Case B: Main Stage Surge & Crowd Relief', run: () => void loadTestCase('case_b') },
      { id: 'case-c', label: 'Run Test Case C: Multilingual Incident Lifecycle', run: () => void loadTestCase('case_c') },
      { id: 'guided-tour', label: 'Start Interactive Guided Tour', run: () => startGuidedTour() },
      { id: 'mod-channels', label: 'Open WhatsApp & Field Channels Simulator', run: () => setActiveModule('channels') },
      { id: 'demo-en', label: 'Run 90-Second Judge Demonstration (English)', run: () => startJudgeDemo('en') },
      { id: 'cam-iso', label: 'Camera: Isometric Overview', run: () => triggerCameraPreset('isometric') },
      { id: 'cam-gatea', label: 'Camera: Focus Gate A', run: () => triggerCameraPreset('gate_a') },
      { id: 'cam-stage', label: 'Camera: Focus Main Stage', run: () => triggerCameraPreset('main_stage') },
      { id: 'cam-top', label: 'Camera: Top-Down View', run: () => triggerCameraPreset('top_down') },
      { id: 'cam-plaza', label: 'Camera: Focus Central Plaza', run: () => triggerCameraPreset('central_plaza') },
      { id: 'cam-corridor', label: 'Camera: Focus Emergency Corridor', run: () => triggerCameraPreset('emergency_corridor') },
      { id: 'mod-vendor', label: 'Open Vendor Deliveries & Gate Logistics', run: () => setActiveModule('vendor-deliveries') },
      { id: 'mod-res', label: 'Open Resources & Emergency Corridors', run: () => setActiveModule('resources') },
      { id: 'mod-replay', label: 'Open What-If Replay (Counterfactual Lab)', run: () => setActiveModule('replay') },
      { id: 'mod-readiness', label: 'Open Event Readiness & Thresholds', run: () => setActiveModule('readiness') },
      { id: 'mod-reports', label: 'Open After-Action Report & Audit Ledger', run: () => setActiveModule('reports') },
      { id: 'pwa-prev', label: 'Open Volunteer Mobile App (390px Preview)', run: () => setMobilePreviewOpen(true) },
      { id: 'inspector-services', label: 'Open Tech & Services (Real vs Simulated Matrix)', run: () => setInspectorOpen(true, 'services') },
      { id: 'inspector', label: 'Open Engineering & Security Inspector', run: () => setInspectorOpen(true, 'overview') },
      { id: 'reset-all-data', label: 'Complete Reset: Clear Simulation, Database, Queue & Caches', run: () => void resetAllProjectData({ hardReload: false }) },
      { id: 'reset-all-reload', label: 'Complete Reset & Hard Reload Page', run: () => void resetAllProjectData({ hardReload: true }) },
    ];
    for (const z of ws.zones) {
      base.push({
        id: `zone-${z.id}`,
        label: `Select Zone: ${z.name} (${z.occupancyPercentage}%)`,
        run: () => {
          setSelectedZoneId(z.id);
          setActiveModule('command-center');
        },
      });
    }
    return base;
  }, [ws.zones, setHowItWorksOpen, loadTestCase, startGuidedTour, startJudgeDemo, triggerCameraPreset, setActiveModule, setMobilePreviewOpen, setInspectorOpen, setSelectedZoneId, resetAllProjectData]);

  if (!open) return null;

  const filtered = actions.filter((a) =>
    a.label.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-label="Command Palette"
      className="no-print fixed inset-0 z-50 bg-black/65 flex items-start justify-center pt-20 p-4"
    >
      <div className="w-full max-w-lg hud-surface-elevated rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2.5">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <label htmlFor="cmd-palette-input" className="sr-only">
            Search commands
          </label>
          <input
            id="cmd-palette-input"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, zone, or camera preset..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close command palette"
            className="p-1 rounded hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto hud-scroll p-2 space-y-1">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.run();
                setOpen(false);
                setQuery('');
              }}
              className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-800/90 text-xs text-slate-200 flex items-center justify-between gap-2"
            >
              <span>{item.label}</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
