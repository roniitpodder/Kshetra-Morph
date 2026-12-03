import type {
  IncidentCategory,
  IncidentSeverity,
  LanguageCode,
  SupportedLanguage,
  VenueZone,
} from '../domain/types';

export interface ParsedIncidentResult {
  originalMessage: string;
  detectedLanguage: LanguageCode;
  transcription?: string;
  englishTranslation: string;
  category: IncidentCategory;
  locationReference: string;
  resolvedZoneId: string;
  severity: IncidentSeverity;
  urgencyScore: number;
  confidence: number;
  requiredSkills: string[];
  suggestedResponse: string;
  relevantEvidence: string;
  missingInformation: string[];
  requiresHumanReview: boolean;
  reviewReasons: string[];
  aiSource: 'gemini' | 'local-fallback';
  modelUsed?: string;
}

export function detectLanguageFromText(text: string, hint: SupportedLanguage = 'auto'): LanguageCode {
  if (hint !== 'auto') return hint;
  if (/[\u0B00-\u0B7F]/.test(text)) return 'or'; // Odia Unicode block
  if (/[\u0980-\u09FF]/.test(text)) return 'bn'; // Bengali Unicode block
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Devanagari Unicode block

  const lower = text.toLowerCase();
  // Romanized Odia heuristics (check distinct Odia markers first)
  if (
    /\b(bhida|phati|phatijaichi|sahayata|sahajya|pathantu|pakha|pakhare|doya|dayakari|heichi|asuchi|badhuchi|pani paip|pilaa|loka)\b/.test(
      lower
    )
  ) {
    return 'or';
  }
  // Romanized Bengali heuristics
  if (
    /\b(bhir|jol|fete|sahajyo|pathan|onugroho|taratari|kache|beshi|ekhane|hoche|korun)\b/.test(lower)
  ) {
    return 'bn';
  }
  // Romanized Hindi heuristics
  if (
    /\b(bheed|paani|pani|phat|madad|bhejo|jaldi|aag|behoosh|behosh|kripaya|ke paas|gayi|badh rahi|bahut|chahiye|deri|gadi)\b/.test(
      lower
    )
  ) {
    return 'hi';
  }
  return 'en';
}

const KNOWN_TRANSLATIONS: Array<{ match: RegExp; english: string }> = [
  {
    match:
      /गेट\s*ए.*पानी|पानी\s*की\s*पाइप|ଗେଟ୍\s*ଏ.*ପାଣି|ପାଣି\s*ପାଇପ୍|গেট\s*এ.*পানি|পানির\s*পাইপ|paani.*pipe|pani.*pipe|jol.*pipe/i,
    english:
      'A water pipe has burst near Gate A, and the crowd is increasing. Please send maintenance and crowd-control support.',
  },
  {
    match:
      /delivery|truck|supply|water.*crate|गाड़ी|ट्रक|सप्लाई|डिलीवरी|लेट|देरी|ଡେଲିଭରି|ଗାଡ଼ି|ଟ୍ରକ୍|ସପ୍ଲାଏ|ବିଳମ୍ବ|ডেলিভারি|গাড়ি|ট্রাক|সরবরাহ|দেরি/i,
    english:
      'Vendor delivery delay or supply shortage reported; verify gate check-in and reroute along open service lanes.',
  },
  {
    match: /बेहोश|चक्कर|ଅଚେତ|ମୂର୍ଚ୍ଛା|অজ্ঞান|অচেতন|behosh|behoosh|medical|faint|doctor|ambulance/i,
    english: 'Medical emergency reported; urgent first-aid support requested via Emergency Lane.',
  },
  {
    match: /आग|धुआं|ନିଆଁ|ଧୂଆଁ|ଆଗୁନ|আগুন|ধোঁয়া|aag|dhuan|fire|smoke/i,
    english: 'Smoke or fire hazard reported in the venue; urgent safety response requested.',
  },
  {
    match: /भीड़|ଭିଡ଼|ভিড়|bheed|bhida|bhir|crowd|rush|jam/i,
    english: 'Crowd density is rising rapidly and requires volunteer crowd-control support.',
  },
];

