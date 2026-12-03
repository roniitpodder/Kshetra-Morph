import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Mic,
  Send,
  Square,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import type { Incident, SupportedLanguage } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';
import { useVoiceReportInput } from './useVoiceReportInput';

const PHONE_SAMPLES: {
  id: string;
  lang: Exclude<SupportedLanguage, 'auto'>;
  chipLabel: string;
  sender: string;
  text: string;
}[] = [
  // English (3 samples including vendor delay)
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
    id: 'wa-en-vendor',
    lang: 'en',
    chipLabel: 'EN · Water tanker vendor stuck at Gate A',
    sender: 'Vendor Driver',
    text: 'Medical tent water tanker delivery truck is delayed and blocked near Gate A',
  },
  // Hindi (3 samples including vendor delay)
  {
    id: 'wa-hi-pipe',
    lang: 'hi',
    chipLabel: 'HI · गेट ए के पास पानी की पाइप फट गई',
    sender: 'Ramesh (Hindi)',
    text: 'गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है। कृपया सहायता भेजें।',
  },
  {
    id: 'wa-hi-stage',
    lang: 'hi',
    chipLabel: 'HI · मुख्य मंच पर भारी भीड़ और घबराहट',
    sender: 'Priya (Hindi)',
    text: 'मुख्य मंच के पास भारी भीड़ जमा हो गई है, तुरंत वॉलंटियर भेजें।',
  },
  {
    id: 'wa-hi-vendor',
    lang: 'hi',
    chipLabel: 'HI · वेंडर पानी की डिलीवरी गाड़ी लेट है',
    sender: 'Karan (Hindi)',
    text: 'मेडिकल टेंट के लिए पानी की सप्लाई वाला वेंडर ट्रक रास्ता बंद होने से फंसा है।',
  },
  // Odia (3 samples including vendor delay)
  {
    id: 'wa-or-med',
    lang: 'or',
    chipLabel: 'OR · ମଞ୍ଚ ନିକଟରେ ଅସୁସ୍ଥ ବ୍ୟକ୍ତି',
    sender: 'Sushmita (Odia)',
    text: 'ମଞ୍ଚ ନିକଟରେ ଜଣେ ଅଂଶଗ୍ରହଣକାରୀ ଅସୁସ୍ଥ ହୋଇପଡ଼ିଛନ୍ତି। ଦୟାକରି ମେଡିକାଲ ଟିମ୍ ପଠାନ୍ତୁ।',
  },
  {
    id: 'wa-or-gate',
    lang: 'or',
    chipLabel: 'OR · ଗେଟ୍ ଏ ନିକଟରେ ଭିଡ଼ ବଢ଼ୁଛି',
    sender: 'Bikash (Odia)',
    text: 'ଗେଟ୍ ଏ ନିକଟରେ ଅତ୍ୟଧିକ ଭିଡ଼ ଜମିଛି ଏବଂ ରାସ୍ତା ଅବରୋଧ ହୋଇଛି।',
  },
  {
    id: 'wa-or-vendor',
    lang: 'or',
    chipLabel: 'OR · ପାଣି ସପ୍ଲାଇ ଭେଣ୍ଡର ଗାଡ଼ି ବିଳମ୍ବ',
    sender: 'Manoj (Odia)',
    text: 'ମେଡିକାଲ ଟେଣ୍ଟ ପାଇଁ ପାଣି ସପ୍ଲାଇ ଭେଣ୍ଡର ଗାଡ଼ି ରାସ୍ତା ବନ୍ଦ ଯୋଗୁଁ ଅଟକି ରହିଛି।',
  },
  // Bengali (3 samples including vendor delay)
  {
    id: 'wa-bn-crowd',
    lang: 'bn',
    chipLabel: 'BN · সেন্ট্রাল প্লাজায় অতিরিক্ত ভিড়',
    sender: 'Ananya (Bengali)',
    text: 'সেন্ট্রাল প্লাজায় অতিরিক্ত ভিড় জমেছে, দ্রুত স্বেচ্ছাসেবক পাঠান।',
  },
  {
    id: 'wa-bn-med',
    lang: 'bn',
    chipLabel: 'BN · মঞ্চের কাছে একজন অসুস্থ',
    sender: 'Subham (Bengali)',
    text: 'মূল মঞ্চের কাছে একজন দর্শক অজ্ঞান হয়ে গেছেন, জরুরি মেডিকেল সাহায্য দরকার।',
  },
  {
    id: 'wa-bn-vendor',
    lang: 'bn',
    chipLabel: 'BN · ভেন্ডর পানির ডেলিভারি গাড়ি আটকে আছে',
    sender: 'Debashis (Bengali)',
    text: 'ভেন্ডর জলের ডেলিভারি ভ্যান গেট এ-এর কাছে রাস্তার কারণে আটকে আছে এবং দেরি হচ্ছে।',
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
  const [lastMsgId, setLastMsgId] = useState<string | null>(null);

  const voice = useVoiceReportInput(selectedLang);

  useEffect(() => {
    if (voice.transcript) {
      setMessageText(voice.transcript);
    }
  }, [voice.transcript]);

  if (activeModule !== 'channels') return null;

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const liveIncident = lastIncident
    ? ws.incidents.find((i) => i.id === lastIncident.id) ?? lastIncident
    : null;
  const latestFieldMsg =
    (lastMsgId ? ws.fieldMessages.find((m) => m.id === lastMsgId) : undefined) ??
    ws.fieldMessages[ws.fieldMessages.length - 1];
  const assignedVolunteer = liveIncident?.assignedResponderId
    ? ws.responders.find((r) => r.id === liveIncident.assignedResponderId)
    : undefined;

  const canSubmit = Boolean(messageText.trim() || (voice.audioBase64 && voice.audioMimeType));

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || sending) return;
    if (voice.status === 'recording') {
      voice.stopRecording();
      return;
    }
    setSending(true);
    const prevMsgCount = ws.fieldMessages.length;
    try {
      const created = await ingestFieldReport({
        text: messageText.trim(),
        channel: voice.audioBase64 ? 'voice_note' : 'whatsapp_virtual',
        preferredLanguage: selectedLang,
        senderName: voice.audioBase64 ? 'Voice Field Report' : 'Virtual WhatsApp',
        audioBase64: voice.audioBase64,
        audioMimeType: voice.audioMimeType,
        autoDispatch: true,
      });
      if (created) {
        setLastIncident(created);
        const updatedWs = useKshetraStore.getState().getActiveWorkspace();
        if (updatedWs.fieldMessages.length > prevMsgCount) {
          setLastMsgId(updatedWs.fieldMessages[updatedWs.fieldMessages.length - 1]?.id ?? null);
        }
        voice.clearAudio();
        voice.setTranscript('');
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
      <div className="w-full max-w-[460px] rounded-3xl overflow-hidden bg-slate-900/95 border border-white/20 shadow-2xl flex flex-col max-h-[calc(100vh-2rem)]">
        {/* WhatsApp-style Phone Header */}
        <div className="px-4 py-3.5 bg-[#075E54] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-emerald-400/20 border border-emerald-200/40 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5 text-emerald-100" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-white truncate">
                  Virtual WhatsApp Helpdesk
                </span>
                <span
                  title="WhatsApp transport is simulated locally inside this preview; microphone audio capture is real."
                  className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-200/40 text-[9px] font-semibold uppercase tracking-wide text-amber-100 shrink-0"
                >
                  Simulated WhatsApp
                </span>
              </div>
              <div className="text-[11px] text-emerald-100/85 truncate">
                Speak or type in English, Hindi, Odia, or Bengali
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
          <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-slate-800/90 border border-white/10 px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed">
            Tap a multilingual sample below, type your own alert, or hold/tap the <strong className="text-white">Mic</strong> button to record a real voice report (up to 30s). A volunteer is alerted and walks right to the pin on the 3D map.
          </div>

          {/* Language Filter + 1-tap sample chips */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-400">
                1-Tap Sample Messages (EN · HI · OR · BN)
              </span>
              <select
                aria-label="Preferred speech and message language"
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value as SupportedLanguage)}
                className="bg-slate-900 border border-white/15 rounded-lg px-2 py-0.5 text-[11px] text-slate-200"
              >
                <option value="auto">Auto Detect</option>
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (HI)</option>
                <option value="or">Odia (OR)</option>
                <option value="bn">Bengali (BN)</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto hud-scroll pr-1">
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

          {/* Voice Recorder Errors or Active Audio Clip Status */}
          {voice.error && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-400/40 text-[11px] text-rose-200">
              {voice.error}
            </div>
          )}

          {voice.status === 'recording' && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/50 flex items-center justify-between gap-2 text-xs text-rose-100">
              <span className="inline-flex items-center gap-2 font-semibold">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span>Recording real mic audio… {voice.remainingSec}s left</span>
              </span>
              <button
                type="button"
                onClick={voice.stopRecording}
                className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-semibold"
              >
                Stop ({voice.remainingSec}s)
              </button>
            </div>
          )}

          {voice.audioBase64 && voice.audioMimeType && voice.status !== 'recording' && (
            <div className="px-3 py-2 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-between gap-2 text-[11px] text-cyan-100">
              <span>
                Voice clip ready · {voice.durationSec}s · {voice.audioMimeType}
              </span>
              <button
                type="button"
                onClick={voice.clearAudio}
                className="px-2 py-0.5 rounded bg-slate-900/80 hover:bg-slate-800 text-slate-200"
              >
                Remove
              </button>
            </div>
          )}

          {/* Sent bubble + 3-step live confirmation */}
          {liveIncident && (
            <div className="space-y-3 pt-1">
              <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-[#056162] border border-emerald-400/30 px-3.5 py-2.5 text-xs text-white shadow space-y-1.5">
                <div>{liveIncident.originalMessage}</div>
                {liveIncident.transcription && (
                  <div className="pt-1 border-t border-white/15 text-[11px] text-cyan-100">
                    Transcript: {liveIncident.transcription}
                  </div>
                )}
                {liveIncident.detectedLanguage !== 'en' && (
                  <div className="pt-1 border-t border-white/15 text-[11px] text-emerald-100">
                    English: {liveIncident.translatedMessage}
                  </div>
                )}
                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-emerald-200">
                  <span className="px-1.5 py-0.5 rounded bg-black/25 font-mono">
                    {liveIncident.modelUsed ?? liveIncident.aiSource}
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    {latestFieldMsg?.pendingTranscription && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-100">
                        <Clock className="w-3 h-3" /> Pending transcription
                      </span>
                    )}
                    <span>Sent</span>
                    <CheckCheck className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>

              {/* Exact 3-Step Visual Flow */}
              <div className="p-3.5 rounded-2xl bg-emerald-950/45 border border-emerald-400/40 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Processed &amp; Saved ({liveIncident.category.replace(/_/g, ' ')})</span>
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

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleWatchOnMap}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition-colors"
                  >
                    <span>Watch Volunteer Walk to Pin</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  {(liveIncident.category === 'vendor_delivery_issue' ||
                    liveIncident.linkedVendorDeliveryId) && (
                    <button
                      type="button"
                      onClick={() => setActiveModule('vendor-deliveries')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Deliveries</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Phone Bottom Composer */}
        <form
          onSubmit={handleSend}
          className="p-3 bg-slate-900 border-t border-white/10 flex items-center gap-2 shrink-0"
        >
          <button
            type="button"
            onClick={() =>
              voice.status === 'recording' ? voice.stopRecording() : void voice.startRecording()
            }
            disabled={voice.status === 'processing'}
            title={
              voice.status === 'recording'
                ? 'Stop recording voice report'
                : 'Record real voice clip using your microphone (with live speech transcript when supported)'
            }
            aria-label={voice.status === 'recording' ? 'Stop Recording' : 'Record Voice'}
            className={`inline-flex items-center gap-1 px-3 py-2 rounded-full text-xs font-semibold shrink-0 transition-colors ${
              voice.status === 'recording'
                ? 'bg-rose-500 hover:bg-rose-400 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-white/15'
            }`}
          >
            {voice.status === 'recording' ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>{voice.remainingSec}s</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mic</span>
              </>
            )}
          </button>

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
            placeholder={
              voice.audioBase64
                ? 'Optional note (or send voice clip directly)...'
                : 'Type in EN/HI/OR/BN or tap Mic...'
            }
            className="flex-1 min-w-0 bg-slate-950 border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
          />
          <button
            type="submit"
            disabled={sending || !canSubmit}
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

