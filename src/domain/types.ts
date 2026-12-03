export type UserRole = 'coordinator' | 'volunteer' | 'viewer';

export type OperatingMode =
  | 'connected'
  | 'simulation'
  | 'demo'
  | 'offline'
  | 'syncing'
  | 'degraded';

export type SupportedLanguage = 'auto' | 'en' | 'hi' | 'or' | 'bn';
export type LanguageCode = 'en' | 'hi' | 'or' | 'bn' | 'unknown';

export type IncidentCategory =
  | 'medical_emergency'
  | 'crowd_congestion'
  | 'infrastructure_failure'
  | 'water_supply_issue'
  | 'vendor_delivery_issue'
  | 'fire_or_smoke'
  | 'security_concern'
  | 'lost_person'
  | 'electrical_failure'
  | 'sanitation_issue'
  | 'general_assistance';

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';

export type IncidentStatus =
  | 'reported'
  | 'triaged'
  | 'assigned'
  | 'acknowledged'
  | 'en_route'
  | 'on_scene'
  | 'resolved'
  | 'closed'
  | 'cancelled';

export type RouteCategory = 'walkable' | 'service' | 'emergency_only';
export type RouteStatus = 'open' | 'restricted' | 'blocked';
export type AgentCategory = 'attendee' | 'responder' | 'vendor';

export type OccupancyDataSource =
  | 'synthetic_simulation'
  | 'manual_gate_counter'
  | 'qr_ticket_scan'
  | 'volunteer_headcount'
  | 'manual_update'
  | 'external_sensor_adapter'
  | 'cctv_future_adapter';

export type DataQuality = 'high' | 'moderate' | 'stale' | 'insufficient';

export type ResponderAvailability =
  | 'available'
  | 'assigned'
  | 'en_route'
  | 'on_scene'
  | 'offline';

export type InterventionStatus =
  | 'proposed'
  | 'approved'
  | 'modified'
  | 'rejected'
  | 'cancelled'
  | 'completed'
  | 'emergency_stopped';

export type BountyStatus =
  | 'idle'
  | 'proposed'
  | 'offered'
  | 'accepted'
  | 'en_route'
  | 'delivered'
  | 'verified';

export interface UserSession {
  uid: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  isDemo: boolean;
  assignedZoneId?: string;
  preferredLanguage: Exclude<SupportedLanguage, 'auto'>;
}

export interface Point2D {
  x: number;
  z: number;
}

export type ExitCongestionRisk = 'normal' | 'elevated' | 'high' | 'critical';
export type UpstreamRegulationStatus = 'normal' | 'metering' | 'suspended' | 'restoring';

export interface VenueZone {
  id: string;
  eventId: string;
  name: string;
  shortCode: string;
  kind: 'gate' | 'plaza' | 'stage' | 'medical' | 'vendor' | 'volunteer' | 'corridor';
  center: Point2D;
  size: { width: number; depth: number };
  polygon: Point2D[];
  usableAreaSqm: number;
  configuredCapacity: number;
  currentOccupants: number;
  occupancyPercentage: number;
  densityPerSqm: number;
  entryRatePerMin: number;
  exitRatePerMin: number;
  isGate?: boolean;
  allowsEntry?: boolean;
  gateOpen?: boolean;
  manualGateClosed?: boolean;
  autoEntrySuspended?: boolean;
  incidentRestricted?: boolean;
  restrictionOverridden?: boolean;
  stageEntryClosed?: boolean;
  stageEvacuating?: boolean;
  stallsRelocated?: boolean;
  assignedVolunteerIds: string[];
  activeIncidentIds: string[];
  dataSource: OccupancyDataSource;
  lastUpdatedIso: string;
  dataQuality: DataQuality;
  operationalRestrictions: string[];
  externalWaitingQueue?: number;
  arrivalRemainder?: number;
  departureRemainder?: number;
  traversalBuckets?: number[];
  traversalRemainderSec?: number;
  lastStepDepartures?: number;
  rollingExitThroughputPerMin?: number;
  throughputHistory?: { dtMin: number; departed: number }[];
  cumulativeDepartedCount?: number;
  incomingInternalFlowPerMin?: number;
  upstreamWaitingQueue?: number;
  prevUpstreamWaitingQueue?: number;
  queueGrowthPerMin?: number;
  throughputUtilizationPct?: number;
  congestionRisk?: ExitCongestionRisk;
  congestionReasons?: string[];
  estimatedQueueClearanceMin?: number | null;
  upstreamReleaseRatePct?: number;
  regulationStatus?: UpstreamRegulationStatus;
  exitCongestionWasActive?: boolean;
  exitCongestionCleared?: boolean;
  /** Demonstration forecast metrics computed by the simulation engine */
  forecast5mOccupants: number | null;
  forecast5mPercentage: number | null;
  estimatedThresholdCrossMin: number | null;
  forecastConfidence: DataQuality;
  forecastRationale: string;
}