const LANG_LABEL: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'Hindi',
  or: 'Odia',
  bn: 'Bengali',
  unknown: 'Unknown',
};

export function parseIncidentLocally(params: {
  text: string;
  preferredLanguage?: SupportedLanguage;
  zones: VenueZone[];
  isVoiceSimulated?: boolean;
  hasAudioClip?: boolean;
}): ParsedIncidentResult {
  const rawText = params.text.trim();
  const isAudioWithoutText = rawText.length < 2 && Boolean(params.hasAudioClip);
  const originalMessage = isAudioWithoutText
    ? '[Audio recording submitted offline — pending server transcription]'
    : rawText;

  const detectedLanguage = detectLanguageFromText(originalMessage, params.preferredLanguage ?? 'auto');
  const combined = rawText.toLowerCase();

  // Category & Skills extraction + matched keywords tracking
  let category: IncidentCategory = 'general_assistance';
  let requiredSkills: string[] = ['crowd-control'];
  let suggestedResponse = 'Dispatch nearest volunteer unit to verify and report status.';
  let severity: IncidentSeverity = 'medium';
  let urgencyScore = 55;
  let topicSummary = '';
  const matchedKeywords: string[] = [];

  const recordMatch = (label: string) => {
    if (!matchedKeywords.includes(label)) matchedKeywords.push(label);
  };

  if (/fire|smoke|burn|flame|आग|धुआं|धुआँ|ନିଆଁ|ଧୂଆଁ|ଆଗୁନ|আগুন|ধোঁয়া|aag|dhuan/i.test(combined)) {
    category = 'fire_or_smoke';
    severity = 'critical';
    urgencyScore = 96;
    requiredSkills = ['fire-safety', 'evacuation', 'security'];
    suggestedResponse =
      'Reserve Emergency Lane, dispatch fire-safety responder, and clear immediate perimeter.';
    topicSummary = 'Smoke or fire hazard';
    recordMatch('fire/smoke');
  } else if (
    /faint|unconscious|injury|bleed|medical|ambulance|heart|doctor|dizzy|dehydrat|heatstroke|बेहोश|अचेत|चक्कर|डॉक्टर|एम्बुलेंस|चोट|ଅଚେତ|ମୂର୍ଚ୍ଛା|ଡାକ୍ତର|ଆହତ|ଅସୁସ୍ଥ|অজ্ঞান|অচেতন|ডাক্তার|অ্যাম্বুলেন্স|আহত|অসুস্থ|behosh|behoosh/i.test(
      combined
    )
  ) {
    category = 'medical_emergency';
    severity = 'critical';
    urgencyScore = 92;
    requiredSkills = ['medical', 'first-aid', 'triage'];
    suggestedResponse = 'Dispatch Medical Triage team immediately via Emergency Lane.';
    topicSummary = 'Medical or first-aid emergency';
    recordMatch('medical/first-aid');
  } else if (
    /delivery|vendor|truck|van|crate|ration|restock|late.*supply|supply.*late|deliver.*delay|blocked.*truck|गाड़ी|ट्रक|सप्लाई|डिलीवरी|रसद|लेट|देरी|ଡେଲିଭରି|ଗାଡ଼ି|ଟ୍ରକ୍|ସପ୍ଲାଏ|ଯୋଗାଣ|ବିଳମ୍ବ|ডেলিভারি|গাড়ি|ট্রাক|সরবরাহ|দেরি|পৌঁছায়নি/i.test(
      combined
    )
  ) {
    category = 'vendor_delivery_issue';
    severity = 'high';
    urgencyScore = 76;
    requiredSkills = ['volunteer', 'maintenance', 'crowd-control'];
    suggestedResponse =
      'Check Vendor Deliveries queue, verify gate arrival, and reroute delivery along open non-emergency service lanes.';
    topicSummary = 'Vendor delivery delay or logistics issue';
    recordMatch('vendor delivery/supply');
  } else if (
    /water pipe|pipe.*burst|leak|flood|tap|water.*shortage|no water|drinking water|पानी|पाइप|लीक|नल|ପାଣି|ପାଇପ୍|ଫାଟି|পানি|পাইপ|জল|ফেটে|paani|pani|jol/i.test(
      combined
    )
  ) {
    category = 'water_supply_issue';
    severity = 'high';
    urgencyScore = 78;
    requiredSkills = ['maintenance', 'plumbing', 'crowd-control'];
    suggestedResponse =
      'Dispatch maintenance engineer to isolate valve and deploy crowd-control squad to prevent slip congestion.';
    topicSummary = 'Water pipe leak or drinking water issue';
    recordMatch('water/pipe');
  } else if (
    /power|electric|spark|blackout|outage|wire|cable|short circuit|बिजली|करंट|तार|लाइट|ବିଦ୍ୟୁତ|କରେଣ୍ଟ|ତାର|ଲାଇଟ୍|বিদ্যুৎ|কারেন্ট|তার|আলো/i.test(
      combined
    )
  ) {
    category = 'electrical_failure';
    severity = 'high';
    urgencyScore = 80;
    requiredSkills = ['electrical', 'maintenance'];
    suggestedResponse = 'Dispatch electrical maintenance unit and cordon off affected cables.';
    topicSummary = 'Electrical fault or power outage';
    recordMatch('electrical/power');
  } else if (
    /crowd|surge|stampede|jam|bottleneck|choke|overcrowd|rush|queue|भीड़|धक्का|जाम|ଭିଡ଼|ଠେଲାପେଲା|ଜାମ୍|ভিড়|ঠেলাঠেলি|জ্যাম|bheed|bhida|bhir/i.test(
      combined
    )
  ) {
    category = 'crowd_congestion';
    severity = 'high';
    urgencyScore = 82;
    requiredSkills = ['crowd-control', 'barricading'];
    suggestedResponse = 'Send crowd volunteers and guide visitors toward a quieter walkway.';
    topicSummary = 'Heavy crowd buildup or bottleneck';
    recordMatch('crowd surge/queue');
  } else if (
    /security|fight|suspicious|breach|trespass|gate.*lock|unattended|सुरक्षा|झगड़ा|संदिग्ध|ସୁରକ୍ଷା|ଝଗଡ଼ା|ସନ୍ଦେହଜନକ|নিরাপত্তা|ঝগড়া|সন্দেহজনক/i.test(
      combined
    )
  ) {
    category = 'security_concern';
    severity = 'high';
    urgencyScore = 76;
    requiredSkills = ['security', 'crowd-control'];
    suggestedResponse = 'Alert security volunteer and verify gate access.';
    topicSummary = 'Security concern or access incident';
    recordMatch('security/access');
  } else if (
    /lost|missing|child|separated|found boy|found girl|खोया|लापता|बच्चा|ହଜି|ନିଖୋଜ|ପିଲା|হারিয়ে|নিখোঁজ|বাচ্চা/i.test(
      combined
    )
  ) {
    category = 'lost_person';
    severity = 'medium';
    urgencyScore = 65;
    requiredSkills = ['volunteer', 'comms'];
    suggestedResponse = 'Alert Volunteer Hub and share announcement across the plaza.';
    topicSummary = 'Lost person or separated child report';
    recordMatch('lost/missing person');
  } else if (
    /toilet|sanitation|garbage|spill|clean|washroom|गंदगी|शौचालय|सफाई|କଚଡ଼ା|ଶୌଚାଳୟ|ସଫା|আবর্জনা|টয়লেট|পরিষ্কার/i.test(
      combined
    )
  ) {
    category = 'sanitation_issue';
    severity = 'low';
    urgencyScore = 44;
    requiredSkills = ['sanitation'];
    suggestedResponse = 'Send cleanup team to dry and clear the floor.';
    topicSummary = 'Sanitation or spill cleanup needed';
    recordMatch('sanitation/spill');
  } else if (
    /barricade|tent|stage|speaker|screen|broken|collapse|बैरियर|मंच|टूटा|ବ୍ୟାରିକେଡ୍|ଭାଙ୍ଗି|ব্যারিকেড|ভেঙে/i.test(
      combined
    )
  ) {
    category = 'infrastructure_failure';
    severity = 'medium';
    urgencyScore = 64;
    requiredSkills = ['maintenance'];
    suggestedResponse = 'Send maintenance volunteer to check and secure the area.';
    topicSummary = 'Infrastructure or barricade damage';
    recordMatch('barricade/structure');
  }

  // Urgent severity boost cues across EN/HI/OR/BN
  if (
    /urgent|critical|emergency|immediately|severe|critical|तुरंत|जल्दी|आपात|ଜରୁରୀ|ତୁରନ୍ତ|ଶୀଘ୍ର|জরুরি|তাড়াতাড়ি|এখনই|jaldi|taratari/i.test(
      combined
    )
  ) {
    if (severity === 'medium') severity = 'high';
    urgencyScore = Math.min(98, Math.max(urgencyScore, 80));
    recordMatch('urgent');
  }

  // Zone resolution across all 8 venue areas in EN/HI/OR/BN
  let resolvedZoneId = '';
  let locationReference = 'Main Venue Area';
  const zoneMatchers: Array<{ pattern: RegExp; zoneId: string; ref: string }> = [
    {
      pattern:
        /gate\s*a|entry\s*gate|गेट\s*ए|मेन\s*गेट|ଗେଟ୍\s*ଏ|ପ୍ରବେଶ\s*ଦ୍ୱାର|গেট\s*এ|প্রবেশ\s*দ্বার|get\s*a/i,
      zoneId: 'gate-a',
      ref: 'Entry Gate A',
    },
    {
      pattern:
        /gate\s*b|exit\s*gate|गेट\s*बी|निकास\s*गेट|ଗେଟ୍\s*ବି|ପ୍ରସ୍ଥାନ\s*ଦ୍ୱାର|গেট\s*বি|প্রস্থান\s*গেট|get\s*b/i,
      zoneId: 'gate-b',
      ref: 'Exit Gate B',
    },
    {
      pattern:
        /central\s*plaza|plaza|courtyard|सेंट्रल\s*प्लाजा|प्लाजा|चौक|ସେଣ୍ଟ୍ରାଲ\s*ପ୍ଲାଜା|ପ୍ଲାଜା|ସେଣ୍ଟ୍ରାଲ୍\s*ପ୍ଲାଜା|সেন্ট্রাল\s*প্লাজা|প্লাজা|চত্বর/i,
      zoneId: 'central-plaza',
      ref: 'Central Plaza',
    },
    {
      pattern:
        /main\s*stage|stage|podium|मंच|मुख्य\s*मंच|स्टेज|ମଞ୍ଚ|ମୁଖ୍ୟ\s*ମଞ୍ଚ|ଷ୍ଟେଜ୍|মঞ্চ|মূল\s*মঞ্চ|স্টেজ/i,
      zoneId: 'main-stage',
      ref: 'Main Stage',
    },
    {
      pattern:
        /vendor|water\s*dock|food|stalls?|canteen|dock|फूड|कैंटीन|पानी\s*स्टॉल|स्टॉल|ଷ୍ଟଲ୍|ଦୋକାନ|ଖାଦ୍ୟ|ଜଳ\s*ଷ୍ଟଲ୍|স্টল|খাবার|পানির\s*স্টল|ফুড/i,
      zoneId: 'vendor-dock',
      ref: 'Food & Water Stalls',
    },
    {
      pattern:
        /medical|clinic|first\s*aid|hospital|ambulance\s*bay|मेडिकल|चिकित्सा|अस्पताल|फर्स्ट\s*एड|ଡାକ୍ତରୀ|ମେଡିକାଲ୍|ଚିକିତ୍ସା|চিকিৎসা|মেডিকেল|হাসপাতাল|ফার্স্ট\s*এইড/i,
      zoneId: 'medical-station',
      ref: 'Medical Tent',
    },
    {
      pattern:
        /volunteer|control\s*point|hub|helpdesk|स्वयंसेवक|वॉलंटियर|हब|ସ୍ୱେଚ୍ଛାସେବୀ|ଭଲ୍ୟୁଣ୍ଟିୟର|ହବ୍|স্বেচ্ছাসেবক|ভলান্টিয়ার|হাব/i,
      zoneId: 'volunteer-cp',
      ref: 'Volunteer Hub',
    },
    {
      pattern:
        /emergency\s*corridor|emergency\s*lane|ambulance\s*lane|corridor|आपातकालीन\s*गलियारा|इमरजेंसी\s*लेन|ଜରୁରୀ\s*କରିଡର|ଜରୁରୀକାଳୀନ\s*ରାସ୍ତା|জরুরি\s*করিডোর|ইমার্জেন্সি\s*লেন/i,
      zoneId: 'emergency-corridor',
      ref: 'Emergency Lane',
    },
  ];

  for (const m of zoneMatchers) {
    if (m.pattern.test(combined)) {
      const exists = params.zones.find((z) => z.id === m.zoneId);
      if (exists) {
        resolvedZoneId = exists.id;
        locationReference = exists.name;
        recordMatch(exists.shortCode);
        break;
      }
    }
  }

  let englishTranslation = originalMessage;
  if (isAudioWithoutText) {
    englishTranslation =
      'Audio transcription unavailable offline — please add a short text note.';
  } else if (detectedLanguage !== 'en') {
    const known = KNOWN_TRANSLATIONS.find((item) => item.match.test(originalMessage));
    if (known) {
      englishTranslation = known.english;
    } else if (topicSummary || resolvedZoneId) {
      const kwPart = matchedKeywords.length > 0 ? `Keywords: ${matchedKeywords.join(', ')}. ` : '';
      englishTranslation = `Offline ${LANG_LABEL[detectedLanguage]} report summary: ${
        topicSummary || 'Operational issue reported'
      } at ${locationReference}. ${kwPart}Auto-translation unavailable offline; verify original text.`;
    } else {
      englishTranslation = `Auto-translation unavailable offline (${LANG_LABEL[detectedLanguage]} text preserved). Coordinator review required.`;
    }
  }

  const missingInformation: string[] = [];
  const reviewReasons: string[] = [];

  if (isAudioWithoutText) {
    missingInformation.push('Audio clip was not transcribed because server AI is offline.');
    reviewReasons.push('Offline audio clip requires transcription or manual text note');
  }
  if (!resolvedZoneId) {
    resolvedZoneId = params.zones[0]?.id ?? 'central-plaza';
    missingInformation.push('Specific venue zone or landmark was not identified in the report.');
    reviewReasons.push('Ambiguous location — defaulted to primary zone pending coordinator confirmation');
  }
  if (category === 'general_assistance') {
    reviewReasons.push('General or uncategorized incident type requires coordinator triage');
  }
  if (severity === 'critical') {
    reviewReasons.push('Critical severity incident requires mandatory human verification');
  }
  if (originalMessage.length < 15) {
    missingInformation.push('Report description is brief; additional context recommended.');
    reviewReasons.push('Low-context report requires human review');
  }

  const confidence = isAudioWithoutText
    ? 0.35
    : reviewReasons.length === 0
    ? 0.88
    : resolvedZoneId && category !== 'general_assistance'
    ? 0.72
    : 0.48;

  if (confidence < 0.75 && !reviewReasons.some((r) => r.includes('confidence'))) {
    reviewReasons.push('Moderate extraction confidence below 75% threshold');
  }

  return {
    originalMessage,
    detectedLanguage,
    transcription: params.isVoiceSimulated && !isAudioWithoutText ? originalMessage : undefined,
    englishTranslation,
    category,
    locationReference,
    resolvedZoneId,
    severity,
    urgencyScore,
    confidence,
    requiredSkills,
    suggestedResponse,
    relevantEvidence: isAudioWithoutText
      ? 'Audio clip queued offline without server speech transcription'
      : `Extracted keywords from ${LANG_LABEL[detectedLanguage]} report (${originalMessage.slice(0, 72)}${originalMessage.length > 72 ? '...' : ''})`,
    missingInformation,
    requiresHumanReview: reviewReasons.length > 0,
    reviewReasons,
    aiSource: 'local-fallback',
    modelUsed: 'local-fallback',
  };
}
