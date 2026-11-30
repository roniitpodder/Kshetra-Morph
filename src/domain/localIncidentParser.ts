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
}

export function detectLanguageFromText(text: string, hint: SupportedLanguage = 'auto'): LanguageCode {
  if (hint !== 'auto') return hint;
  if (/[\u0B00-\u0B7F]/.test(text)) return 'or'; // Odia Unicode block
  if (/[\u0980-\u09FF]/.test(text)) return 'bn'; // Bengali Unicode block
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Devanagari Unicode block

  const lower = text.toLowerCase();
  // Romanized Hindi heuristics
  if (/\b(bheed|paani|pani|phat|madad|bhejo|jaldi|aag|behoosh|kripaya|ke paas|gayi|badh rahi)\b/.test(lower)) {
    return 'hi';
  }
  // Romanized Odia heuristics
  if (/\b(bhida|phati|sahayata|pathantu|pakha|pakhare|doya)\b/.test(lower)) {
    return 'or';
  }
  // Romanized Bengali heuristics
  if (/\b(bhir|jol|fete|sahajyo|pathan|onugroho|taratari|kache)\b/.test(lower)) {
    return 'bn';
  }
  return 'en';
}

const KNOWN_TRANSLATIONS: Array<{ match: RegExp; english: string }> = [
  {
    match: /गेट ए|पानी की पाइप|गେଟ୍ ଏ|ପାଣି ପାଇପ୍|গেট এ|পানির পাইপ|paani.*pipe|pani.*pipe|jol.*pipe/i,
    english:
      'A water pipe has burst near Gate A, and the crowd is increasing. Please send maintenance and crowd-control support.',
  },
  {
    match: /बेहोश|चक्कर|ଅଚେତ|ମୂର୍ଚ୍ଛା|অজ্ঞান|behosh|medical|faint/i,
    english: 'An attendee has fainted and requires urgent first-aid medical support.',
  },
  {
    match: /आग|धुआं|ନିଆଁ|ଧୂଆଁ|আগুন|ধোঁয়া|aag|dhuan/i,
    english: 'Smoke or fire hazard reported in the venue; urgent safety response requested.',
  },
  {
    match: /भीड़|ଭିଡ଼|ভিড়|bheed|bhida|bhir/i,
    english: 'Crowd density is rising rapidly and requires volunteer crowd-control support.',
  },
];