export interface VenueRoute {
  id: string;
  eventId: string;
  name: string;
  fromZoneId: string;
  toZoneId: string;
  waypoints: Point2D[];
  lengthMeters: number;
  capacityPerMin: number;
  bidirectional: boolean;
  currentUtilizationPct: number;
  requestedFlowPerMin?: number;
  transferredFlowPerMin?: number;
  waitingQueue?: number;
  flowResidual?: number;
  category: RouteCategory;
  status: RouteStatus;
  allowedAgentCategories: AgentCategory[];
  accessibilityRestrictions: string[];
  emergencyReserved: boolean;
}

export interface CrowdAgent {
  id: string;
  category: AgentCategory;
  zoneId: string;
  targetZoneId: string;
  routeId: string | null;
  progress: number; // 0..1 along route
  position: Point2D;
  representedCount: number; // e.g., 1 visual particle = 12 attendees
  evacuating?: boolean;
}

export interface MovementEvent {
  sourceZoneId: string;
  destinationZoneId: string;
  routeId: string | null;
  transferredCount: number;
  category: 'external_arrival' | 'internal_transfer' | 'external_departure';
}

export interface RecordedOperatorAction {
  id: string;
  simTimeSec: number;
  timestampIso: string;
  action:
    | 'GATE_OPENED'
    | 'GATE_CLOSED'
    | 'STAGE_ENTRY_STOPPED'
    | 'STAGE_ENTRY_OPENED'
    | 'STAGE_EVACUATION_STARTED'
    | 'STAGE_EVACUATION_STOPPED'
    | 'INTERVENTION_APPROVED'
    | 'ROUTE_BLOCKED'
    | 'ROUTE_OPENED'
    | 'STALLS_RELOCATED';
  zoneId?: string;
  routeId?: string;
}

export interface OccupancyReading {
  id: string;
  zoneId: string;
  timestampIso: string;
  occupants: number;
  source: OccupancyDataSource;
  quality: DataQuality;
}

export interface FieldMessage {
  id: string;
  eventId: string;
  channel: 'manual_text' | 'voice_note' | 'photo_report' | 'volunteer_pwa' | 'whatsapp_virtual' | 'sms_virtual';
  originalText: string;
  detectedLanguage: LanguageCode;
  transcription?: string;
  transcriptionSource?: 'gemini' | 'browser_speech' | 'simulated_sample' | 'pending_offline';
  translatedText: string;
  attachmentName?: string;
  senderName: string;
  senderUid: string;
  createdAtIso: string;
  aiSource: 'gemini' | 'local-fallback';
  modelUsed?: string;
  pendingTranscription?: boolean;
  confidence: number;
}

export interface IncidentStatusHistoryEntry {
  status: IncidentStatus;
  timestampIso: string;
  actorId: string;
  actorRole: UserRole | 'system';
  note?: string;
}

