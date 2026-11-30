import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import type { Incident, SupportedLanguage } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';

const PHONE_SAMPLES: {
  id: string;
  lang: Exclude<SupportedLanguage, 'auto'>;
  chipLabel: string;
  sender: string;
  text: string;
}[] = [
  {
    id: 'wa-en-pipe',
    lang: 'en',
    chipLabel: 'EN · Water pipe burst at Gate A',
    sender: 'Gate A Visitor',
    text: 'Water pipe burst at Gate A',
  },
  {
    id: 'wa-en-stage',
    lang: 'en',
    chipLabel: 'EN · Someone fainted near Stage',
    sender: 'Stage Attendee',
    text: 'Someone fainted near Main Stage',
  },
  {
    id: 'wa-hi-pipe',
    lang: 'hi',
    chipLabel: 'HI · गेट ए के पास पानी की पाइप फट गई',
    sender: 'Ramesh (Hindi)',
    text: 'गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है। कृपया सहायता भेजें।',
  },
  {
    id: 'wa-or-med',
    lang: 'or',
    chipLabel: 'OR · ମଞ୍ଚ ନିକଟରେ ଅସୁସ୍ଥ ବ୍ୟକ୍ତି',
    sender: 'Sushmita (Odia)',
    text: 'ମଞ୍ଚ ନିକଟରେ ଜଣେ ଅଂଶଗ୍ରହଣକାରୀ ଅସୁସ୍ଥ ହୋଇପଡ଼ିଛନ୍ତି। ଦୟାକରି ମେଡିକାଲ ଟିମ୍ ପଠାନ୍ତୁ।',
  },
];

export const WhatsAppChannelsDrawer: React.FC = () => {
  const activeModule = useKshetraStore((s) => s.activeModule);
  const setActiveModule = useKshetraStore((s) => s.setActiveModule);
  const setLeftHudOpen = useKshetraStore((s) => s.setLeftHudOpen);
  const setSelectedIncidentId = useKshetraStore((s) => s.setSelectedIncidentId);
  const setSelectedZoneId = useKshetraStore((s) => s.setSelectedZoneId);
  const triggerCameraPreset = useKshetraStore((s) => s.triggerCameraPreset);
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const ingestFieldReport = useKshetraStore((s) => s.ingestFieldReport);

  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>('auto');
  const [messageText, setMessageText] = useState('Water pipe burst at Gate A');
  const [sending, setSending] = useState(false);
  const [lastIncident, setLastIncident] = useState<Incident | null>(null);

  if (activeModule !== 'channels') return null;

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const liveIncident = lastIncident
    ? ws.incidents.find((i) => i.id === lastIncident.id) ?? lastIncident
    : null;
  const assignedVolunteer = liveIncident?.assignedResponderId
    ? ws.responders.find((r) => r.id === liveIncident.assignedResponderId)
    : undefined;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim() || sending) return;
    setSending(true);
    try {
      const created = await ingestFieldReport({
        text: messageText.trim(),
        channel: 'whatsapp_virtual',
        preferredLanguage: selectedLang,
        senderName: 'Virtual WhatsApp',
        autoDispatch: true,
      });
      if (created) {
        setLastIncident(created);
      }
    } finally {
      setSending(false);
    }
  };

  const handleWatchOnMap = () => {
    if (liveIncident) {
      setSelectedIncidentId(liveIncident.id);
      setSelectedZoneId(liveIncident.zoneId);
      if (liveIncident.zoneId === 'gate-a') triggerCameraPreset('gate_a');
      else if (liveIncident.zoneId === 'gate-b') triggerCameraPreset('gate_b');
      else if (liveIncident.zoneId === 'main-stage') triggerCameraPreset('main_stage');
      else if (liveIncident.zoneId === 'central-plaza') triggerCameraPreset('central_plaza');
    }
    setLeftHudOpen(true);
    setActiveModule('command-center');
  };

  return (
    <div
      role="dialog"
      aria-label="Virtual WhatsApp"
      className="no-print fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-4"
    >
      {/* Phone-style Virtual WhatsApp Card */}
      <div className="w-full max-w-[420px] rounded-3xl overflow-hidden bg-slate-900/95 border border-white/20 shadow-2xl flex flex-col max-h-[calc(100vh-2rem)]">
        {/* WhatsApp-style Phone Header */}
        <div className="px-4 py-3.5 bg-[#075E54] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-emerald-400/20 border border-emerald-200/40 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5 text-emerald-100" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                Virtual WhatsApp Helpdesk
              </div>
              <div className="text-[11px] text-emerald-100/85 truncate">
                Type in English, Hindi, or Odia
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('command-center')}
            aria-label="Close Virtual WhatsApp"
            className="p-1.5 rounded-full hover:bg-white/15 text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Chat Body */}
        <div className="flex-1 overflow-y-auto hud-scroll p-4 space-y-3.5 bg-slate-950/75">
          {/* Welcome helper bubble */}
          <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-slate-800/90 border border-white/10 px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed">
            Tap any sample message below or type your own alert. A volunteer will be alerted and walk right to the pin on the 3D map.
          </div>

          {/* 1-tap sample chips */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">
              1-Tap Sample Messages
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PHONE_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => {
                    setMessageText(sample.text);
                    setSelectedLang(sample.lang);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border text-left transition-colors ${
                    messageText === sample.text
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                      : 'bg-slate-900 hover:bg-slate-800 border-white/10 text-slate-200'
                  }`}
                >
                  {sample.chipLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Sent bubble + 3-step live confirmation */}
          {liveIncident && (
            <div className="space-y-3 pt-1">
              <div className="ml-auto max-w-[86%] rounded-2xl rounded-tr-sm bg-[#056162] border border-emerald-400/30 px-3.5 py-2.5 text-xs text-white shadow">
                <div>{liveIncident.originalMessage}</div>
                {liveIncident.detectedLanguage !== 'en' && (
                  <div className="mt-1 pt-1 border-t border-white/15 text-[11px] text-emerald-100">
                    English: {liveIncident.translatedMessage}
                  </div>
                )}
                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-emerald-200">
                  <span>Sent</span>
                  <CheckCheck className="w-3.5 h-3.5" />
                </div>
              </div>

              {/* Exact 3-Step Visual Flow */}
              <div className="p-3.5 rounded-2xl bg-emerald-950/45 border border-emerald-400/40 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Sent to Command Server</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold text-cyan-200">
                  <UserCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>
                    Alerted Nearby Volunteers
                    {assignedVolunteer ? ` (${assignedVolunteer.name.split('(')[0].trim()})` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                  <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Pin Dropped on 3D Map ({liveIncident.locationReference})</span>
                </div>

                <button
                  type="button"
                  onClick={handleWatchOnMap}
                  className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition-colors"
                >
                  <span>Watch Volunteer Walk to Pin</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Phone Bottom Composer */}
        <form
          onSubmit={handleSend}
          className="p-3 bg-slate-900 border-t border-white/10 flex items-center gap-2 shrink-0"
        >
          <label htmlFor="wa-message-input" className="sr-only">
            WhatsApp message
          </label>
          <input
            id="wa-message-input"
            type="text"
            value={messageText}
            onChange={(e) => {
              setMessageText(e.target.value);
              setSelectedLang('auto');
            }}
            placeholder="Type a message (e.g., Water pipe burst at Gate A)..."
            className="flex-1 min-w-0 bg-slate-950 border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
          />
          <button
            type="submit"
            disabled={sending || !messageText.trim()}
            aria-label="Send WhatsApp message"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Sending' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
