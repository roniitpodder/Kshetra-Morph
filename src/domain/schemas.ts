import { z } from 'zod';

export const safeIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Identifier may only contain letters, numbers, underscores, and hyphens');

export const languageCodeSchema = z.enum(['en', 'hi', 'or', 'bn', 'unknown']);
export const supportedLanguageSchema = z.enum(['auto', 'en', 'hi', 'or', 'bn']);

export const incidentCategorySchema = z.enum([
  'medical_emergency',
  'crowd_congestion',
  'infrastructure_failure',
  'water_supply_issue',
  'vendor_delivery_issue',
  'fire_or_smoke',
  'security_concern',
  'lost_person',
  'electrical_failure',
  'sanitation_issue',
  'general_assistance',
]);

export const incidentSeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);

export const incidentStatusSchema = z.enum([
  'reported',
  'triaged',
  'assigned',
  'acknowledged',
  'en_route',
  'on_scene',
  'resolved',
  'closed',
  'cancelled',
]);

export const ingestReportRequestSchema = z
  .object({
    eventId: safeIdSchema,
    text: z.string().trim().max(2000).optional().default(''),
    preferredLanguage: supportedLanguageSchema.default('auto'),
    channel: z
      .enum([
        'manual_text',
        'voice_note',
        'photo_report',
        'volunteer_pwa',
        'whatsapp_virtual',
        'sms_virtual',
      ])
      .default('manual_text'),
    imageBase64: z.string().max(1_500_000).optional(),
    imageMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
    // Base64 of ~2MB audio file (~2,750,000 chars)
    audioBase64: z.string().max(2_750_000).optional(),
    audioMimeType: z
      .enum(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mp3'])
      .optional(),
    senderName: z.string().trim().min(1).max(100).default('Field Reporter'),
  })
  .refine(
    (data) => {
      const hasText = typeof data.text === 'string' && data.text.trim().length >= 2;
      const hasAudio = Boolean(data.audioBase64 && data.audioBase64.length >= 16 && data.audioMimeType);
      return hasText || hasAudio;
    },
    {
      message: 'Provide report text (at least 2 characters) or a valid audio recording with audioMimeType.',
    }
  );

export const structuredIngestionOutputSchema = z.object({
  originalMessage: z.string().min(1).max(2000),
  detectedLanguage: languageCodeSchema,
  transcription: z.string().max(2000).optional(),
  englishTranslation: z.string().min(1).max(2000),
  category: incidentCategorySchema,
  locationReference: z.string().min(1).max(200),
  resolvedZoneId: z.string().min(1).max(128),
  severity: incidentSeveritySchema,
  urgencyScore: z.number().min(1).max(100),
  confidence: z.number().min(0).max(1),
  requiredSkills: z.array(z.string().max(64)).max(8),
  suggestedResponse: z.string().min(1).max(500),
  relevantEvidence: z.string().min(1).max(500),
  missingInformation: z.array(z.string().max(160)).max(6),
  requiresHumanReview: z.boolean(),
  reviewReasons: z.array(z.string().max(160)).max(6),
  modelUsed: z.string().max(120).optional(),
});

export const vendorDeliveryStatusSchema = z.enum([
  'scheduled',
  'dispatched',
  'at_gate',
  'unloading',
  'delivered',
  'delayed',
  'rejected',
]);

export const vendorDeliveryUpdateSchema = z.object({
  eventId: safeIdSchema,
  deliveryId: safeIdSchema,
  status: vendorDeliveryStatusSchema,
  note: z.string().trim().max(400).optional(),
});

export const createEventSchema = z.object({
  name: z.string().trim().min(3, 'Event name must be at least 3 characters').max(160),
  eventType: z.enum([
    'University Convocation & Festival',
    'Rath Yatra & Religious Gathering',
    'Government & Institutional Summit',
    'Sports Event & Marathon',
    'Concert & Cultural Festival',
    'Exhibition & Conference',
  ]),
  venueName: z.string().trim().min(3, 'Venue name must be at least 3 characters').max(160),
  city: z.string().trim().min(2).max(80),
  dateLabel: z.string().trim().min(3).max(80),
  warningThresholdPct: z.number().min(30).max(90).default(60),
  interventionThresholdPct: z.number().min(50).max(98).default(75),
});

export const zoneOccupancyUpdateSchema = z.object({
  zoneId: safeIdSchema,
  occupants: z.number().int().min(0).max(100000),
  source: z.enum([
    'synthetic_simulation',
    'manual_gate_counter',
    'qr_ticket_scan',
    'volunteer_headcount',
    'manual_update',
    'external_sensor_adapter',
    'cctv_future_adapter',
  ]),
});

export const snapshotExportSchema = z.object({
  schemaVersion: z.string().min(1),
  exportedAtIso: z.string().min(1),
  eventId: safeIdSchema,
  recordCounts: z.record(z.string(), z.number().int().min(0)),
  checksumSha256: z.string().min(32).max(128),
  bundle: z.object({
    event: z.object({ id: safeIdSchema, name: z.string() }).passthrough(),
    zones: z.array(z.unknown()),
    routes: z.array(z.unknown()),
    incidents: z.array(z.unknown()),
    responders: z.array(z.unknown()),
    auditEvents: z.array(z.unknown()),
  }).passthrough(),
});

export const authEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  displayName: z.string().trim().min(2).max(100).optional(),
});

export const counterfactualScenarioSchema = z.object({
  id: safeIdSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(400).default(''),
  gateBOpenEarlyMin: z.number().min(0).max(30),
  gateAArrivalMultiplier: z.number().min(0.2).max(3.0),
  extraWalkableRouteOpen: z.boolean(),
  responderDispatchEarlySec: z.number().min(0).max(180),
  additionalVolunteers: z.number().int().min(0).max(20),
  interventionAccepted: z.boolean(),
  corridorBlocked: z.boolean(),
  upstreamRegulationEnabled: z.boolean().optional(),
  compareExitRegulation: z.boolean().optional(),
});

export const counterfactualRunRequestSchema = z.object({
  eventId: safeIdSchema.optional(),
  horizonMinutes: z.number().int().min(5).max(30).default(15),
  scenario: counterfactualScenarioSchema.optional(),
});

export const auditVerifyRequestSchema = z.object({
  eventId: safeIdSchema.optional(),
  auditEvents: z.array(z.any()).max(2000).optional(),
});

export const auditAppendRequestSchema = z
  .object({
    eventId: safeIdSchema,
    action: z.string().trim().min(2, 'Audit action must be at least 2 characters').max(100),
    entityType: z.string().trim().min(1, 'Entity type is required').max(64),
    entityId: z.string().trim().min(1, 'Entity ID is required').max(128),
    previousState: z.string().max(400),
    newState: z.string().max(400),
    actorRole: z.enum(['coordinator', 'volunteer', 'viewer']).optional(),
  })
  .strict();