export interface Incident {
  id: string;
  eventId: string;
  title: string;
  originalMessage: string;
  translatedMessage: string;
  detectedLanguage: LanguageCode;
  transcription?: string;
  category: IncidentCategory;
  locationReference: string;
  zoneId: string;
  coordinates: Point2D;
  severity: IncidentSeverity;
  urgencyScore: number; // 1..100
  confidence: number; // 0..1
  requiredSkills: string[];
  suggestedResponse: string;
  evidenceSummary: string;
  missingInformation: string[];
  requiresHumanReview: boolean;
  reviewReasons: string[];
  aiSource: 'gemini' | 'local-fallback';
  modelUsed?: string;
  linkedVendorDeliveryId?: string;
  status: IncidentStatus;
  assignedResponderId?: string;
  assignmentId?: string;
  slaDeadlineMs?: number;
  slaBreached: boolean;
  acknowledgedAtIso?: string;
  resolvedAtIso?: string;
  resolutionNotes?: string;
  duplicateOfIncidentId?: string;
  notes: string[];
  reportedByUid: string;
  createdAtIso: string;
  updatedAtIso: string;
  history: IncidentStatusHistoryEntry[];
}

export interface Responder {
  id: string;
  eventId: string;
  name: string;
  roleTitle: string;
  skills: string[];
  availability: ResponderAvailability;
  currentZoneId: string;
  position: Point2D;
  targetPosition?: Point2D;
  walkPath?: Point2D[];
  walkWaypointIdx?: number;
  targetIncidentId?: string;
  activeWorkload: number;
  assignedUid?: string;
  phoneMasked: string;
  completedCount: number;
}

export interface ResponderRecommendation {
  responderId: string;
  responderName: string;
  score: number;
  estimatedTravelTimeSec: number;
  routeZoneIds: string[];
  routeAccessible: boolean;
  rationale: string;
}

export interface Assignment {
  id: string;
  eventId: string;
  incidentId: string;
  responderId: string;
  assignedUid?: string;
  status: 'assigned' | 'acknowledged' | 'en_route' | 'on_scene' | 'resolved' | 'cancelled';
  assignedAtIso: string;
  slaDeadlineMs: number;
  acknowledgedAtIso?: string;
  resolvedAtIso?: string;
  acknowledgmentDurationSec?: number;
  resolutionDurationSec?: number;
}

