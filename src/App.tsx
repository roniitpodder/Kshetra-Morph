import React, { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { BrandMark } from './components/BrandMark';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthAndProfileModal } from './features/auth/AuthAndProfileModal';
import { BottomCommandDock } from './features/command-center/BottomCommandDock';
import { CommandPalette } from './features/command-center/CommandPalette';
import {
  ActiveCaseCoachOverlay,
  GuidedTourOverlay,
  HowItWorksModal,
} from './features/command-center/HowItWorksModal';
import { TopCommandBar } from './features/command-center/TopCommandBar';
import { RightCrowdHud } from './features/crowd/RightCrowdHud';
import { VenueTwinCanvas } from './features/digital-twin/VenueTwinCanvas';
import { LeftIncidentHud } from './features/incidents/LeftIncidentHud';
import { WhatsAppChannelsDrawer } from './features/incidents/WhatsAppChannelsDrawer';
import { ReadinessDrawer } from './features/readiness/ReadinessDrawer';
import { CounterfactualDrawer } from './features/replay/CounterfactualDrawer';
import { ReportsAuditDrawer } from './features/reports/ReportsAuditDrawer';
import { ResourcesCorridorDrawer } from './features/resources/ResourcesCorridorDrawer';
import { EngineeringInspectorDrawer } from './features/security/EngineeringInspectorDrawer';
import { CreateEventModal } from './features/settings/CreateEventModal';
import { OnboardingWizardModal } from './features/settings/OnboardingWizardModal';
import { VendorDeliveriesDrawer } from './features/vendor/VendorDeliveriesDrawer';
import { MobilePwaPreviewModal, VolunteerPortalView } from './features/volunteer/VolunteerPortal';
import { PeriodicCrowdCheckModal } from './features/volunteer/PeriodicCrowdCheckModal';
import {
  NotFoundPage,
  PrivacyPolicyPage,
  TermsOfServicePage,
} from './pages/LegalAndErrorPages';
import { useKshetraStore } from './store/useKshetraStore';

