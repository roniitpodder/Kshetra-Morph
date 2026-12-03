import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  Mic,
  Plus,
  Send,
  ShieldAlert,
  Square,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { rankRespondersForIncident } from '../../domain/incidentMachine';
import type { Incident, IncidentStatus } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';
import { useVoiceReportInput } from './useVoiceReportInput';

const PLAIN_STATUS: Record<IncidentStatus, { label: string; cls: string }> = {
  reported: { label: 'Needs Volunteer', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' },
  triaged: { label: 'Needs Volunteer', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' },
  assigned: { label: 'Volunteer Notified', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
  acknowledged: { label: 'Volunteer Starting', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
  en_route: { label: 'Walking to Pin', cls: 'bg-cyan-500/25 text-cyan-100 border-cyan-400/60' },
  on_scene: { label: 'Helping on Site', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50' },
  resolved: { label: 'Fixed', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  closed: { label: 'Closed', cls: 'bg-slate-800/80 text-slate-400 border-white/10' },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-800/80 text-slate-400 border-white/10' },
};

function getVolunteerShortFirst(fullName?: string): string {
  if (!fullName) return 'Volunteer';
  const base = fullName.split('(')[0].trim();
  const parts = base.replace(/^Vol\.\s*/i, '').trim().split(/\s+/);
  return parts[0] || base;
}

export const LeftIncidentHud: React.FC = () => {
  const leftHudOpen = useKshetraStore((s) => s.leftHudOpen);
  const setLeftHudOpen = useKshetraStore((s) => s.setLeftHudOpen);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const selectedIncidentId = useKshetraStore((s) => s.selectedIncidentId);
  const setSelectedIncidentId = useKshetraStore((s) => s.setSelectedIncidentId);
  const setSelectedZoneId = useKshetraStore((s) => s.setSelectedZoneId);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const triggerCameraPreset = useKshetraStore((s) => s.triggerCameraPreset);

  const ingestFieldReport = useKshetraStore((s) => s.ingestFieldReport);
  const assignResponderToIncident = useKshetraStore((s) => s.assignResponderToIncident);
  const transitionIncident = useKshetraStore((s) => s.transitionIncident);
  const toggleZoneRestrictionOverride = useKshetraStore((s) => s.toggleZoneRestrictionOverride);

  const [quickFormOpen, setQuickFormOpen] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const voice = useVoiceReportInput('auto');

  useEffect(() => {
    if (voice.transcript) {
      setQuickText(voice.transcript);
    }
  }, [voice.transcript]);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];

  const activeIncidents = useMemo(
    () => ws.incidents.filter((i) => i.status !== 'closed' && i.status !== 'cancelled'),
    [ws.incidents]
  );

  const responderById = useMemo(
    () => new Map(ws.responders.map((r) => [r.id, r])),
    [ws.responders]
  );
  const zoneById = useMemo(
    () => new Map(ws.zones.map((z) => [z.id, z])),
    [ws.zones]
  );

  const focusIncidentOnMap = (inc: Incident) => {
    setSelectedIncidentId(inc.id);
    setSelectedZoneId(inc.zoneId);
    if (inc.zoneId === 'gate-a') triggerCameraPreset('gate_a');
    else if (inc.zoneId === 'gate-b') triggerCameraPreset('gate_b');
    else if (inc.zoneId === 'main-stage') triggerCameraPreset('main_stage');
    else if (inc.zoneId === 'central-plaza') triggerCameraPreset('central_plaza');
  };

  const handleSendNearestVolunteer = (inc: Incident) => {
    const ranking = rankRespondersForIncident(inc, ws.responders, ws.routes, ws.zones);
    const best = ranking.recommendations[0];
    if (!best) return;
    assignResponderToIncident(inc.id, best.responderId, true);
    transitionIncident(inc.id, 'acknowledged', { note: 'Volunteer notified' });
    transitionIncident(inc.id, 'en_route', { note: 'Walking to pin on 3D map' });
  };

  const handleMarkFixed = (inc: Incident) => {
    if (inc.status === 'assigned') {
      transitionIncident(inc.id, 'acknowledged', { silent: true });
      transitionIncident(inc.id, 'en_route', { silent: true });
      transitionIncident(inc.id, 'on_scene', { silent: true });
    } else if (inc.status === 'acknowledged') {
      transitionIncident(inc.id, 'en_route', { silent: true });
      transitionIncident(inc.id, 'on_scene', { silent: true });
    } else if (inc.status === 'en_route') {
      transitionIncident(inc.id, 'on_scene', { silent: true });
    }
    transitionIncident(inc.id, 'resolved', { resolutionNotes: 'Issue helped and resolved on site' });
  };

  const canQuickSubmit = Boolean(quickText.trim() || (voice.audioBase64 && voice.audioMimeType));

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canQuickSubmit || submitting) return;
    if (voice.status === 'recording') {
      voice.stopRecording();
      return;
    }
    setSubmitting(true);
    try {
      await ingestFieldReport({
        text: quickText.trim(),
        channel: voice.audioBase64 ? 'voice_note' : 'manual_text',
        preferredLanguage: 'auto',
        audioBase64: voice.audioBase64,
        audioMimeType: voice.audioMimeType,
        autoDispatch: true,
      });
      setQuickText('');
      voice.clearAudio();
      voice.setTranscript('');
      setQuickFormOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  if (!leftHudOpen) {
    return (
      <div className="no-print fixed left-3 top-[88px] z-50 pointer-events-auto max-w-[calc(50%-18px)]">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              useKshetraStore.getState().setRightHudOpen(false);
            }
            setLeftHudOpen(true);
          }}
          aria-label="Open Issues and Volunteers"
          className="hud-surface max-w-full rounded-2xl px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-slate-100 hover:border-white/30 inline-flex items-center gap-1.5 sm:gap-2"
        >
          <span className="truncate">Issues ({activeIncidents.filter((i) => i.status !== 'resolved').length})</span>
          <ChevronRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Issues and Volunteers"
      className="no-print w-full md:w-[320px] max-h-full hud-surface rounded-2xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Issues &amp; Volunteers
          </h2>
          <p className="text-xs text-slate-300">
            {activeIncidents.filter((i) => i.status !== 'resolved').length} active right now
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setQuickFormOpen((v) => !v)}
            title="Report a new issue by text or voice"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
          <button
            type="button"
            onClick={() => setLeftHudOpen(false)}
            aria-label="Hide Issues Panel"
            className="p-1.5 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick Issue Form */}
      {quickFormOpen && (
        <form
          onSubmit={handleQuickAdd}
          className="p-3.5 border-b border-white/10 bg-slate-950/50 space-y-2 shrink-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">Report an Issue (Text or Voice)</span>
            <button
              type="button"
              onClick={() => setQuickFormOpen(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder={voice.audioBase64 ? 'Optional note (voice clip ready)...' : 'e.g., Water pipe burst at Gate A'}
              className="flex-1 min-w-0 bg-slate-900/90 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
            <button
              type="button"
              onClick={() =>
                voice.status === 'recording' ? voice.stopRecording() : void voice.startRecording()
              }
              title={
                voice.status === 'recording'
                  ? 'Stop voice recording'
                  : 'Record real voice note via browser microphone'
              }
              aria-label={voice.status === 'recording' ? 'Stop voice recording' : 'Record voice note'}
              className={`p-2 rounded-xl border shrink-0 ${
                voice.status === 'recording'
                  ? 'bg-rose-500 border-rose-400 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 border-white/15 text-cyan-300'
              }`}
            >
              {voice.status === 'recording' ? (
                <Square className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
          {voice.error && <div className="text-[10px] text-rose-300">{voice.error}</div>}
          {voice.status === 'recording' && (
            <div className="text-[10px] text-rose-200 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Recording… {voice.remainingSec}s left</span>
            </div>
          )}
          {voice.audioBase64 && voice.audioMimeType && voice.status !== 'recording' && (
            <div className="px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-[10px] text-cyan-100 flex items-center justify-between gap-2">
              <span>Voice clip ready ({voice.durationSec}s)</span>
              <button
                type="button"
                onClick={voice.clearAudio}
                className="underline text-slate-200 hover:text-white"
              >
                Clear
              </button>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickFormOpen(false);
                setActiveModule('channels');
              }}
              className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline"
            >
              <MessageCircle className="w-3 h-3" />
              <span>Try Virtual WhatsApp</span>
            </button>
            <button
              type="submit"
              disabled={submitting || !canQuickSubmit}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
            >
              <Send className="w-3 h-3" />
              <span>{submitting ? 'Sending…' : 'Send & Dispatch'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Active Issues + Volunteer Status */}
      <div className="flex-1 overflow-y-auto hud-scroll p-3.5 space-y-2.5">
        {activeIncidents.length === 0 ? (
          <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-center space-y-2.5">
            <p className="text-xs text-slate-200 font-medium">Everything looks calm right now.</p>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Send a message from Virtual WhatsApp or tap Add above to see a volunteer walk to the pin on the 3D map.
            </p>
            <button
              type="button"
              onClick={() => setActiveModule('channels')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Open Virtual WhatsApp</span>
            </button>
          </div>
        ) : (
          activeIncidents.slice(0, 6).map((inc) => {
            const volunteer = inc.assignedResponderId
              ? responderById.get(inc.assignedResponderId)
              : undefined;
            const zone = zoneById.get(inc.zoneId);
            const badge = PLAIN_STATUS[inc.status];
            const isSelected = selectedIncidentId === inc.id;
            const firstName = getVolunteerShortFirst(volunteer?.name);
            const zoneShort = zone?.shortCode ?? inc.locationReference;

            const stepIndex =
              inc.status === 'resolved'
                ? 3
                : inc.status === 'on_scene'
                  ? 2
                  : inc.status === 'en_route'
                    ? 1
                    : inc.status === 'assigned' || inc.status === 'acknowledged'
                      ? 0
                      : -1;

            const matchingMsg = ws.fieldMessages.find(
              (m) => m.originalText === inc.originalMessage && m.pendingTranscription
            );

            return (
              <div
                key={inc.id}
                onClick={() => focusIncidentOnMap(inc)}
                className={`p-3 rounded-xl border cursor-pointer transition-colors space-y-2 ${isSelected
                  ? 'bg-slate-800/90 border-cyan-400/60'
                  : 'bg-slate-900/60 hover:bg-slate-800/70 border-white/10'
                  }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{inc.title}</div>
                    <div className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">
                      {inc.translatedMessage}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="px-1.5 py-0.5 rounded bg-slate-950/80 border border-white/10 text-[9px] font-mono text-cyan-200">
                        {inc.modelUsed ?? inc.aiSource}
                      </span>
                      {matchingMsg?.pendingTranscription && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[9px] font-medium text-amber-200">
                          <Clock className="w-2.5 h-2.5" />
                          <span>Pending transcription</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-semibold whitespace-nowrap shrink-0 ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Live Volunteer Progression Pill */}
                {volunteer && (
                  <div className="px-2 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 text-[10px] leading-relaxed flex flex-wrap items-center gap-1">
                    <span className={stepIndex >= 0 ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                      Assigned: {firstName}
                    </span>
                    <span className="text-slate-500">-&gt;</span>
                    <span
                      className={
                        stepIndex === 1
                          ? 'text-cyan-300 font-semibold'
                          : stepIndex > 1
                            ? 'text-emerald-300'
                            : 'text-slate-400'
                      }
                    >
                      Walking to {zoneShort}
                    </span>
                    <span className="text-slate-500">-&gt;</span>
                    <span
                      className={
                        stepIndex === 2
                          ? 'text-emerald-300 font-semibold'
                          : stepIndex > 2
                            ? 'text-emerald-300'
                            : 'text-slate-400'
                      }
                    >
                      Helping
                    </span>
                    <span className="text-slate-500">-&gt;</span>
                    <span className={stepIndex === 3 ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                      Fixed
                    </span>
                  </div>
                )}

                {/* Auto-Restriction Warning + Coordinator Quick Override */}
                {zone?.incidentRestricted && inc.status !== 'resolved' && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-[10px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="inline-flex items-center gap-1 text-rose-200 font-medium">
                      <ShieldAlert className="w-3 h-3 shrink-0 text-rose-300" />
                      <span>
                        {zone.restrictionOverridden
                          ? `${zoneShort} Open (Override)`
                          : 'Restricted Until Fixed'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleZoneRestrictionOverride(zone.id)}
                      className="px-2 py-0.5 rounded bg-slate-900/90 hover:bg-slate-800 border border-white/15 text-[10px] font-semibold text-slate-100 shrink-0"
                    >
                      {zone.restrictionOverridden ? 'Restrict' : 'Keep Open'}
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 pt-1 border-t border-white/10">
                  <span className="inline-flex items-center gap-1 truncate">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">
                      {volunteer ? volunteer.name.split('(')[0].trim() : 'Waiting for volunteer'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-cyan-300 shrink-0">
                    <MapPin className="w-3 h-3" />
                    <span>{inc.locationReference}</span>
                  </span>
                </div>

                {(inc.category === 'vendor_delivery_issue' || inc.linkedVendorDeliveryId) && (
                  <div onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setActiveModule('vendor-deliveries')}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/45 text-[11px] font-semibold text-amber-200"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Open Vendor Deliveries</span>
                    </button>
                  </div>
                )}

                {inc.status !== 'resolved' && (
                  <div
                    className="flex items-center gap-1.5 pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(inc.status === 'reported' || inc.status === 'triaged') && (
                      <button
                        type="button"
                        onClick={() => handleSendNearestVolunteer(inc)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[11px] font-semibold"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Send Volunteer</span>
                      </button>
                    )}
                    {(inc.status === 'assigned' ||
                      inc.status === 'acknowledged' ||
                      inc.status === 'en_route' ||
                      inc.status === 'on_scene') && (
                        <button
                          type="button"
                          onClick={() => handleMarkFixed(inc)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Fixed</span>
                        </button>
                      )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Quick Team Overview */}
        <div className="pt-2 border-t border-white/10 space-y-1.5">
          <div className="text-[11px] font-medium text-slate-400">Field Volunteers</div>
          <div className="space-y-1">
            {ws.responders.slice(0, 4).map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 text-[11px]"
              >
                <span className="text-slate-200 truncate">{r.name.split('(')[0].trim()}</span>
                <span
                  className={`font-medium shrink-0 ${r.availability === 'en_route'
                    ? 'text-cyan-300'
                    : r.availability === 'on_scene'
                      ? 'text-emerald-300'
                      : r.availability === 'assigned'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                >
                  {r.availability === 'en_route'
                    ? 'Walking to pin'
                    : r.availability === 'on_scene'
                      ? 'Helping'
                      : r.availability === 'assigned'
                        ? 'Assigned'
                        : 'On Duty'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
