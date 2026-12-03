import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ClipboardCheck,
  Download,
  FileBarChart2,
  GitCompare,
  Globe,
  HelpCircle,
  MessageCircle,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';
import { BrandMark } from '../../components/BrandMark';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import type { SupportedLanguage } from '../../domain/types';
import { useKshetraStore, type CameraPreset } from '../../store/useKshetraStore';

const CAMERA_PRESETS: { value: CameraPreset; label: string }[] = [
  { value: 'isometric', label: 'Overview' },
  { value: 'gate_a', label: 'Entry Gate A' },
  { value: 'central_plaza', label: 'Central Plaza' },
  { value: 'main_stage', label: 'Main Stage' },
  { value: 'gate_b', label: 'Exit Gate B' },
  { value: 'top_down', label: 'Top View' },
];

const LANG_OPTIONS: { value: Exclude<SupportedLanguage, 'auto'>; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिन्दी (Hindi)' },
  { value: 'or', label: 'ଓଡ଼ିଆ (Odia)' },
  { value: 'bn', label: 'বাংলা (Bengali)' },
];

export const TopCommandBar: React.FC<{ onOpenCreateEvent: () => void }> = ({
  onOpenCreateEvent,
}) => {
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const switchEvent = useKshetraStore((s) => s.switchEvent);
  const session = useKshetraStore((s) => s.session);

  const cameraPreset = useKshetraStore((s) => s.cameraPreset);
  const triggerCameraPreset = useKshetraStore((s) => s.triggerCameraPreset);
  const graphicsQuality = useKshetraStore((s) => s.graphicsQuality);
  const setGraphicsQuality = useKshetraStore((s) => s.setGraphicsQuality);
  const interfaceLanguage = useKshetraStore((s) => s.interfaceLanguage);
  const setInterfaceLanguage = useKshetraStore((s) => s.setInterfaceLanguage);

  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const setInspectorOpen = useKshetraStore((s) => s.setInspectorOpen);
  const setMobilePreviewOpen = useKshetraStore((s) => s.setMobilePreviewOpen);
  const setAuthModalOpen = useKshetraStore((s) => s.setAuthModalOpen);
  const setHowItWorksOpen = useKshetraStore((s) => s.setHowItWorksOpen);
  const startJudgeDemo = useKshetraStore((s) => s.startJudgeDemo);
  const resetAllProjectData = useKshetraStore((s) => s.resetAllProjectData);
  const markNotificationRead = useKshetraStore((s) => s.markNotificationRead);
  const clearReadNotifications = useKshetraStore((s) => s.clearReadNotifications);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [iosHintOpen, setIosHintOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const activeWs = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const unreadCount = activeWs.notifications.filter((n) => !n.read).length;
  const delayedDeliveriesCount = (activeWs.vendorDeliveries ?? []).filter(
    (d) => d.status === 'delayed'
  ).length;
  const firebaseReadinessMessage = useKshetraStore((s) => s.firebaseReadinessMessage);

  return (
    <header
      className="no-print relative z-30 px-3 md:px-5 pt-3 pb-1 flex items-center justify-between gap-3 select-none pointer-events-none"
      aria-label="Event Operations Top Bar"
    >
      {/* Left: Brand + Event Title */}
      <div className="pointer-events-auto flex items-center gap-2 min-w-0 bg-slate-900/80 backdrop-blur-md border border-white/15 rounded-2xl px-2.5 sm:px-3.5 py-2 shadow-lg">
        <BrandMark size={24} />
        <div className="flex items-center gap-2 min-w-0">
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap">
              Kshetra-Morph
            </span>
          </div>
          <span className="hidden sm:inline text-slate-500">·</span>
          <label htmlFor="event-selector" className="sr-only">
            Active Event Title
          </label>
          <select
            id="event-selector"
            value={activeWs.event.id}
            onChange={(e) => switchEvent(e.target.value)}
            title="Switch event"
            className="min-w-0 max-w-[100px] sm:max-w-[240px] md:max-w-[290px] truncate bg-transparent hover:bg-white/5 rounded-lg px-1 sm:px-1.5 py-0.5 text-xs sm:text-sm font-medium text-slate-100 focus:outline-none focus:ring-1 focus:ring-cyan-400 cursor-pointer"
          >
            {workspaces.map((w) => (
              <option key={w.event.id} value={w.event.id} className="bg-slate-900 text-slate-100">
                {w.event.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Right: Virtual WhatsApp + Vendor Deliveries + 90s Judge Demo + More Menu */}
      <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0 bg-slate-900/80 backdrop-blur-md border border-white/15 rounded-2xl p-1 sm:p-1.5 shadow-lg">
        <button
          type="button"
          onClick={() =>
            setActiveModule(activeModule === 'channels' ? 'command-center' : 'channels')
          }
          title="Send or simulate multilingual WhatsApp & voice field reports (Simulated inbox, real mic/AI parsing)"
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
            activeModule === 'channels'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Virtual WhatsApp</span>
          <span className="sm:hidden">WhatsApp</span>
        </button>

        <button
          type="button"
          onClick={() =>
            setActiveModule(
              activeModule === 'vendor-deliveries' ? 'command-center' : 'vendor-deliveries'
            )
          }
          title="Track scheduled vendor trucks, gate arrivals, delays, and safe service reroutes"
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
            activeModule === 'vendor-deliveries'
              ? 'bg-amber-400 text-slate-950 shadow-sm'
              : 'bg-slate-800/85 hover:bg-slate-800 border border-amber-400/35 text-amber-200'
          }`}
        >
          <Truck className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden md:inline">Deliveries</span>
          {delayedDeliveriesCount > 0 && (
            <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white inline-flex items-center justify-center tabular-nums">
              {delayedDeliveriesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => startJudgeDemo(interfaceLanguage)}
          title="Run the 90-second automated walkthrough of incidents, vendor reroutes, crowd relief & audit verification"
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold whitespace-nowrap transition-colors shadow-sm"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">90s Judge Demo</span>
          <span className="sm:hidden">Demo</span>
        </button>

        <button
          type="button"
          onClick={() => setResetConfirmOpen(true)}
          aria-label="Reset All Project Data and Caches"
          title="Reset simulation, database, offline queue & caches to a clean seed state"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-semibold whitespace-nowrap transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Reset All</span>
        </button>

        <div ref={moreMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            aria-label="More"
            aria-expanded={moreMenuOpen}
            title="Open notifications, Mobile Volunteer view, Supplies, Replay Lab, Audit Reports & Tech/Service status"
            className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors ${
              moreMenuOpen
                ? 'bg-slate-800 border-cyan-400/60 text-white'
                : 'bg-slate-800/75 hover:bg-slate-800 border-white/10 text-slate-100'
            }`}
          >
            <MoreHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>More</span>
            {unreadCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white inline-flex items-center justify-center tabular-nums">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {moreMenuOpen && (
            <div
              role="menu"
              aria-label="More Options"
              className="absolute right-0 top-12 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5.5rem)] overflow-y-auto hud-scroll bg-slate-900/95 backdrop-blur-xl rounded-2xl p-3 z-50 border border-white/15 space-y-2.5 shadow-2xl"
            >
              <div className="space-y-1">
                <div className="px-2 text-[11px] font-medium text-slate-400">
                  Team &amp; Field Views
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setMobilePreviewOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="font-medium">Mobile Volunteer View</div>
                    <div className="text-[11px] text-slate-400">See what field volunteers see on their phone</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setActiveModule('vendor-deliveries');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <Truck className="w-4 h-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="font-medium">Vendor Deliveries &amp; Gate Check-In</div>
                    <div className="text-[11px] text-slate-400">Reroute delayed trucks (Emergency Lane excluded)</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setActiveModule('resources');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <Package className="w-4 h-4 text-amber-400 shrink-0" />
                  <div>
                    <div className="font-medium">Supplies &amp; Walkways</div>
                    <div className="text-[11px] text-slate-400">Send water carts or block crowded paths</div>
                  </div>
                </button>
              </div>

              <div className="h-px bg-white/10" />

              <div className="space-y-1">
                <div className="px-2 text-[11px] font-medium text-slate-400">
                  Logs, Replay &amp; Settings
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setActiveModule('reports');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <FileBarChart2 className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="font-medium">After-Action Report &amp; Audit Log</div>
                    <div className="text-[11px] text-slate-400">Print / export summary &amp; verified action history</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setActiveModule('replay');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <GitCompare className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="font-medium">Counterfactual Replay (What-If)</div>
                    <div className="text-[11px] text-slate-400">Compare different gate &amp; volunteer timing</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setActiveModule('readiness');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <ClipboardCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-medium">Event Readiness &amp; Limits</div>
                    <div className="text-[11px] text-slate-400">Safety checklist, alert limits &amp; contacts</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setInspectorOpen(true, 'services');
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-medium">Tech &amp; Services (Real vs Simulated)</div>
                    <div className="text-[11px] text-slate-400">Service honesty matrix, security &amp; diagnostics</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setHowItWorksOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <div className="font-medium">Problem → Solution &amp; Guide</div>
                    <div className="text-[11px] text-slate-400">Odisha event workflow &amp; judge test cases</div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setResetConfirmOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-rose-500/15 text-xs text-rose-200 flex items-center gap-2.5"
                >
                  <RotateCcw className="w-4 h-4 text-rose-400 shrink-0" />
                  <div>
                    <div className="font-medium">Complete Project &amp; Cache Reset</div>
                    <div className="text-[11px] text-rose-300/75">Clear simulation, database, offline queue &amp; caches</div>
                  </div>
                </button>
              </div>

              <div className="h-px bg-white/10" />

              {/* Alerts Dropdown inside More */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setAlertsExpanded((v) => !v)}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-white/10 text-xs text-slate-100"
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Bell className="w-3.5 h-3.5 text-amber-400" />
                    <span>Notifications ({unreadCount} new)</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      alertsExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {alertsExpanded && (
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-white/10 space-y-2 max-h-44 overflow-y-auto hud-scroll">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Recent alerts</span>
                      <button
                        type="button"
                        onClick={() => clearReadNotifications()}
                        className="text-cyan-400 hover:underline"
                      >
                        Clear read
                      </button>
                    </div>
                    {activeWs.notifications.length === 0 ? (
                      <p className="text-[11px] text-slate-400 py-2 text-center">No notifications yet.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {activeWs.notifications.slice(0, 8).map((n) => (
                          <li
                            key={n.id}
                            className={`p-2 rounded-lg border text-[11px] ${
                              n.read
                                ? 'bg-slate-900/40 border-white/5 text-slate-400'
                                : 'bg-slate-900/90 border-white/15 text-slate-100'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-medium">
                                {n.priority === 'critical' ? (
                                  <AlertCircle className="w-3 h-3 text-rose-400 shrink-0" />
                                ) : (
                                  <Activity className="w-3 h-3 text-amber-400 shrink-0" />
                                )}
                                <span>{n.title}</span>
                              </div>
                              {!n.read && (
                                <button
                                  type="button"
                                  onClick={() => markNotificationRead(n.id)}
                                  aria-label={`Mark ${n.title} read`}
                                  className="p-0.5 text-slate-400 hover:text-emerald-400"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{n.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="h-px bg-white/10" />

              {/* Camera Angle + Map View + Language + Account */}
              <div className="space-y-2.5 px-1">
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Camera View</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {CAMERA_PRESETS.map((cam) => (
                      <button
                        key={cam.value}
                        type="button"
                        onClick={() => {
                          triggerCameraPreset(cam.value);
                          setMoreMenuOpen(false);
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] border truncate ${
                          cameraPreset === cam.value
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 font-medium'
                            : 'bg-slate-800/60 hover:bg-slate-800 border-white/10 text-slate-300'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-400">Map Display</div>
                  <div className="grid grid-cols-3 gap-1 bg-slate-950/80 border border-white/10 rounded-xl p-1">
                    {(['high', 'low', '2d'] as const).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setGraphicsQuality(q)}
                        className={`px-2 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                          graphicsQuality === q
                            ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        {q === 'high' ? '3D Full' : q === 'low' ? '3D Light' : '2D Map'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ui-lang-select"
                    className="text-[11px] text-slate-400 inline-flex items-center gap-1.5"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Language</span>
                  </label>
                  <select
                    id="ui-lang-select"
                    value={interfaceLanguage}
                    onChange={(e) =>
                      setInterfaceLanguage(e.target.value as Exclude<SupportedLanguage, 'auto'>)
                    }
                    className="bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-xs text-slate-100 focus:outline-none"
                  >
                    {LANG_OPTIONS.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="px-2 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 text-[10px] text-slate-300">
                  {firebaseReadinessMessage}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setAuthModalOpen(true);
                    }}
                    title="View account role or connect Firebase login"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs text-slate-100"
                  >
                    <User className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="capitalize">Account ({session.role})</span>
                  </button>
                  {session.role === 'coordinator' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenCreateEvent();
                      }}
                      title="Create a new institutional event workspace"
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs text-slate-100"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-400" />
                      <span>New Event</span>
                    </button>
                  )}
                </div>

                {!isInstalled && (isInstallable || isIOS) && (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        if (isInstallable) void install();
                        else setIosHintOpen((v) => !v);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-300"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Install App</span>
                    </button>
                    {iosHintOpen && (
                      <p className="mt-1.5 text-[11px] text-slate-300 bg-slate-900 p-2 rounded-lg border border-white/10">
                        On iOS Safari, tap Share and choose &ldquo;Add to Home Screen&rdquo;.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {resetConfirmOpen && (
        <div
          role="dialog"
          aria-label="Confirm Complete Project Reset"
          onClick={(e) => {
            if (!resetting && e.target === e.currentTarget) setResetConfirmOpen(false);
          }}
          className="pointer-events-auto fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md hud-surface-elevated rounded-2xl border border-rose-500/40 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-semibold text-slate-50">
                  Reset Entire Project, Database &amp; Caches?
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  This restores Kshetra-Morph to a clean initial seed state by clearing:
                </p>
              </div>
            </div>

            <ul className="text-xs text-slate-300 bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1.5 list-disc list-inside">
              <li>Crowd simulation, surge sliders, gate locks &amp; 3D particles</li>
              <li>Custom events, incidents, vendor deliveries &amp; readiness edits</li>
              <li>IndexedDB local database, offline sync queue &amp; metadata</li>
              <li>Browser localStorage, sessionStorage &amp; Service Worker cache</li>
              <li>Server demo session / user workspace cache</li>
            </ul>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetConfirmOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => {
                  setResetting(true);
                  void resetAllProjectData({ hardReload: false }).finally(() => {
                    setResetting(false);
                    setResetConfirmOpen(false);
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{resetting ? 'Resetting…' : 'Reset All Data'}</span>
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => {
                  setResetting(true);
                  void resetAllProjectData({ hardReload: true });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset &amp; Reload Page</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