export interface Intervention {
  id: string;
  eventId: string;
  zoneId: string;
  zoneName: string;
  type:
    | 'led_reroute'
    | 'pa_guidance'
    | 'open_alternate_gate'
    | 'regulate_arrivals'
    | 'dispatch_volunteers'
    | 'dispatch_vendors';
  triggeringEvidence: string;
  currentOccupancyPct: number;
  forecastOccupancyPct: number;
  recommendedAction: string;
  estimatedImpact: string;
  confidence: number;
  assumptions: string[];
  targetZoneId?: string;
  targetZoneOccupancyPct?: number;
  routeCapacityNote: string;
  safetyChecks: string[];
  implementationDurationSec: number;
  status: InterventionStatus;
  actuationProgressPct: number; // 0..100 over 60s
  actuationStartedAtMs?: number;
  cooldownUntilMs?: number;
  approvedByUid?: string;
  approvedByLabel?: string;
  isSimulatedJudgeApproval?: boolean;
  ledMessage: string;
  paAnnouncementText: string;
  outcomeNote?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface LEDDisplayState {
  id: string;
  zoneId: string;
  label: string;
  message: string;
  tone: 'emerald' | 'amber' | 'cyan' | 'crimson';
  isIncidentAlert?: boolean;
  isCustomNotice?: boolean;
  updatedAtIso: string;
  sourceInterventionId?: string;
}

export interface PAAnnouncement {
  id: string;
  zoneId: string;
  language: LanguageCode;
  englishCaption: string;
  originalCaption: string;
  timestampIso: string;
  isVirtual: true;
}

export interface ResourceUnit {
  id: string;
  eventId: string;
  name: string;
  category:
    | 'water_vendor'
    | 'food_vendor'
    | 'first_aid'
    | 'sanitation_team'
    | 'maintenance_staff'
    | 'crowd_volunteer'
    | 'barricades'
    | 'emergency_supplies';
  currentZoneId: string;
  targetZoneId?: string;
  position: Point2D;
  availability: 'available' | 'dispatched' | 'on_site' | 'depleted';
  availableQuantity: number;
  unitLabel: string;
  assignedServiceZoneId: string;
  workload: number;
  bountyStatus: BountyStatus;
  proposedBountyInr: number;
  isSimulatedPayment: true;
  estimatedArrivalSec?: number;
  routeNote?: string;
  completionEvidence?: string;
  taskHistory: { timestampIso: string; action: string; zoneId: string; bountyInr: number }[];
}

export interface BountyLedgerEntry {
  id: string;
  eventId: string;
  resourceId: string;
  resourceName: string;
  destinationZoneId: string;
  amountInr: number;
  status: BountyStatus;
  timestampIso: string;
  note: string;
  isSimulated: true;
}

export type VendorDeliveryStatus =
  | 'scheduled'
  | 'dispatched'
  | 'at_gate'
  | 'unloading'
  | 'delivered'
  | 'delayed'
  | 'rejected';

export type VendorDeliveryCategory =
  | 'water'
  | 'medical'
  | 'food'
  | 'av_power'
  | 'sanitation';

export interface VendorDelivery {
  id: string;
  eventId: string;
  vendorName: string;
  itemSummary: string;
  category: VendorDeliveryCategory;
  quantityLabel: string;
  originZoneId: string;
  destinationZoneId: string;
  assignedRouteIds: string[];
  routeZoneIds: string[];
  scheduledArrivalIso: string;
  actualArrivalIso?: string;
  status: VendorDeliveryStatus;
  delayReason?: string;
  etaMinutes: number;
  receivedBy?: string;
  evidenceNote?: string;
  linkedReadinessItemId?: string;
  updatedAtIso: string;
}

export interface SimulationSnapshot {
  id: string;
  eventId: string;
  simTimeSec: number;
  timestampIso: string;
  seed: number;
  surgeLevel: number; // 0..100
  zoneOccupancies: Record<string, { occupants: number; occupancyPct: number; densityPerSqm: number }>;
  totalOccupants: number;
  blockedRouteIds: string[];
  activeInterventionZoneIds: string[];
}

export interface CounterfactualScenario {
  id: string;
  name: string;
  description: string;
  gateBOpenEarlyMin: number; // 0..15
  gateAArrivalMultiplier: number; // 0.5..1.6
  extraWalkableRouteOpen: boolean;
  responderDispatchEarlySec: number; // 0..60
  additionalVolunteers: number; // 0..10
  interventionAccepted: boolean;
  corridorBlocked: boolean;
  upstreamRegulationEnabled?: boolean;
  compareExitRegulation?: boolean;
}

export interface CounterfactualTimePoint {
  minute: number;
  baselineCentralPct: number;
  alternativeCentralPct: number;
  baselineTotalOccupants: number;
  alternativeTotalOccupants: number;
  baselineExitPct?: number;
  alternativeExitPct?: number;
  baselineExitQueue?: number;
  alternativeExitQueue?: number;
}

export interface CounterfactualComparison {
  scenarioId: string;
  scenarioName: string;
  seed: number;
  baselinePeakOccupancyPct: number;
  alternativePeakOccupancyPct: number;
  peakOccupancyDeltaPct: number;
  baselinePeakDensity: number;
  alternativePeakDensity: number;
  baselineTimeAboveThresholdMin: number;
  alternativeTimeAboveThresholdMin: number;
  thresholdTimeDeltaPct: number;
  baselineEmergencyAccessible: boolean;
  alternativeEmergencyAccessible: boolean;
  baselineAckTimeSec: number;
  alternativeAckTimeSec: number;
  baselineResourceArrivalSec: number;
  alternativeResourceArrivalSec: number;
  baselineTotalDeparted?: number;
  alternativeTotalDeparted?: number;
  baselinePeakWaitingQueue?: number;
  alternativePeakWaitingQueue?: number;
  baselinePeakExitOccupancyPct?: number;
  alternativePeakExitOccupancyPct?: number;
  baselinePeakExitQueue?: number;
  alternativePeakExitQueue?: number;
  baselineExitThresholdMin?: number;
  alternativeExitThresholdMin?: number;
  baselineEvacuationDurationMin?: number | null;
  alternativeEvacuationDurationMin?: number | null;
  baselinePeakPlazaOccupancyPct?: number;
  alternativePeakPlazaOccupancyPct?: number;
  usedRecordedActionsCount?: number;
  timeline: CounterfactualTimePoint[];
  disclaimer: string;
}

export interface AuditEvent {
  id: string;
  sequence: number;
  eventId: string;
  timestampIso: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  entityType: string;
  entityId: string;
  previousState: string;
  newState: string;
  prevHash: string;
  hash: string;
}

export interface EventScheduleItem {
  id: string;
  timeLabel: string;
  title: string;
  zoneId: string;
  expectedAttendance: number;
  status: 'upcoming' | 'active' | 'completed';
}

export interface ReadinessChecklistItem {
  id: string;
  category: 'infrastructure' | 'medical' | 'comms' | 'security' | 'volunteers';
  title: string;
  owner: string;
  completed: boolean;
  updatedAtIso: string;
}

export interface EmergencyContact {
  id: string;
  role: string;
  name: string;
  channel: string;
  zoneScope: string;
}

export interface OperationalEvent {
  id: string;
  name: string;
  eventType:
    | 'University Convocation & Festival'
    | 'Rath Yatra & Religious Gathering'
    | 'Government & Institutional Summit'
    | 'Sports Event & Marathon'
    | 'Concert & Cultural Festival'
    | 'Exhibition & Conference';
  venueName: string;
  city: string;
  dateLabel: string;
  status: 'planning' | 'live' | 'completed';
  ownerId: string;
  warningThresholdPct: number;
  interventionThresholdPct: number;
  simSeed: number;
  representationRatio: number; // 1 particle = N simulated attendees
  schedule: EventScheduleItem[];
  emergencyContacts: EmergencyContact[];
  riskAssessmentSummary: string;
  emergencyProtocolNote: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface OperationalNotification {
  id: string;
  eventId: string;
  type:
    | 'new_incident'
    | 'sla_approaching'
    | 'sla_breached'
    | 'responder_acknowledged'
    | 'congestion_warning'
    | 'intervention_review'
    | 'resource_shortage'
    | 'route_blockage'
    | 'sync_failure'
    | 'integration_failure'
    | 'audit_integrity_failure';
  priority: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  relatedEntityId?: string;
  relatedModule?: string;
  timestampIso: string;
  read: boolean;
  dedupeKey: string;
}

export interface IntegrationItem {
  id:
    | 'firebase_auth'
    | 'firestore'
    | 'gemini_ai'
    | 'whatsapp'
    | 'sms'
    | 'virtual_led'
    | 'virtual_pa'
    | 'offline_storage'
    | 'hosting';
  name: string;
  status: 'connected' | 'configured_unverified' | 'configured' | 'available' | 'simulated' | 'unavailable' | 'error';
  detail: string;
  setupSteps: string[];
}

export interface CapturedException {
  id: string;
  timestampIso: string;
  category: 'ui_boundary' | 'network' | 'validation' | 'webgl' | 'sync' | 'test';
  message: string;
  context: string;
}

export interface OfflineQueueItem {
  id: string;
  idempotencyKey: string;
  eventId: string;
  kind: 'incident_report' | 'assignment_update' | 'readiness_toggle' | 'vendor_delivery_update';
  payload: Record<string, unknown>;
  createdAtIso: string;
  retryCount: number;
  status: 'pending' | 'synced' | 'conflict' | 'failed';
  errorNote?: string;
}

export interface TelemetryStats {
  apiLatenciesMs: number[];
  aiIngestionLatenciesMs: number[];
  errorCount: number;
  lastSyncIso: string | null;
  fpsEstimate: number | null;
}

export interface EventWorkspaceBundle {
  event: OperationalEvent;
  zones: VenueZone[];
  routes: VenueRoute[];
  incidents: Incident[];
  responders: Responder[];
  assignments: Assignment[];
  interventions: Intervention[];
  ledDisplays: LEDDisplayState[];
  paAnnouncements: PAAnnouncement[];
  fieldMessages: FieldMessage[];
  resources: ResourceUnit[];
  bountyLedger: BountyLedgerEntry[];
  vendorDeliveries: VendorDelivery[];
  snapshots: SimulationSnapshot[];
  auditEvents: AuditEvent[];
  readinessChecklist: ReadinessChecklistItem[];
  notifications: OperationalNotification[];
  operatorTimeline?: RecordedOperatorAction[];
}