export function parseIncidentLocally(params: {
  text: string;
  preferredLanguage?: SupportedLanguage;
  zones: VenueZone[];
  isVoiceSimulated?: boolean;
}): ParsedIncidentResult {
  const originalMessage = params.text.trim();
  const detectedLanguage = detectLanguageFromText(originalMessage, params.preferredLanguage ?? 'auto');
  const lower = originalMessage.toLowerCase();

  let englishTranslation = originalMessage;
  if (detectedLanguage !== 'en') {
    const known = KNOWN_TRANSLATIONS.find((item) => item.match.test(originalMessage));
    if (known) {
      englishTranslation = known.english;
    } else {
      englishTranslation = `[Local ${detectedLanguage.toUpperCase()} translation pending review]: ${originalMessage}`;
    }
  }

  const combined = `${originalMessage} ${englishTranslation}`.toLowerCase();

  // Category & Skills extraction
  let category: IncidentCategory = 'general_assistance';
  let requiredSkills: string[] = ['crowd-control'];
  let suggestedResponse = 'Dispatch nearest volunteer unit to verify and report status.';
  let severity: IncidentSeverity = 'medium';
  let urgencyScore = 55;

  if (/fire|smoke|burn|आग|धुआं|ନିଆଁ|ଆଗୁନ|আগুন|ধোঁয়া/.test(combined)) {
    category = 'fire_or_smoke';
    severity = 'critical';
    urgencyScore = 96;
    requiredSkills = ['fire-safety', 'evacuation', 'security'];
    suggestedResponse = 'Reserve Emergency Corridor, dispatch fire-safety responder and evacuate immediate perimeter.';
  } else if (/faint|unconscious|injury|bleed|medical|ambulance|heart|doctor|बेहोश|अचेत|ଅଚେତ|অজ্ঞান/.test(combined)) {
    category = 'medical_emergency';
    severity = 'critical';
    urgencyScore = 92;
    requiredSkills = ['medical', 'first-aid', 'triage'];
    suggestedResponse = 'Dispatch Medical Triage team immediately via Emergency Corridor.';
  } else if (/water pipe|pipe.*burst|leak|flood|पानी|पाइप|ପାଣି|ପାଇପ୍|পানি|পাইপ|paani|pani|jol/.test(combined)) {
    category = 'water_supply_issue';
    severity = 'high';
    urgencyScore = 78;
    requiredSkills = ['maintenance', 'plumbing', 'crowd-control'];
    suggestedResponse = 'Dispatch maintenance engineer to isolate valve and deploy crowd-control squad to prevent slip congestion.';
  } else if (/power|electric|spark|blackout|outage|wire|cable/.test(combined)) {
    category = 'electrical_failure';
    severity = 'high';
    urgencyScore = 80;
    requiredSkills = ['electrical', 'maintenance'];
    suggestedResponse = 'Dispatch electrical maintenance unit and cordon off affected cables.';
  } else if (/crowd|surge|stampede|jam|bottleneck|choke|भीड़|ଭିଡ଼|ভিড়|bheed|bhida|bhir/.test(combined)) {
    category = 'crowd_congestion';
    severity = 'high';
    urgencyScore = 82;
    requiredSkills = ['crowd-control', 'barricading'];
    suggestedResponse = 'Send crowd volunteers and guide visitors toward a quieter walkway.';
  } else if (/security|fight|suspicious|breach|trespass|gate/.test(combined)) {
    category = 'security_concern';
    severity = 'high';
    urgencyScore = 76;
    requiredSkills = ['security', 'crowd-control'];
    suggestedResponse = 'Alert security volunteer and check gate access.';
  } else if (/lost|missing|child|separated/.test(combined)) {
    category = 'lost_person';
    severity = 'medium';
    urgencyScore = 65;
    requiredSkills = ['volunteer', 'comms'];
    suggestedResponse = 'Alert Volunteer Hub and share announcement across the plaza.';
  } else if (/toilet|sanitation|garbage|spill|clean/.test(combined)) {
    category = 'sanitation_issue';
    severity = 'low';
    urgencyScore = 40;
    requiredSkills = ['sanitation'];
    suggestedResponse = 'Send cleanup team to dry and clear the floor.';
  } else if (/barricade|tent|stage|speaker|screen|broken/.test(combined)) {
    category = 'infrastructure_failure';
    severity = 'medium';
    urgencyScore = 62;
    requiredSkills = ['maintenance'];
    suggestedResponse = 'Send maintenance volunteer to check and secure the area.';
  }

  // Zone resolution
  let resolvedZoneId = '';
  let locationReference = 'Main Venue Area';
  const zoneMatchers: Array<{ pattern: RegExp; zoneId: string; ref: string }> = [
    { pattern: /gate\s*a|गेट\s*ए|ଗେଟ୍\s*ଏ|গেট\s*এ/i, zoneId: 'gate-a', ref: 'Entry Gate A' },
    { pattern: /gate\s*b|गेट\s*बी|ଗେଟ୍\s*ବି|গেট\s*বি/i, zoneId: 'gate-b', ref: 'Exit Gate B' },
    { pattern: /central\s*plaza|plaza|सेंट्रल|चौक|ପ୍ଲାଜା|প্লাজা/i, zoneId: 'central-plaza', ref: 'Central Plaza' },
    { pattern: /main\s*stage|stage|मंच|स्टेज|ମଞ୍ଚ|মঞ্চ/i, zoneId: 'main-stage', ref: 'Main Stage' },
    { pattern: /vendor|water\s*dock|food|stalls?|dock|कैंटीन|जल|ଦୋକାନ/i, zoneId: 'vendor-dock', ref: 'Food & Water Stalls' },
    { pattern: /medical|clinic|first\s*aid|चिकित्सा|ଡାକ୍ତରୀ/i, zoneId: 'medical-station', ref: 'Medical Tent' },
    { pattern: /volunteer|control\s*point|hub|स्वयंसेवक/i, zoneId: 'volunteer-cp', ref: 'Volunteer Hub' },
    { pattern: /emergency\s*corridor|emergency\s*lane|corridor|आपातकालीन/i, zoneId: 'emergency-corridor', ref: 'Emergency Lane' },
  ];

  for (const m of zoneMatchers) {
    if (m.pattern.test(combined)) {
      const exists = params.zones.find((z) => z.id === m.zoneId);
      if (exists) {
        resolvedZoneId = exists.id;
        locationReference = exists.name;
        break;
      }
    }
  }

  const missingInformation: string[] = [];
  const reviewReasons: string[] = [];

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

  const confidence =
    reviewReasons.length === 0 ? 0.88 : resolvedZoneId && category !== 'general_assistance' ? 0.72 : 0.48;

  if (confidence < 0.75 && !reviewReasons.some((r) => r.includes('confidence'))) {
    reviewReasons.push('Moderate extraction confidence below 75% threshold');
  }

  return {
    originalMessage,
    detectedLanguage,
    transcription: params.isVoiceSimulated ? originalMessage : undefined,
    englishTranslation,
    category,
    locationReference,
    resolvedZoneId,
    severity,
    urgencyScore,
    confidence,
    requiredSkills,
    suggestedResponse,
    relevantEvidence: `Extracted keywords from ${detectedLanguage.toUpperCase()} field report (${originalMessage.slice(0, 72)}${originalMessage.length > 72 ? '...' : ''})`,
    missingInformation,
    requiresHumanReview: reviewReasons.length > 0,
    reviewReasons,
    aiSource: 'local-fallback',
  };
}