const ToastStack: React.FC = () => {
  const toasts = useKshetraStore((s) => s.toasts);
  const dismissToast = useKshetraStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed bottom-24 right-4 z-40 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto hud-surface-elevated rounded-xl px-3.5 py-2.5 border border-slate-700/90 flex items-start justify-between gap-2 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            {t.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : t.tone === 'error' || t.tone === 'warning' ? (
              <AlertCircle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  t.tone === 'error' ? 'text-rose-400' : 'text-amber-400'
                }`}
              />
            ) : (
              <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-100">{t.title}</div>
              {t.detail && <div className="text-[11px] text-slate-400 mt-0.5">{t.detail}</div>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-200 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const CommandCenterShell: React.FC = () => {
  const initialized = useKshetraStore((s) => s.initialized);
  const tickSimulation = useKshetraStore((s) => s.tickSimulation);
  const advanceJudgeDemoTick = useKshetraStore((s) => s.advanceJudgeDemoTick);
  const setCommandPaletteOpen = useKshetraStore((s) => s.setCommandPaletteOpen);
  const commandPaletteOpen = useKshetraStore((s) => s.commandPaletteOpen);
  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [showCrowdCheckModal, setShowCrowdCheckModal] = useState(false);
  const [checkIntervalMs, setCheckIntervalMs] = useState<number>(120_000); // 2 minutes default

  // Periodic crowd check popup automatically on main screen
  useEffect(() => {
    const timer = setInterval(() => {
      setShowCrowdCheckModal(true);
    }, checkIntervalMs);
    return () => clearInterval(timer);
  }, [checkIntervalMs]);

  // Simulation 1Hz loop + 90s Judge Demo timeline tick
  useEffect(() => {
    if (!initialized) return;
    const interval = window.setInterval(() => {
      tickSimulation(1);
      advanceJudgeDemoTick(1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [initialized, tickSimulation, advanceJudgeDemoTick]);

  // Global Ctrl/Cmd+K shortcut & responsive HUD collapse below md (768px)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    const onResize = () => {
      const store = useKshetraStore.getState();
      if (window.innerWidth < 768 && store.leftHudOpen && store.rightHudOpen) {
        store.setLeftHudOpen(false);
        store.setRightHudOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  if (!initialized) {
    return (
      <div className="h-screen w-screen bg-[#DCE8F5] flex flex-col items-center justify-center gap-3 text-slate-800">
        <BrandMark size={42} />
        <div className="text-sm font-display font-semibold">Loading Kshetra-Morph Venue Map…</div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#DCE8F5] flex flex-col">
      {/* Top Global Command Bar */}
      <TopCommandBar onOpenCreateEvent={() => setCreateEventOpen(true)} />

      {/* Center Spatial Viewport + Collapsible Side HUDs + Module Drawers */}
      <main className="relative flex-1 min-h-0 overflow-hidden">
        {/* Full-bleed 3D Digital Twin */}
        <div className="absolute inset-0 z-0">
          <ErrorBoundary moduleName="3D Digital Twin">
            <VenueTwinCanvas />
          </ErrorBoundary>
        </div>

        {/* Left & Right HUD Overlay Rails (non-blocking center) */}
        <div className="relative z-10 h-full pointer-events-none p-3 flex flex-col md:flex-row justify-between items-start gap-3">
          <ErrorBoundary moduleName="Incident Intelligence HUD">
            <LeftIncidentHud />
          </ErrorBoundary>

          <ErrorBoundary moduleName="Crowd Intelligence HUD">
            <RightCrowdHud />
          </ErrorBoundary>
        </div>

        {/* Secondary & Channels Operational Drawers */}
        <ErrorBoundary moduleName="WhatsApp & Field Channels">
          <WhatsAppChannelsDrawer />
        </ErrorBoundary>
        <ErrorBoundary moduleName="Resources & Corridors">
          <ResourcesCorridorDrawer />
        </ErrorBoundary>
        <ErrorBoundary moduleName="Vendor Deliveries & Logistics">
          <VendorDeliveriesDrawer />
        </ErrorBoundary>
        <ErrorBoundary moduleName="Counterfactual Replay">
          <CounterfactualDrawer />
        </ErrorBoundary>
        <ErrorBoundary moduleName="Pre-Event Readiness">
          <ReadinessDrawer onOpenCreateEvent={() => setCreateEventOpen(true)} />
        </ErrorBoundary>
        <ErrorBoundary moduleName="Operational Reports & Audit">
          <ReportsAuditDrawer />
        </ErrorBoundary>
      </main>

      {/* Bottom Dock + Live Captions + Judge Demo Bar */}
      <BottomCommandDock />

      {/* Overlays & Modals */}
      <EngineeringInspectorDrawer />
      <MobilePwaPreviewModal />
      <AuthAndProfileModal />
      <OnboardingWizardModal />
      <HowItWorksModal />
      <ActiveCaseCoachOverlay />
      <GuidedTourOverlay />
      <CommandPalette />
      <CreateEventModal open={createEventOpen} onClose={() => setCreateEventOpen(false)} />
      <PeriodicCrowdCheckModal
        isOpen={showCrowdCheckModal}
        onClose={() => setShowCrowdCheckModal(false)}
        checkIntervalMs={checkIntervalMs}
        onToggleInterval={() => setCheckIntervalMs(checkIntervalMs === 120_000 ? 2_000 : 120_000)}
      />
    </div>
  );
};

export default function App() {
  const bootstrap = useKshetraStore((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <BrowserRouter>
      <ToastStack />
      <Routes>
        <Route path="/" element={<CommandCenterShell />} />
        <Route
          path="/volunteer"
          element={
            <div className="h-screen w-screen bg-[#06090F]">
              <VolunteerPortalView />
            </div>
          }
        />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfServicePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
