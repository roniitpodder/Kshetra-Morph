import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Mic,
  Navigation,
  RefreshCw,
  Send,
  Smartphone,
  Square,
  Truck,
  WifiOff,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../../components/BrandMark';
import { SLAProgressRing } from '../../components/SLAProgressRing';
import { evaluateSLAStatus } from '../../domain/incidentMachine';
import type { IncidentStatus, SupportedLanguage } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';
import { useVoiceReportInput } from '../incidents/useVoiceReportInput';
import { PeriodicCrowdCheckModal } from './PeriodicCrowdCheckModal';

export const VolunteerPortalView: React.FC<{
  embeddedInModal?: boolean;
  onCloseModal?: () => void;
}> = ({ embeddedInModal = false, onCloseModal }) => {
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const offlineQueue = useKshetraStore((s) => s.offlineQueue);
  const simulateNetworkDrop = useKshetraStore((s) => s.simulateNetworkDrop);
  const setSimulateNetworkDrop = useKshetraStore((s) => s.setSimulateNetworkDrop);
  const syncOfflineQueue = useKshetraStore((s) => s.syncOfflineQueue);
  const transitionIncident = useKshetraStore((s) => s.transitionIncident);
  const ingestFieldReport = useKshetraStore((s) => s.ingestFieldReport);
  const updateVendorDeliveryStatus = useKshetraStore((s) => s.updateVendorDeliveryStatus);

  const [lang, setLang] = useState<SupportedLanguage>('auto');
  const [quickReport, setQuickReport] = useState('');
  const [resolutionDraft, setResolutionDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showCrowdCheckModal, setShowCrowdCheckModal] = useState(false);
  const [checkIntervalMs, setCheckIntervalMs] = useState<number>(120_000); // 2 minutes default

  useEffect(() => {
    const timer = setInterval(() => {
      setShowCrowdCheckModal(true);
    }, checkIntervalMs);
    return () => clearInterval(timer);
  }, [checkIntervalMs]);

  const voice = useVoiceReportInput(lang);

  useEffect(() => {
    if (voice.transcript) {
      setQuickReport(voice.transcript);
    }
  }, [voice.transcript]);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const assignedIncidents = ws.incidents.filter(
    (i) => i.status !== 'closed' && i.status !== 'cancelled'
  );
  const pendingDeliveries = (ws.vendorDeliveries ?? []).filter((d) => d.status !== 'delivered');

  const canSendQuickReport = Boolean(quickReport.trim() || (voice.audioBase64 && voice.audioMimeType));

  const handleSubmitQuickReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSendQuickReport || submitting) return;
    if (voice.status === 'recording') {
      voice.stopRecording();
      return;
    }
    setSubmitting(true);
    try {
      await ingestFieldReport({
        text: quickReport.trim(),
        channel: voice.audioBase64 ? 'voice_note' : 'volunteer_pwa',
        preferredLanguage: lang,
        senderName: 'Field Volunteer PWA',
        audioBase64: voice.audioBase64,
        audioMimeType: voice.audioMimeType,
      });
      setQuickReport('');
      voice.clearAudio();
      voice.setTranscript('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex flex-col h-full bg-[#06090F] text-slate-100 overflow-hidden">
      {/* PWA Header */}
      <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <BrandMark size={22} />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-50 truncate">
              Volunteer Field PWA
            </div>
            <div className="text-[10px] text-slate-400 truncate">{ws.event.name}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCrowdCheckModal(true)}
            title="Prompt periodic crowd check-in popup now"
            className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-[10px] text-cyan-200 border border-cyan-500/40"
          >
            📢 Check Crowd
          </button>
          <button
            type="button"
            onClick={() => setSimulateNetworkDrop(!simulateNetworkDrop)}
            aria-label="Toggle simulated offline mode"
            className={`px-2 py-1 rounded text-[10px] font-mono border ${
              simulateNetworkDrop
                ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {simulateNetworkDrop ? 'Offline Sim' : 'Online'}
          </button>
          {embeddedInModal && onCloseModal ? (
            <button
              type="button"
              onClick={onCloseModal}
              aria-label="Close Mobile PWA Preview"
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <Link
              to="/"
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
            >
              Command
            </Link>
          )}
        </div>
      </div>

      {/* Offline Queue Banner */}
      {(simulateNetworkDrop || offlineQueue.length > 0) && (
        <div className="px-4 py-2 bg-amber-950/50 border-b border-amber-500/35 flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-amber-200">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              Offline Queue: {offlineQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length} pending
              {offlineQueue.some((q) => q.status === 'conflict')
                ? ` · ${offlineQueue.filter((q) => q.status === 'conflict').length} conflict(s)`
                : ''}
              {' · SMS gateway simulated'}
            </span>
          </span>
          {offlineQueue.some((q) => q.status === 'pending' || q.status === 'failed') && !simulateNetworkDrop && (
            <button
              type="button"
              onClick={() => void syncOfflineQueue()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold shrink-0"
            >
              <RefreshCw className="w-3 h-3" /> Sync
            </button>
          )}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto hud-scroll p-3.5 space-y-3.5">
        {/* Quick Report Form */}
        <form
          onSubmit={handleSubmitQuickReport}
          className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-300">Report Field Incident</span>
            <label htmlFor="pwa-lang-select" className="sr-only">
              Report Language
            </label>
            <select
              id="pwa-lang-select"
              value={lang}
              onChange={(e) => setLang(e.target.value as SupportedLanguage)}
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-200"
            >
              <option value="auto">Auto</option>
              <option value="en">EN</option>
              <option value="hi">HI</option>
              <option value="or">OR</option>
              <option value="bn">BN</option>
            </select>
          </div>
          <textarea
            rows={2}
            value={quickReport}
            onChange={(e) => setQuickReport(e.target.value)}
            placeholder={
              voice.audioBase64
                ? 'Optional note (or tap Send with voice clip)...'
                : 'Describe issue & location (EN/HI/OR/BN)...'
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
          {voice.error && <div className="text-[10px] text-rose-300">{voice.error}</div>}
          {voice.status === 'recording' && (
            <div className="text-[10px] text-rose-200 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Recording voice clip… {voice.remainingSec}s left</span>
            </div>
          )}
          {voice.audioBase64 && voice.audioMimeType && voice.status !== 'recording' && (
            <div className="px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/35 text-[10px] text-cyan-200 flex items-center justify-between">
              <span>Voice clip attached ({voice.durationSec}s · {voice.audioMimeType})</span>
              <button type="button" onClick={voice.clearAudio} className="underline">
                Clear
              </button>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  voice.status === 'recording' ? voice.stopRecording() : void voice.startRecording()
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${
                  voice.status === 'recording'
                    ? 'bg-rose-500 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-cyan-200'
                }`}
              >
                {voice.status === 'recording' ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop ({voice.remainingSec}s)</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3 h-3 text-amber-400" />
                    <span>Record Voice</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLang('hi');
                  setQuickReport('गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है।');
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300"
              >
                HI Sample
              </button>
            </div>
            <button
              type="submit"
              disabled={submitting || !canSendQuickReport}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
            >
              <Send className="w-3 h-3" />
              <span>Send</span>
            </button>
          </div>
        </form>

        {/* Vendor Gate Check-In */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" />
            <span>Vendor Gate Check-In ({pendingDeliveries.length})</span>
          </div>
          {pendingDeliveries.length === 0 ? (
            <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400">
              All scheduled vendor deliveries have arrived and cleared.
            </div>
          ) : (
            pendingDeliveries.slice(0, 3).map((d) => (
              <div
                key={d.id}
                className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">{d.itemSummary}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {d.vendorName} · Dest: {d.destinationZoneId} · ETA {d.etaMinutes}m
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase shrink-0 ${
                      d.status === 'delayed'
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40'
                        : 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/35'
                    }`}
                  >
                    {d.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {d.status !== 'at_gate' && d.status !== 'unloading' && (
                    <button
                      type="button"
                      onClick={() =>
                        updateVendorDeliveryStatus(d.id, 'at_gate', {
                          note: 'Volunteer checked truck in at gate',
                        })
                      }
                      className="flex-1 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-semibold"
                    >
                      At Gate
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateVendorDeliveryStatus(d.id, 'delivered', {
                        note: 'Volunteer verified receipt at destination',
                      })
                    }
                    className="flex-1 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold"
                  >
                    Delivered
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Active Dispatches */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Active Field Tasks ({assignedIncidents.length})
          </div>
          {assignedIncidents.map((inc) => {
            const sla = evaluateSLAStatus(inc, Date.now());
            const nextAction: { status: IncidentStatus; label: string } | null =
              inc.status === 'assigned'
                ? { status: 'acknowledged', label: 'Acknowledge Task' }
                : inc.status === 'acknowledged'
                ? { status: 'en_route', label: 'Mark En Route' }
                : inc.status === 'en_route'
                ? { status: 'on_scene', label: 'Arrive On Scene' }
                : inc.status === 'on_scene'
                ? { status: 'resolved', label: 'Resolve Incident' }
                : null;

            return (
              <div
                key={inc.id}
                className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{inc.title}</div>
                    <div className="text-[11px] text-cyan-300 inline-flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" /> {inc.locationReference}
                    </div>
                  </div>
                  <SLAProgressRing
                    remainingSec={sla.remainingSec}
                    breached={sla.breached}
                    acknowledged={
                      inc.status === 'acknowledged' ||
                      inc.status === 'en_route' ||
                      inc.status === 'on_scene'
                    }
                    statusLabel={sla.label}
                  />
                </div>

                <p className="text-[11px] text-slate-300 leading-snug">{inc.translatedMessage}</p>

                <div className="text-[10px] text-emerald-300 flex items-center gap-1">
                  <Navigation className="w-3 h-3" />
                  <span>Route: Use walkable/responder path · Emergency corridor clear</span>
                </div>

                {inc.status === 'on_scene' && (
                  <input
                    type="text"
                    value={resolutionDraft}
                    onChange={(e) => setResolutionDraft(e.target.value)}
                    placeholder="Enter resolution notes (min 4 chars)..."
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                  />
                )}

                {nextAction && (
                  <button
                    type="button"
                    onClick={() =>
                      transitionIncident(inc.id, nextAction.status, {
                        resolutionNotes:
                          nextAction.status === 'resolved'
                            ? resolutionDraft.trim() || 'Resolved by field volunteer team'
                            : undefined,
                        note: `Volunteer PWA updated status to ${nextAction.status}`,
                      })
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{nextAction.label}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <PeriodicCrowdCheckModal
        isOpen={showCrowdCheckModal}
        onClose={() => setShowCrowdCheckModal(false)}
        checkIntervalMs={checkIntervalMs}
        onToggleInterval={() => setCheckIntervalMs(checkIntervalMs === 120_000 ? 2_000 : 120_000)}
      />
    </div>
  );
};

export const MobilePwaPreviewModal: React.FC = () => {
  const mobilePreviewOpen = useKshetraStore((s) => s.mobilePreviewOpen);
  const setMobilePreviewOpen = useKshetraStore((s) => s.setMobilePreviewOpen);

  useEffect(() => {
    if (!mobilePreviewOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobilePreviewOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobilePreviewOpen, setMobilePreviewOpen]);

  if (!mobilePreviewOpen) return null;

  return (
    <div
      role="dialog"
      aria-label="Mobile Volunteer PWA 390px Preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) setMobilePreviewOpen(false);
      }}
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="flex flex-col items-center gap-2">
        <div className="inline-flex items-center gap-2 text-xs text-slate-300">
          <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
          <span>Mobile Volunteer PWA Preview (390px)</span>
          <Link
            to="/volunteer"
            onClick={() => setMobilePreviewOpen(false)}
            className="text-cyan-300 underline ml-2"
          >
            Open Full /volunteer Route
          </Link>
        </div>
        <div className="w-[390px] max-w-[94vw] h-[720px] max-h-[85vh] rounded-[28px] border-4 border-slate-700 overflow-hidden shadow-2xl">
          <VolunteerPortalView
            embeddedInModal
            onCloseModal={() => setMobilePreviewOpen(false)}
          />
        </div>
      </div>
    </div>
  );
};
