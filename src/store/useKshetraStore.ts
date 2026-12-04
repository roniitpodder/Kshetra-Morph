import { create } from 'zustand';
import { createAuditRecord, verifyAuditChain } from '../domain/auditLedger';
import {
  applyIncidentTransition,
  createAssignmentRecord,
  evaluateSLAStatus,
  rankRespondersForIncident,
} from '../domain/incidentMachine';
import {
  approveIntervention,
  generateInterventionRecommendation,
  generateInterventionRecommendations,
  stepActuationProgress,
  triggerEmergencyStop,
} from '../domain/interventionEngine';
import {
  buildGateAEntrySuspendedLedMessage,
  buildGateBCongestionLedMessage,
  buildGateBNormalLedMessage,
  buildGateBRestoredLedMessage,
  buildGateClosedLedMessage,
  buildIncidentActiveLedMessage,
  buildIncidentOverrideLedMessage,
  buildIncidentResolvedLedMessage,
  buildNormalLedMessage,
  buildPlazaRegulatedEvacuationLedMessage,
  buildStageEvacuationLedMessage,
  toPolitePaCaption,
} from '../domain/ledSignage';
import { parseIncidentLocally, type ParsedIncidentResult } from '../domain/localIncidentParser';
import { advanceBountyStatus, validateAndDispatchResource } from '../domain/resourceEngine';
import { createSeedWorkspace } from '../domain/seedData';
import {
  applyVendorDeliveryTransition,
  evaluateVendorDeliveries,
  findVendorReroutePath,
} from '../domain/vendorDeliveryEngine';
import type {
  AuditEvent,
  BountyStatus,
  CapturedException,
  CrowdAgent,
  EventWorkspaceBundle,
  FieldMessage,
  Incident,
  IncidentStatus,
  IntegrationItem,
  Intervention,
  LanguageCode,
  LEDDisplayState,
  OccupancyDataSource,
  OfflineQueueItem,
  OperatingMode,
  OperationalEvent,
  OperationalNotification,
  PAAnnouncement,
  Point2D,
  RecordedOperatorAction,
  SupportedLanguage,
  TelemetryStats,
  UserRole,
  UserSession,
  VendorDeliveryStatus,
  VenueRoute,
  VenueZone,
} from '../domain/types';
import {
  getFirebaseConnectionReadiness,
  hasValidFirebaseConfig,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  enqueueOfflineItem,
  loadAllLocalWorkspaces,
  loadMetaValue,
  loadOfflineQueue,
  removeOfflineItem,
  resetCompleteLocalStorageAndCaches,
  resetLocalDemoWorkspaces,
  saveLocalWorkspace,
  saveMetaValue,
} from '../repositories/indexedDbRepo';
import {
  getFirebaseIdToken,
  signOutFirebase,
  subscribeToAuthSession,
  syncWorkspaceToFirestore,
} from '../repositories/firebaseRepo';
import {
  calculateZoneMetrics,
  computeZoneForecast,
  stepCrowdSimulation,
  syncAgentsWithZones,
} from '../simulation/crowdEngine';
import { findShortestRoutePath } from '../simulation/routing';

export type CameraPreset =
  | 'isometric'
  | 'gate_a'
  | 'gate_b'
  | 'main_stage'
  | 'central_plaza'
  | 'top_down'
  | 'emergency_corridor'
  | 'reset';

export type TestCaseId = 'case_a' | 'case_b' | 'case_c';

export type ActiveModule =
  | 'command-center'
  | 'incidents'
  | 'channels'
  | 'crowd'
  | 'resources'
  | 'vendor-deliveries'
  | 'readiness'
  | 'replay'
  | 'reports';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

export interface JudgeDemoState {
  active: boolean;
  paused: boolean;
  elapsedSec: number;
  language: Exclude<SupportedLanguage, 'auto'>;
  stageIndex: number;
  stageTitle: string;
  stageCaption: string;
  snapshotBackup?: EventWorkspaceBundle;
  preDemoState?: {
    simRunning: boolean;
    simSpeed: number;
    simElapsedSec: number;
    surgeLevel: number;
    arrivalMultiplier: number;
    departureMultiplier: number;
    activeEventId: string;
    selectedZoneId: string;
    selectedIncidentId: string | null;
    cameraPreset: CameraPreset;
    activeModule: ActiveModule;
    leftHudOpen: boolean;
    rightHudOpen: boolean;
    mobilePreviewOpen: boolean;
    session: UserSession;
  };
}

const DEMO_COORDINATOR: UserSession = {
  uid: 'demo-coordinator-01',
  displayName: 'A. Mohanty (Demo Coordinator)',
  email: 'coordinator.demo@kshetra-morph.local',
  emailVerified: true,
  role: 'coordinator',
  isDemo: true,
  preferredLanguage: 'en',
};

const DEMO_VOLUNTEER: UserSession = {
  uid: 'demo-volunteer-01',
  displayName: 'R. Das (Demo Volunteer)',
  email: 'volunteer.demo@kshetra-morph.local',
  emailVerified: true,
  role: 'volunteer',
  isDemo: true,
  assignedZoneId: 'gate-a',
  preferredLanguage: 'en',
};

interface KshetraStoreState {
  initialized: boolean;
  loading: boolean;
  session: UserSession;
  firebaseSession: UserSession | null;
  operatingMode: OperatingMode;
  firestoreReachable: boolean;
  firebaseRulesReady: boolean;
  firebaseReadinessMessage: string;
  geminiConfigured: boolean;
  geminiStatus: 'unconfigured' | 'configured' | 'verified' | 'error';
  whatsappConfigured: boolean;
  smsConfigured: boolean;
  simulateNetworkDrop: boolean;
  offlineQueue: OfflineQueueItem[];

  workspaces: EventWorkspaceBundle[];
  activeEventId: string;
  agents: CrowdAgent[];
  simRunning: boolean;
  simSpeed: number;
  simElapsedSec: number;
  surgeLevel: number; // 0..100
  arrivalMultiplier: number;
  departureMultiplier: number;

  selectedZoneId: string;
  selectedIncidentId: string | null;
  cameraPreset: CameraPreset;
  cameraPresetNonce: number;
  graphicsQuality: 'high' | 'low' | '2d';
  reducedMotion: boolean;
  interfaceLanguage: Exclude<SupportedLanguage, 'auto'>;
  incomingLanguageHint: SupportedLanguage;

  activeModule: ActiveModule;
  leftHudOpen: boolean;
  rightHudOpen: boolean;
  captionsVisible: boolean;
  paMuted: boolean;
  paVolume: number;

  inspectorOpen: boolean;
  inspectorTab:
  | 'overview'
  | 'services'
  | 'architecture'
  | 'integrations'
  | 'security'
  | 'snapshots'
  | 'telemetry'
  | 'exceptions'
  | 'audit';
  mobilePreviewOpen: boolean;
  authModalOpen: boolean;
  onboardingOpen: boolean;
  howItWorksOpen: boolean;
  guidedTourStep: number | null;
  activeTestCase: TestCaseId | null;
  commandPaletteOpen: boolean;
  notificationsOpen: boolean;
  crowdCheckIntervalMs: number;
  crowdCheckModalOpen: boolean;

  toasts: ToastMessage[];
  capturedExceptions: CapturedException[];
  telemetry: TelemetryStats;
  judgeDemo: JudgeDemoState;

  // Lifecycle & Persistence
  bootstrap: () => Promise<void>;
  getActiveWorkspace: () => EventWorkspaceBundle;
  updateWorkspaceById: (eventId: string, updater: (ws: EventWorkspaceBundle) => EventWorkspaceBundle, syncCloud?: boolean) => void;
  updateActiveWorkspace: (updater: (ws: EventWorkspaceBundle) => EventWorkspaceBundle, syncCloud?: boolean) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  captureException: (category: CapturedException['category'], message: string, context: string) => void;

  // Auth & Session
  switchDemoRole: (role: UserRole) => void;
  logoutSession: () => Promise<void>;
  setAuthModalOpen: (open: boolean) => void;

  // Navigation & UI
  setActiveModule: (mod: ActiveModule) => void;
  setSelectedZoneId: (zoneId: string) => void;
  setSelectedIncidentId: (id: string | null) => void;
  triggerCameraPreset: (preset: CameraPreset) => void;
  setGraphicsQuality: (q: 'high' | 'low' | '2d') => void;
  setReducedMotion: (v: boolean) => void;
  setLeftHudOpen: (v: boolean) => void;
  setRightHudOpen: (v: boolean) => void;
  setCaptionsVisible: (v: boolean) => void;
  setPaMuted: (v: boolean) => void;
  setPaVolume: (v: number) => void;
  setInspectorOpen: (open: boolean, tab?: KshetraStoreState['inspectorTab']) => void;
  setMobilePreviewOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setHowItWorksOpen: (open: boolean) => void;
  startGuidedTour: () => void;
  setGuidedTourStep: (step: number | null) => void;
  loadTestCase: (testCase: TestCaseId | null) => Promise<void>;
  setCommandPaletteOpen: (open: boolean) => void;
  setNotificationsOpen: (open: boolean) => void;
  setCrowdCheckIntervalMs: (ms: number) => void;
  setCrowdCheckModalOpen: (open: boolean) => void;
  setInterfaceLanguage: (lang: Exclude<SupportedLanguage, 'auto'>) => void;
  setIncomingLanguageHint: (lang: SupportedLanguage) => void;

  // Events
  switchEvent: (eventId: string) => void;
  createEvent: (input: {
    name: string;
    eventType: OperationalEvent['eventType'];
    venueName: string;
    city: string;
    dateLabel: string;
    warningThresholdPct: number;
    interventionThresholdPct: number;
  }) => void;
  updateThresholds: (warningPct: number, interventionPct: number) => void;
  importWorkspaceSnapshot: (bundle: EventWorkspaceBundle) => void;
  resetDemoScenario: () => Promise<void>;
  resetAllProjectData: (options?: { hardReload?: boolean }) => Promise<void>;

  // Simulation & Crowd
  setSimRunning: (running: boolean) => void;
  setSimSpeed: (speed: number) => void;
  setSurgeLevel: (level: number) => void;
  setArrivalMultiplier: (m: number) => void;
  setDepartureMultiplier: (m: number) => void;
  tickSimulation: (dtSec: number) => void;
  toggleGateOpen: (zoneId: string) => void;
  toggleZoneRestrictionOverride: (zoneId: string) => void;
  updateLedDisplayMessage: (
    zoneId: string,
    message: string,
    tone?: LEDDisplayState['tone']
  ) => void;
  toggleStageEntryClosed: () => void;
  toggleStageEvacuation: () => void;
  toggleFoodStallsRelocated: () => void;
  toggleRouteStatus: (routeId: string, nextStatus: 'open' | 'restricted' | 'blocked') => void;
  updateZoneOccupancyManual: (zoneId: string, occupants: number, source: OccupancyDataSource) => void;
  submitVolunteerCrowdCheck: (zoneId: string, occupancyPct: number, levelLabel: string) => void;

  // Incidents & Ingestion
  ingestFieldReport: (input: {
    text: string;
    channel: FieldMessage['channel'];
    preferredLanguage?: SupportedLanguage;
    senderName?: string;
    imageBase64?: string;
    imageMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
    audioBase64?: string;
    audioMimeType?: 'audio/webm' | 'audio/wav' | 'audio/mp3' | 'audio/ogg' | 'audio/mp4';
    isVoiceSimulated?: boolean;
    autoDispatch?: boolean;
  }) => Promise<Incident | null>;
  confirmIncidentReview: (incidentId: string, zoneId?: string) => void;
  assignResponderToIncident: (
    incidentId: string,
    responderId: string,
    simulatedLabel?: boolean,
    silent?: boolean
  ) => void;
  transitionIncident: (
    incidentId: string,
    nextStatus: IncidentStatus,
    options?: { resolutionNotes?: string; note?: string; silent?: boolean }
  ) => void;

  // Interventions
  approveInterventionAction: (
    interventionId: string,
    options?: { isSimulatedJudgeApproval?: boolean; modifiedAction?: string }
  ) => void;
  triggerCrowdReliefOption: (
    zoneId: 'main-stage' | 'central-plaza',
    destination: 'gate-b' | 'emergency-corridor'
  ) => void;
  rejectInterventionAction: (interventionId: string) => void;
  emergencyStopInterventionAction: (interventionId: string) => void;

  // Resources
  dispatchResourceUnit: (
    resourceId: string,
    destinationZoneId: string,
    quantity: number,
    bountyInr: number
  ) => void;
  advanceResourceBountyAction: (resourceId: string, nextStatus: BountyStatus, evidence?: string) => void;

  // Vendor Deliveries
  rerouteVendorDelivery: (deliveryId: string) => void;
  updateVendorDeliveryStatus: (
    deliveryId: string,
    nextStatus: VendorDeliveryStatus,
    options?: { note?: string; offlineSource?: boolean }
  ) => void;

  // Readiness & Notifications
  toggleReadinessItem: (itemId: string) => void;
  markNotificationRead: (id: string) => void;
  clearReadNotifications: () => void;

  // Offline & Network
  setSimulateNetworkDrop: (drop: boolean) => void;
  syncOfflineQueue: () => Promise<void>;

  // Integration Statuses
  getIntegrationsList: () => IntegrationItem[];

  // 90s Judge Demo
  startJudgeDemo: (language?: Exclude<SupportedLanguage, 'auto'>) => void;
  pauseJudgeDemo: () => void;
  resumeJudgeDemo: () => void;
  exitJudgeDemo: () => void;
  advanceJudgeDemoTick: (dtSec: number) => void;
  skipJudgeDemoStage: () => void;
  restartJudgeDemo: () => void;
}

const seedFallback = createSeedWorkspace();
let persistTimer: number | null = null;
const lastSnapshotSimSecByEvent = new Map<string, number>();
const syncedIdempotencyKeys = new Set<string>();
const inFlightIngestKeys = new Set<string>();
const DEMO_SESSION_ID = `demo-sess-${Math.random().toString(36).slice(2, 10)}`;
const connectedAuditSyncQueue = new Map<string, Promise<void>>();
let onlineOfflineListenersAttached = false;
let activeDemoRunId = 0;
let idSequenceCounter = 0;
function nextUniqueId(prefix: string): string {
  idSequenceCounter += 1;
  return `${prefix}-${Date.now()}-${idSequenceCounter.toString(36)}`;
}

function persistSyncedIdempotencyKeys(): void {
  const keys = Array.from(syncedIdempotencyKeys).slice(-500);
  void saveMetaValue('synced_idempotency_keys', keys);
}

async function apiAuthHeaders(
  session: UserSession,
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'x-demo-session-id': DEMO_SESSION_ID,
    ...extra,
  };
  if (!session.isDemo) {
    const token = await getFirebaseIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

function enqueueConnectedAuditAppend(params: {
  eventId: string;
  records: AuditEvent[];
  session: UserSession;
  onReconcile: (localId: string, serverRecord: AuditEvent) => void;
  onError: (msg: string, ctx: string) => void;
}): void {
  if (typeof fetch !== 'function' || params.records.length === 0) return;
  const prev = connectedAuditSyncQueue.get(params.eventId) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      for (const localRec of params.records) {
        try {
          const headers = await apiAuthHeaders(params.session, { 'Content-Type': 'application/json' });
          if (!headers.Authorization) continue;
          const resp = await fetch('/api/v1/audit/append', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              eventId: params.eventId,
              action: localRec.action,
              entityType: localRec.entityType,
              entityId: localRec.entityId,
              previousState: localRec.previousState,
              newState: localRec.newState,
              actorRole: localRec.actorRole === 'system' ? 'coordinator' : localRec.actorRole,
            }),
          });
          if (!resp.ok) {
            const errBody = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
            params.onError(errBody.error || `Server audit append rejected (${resp.status})`, `audit/append/${params.eventId}`);
            continue;
          }
          const data = (await resp.json()) as { auditEvent?: AuditEvent };
          if (data.auditEvent) {
            params.onReconcile(localRec.id, data.auditEvent);
          }
        } catch (err) {
          params.onError(
            err instanceof Error ? err.message : 'Connected audit sync failed',
            `audit/append/${params.eventId}`
          );
        }
      }
    });
  connectedAuditSyncQueue.set(params.eventId, next);
}

function appendOperatorAction(
  ws: EventWorkspaceBundle,
  simTimeSec: number,
  action: RecordedOperatorAction['action'],
  nowIso: string,
  ids: { zoneId?: string; routeId?: string } = {}
): RecordedOperatorAction[] {
  const entry: RecordedOperatorAction = {
    id: nextUniqueId('opact'),
    simTimeSec: Math.max(0, Math.round(simTimeSec)),
    timestampIso: nowIso,
    action,
    zoneId: ids.zoneId,
    routeId: ids.routeId,
  };
  return [...(ws.operatorTimeline ?? []).slice(-99), entry];
}

function computePolylineMeters(points: Point2D[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return Math.max(5, Math.round(total));
}

function makePaAnnouncement(
  zoneId: string,
  ledMessage: string,
  nowIso: string,
  zoneName?: string
): PAAnnouncement {
  const caption = toPolitePaCaption(ledMessage, zoneName);
  return {
    id: nextUniqueId('pa'),
    zoneId,
    language: 'en',
    englishCaption: caption,
    originalCaption: caption,
    timestampIso: nowIso,
    isVirtual: true,
  };
}

function buildResponderWalkPath(
  fromZoneId: string,
  toZoneId: string,
  startPos: Point2D,
  endPos: Point2D,
  routes: VenueRoute[],
  zones: VenueZone[]
): Point2D[] {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const routeMap = new Map(routes.map((r) => [r.id, r]));
  const pathRes = findShortestRoutePath(fromZoneId, toZoneId, routes, 'responder', zones);
  if (!pathRes.reachable || pathRes.routeIds.length === 0) {
    return [{ ...endPos }];
  }
  const pts: Point2D[] = [];
  for (let i = 0; i < pathRes.routeIds.length; i++) {
    const r = routeMap.get(pathRes.routeIds[i]);
    const prevZId = pathRes.zoneIds[i];
    const nextZId = pathRes.zoneIds[i + 1];
    if (!r) continue;
    const forward = r.fromZoneId === prevZId;
    const wps = forward ? r.waypoints : [...r.waypoints].reverse();
    for (const wp of wps) {
      if (Math.hypot(wp.x - startPos.x, wp.z - startPos.z) > 1.2) {
        pts.push({ ...wp });
      }
    }
    if (i < pathRes.routeIds.length - 1) {
      const midZone = zoneMap.get(nextZId);
      if (midZone) pts.push({ ...midZone.center });
    }
  }
  pts.push({ ...endPos });
  return pts;
}

function computeOperatingMode(params: {
  simulateNetworkDrop: boolean;
  session: UserSession;
  firestoreReachable: boolean;
  offlineQueueCount: number;
}): OperatingMode {
  if (params.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return 'offline';
  }
  if (!params.session.isDemo && params.firestoreReachable) {
    return 'connected';
  }
  if (!params.session.isDemo && !params.firestoreReachable) {
    return 'degraded';
  }
  return 'demo';
}

export const useKshetraStore = create<KshetraStoreState>((set, get) => ({
  initialized: false,
  loading: true,
  session: DEMO_COORDINATOR,
  firebaseSession: null,
  operatingMode: 'demo',
  firestoreReachable: false,
  firebaseRulesReady: false,
  firebaseReadinessMessage:
    'Connected mode unavailable: Firebase keys not configured (using Local Offline Mode).',
  geminiConfigured: false,
  geminiStatus: 'unconfigured',
  whatsappConfigured: false,
  smsConfigured: false,
  simulateNetworkDrop: false,
  offlineQueue: [],

  workspaces: [seedFallback],
  activeEventId: seedFallback.event.id,
  agents: syncAgentsWithZones([], seedFallback.zones, seedFallback.routes, seedFallback.event.representationRatio, seedFallback.event.simSeed, 0.1),
  simRunning: true,
  simSpeed: 1,
  simElapsedSec: 0,
  surgeLevel: 25,
  arrivalMultiplier: 1.0,
  departureMultiplier: 1.0,

  selectedZoneId: 'central-plaza',
  selectedIncidentId: null,
  cameraPreset: 'isometric',
  cameraPresetNonce: 0,
  graphicsQuality: 'high',
  reducedMotion:
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  interfaceLanguage: 'en',
  incomingLanguageHint: 'auto',

  activeModule: 'command-center',
  leftHudOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  rightHudOpen: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  captionsVisible: true,
  paMuted: true, // Never auto-play intrusive audio by default
  paVolume: 0.7,

  inspectorOpen: false,
  inspectorTab: 'overview',
  mobilePreviewOpen: false,
  authModalOpen: false,
  onboardingOpen: false,
  howItWorksOpen: false,
  guidedTourStep: null,
  activeTestCase: null,
  commandPaletteOpen: false,
  notificationsOpen: false,
  crowdCheckIntervalMs: 120_000,
  crowdCheckModalOpen: false,

  toasts: [],
  capturedExceptions: [],
  telemetry: {
    apiLatenciesMs: [],
    aiIngestionLatenciesMs: [],
    errorCount: 0,
    lastSyncIso: null,
    fpsEstimate: null,
  },
  judgeDemo: {
    active: false,
    paused: false,
    elapsedSec: 0,
    language: 'en',
    stageIndex: 0,
    stageTitle: 'Ready',
    stageCaption: '',
  },

  bootstrap: async () => {
    if (get().initialized) return;
    set({ loading: true });

    const [workspaces, offlineQueue, persistedKeys] = await Promise.all([
      loadAllLocalWorkspaces(),
      loadOfflineQueue(),
      loadMetaValue<string[]>('synced_idempotency_keys'),
    ]);

    if (Array.isArray(persistedKeys)) {
      for (const k of persistedKeys) {
        if (typeof k === 'string' && k.length > 0) syncedIdempotencyKeys.add(k);
      }
    }

    const active = workspaces[0] ?? createSeedWorkspace();
    const initialAgents = syncAgentsWithZones(
      [],
      active.zones,
      active.routes,
      active.event.representationRatio,
      active.event.simSeed,
      0.1
    );

    set({
      initialized: true,
      loading: false,
      workspaces,
      activeEventId: active.event.id,
      agents: initialAgents,
      offlineQueue,
      onboardingOpen: false,
      operatingMode: computeOperatingMode({
        simulateNetworkDrop: false,
        session: get().session,
        firestoreReachable: false,
        offlineQueueCount: offlineQueue.length,
      }),
    });

    if (typeof window !== 'undefined' && !onlineOfflineListenersAttached) {
      onlineOfflineListenersAttached = true;
      window.addEventListener('offline', () => {
        set((s) => ({
          operatingMode: computeOperatingMode({
            simulateNetworkDrop: s.simulateNetworkDrop,
            session: s.session,
            firestoreReachable: s.firestoreReachable,
            offlineQueueCount: s.offlineQueue.length,
          }),
        }));
      });
      window.addEventListener('online', () => {
        const s = get();
        set({
          operatingMode: computeOperatingMode({
            simulateNetworkDrop: s.simulateNetworkDrop,
            session: s.session,
            firestoreReachable: s.firestoreReachable,
            offlineQueueCount: s.offlineQueue.length,
          }),
        });
        if (!s.simulateNetworkDrop && s.offlineQueue.some((q) => q.status === 'pending' || q.status === 'failed')) {
          void get().syncOfflineQueue();
        }
      });
    }

    // Non-blocking background checks for backend Gemini, Integrations & Firebase
    void (async () => {
      try {
        const t0 = performance.now();
        const [healthRes, intRes] = await Promise.all([
          fetch('/api/v1/health'),
          fetch('/api/v1/integrations').catch(() => null),
        ]);
        const lat = Math.round(performance.now() - t0);
        if (healthRes.ok) {
          const data = await healthRes.json();
          let geminiStatus: 'unconfigured' | 'configured' | 'verified' | 'error' = data.geminiConfigured
            ? 'configured'
            : 'unconfigured';
          let whatsappConfigured = false;
          let smsConfigured = false;
          if (intRes && intRes.ok) {
            const intData = await intRes.json();
            if (intData?.gemini?.status) geminiStatus = intData.gemini.status;
            whatsappConfigured = Boolean(intData?.whatsapp?.configured);
            smsConfigured = Boolean(intData?.sms?.configured);
          }
          set((s) => ({
            geminiConfigured: Boolean(data.geminiConfigured),
            geminiStatus,
            whatsappConfigured,
            smsConfigured,
            telemetry: {
              ...s.telemetry,
              apiLatenciesMs: [...s.telemetry.apiLatenciesMs.slice(-29), lat],
            },
          }));
        }
      } catch {
        // Offline / backend unreachable
      }

      if (hasValidFirebaseConfig()) {
        const [conn, readiness] = await Promise.all([
          testFirestoreConnection(),
          getFirebaseConnectionReadiness(),
        ]);
        set((s) => ({
          firestoreReachable: conn.reachable,
          firebaseRulesReady: readiness.rulesReady,
          firebaseReadinessMessage: readiness.message,
          operatingMode: computeOperatingMode({
            simulateNetworkDrop: s.simulateNetworkDrop,
            session: s.session,
            firestoreReachable: conn.reachable,
            offlineQueueCount: s.offlineQueue.length,
          }),
        }));
      }

      subscribeToAuthSession((fbSession) => {
        const state = get();
        if (fbSession) {
          set({
            firebaseSession: fbSession,
            session: fbSession,
            operatingMode: computeOperatingMode({
              simulateNetworkDrop: state.simulateNetworkDrop,
              session: fbSession,
              firestoreReachable: state.firestoreReachable,
              offlineQueueCount: state.offlineQueue.length,
            }),
          });
          void getFirebaseConnectionReadiness().then((r) => {
            set({
              firebaseRulesReady: r.rulesReady,
              firebaseReadinessMessage: r.message,
            });
          });
        } else {
          set((prev) => ({
            firebaseSession: null,
            session: prev.session.isDemo ? prev.session : DEMO_COORDINATOR,
            operatingMode: computeOperatingMode({
              simulateNetworkDrop: prev.simulateNetworkDrop,
              session: prev.session.isDemo ? prev.session : DEMO_COORDINATOR,
              firestoreReachable: prev.firestoreReachable,
              offlineQueueCount: prev.offlineQueue.length,
            }),
          }));
        }
      });
    })();
  },

  getActiveWorkspace: () => {
    const s = get();
    return s.workspaces.find((w) => w.event.id === s.activeEventId) ?? s.workspaces[0];
  },

  updateWorkspaceById: (eventId, updater, syncCloud = false) => {
    const s = get();
    const current = s.workspaces.find((w) => w.event.id === eventId);
    if (!current) return;
    const updated = updater(current);
    const nextWorkspaces = s.workspaces.map((w) =>
      w.event.id === updated.event.id ? updated : w
    );
    set({ workspaces: nextWorkspaces });

    if (typeof window !== 'undefined') {
      if (persistTimer) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        if (get().session.isDemo || updated.event.ownerId === get().session.uid) {
          void saveLocalWorkspace(updated);
        }
      }, 250);
    }

    if (
      syncCloud &&
      !s.session.isDemo &&
      s.session.emailVerified &&
      !s.simulateNetworkDrop &&
      s.firestoreReachable
    ) {
      void syncWorkspaceToFirestore(updated).catch((err) => {
        get().captureException(
          'sync',
          err instanceof Error ? err.message : 'Firestore sync failed',
          `events/${updated.event.id}`
        );
      });
    }

    const addedAuditRecords =
      updated.auditEvents.length > current.auditEvents.length
        ? updated.auditEvents.slice(current.auditEvents.length)
        : [];
    if (
      addedAuditRecords.length > 0 &&
      !s.session.isDemo &&
      s.session.emailVerified &&
      !s.simulateNetworkDrop
    ) {
      enqueueConnectedAuditAppend({
        eventId: updated.event.id,
        records: addedAuditRecords,
        session: s.session,
        onReconcile: (localId, serverRecord) => {
          set((prev) => ({
            workspaces: prev.workspaces.map((w) => {
              if (w.event.id !== updated.event.id) return w;
              return {
                ...w,
                auditEvents: w.auditEvents.map((ae) => (ae.id === localId ? serverRecord : ae)),
              };
            }),
          }));
        },
        onError: (msg, ctx) => {
          get().captureException('sync', msg, ctx);
        },
      });
    }
  },

  updateActiveWorkspace: (updater, syncCloud = false) => {
    const active = get().getActiveWorkspace();
    get().updateWorkspaceById(active.event.id, updater, syncCloud);
  },

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 5200);
    }
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  captureException: (category, message, context) => {
    const sanitized = message.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
    const entry: CapturedException = {
      id: nextUniqueId('exc'),
      timestampIso: new Date().toISOString(),
      category,
      message: sanitized,
      context,
    };
    set((s) => ({
      capturedExceptions: [entry, ...s.capturedExceptions.slice(0, 49)],
      telemetry: { ...s.telemetry, errorCount: s.telemetry.errorCount + 1 },
    }));
  },

  switchDemoRole: (role) => {
    const nextSession: UserSession =
      role === 'volunteer'
        ? DEMO_VOLUNTEER
        : role === 'viewer'
          ? { ...DEMO_VOLUNTEER, uid: 'demo-viewer-01', displayName: 'Observer (Demo Viewer)', role: 'viewer' }
          : DEMO_COORDINATOR;
    set((s) => ({
      session: nextSession,
      operatingMode: computeOperatingMode({
        simulateNetworkDrop: s.simulateNetworkDrop,
        session: nextSession,
        firestoreReachable: s.firestoreReachable,
        offlineQueueCount: s.offlineQueue.length,
      }),
    }));
    get().pushToast({
      tone: 'info',
      title: `Switched to ${role} demo session`,
      detail: 'Demo sessions remain isolated from connected production data.',
    });
  },

  logoutSession: async () => {
    if (!get().session.isDemo) {
      await signOutFirebase();
    }
    set({
      session: DEMO_COORDINATOR,
      firebaseSession: null,
      operatingMode: 'demo',
      authModalOpen: true,
    });
    get().pushToast({ tone: 'info', title: 'Signed out cleanly' });
  },

  setAuthModalOpen: (open) => set({ authModalOpen: open }),
  setActiveModule: (mod) => set({ activeModule: mod }),
  setSelectedZoneId: (zoneId) => set({ selectedZoneId: zoneId }),
  setSelectedIncidentId: (id) => set({ selectedIncidentId: id }),
  triggerCameraPreset: (preset) =>
    set((s) => ({ cameraPreset: preset, cameraPresetNonce: s.cameraPresetNonce + 1 })),
  setGraphicsQuality: (q) => set({ graphicsQuality: q }),
  setReducedMotion: (v) => set({ reducedMotion: v }),
  setLeftHudOpen: (v) => set({ leftHudOpen: v }),
  setRightHudOpen: (v) => set({ rightHudOpen: v }),
  setCaptionsVisible: (v) => set({ captionsVisible: v }),
  setPaMuted: (v) => set({ paMuted: v }),
  setPaVolume: (v) => set({ paVolume: v }),
  setInspectorOpen: (open, tab) =>
    set((s) => ({ inspectorOpen: open, inspectorTab: tab ?? s.inspectorTab })),
  setMobilePreviewOpen: (open) => set({ mobilePreviewOpen: open }),
  setOnboardingOpen: (open) => {
    set({ onboardingOpen: open });
    if (!open) void saveMetaValue('onboarding_completed', true);
  },
  setHowItWorksOpen: (open) => set({ howItWorksOpen: open }),
  startGuidedTour: () => {
    set({
      howItWorksOpen: false,
      onboardingOpen: false,
      inspectorOpen: false,
      mobilePreviewOpen: false,
      activeModule: 'command-center',
      leftHudOpen: true,
      rightHudOpen: true,
      guidedTourStep: 0,
    });
  },
  setGuidedTourStep: (step) => {
    if (step === null) {
      set({ guidedTourStep: null, activeModule: 'command-center' });
      return;
    }
    const clamped = Math.max(0, Math.min(4, step));
    if (clamped === 0) {
      set({
        guidedTourStep: 0,
        activeModule: 'command-center',
        leftHudOpen: true,
        rightHudOpen: true,
      });
    } else if (clamped === 1) {
      set({
        guidedTourStep: 1,
        activeModule: 'command-center',
        leftHudOpen: true,
      });
    } else if (clamped === 2) {
      set({
        guidedTourStep: 2,
        activeModule: 'channels',
      });
    } else if (clamped === 3) {
      set({
        guidedTourStep: 3,
        activeModule: 'command-center',
        rightHudOpen: true,
        selectedZoneId: 'main-stage',
      });
    } else {
      set({
        guidedTourStep: 4,
        activeModule: 'command-center',
      });
    }
  },
  loadTestCase: async (testCase) => {
    if (!testCase) {
      set({ activeTestCase: null });
      return;
    }
    const freshWorkspaces = await resetLocalDemoWorkspaces();
    const active = freshWorkspaces[0];
    lastSnapshotSimSecByEvent.set(active.event.id, 0);

    if (testCase === 'case_b') {
      // Prime Main Stage near intervention threshold so raising Arrival Surge > 75% naturally triggers relief card
      active.zones = active.zones.map((z) => {
        if (z.id !== 'main-stage') return z;
        const nextOcc = Math.round(z.configuredCapacity * 0.74);
        const m = calculateZoneMetrics(nextOcc, z.usableAreaSqm, z.configuredCapacity);
        return {
          ...z,
          currentOccupants: nextOcc,
          occupancyPercentage: m.occupancyPercentage,
          densityPerSqm: m.densityPerSqm,
          entryRatePerMin: 36,
          exitRatePerMin: 8,
        };
      });
    }

    const initialAgents = syncAgentsWithZones(
      [],
      active.zones,
      active.routes,
      active.event.representationRatio,
      active.event.simSeed,
      0.1,
      active.interventions
    );

    const targetZone =
      testCase === 'case_b' ? 'main-stage' : 'gate-a';
    const targetCam: CameraPreset =
      testCase === 'case_b' ? 'main_stage' : 'gate_a';
    const initialSurge = testCase === 'case_a' ? 45 : testCase === 'case_b' ? 40 : 25;
    const initialMult = Number((0.65 + (initialSurge / 100) * 4.35).toFixed(2));

    set((prev) => ({
      workspaces: freshWorkspaces,
      activeEventId: active.event.id,
      session: DEMO_COORDINATOR,
      howItWorksOpen: false,
      guidedTourStep: null,
      inspectorOpen: false,
      mobilePreviewOpen: false,
      activeModule: 'command-center',
      leftHudOpen: testCase === 'case_c' ? true : typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
      rightHudOpen: testCase === 'case_c' ? (typeof window !== 'undefined' ? window.innerWidth >= 768 : true) : true,
      selectedZoneId: targetZone,
      selectedIncidentId: null,
      cameraPreset: targetCam,
      cameraPresetNonce: prev.cameraPresetNonce + 1,
      simRunning: true,
      simSpeed: testCase === 'case_b' ? 2 : 1,
      simElapsedSec: 0,
      surgeLevel: initialSurge,
      arrivalMultiplier: initialMult,
      departureMultiplier: 1.0,
      agents: initialAgents,
      activeTestCase: testCase,
    }));

    get().pushToast({
      tone: 'info',
      title:
        testCase === 'case_a'
          ? 'Case A Loaded: Closed Gate & Reroute'
          : testCase === 'case_b'
            ? 'Case B Loaded: Main Stage Surge & Relief'
            : 'Case C Loaded: Multilingual Incident Lifecycle',
      detail: 'Follow the highlighted step bar to verify live physics and audit checks.',
    });
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setNotificationsOpen: (open) => set({ notificationsOpen: open }),
  setCrowdCheckIntervalMs: (ms) => set({ crowdCheckIntervalMs: ms }),
  setCrowdCheckModalOpen: (open) => set({ crowdCheckModalOpen: open }),
  setInterfaceLanguage: (lang) => set({ interfaceLanguage: lang }),
  setIncomingLanguageHint: (lang) => set({ incomingLanguageHint: lang }),

  switchEvent: (eventId) => {
    const target = get().workspaces.find((w) => w.event.id === eventId);
    if (!target) return;
    set({
      activeEventId: eventId,
      selectedZoneId: target.zones[0]?.id ?? 'central-plaza',
      selectedIncidentId: null,
      agents: syncAgentsWithZones(
        [],
        target.zones,
        target.routes,
        target.event.representationRatio,
        target.event.simSeed,
        0.1,
        target.interventions
      ),
    });
    get().pushToast({ tone: 'info', title: `Switched event: ${target.event.name}` });
  },

  createEvent: (input) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Permission denied', detail: 'Only Coordinators can create events.' });
      return;
    }
    const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
    const id = `${slug || 'event'}-${Date.now().toString(36)}`;
    const ws = createSeedWorkspace({
      eventId: id,
      name: input.name,
      eventType: input.eventType,
      venueName: input.venueName,
      city: input.city,
      ownerId: s.session.uid,
      seedOffset: s.workspaces.length * 19,
    });
    ws.event.dateLabel = input.dateLabel;
    ws.event.warningThresholdPct = input.warningThresholdPct;
    ws.event.interventionThresholdPct = input.interventionThresholdPct;

    set((prev) => ({
      workspaces: [...prev.workspaces, ws],
      activeEventId: id,
      selectedZoneId: 'central-plaza',
      agents: syncAgentsWithZones([], ws.zones, ws.routes, ws.event.representationRatio, ws.event.simSeed, 0.1),
    }));
    void saveLocalWorkspace(ws);
    s.pushToast({ tone: 'success', title: `Created event: ${ws.event.name}` });
  },

  updateThresholds: (warningPct, interventionPct) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required' });
      return;
    }
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'THRESHOLDS_UPDATED',
        entityType: 'event',
        entityId: ws.event.id,
        previousState: `${ws.event.warningThresholdPct}% / ${ws.event.interventionThresholdPct}%`,
        newState: `${warningPct}% / ${interventionPct}%`,
      });
      return {
        ...ws,
        event: {
          ...ws.event,
          warningThresholdPct: warningPct,
          interventionThresholdPct: interventionPct,
          updatedAtIso: nowIso,
        },
        auditEvents: [...ws.auditEvents, audit],
      };
    });
    s.pushToast({ tone: 'success', title: 'Demo occupancy thresholds updated' });
  },

  importWorkspaceSnapshot: (bundle) => {
    set((s) => {
      const exists = s.workspaces.some((w) => w.event.id === bundle.event.id);
      const next = exists
        ? s.workspaces.map((w) => (w.event.id === bundle.event.id ? bundle : w))
        : [...s.workspaces, bundle];
      return {
        workspaces: next,
        activeEventId: bundle.event.id,
        agents: syncAgentsWithZones([], bundle.zones, bundle.routes, bundle.event.representationRatio, bundle.event.simSeed, 0.1),
      };
    });
    void saveLocalWorkspace(bundle);
    get().pushToast({ tone: 'success', title: 'Snapshot restored & verified' });
  },

  resetDemoScenario: async () => {
    const workspaces = await resetLocalDemoWorkspaces();
    const active = workspaces[0];
    lastSnapshotSimSecByEvent.clear();
    syncedIdempotencyKeys.clear();
    persistSyncedIdempotencyKeys();
    set({
      workspaces,
      activeEventId: active.event.id,
      surgeLevel: 25,
      arrivalMultiplier: 1.0,
      departureMultiplier: 1.0,
      simElapsedSec: 0,
      offlineQueue: [],
      agents: syncAgentsWithZones([], active.zones, active.routes, active.event.representationRatio, active.event.simSeed, 0.1),
    });
    get().pushToast({ tone: 'info', title: 'Scenario reset to clean baseline' });
  },

  resetAllProjectData: async (options) => {
    const s = get();
    if (persistTimer && typeof window !== 'undefined') {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    activeDemoRunId += 1;

    const freshWorkspaces = await resetCompleteLocalStorageAndCaches();
    const active = freshWorkspaces[0];

    if (typeof fetch === 'function') {
      try {
        const headers = await apiAuthHeaders(s.session, { 'Content-Type': 'application/json' });
        await fetch('/api/v1/reset', { method: 'POST', headers });
      } catch {
        // Offline or isolated unit test without active server: local reset still completes cleanly
      }
    }

    lastSnapshotSimSecByEvent.clear();
    syncedIdempotencyKeys.clear();
    inFlightIngestKeys.clear();
    connectedAuditSyncQueue.clear();
    persistSyncedIdempotencyKeys();

    set({
      workspaces: freshWorkspaces,
      activeEventId: active.event.id,
      simRunning: false,
      simSpeed: 1,
      surgeLevel: 25,
      arrivalMultiplier: 1.0,
      departureMultiplier: 1.0,
      simElapsedSec: 0,
      simulateNetworkDrop: false,
      offlineQueue: [],
      selectedZoneId: 'central-plaza',
      selectedIncidentId: null,
      cameraPreset: 'isometric',
      activeModule: 'command-center',
      inspectorOpen: false,
      mobilePreviewOpen: false,
      onboardingOpen: false,
      howItWorksOpen: false,
      guidedTourStep: null,
      activeTestCase: null,
      commandPaletteOpen: false,
      notificationsOpen: false,
      capturedExceptions: [],
      telemetry: {
        apiLatenciesMs: [],
        aiIngestionLatenciesMs: [],
        errorCount: 0,
        lastSyncIso: null,
        fpsEstimate: null,
      },
      judgeDemo: {
        active: false,
        paused: false,
        elapsedSec: 0,
        language: s.interfaceLanguage,
        stageIndex: 0,
        stageTitle: '',
        stageCaption: '',
      },
      agents: syncAgentsWithZones(
        [],
        active.zones,
        active.routes,
        active.event.representationRatio,
        active.event.simSeed,
        0.1
      ),
    });

    if (!s.session.isDemo && s.session.emailVerified) {
      try {
        await syncWorkspaceToFirestore(active);
      } catch {
        // Non-blocking: Firestore rules/permissions may restrict overwriting existing cloud records
      }
    }

    if (options?.hardReload && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }

    get().pushToast({
      tone: 'success',
      title: 'Complete project reset done',
      detail: 'Simulation, workspaces, local database, offline queue, server session & caches cleared.',
    });
  },

  setSimRunning: (running) => set({ simRunning: running }),
  setSimSpeed: (speed) => set({ simSpeed: speed }),
  setSurgeLevel: (level) => {
    const clamped = Math.max(0, Math.min(100, level));
    const arrivalMult = Number((0.65 + (clamped / 100) * 4.35).toFixed(2));
    set({ surgeLevel: clamped, arrivalMultiplier: arrivalMult });
  },
  setArrivalMultiplier: (m) => set({ arrivalMultiplier: m }),
  setDepartureMultiplier: (m) => set({ departureMultiplier: m }),

  tickSimulation: (dtSec) => {
    const s = get();
    if (!s.simRunning) return;
    const effectiveDt = dtSec * s.simSpeed;
    const nextElapsed = s.simElapsedSec + effectiveDt;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const ws = s.getActiveWorkspace();

    const stepResult = stepCrowdSimulation(ws.zones, ws.routes, {
      dtSeconds: effectiveDt,
      arrivalPressureMultiplier: s.arrivalMultiplier,
      departureRateMultiplier: s.departureMultiplier,
      warningThresholdPct: ws.event.warningThresholdPct,
      interventionThresholdPct: ws.event.interventionThresholdPct,
      activeInterventions: ws.interventions,
      seed: ws.event.simSeed + Math.floor(nextElapsed),
      nowIso,
    });

    // Advance progress bars & prune stale proposals if zone already cleared or is evacuating
    let nextInterventions = stepActuationProgress(ws.interventions, stepResult.zones, nowMs).filter(
      (item) => {
        if (item.status !== 'proposed') return true;
        const z = stepResult.zones.find((zn) => zn.id === item.zoneId);
        if (!z) return false;
        if (z.id === 'main-stage' && z.stageEvacuating) return false;
        if (z.occupancyPercentage < Math.max(35, ws.event.warningThresholdPct - 8)) return false;
        return true;
      }
    );

    // Propose explainable interventions when any major zone approaches/crosses threshold
    for (const z of stepResult.zones) {
      if (z.kind === 'corridor' || z.kind === 'medical' || z.kind === 'volunteer') continue;
      if (z.id === 'main-stage' && z.stageEvacuating) continue;
      const recs = generateInterventionRecommendations({
        eventId: ws.event.id,
        zone: z,
        allZones: stepResult.zones,
        existingInterventions: nextInterventions,
        warningPct: ws.event.warningThresholdPct,
        interventionPct: ws.event.interventionThresholdPct,
        nowIso,
      });
      for (const rec of recs) {
        nextInterventions = [rec, ...nextInterventions];
      }
    }

    // Check SLA deadlines & auto-escalate breaches
    let nextIncidents = ws.incidents;
    const newNotifications: OperationalNotification[] = [];
    nextIncidents = ws.incidents.map((inc) => {
      const sla = evaluateSLAStatus(inc, nowMs);
      if (sla.breached && !inc.slaBreached) {
        newNotifications.push({
          id: `notif-sla-${inc.id}`,
          eventId: ws.event.id,
          type: 'sla_breached',
          priority: 'critical',
          title: `SLA Breached: ${inc.title}`,
          message: `60s acknowledgment SLA expired for ${inc.locationReference}. Escalated to coordinator.`,
          relatedEntityId: inc.id,
          relatedModule: 'incidents',
          timestampIso: nowIso,
          read: false,
          dedupeKey: `sla-breach-${inc.id}`,
        });
        return { ...inc, slaBreached: true, updatedAtIso: nowIso };
      }
      return inc;
    });

    // Deduplicated congestion & explicit >100% capacity warnings (plain English)
    for (const z of stepResult.zones) {
      if (z.occupancyPercentage > 100) {
        const overKey = `overcapacity-${z.id}-${Math.floor(nowMs / 60_000)}`;
        if (!ws.notifications.some((n) => n.dedupeKey === overKey)) {
          newNotifications.push({
            id: `notif-${overKey}`,
            eventId: ws.event.id,
            type: 'congestion_warning',
            priority: 'critical',
            title: `OVER CAPACITY: ${z.name} (${z.occupancyPercentage.toFixed(1)}%)`,
            message: `${z.name} exceeded 100% safe capacity (${z.currentOccupants}/${z.configuredCapacity}). Pause arrivals and evacuate immediately.`,
            relatedEntityId: z.id,
            relatedModule: 'crowd',
            timestampIso: nowIso,
            read: false,
            dedupeKey: overKey,
          });
        }
      } else if (z.occupancyPercentage >= ws.event.interventionThresholdPct) {
        const dedupeKey = `congestion-review-${z.id}-${Math.floor(nowMs / 60_000)}`;
        if (!ws.notifications.some((n) => n.dedupeKey === dedupeKey)) {
          newNotifications.push({
            id: `notif-${dedupeKey}`,
            eventId: ws.event.id,
            type: 'intervention_review',
            priority: 'warning',
            title: `${z.name} is getting full (${Math.round(z.occupancyPercentage)}%)`,
            message: `${z.name} reached ${Math.round(z.occupancyPercentage)}%. Open Selected Area Controls to move crowd out.`,
            relatedEntityId: z.id,
            relatedModule: 'crowd',
            timestampIso: nowIso,
            read: false,
            dedupeKey,
          });
        }
      }
    }

    // Evaluate vendor delivery delays against blocked routes & scheduled arrival times
    const vendorEval = evaluateVendorDeliveries(
      ws.vendorDeliveries ?? [],
      stepResult.routes,
      nowMs
    );
    for (const delayedItem of vendorEval.newlyDelayed) {
      const vdKey = `vendor-delay-${delayedItem.id}-${Math.floor(nowMs / 120_000)}`;
      if (!ws.notifications.some((n) => n.dedupeKey === vdKey)) {
        newNotifications.push({
          id: `notif-${vdKey}`,
          eventId: ws.event.id,
          type: 'resource_shortage',
          priority: 'warning',
          title: `Vendor Delivery Delayed: ${delayedItem.vendorName}`,
          message: delayedItem.delayReason ?? `${delayedItem.itemSummary} needs route check.`,
          relatedEntityId: delayedItem.id,
          relatedModule: 'vendor-deliveries',
          timestampIso: nowIso,
          read: false,
          dedupeKey: vdKey,
        });
      }
    }

    // Move en-route responders physically along their venue walkPath toward target incident pin
    const arrivedIncidentUpdates = new Map<string, { responderId: string; coords: { x: number; z: number } }>();
    const nextResponders = ws.responders.map((r) => {
      if (r.availability !== 'en_route' || !r.targetPosition) return r;
      const path = r.walkPath && r.walkPath.length > 0 ? r.walkPath : [r.targetPosition];
      let wpIdx = Math.min(r.walkWaypointIdx ?? 0, path.length - 1);
      let curX = r.position.x;
      let curZ = r.position.z;
      let budget = 5.4 * Math.min(1.6, Math.max(0.05, effectiveDt));

      while (budget > 0 && wpIdx < path.length) {
        const wp = path[wpIdx];
        const dx = wp.x - curX;
        const dz = wp.z - curZ;
        const dist = Math.hypot(dx, dz);
        if (dist <= Math.max(0.85, budget)) {
          curX = wp.x;
          curZ = wp.z;
          budget -= dist;
          wpIdx += 1;
        } else {
          const ratio = budget / dist;
          curX += dx * ratio;
          curZ += dz * ratio;
          budget = 0;
        }
      }

      if (wpIdx >= path.length) {
        if (r.targetIncidentId) {
          arrivedIncidentUpdates.set(r.targetIncidentId, {
            responderId: r.id,
            coords: { ...r.targetPosition },
          });
        }
        return {
          ...r,
          position: { ...r.targetPosition },
          targetPosition: undefined,
          walkPath: undefined,
          walkWaypointIdx: undefined,
          availability: 'on_scene' as const,
        };
      }

      return {
        ...r,
        position: { x: curX, z: curZ },
        walkWaypointIdx: wpIdx,
      };
    });

    let nextLeds = ws.ledDisplays;
    let nextAuditEvents = ws.auditEvents;
    let nextPaAnnouncements = ws.paAnnouncements;
    let nextRespondersWithExit = nextResponders;

    if (arrivedIncidentUpdates.size > 0) {
      const arrivedZones = new Set<string>();
      nextIncidents = nextIncidents.map((inc) => {
        const arr = arrivedIncidentUpdates.get(inc.id);
        if (!arr || inc.status !== 'en_route') return inc;
        arrivedZones.add(inc.zoneId);
        try {
          return applyIncidentTransition(inc, 'on_scene', s.session.uid, 'system', nowIso, {
            note: 'Volunteer arrived on site at incident pin.',
          });
        } catch {
          return inc;
        }
      });

      if (arrivedZones.size > 0) {
        const gateAZoneNow = stepResult.zones.find((z) => z.id === 'gate-a');
        const gateBZoneNow = stepResult.zones.find((z) => z.id === 'gate-b');
        const gateAOpenNow = Boolean(gateAZoneNow?.gateOpen && gateAZoneNow?.allowsEntry !== false);
        const gateBOpenNow = Boolean(gateBZoneNow?.gateOpen && gateBZoneNow?.allowsEntry !== false);
        nextLeds = nextLeds.map((led) => {
          if (!arrivedZones.has(led.zoneId) || led.isCustomNotice) return led;
          const z = stepResult.zones.find((zn) => zn.id === led.zoneId);
          if (!z) return led;
          const altOpen = z.id === 'gate-a' ? gateBOpenNow : gateAOpenNow;
          const msg = z.restrictionOverridden
            ? buildIncidentOverrideLedMessage(z, { responderOnScene: true })
            : buildIncidentActiveLedMessage(z, { responderOnScene: true, alternateGateOpen: altOpen });
          return {
            ...led,
            message: msg,
            updatedAtIso: nowIso,
          };
        });
      }
    }

    // Dynamic Exit Gate B monitoring, upstream Plaza regulation, Gate A auto-suspension LEDs, PA, Audit & Volunteer support
    const prevGateB = ws.zones.find((z) => z.id === 'gate-b');
    const prevGateA = ws.zones.find((z) => z.id === 'gate-a');
    const nextGateB = stepResult.zones.find((z) => z.id === 'gate-b');
    const nextGateA = stepResult.zones.find((z) => z.id === 'gate-a');
    const nextStage = stepResult.zones.find((z) => z.id === 'main-stage');

    if (nextGateB) {
      const prevRisk = prevGateB?.congestionRisk ?? 'normal';
      const nextRisk = nextGateB.congestionRisk ?? 'normal';
      const prevReg = prevGateB?.regulationStatus ?? 'normal';
      const nextReg = nextGateB.regulationStatus ?? 'normal';
      const prevAutoSusp = Boolean(prevGateA?.autoEntrySuspended);
      const nextAutoSusp = Boolean(nextGateA?.autoEntrySuspended);
      const exitCleared = Boolean(nextGateB.exitCongestionCleared);

      // Update LEDs cleanly on state transitions (without overriding custom or incident alerts)
      if (nextGateB.gateOpen) {
        if (
          (nextRisk === 'elevated' || nextRisk === 'high' || nextRisk === 'critical') &&
          prevRisk !== nextRisk
        ) {
          const msg = buildGateBCongestionLedMessage();
          const tone = nextRisk === 'critical' ? ('crimson' as const) : ('amber' as const);
          nextLeds = nextLeds.map((led) =>
            led.zoneId === 'gate-b' && !led.isCustomNotice && !led.isIncidentAlert
              ? { ...led, message: msg, tone, updatedAtIso: nowIso }
              : led
          );
          if (nextRisk === 'high' || nextRisk === 'critical') {
            nextPaAnnouncements = [makePaAnnouncement('gate-b', msg, nowIso, 'Exit Gate B'), ...nextPaAnnouncements].slice(0, 20);
          }
        } else if (exitCleared) {
          const msg = buildGateBRestoredLedMessage();
          nextLeds = nextLeds.map((led) =>
            led.zoneId === 'gate-b' && !led.isCustomNotice && !led.isIncidentAlert
              ? { ...led, message: msg, tone: 'emerald' as const, updatedAtIso: nowIso }
              : led
          );
          nextPaAnnouncements = [makePaAnnouncement('gate-b', msg, nowIso, 'Exit Gate B'), ...nextPaAnnouncements].slice(0, 20);
        } else if (nextRisk === 'normal' && prevRisk !== 'normal') {
          const msg = buildGateBNormalLedMessage();
          nextLeds = nextLeds.map((led) =>
            led.zoneId === 'gate-b' && !led.isCustomNotice && !led.isIncidentAlert
              ? { ...led, message: msg, tone: 'emerald' as const, updatedAtIso: nowIso }
              : led
          );
        }
      }

      if ((nextReg === 'metering' || nextReg === 'suspended') && prevReg !== nextReg) {
        const msg = buildPlazaRegulatedEvacuationLedMessage();
        nextLeds = nextLeds.map((led) =>
          led.zoneId === 'central-plaza' && !led.isCustomNotice && !led.isIncidentAlert
            ? { ...led, message: msg, tone: 'amber' as const, updatedAtIso: nowIso }
            : led
        );
        if (prevReg === 'normal') {
          nextPaAnnouncements = [makePaAnnouncement('central-plaza', msg, nowIso, 'Central Plaza'), ...nextPaAnnouncements].slice(0, 20);
        }
      } else if (
        nextReg === 'normal' &&
        (prevReg === 'metering' || prevReg === 'suspended' || prevReg === 'restoring')
      ) {
        const restoredMsg = nextStage?.stageEvacuating
          ? buildStageEvacuationLedMessage({ exitGateBOpen: Boolean(nextGateB.gateOpen) })
          : buildNormalLedMessage({
            eventName: ws.event.name,
            gateAOpen: Boolean(nextGateA?.gateOpen && !nextAutoSusp),
            gateBOpen: Boolean(nextGateB.gateOpen),
          });
        const restoredTone = nextStage?.stageEvacuating ? ('cyan' as const) : ('emerald' as const);
        nextLeds = nextLeds.map((led) =>
          led.zoneId === 'central-plaza' && !led.isCustomNotice && !led.isIncidentAlert
            ? { ...led, message: restoredMsg, tone: restoredTone, updatedAtIso: nowIso }
            : led
        );
      }

      if (nextGateA && !nextGateA.manualGateClosed && !nextGateA.incidentRestricted) {
        if (nextAutoSusp && !prevAutoSusp) {
          const msg = buildGateAEntrySuspendedLedMessage();
          nextLeds = nextLeds.map((led) =>
            led.zoneId === 'gate-a' && !led.isCustomNotice && !led.isIncidentAlert
              ? { ...led, message: msg, tone: 'amber' as const, updatedAtIso: nowIso }
              : led
          );
          nextPaAnnouncements = [makePaAnnouncement('gate-a', msg, nowIso, 'Entry Gate A'), ...nextPaAnnouncements].slice(0, 20);
        } else if (!nextAutoSusp && prevAutoSusp) {
          const msg = buildNormalLedMessage({
            eventName: ws.event.name,
            gateAOpen: Boolean(nextGateA.gateOpen),
            gateBOpen: Boolean(nextGateB.gateOpen),
          });
          nextLeds = nextLeds.map((led) =>
            led.zoneId === 'gate-a' && !led.isCustomNotice && !led.isIncidentAlert
              ? { ...led, message: msg, tone: 'emerald' as const, updatedAtIso: nowIso }
              : led
          );
          nextPaAnnouncements = [makePaAnnouncement('gate-a', msg, nowIso, 'Entry Gate A'), ...nextPaAnnouncements].slice(0, 20);
        }
      }

      // Append tamper-evident audit records ONLY on significant state transitions
      if (nextRisk !== prevRisk && (nextRisk === 'high' || nextRisk === 'critical')) {
        const rec = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: nextAuditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: 'system',
          action: 'EXIT_CONGESTION_DETECTED',
          entityType: 'zone',
          entityId: 'gate-b',
          previousState: prevRisk,
          newState: `${nextRisk} (${nextGateB.occupancyPercentage.toFixed(1)}%, Q:${Math.round(nextGateB.upstreamWaitingQueue ?? 0)})`,
        });
        nextAuditEvents = [...nextAuditEvents, rec];
      }
      if (nextAutoSusp && !prevAutoSusp) {
        const rec = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: nextAuditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: 'system',
          action: 'GATE_A_ENTRY_SUSPENDED',
          entityType: 'zone',
          entityId: 'gate-a',
          previousState: 'entry_open',
          newState: 'auto_entry_suspended_exit_protection',
        });
        nextAuditEvents = [...nextAuditEvents, rec];
      }
      if ((nextReg === 'metering' || nextReg === 'suspended') && prevReg === 'normal') {
        const rec = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: nextAuditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: 'system',
          action: 'UPSTREAM_FLOW_REGULATED',
          entityType: 'zone',
          entityId: 'central-plaza',
          previousState: 'unregulated',
          newState: `${nextReg} (${nextGateB.upstreamReleaseRatePct ?? 100}% release)`,
        });
        nextAuditEvents = [...nextAuditEvents, rec];
      }
      if ((!nextAutoSusp && prevAutoSusp) || exitCleared) {
        const rec = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: nextAuditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: 'system',
          action: 'EXIT_FLOW_RESTORED',
          entityType: 'zone',
          entityId: 'gate-b',
          previousState: prevAutoSusp ? 'gate_a_suspended' : prevRisk,
          newState: 'normal_exit_flow_restored',
        });
        nextAuditEvents = [...nextAuditEvents, rec];
      }

      // Assign an available crowd-control volunteer to regulate exit flow during critical Gate B congestion
      const exitRegKey = 'exit-regulation-gate-b';
      const alreadyRegulating = nextRespondersWithExit.some(
        (r) => r.targetIncidentId === exitRegKey
      );
      if (nextRisk === 'critical' && !alreadyRegulating) {
        const candidate =
          nextRespondersWithExit.find(
            (r) => r.availability === 'available' && r.activeWorkload === 0 && r.skills.includes('crowd_control')
          ) ??
          nextRespondersWithExit.find(
            (r) => r.availability === 'available' && r.activeWorkload === 0
          );
        if (candidate) {
          const destPt = { x: nextGateB.center.x - 4, z: nextGateB.center.z - 2 };
          const walkPath = buildResponderWalkPath(
            candidate.currentZoneId,
            'gate-b',
            candidate.position,
            destPt,
            stepResult.routes,
            stepResult.zones
          );
          nextRespondersWithExit = nextRespondersWithExit.map((r) =>
            r.id === candidate.id
              ? {
                ...r,
                availability: 'en_route' as const,
                targetPosition: destPt,
                walkPath,
                walkWaypointIdx: 0,
                targetIncidentId: exitRegKey,
              }
              : r
          );
        }
      } else if (nextRisk === 'normal' && alreadyRegulating) {
        nextRespondersWithExit = nextRespondersWithExit.map((r) =>
          r.targetIncidentId === exitRegKey
            ? {
              ...r,
              availability: 'available' as const,
              targetPosition: undefined,
              walkPath: undefined,
              walkWaypointIdx: undefined,
              targetIncidentId: undefined,
            }
            : r
        );
      }
    }

    // Sample simulation snapshot every 15s of sim time per event (bounded to 40 snapshots)
    let nextSnapshots = ws.snapshots;
    const prevSnapSec = lastSnapshotSimSecByEvent.get(ws.event.id) ?? 0;
    if (nextElapsed - prevSnapSec >= 15) {
      lastSnapshotSimSecByEvent.set(ws.event.id, nextElapsed);
      nextSnapshots = [
        ...ws.snapshots.slice(-39),
        {
          id: `snap-${Math.round(nextElapsed)}-${nowMs}`,
          eventId: ws.event.id,
          simTimeSec: Math.round(nextElapsed),
          timestampIso: nowIso,
          seed: ws.event.simSeed,
          surgeLevel: s.surgeLevel,
          zoneOccupancies: Object.fromEntries(
            stepResult.zones.map((z) => [
              z.id,
              {
                occupants: z.currentOccupants,
                occupancyPct: z.occupancyPercentage,
                densityPerSqm: z.densityPerSqm,
              },
            ])
          ),
          totalOccupants: stepResult.totalOccupants,
          blockedRouteIds: stepResult.routes.filter((r) => r.status === 'blocked').map((r) => r.id),
          activeInterventionZoneIds: nextInterventions
            .filter((i) => i.status === 'approved' || i.status === 'modified')
            .map((i) => i.zoneId),
        },
      ];
    }

    const nextAgents = syncAgentsWithZones(
      s.agents,
      stepResult.zones,
      stepResult.routes,
      ws.event.representationRatio,
      ws.event.simSeed + Math.floor(nextElapsed),
      effectiveDt,
      nextInterventions,
      stepResult.movementEvents
    );

    const updatedNotifications =
      newNotifications.length > 0
        ? [
          ...newNotifications.filter(
            (nn) => !ws.notifications.some((ex) => ex.dedupeKey === nn.dedupeKey)
          ),
          ...ws.notifications,
        ].slice(0, 40)
        : ws.notifications;

    const nextWs: EventWorkspaceBundle = {
      ...ws,
      zones: stepResult.zones,
      routes: stepResult.routes,
      incidents: nextIncidents,
      responders: nextRespondersWithExit,
      ledDisplays: nextLeds,
      paAnnouncements: nextPaAnnouncements,
      auditEvents: nextAuditEvents,
      vendorDeliveries: vendorEval.deliveries,
      interventions: nextInterventions.slice(0, 30),
      snapshots: nextSnapshots,
      notifications: updatedNotifications,
    };

    set((prev) => ({
      simElapsedSec: nextElapsed,
      agents: nextAgents,
      workspaces: prev.workspaces.map((w) => (w.event.id === nextWs.event.id ? nextWs : w)),
    }));
  },

  toggleGateOpen: (zoneId) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Team lead role required to open or close gates' });
      return;
    }
    const nowIso = new Date().toISOString();
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    let toggledToOpen = true;
    let toggledName = zoneId;
    s.updateActiveWorkspace((ws) => {
      const target = ws.zones.find((z) => z.id === zoneId);
      if (!target || !target.isGate) return ws;
      const nextOpen = !target.gateOpen;
      toggledToOpen = nextOpen;
      toggledName = target.name;
      const nextZones = ws.zones.map((z) =>
        z.id === zoneId
          ? {
            ...z,
            gateOpen: nextOpen,
            manualGateClosed: !nextOpen,
            restrictionOverridden: nextOpen && z.incidentRestricted ? true : z.restrictionOverridden,
            entryRatePerMin: nextOpen ? z.entryRatePerMin : 0,
            exitRatePerMin: nextOpen ? z.exitRatePerMin : 0,
            lastUpdatedIso: nowIso,
          }
          : z
      );
      const gateAZone = nextZones.find((z) => z.id === 'gate-a');
      const gateBZone = nextZones.find((z) => z.id === 'gate-b');
      const gateAOpen = Boolean(gateAZone?.gateOpen && gateAZone?.allowsEntry !== false);
      const gateBEntryOpen = Boolean(gateBZone?.gateOpen && gateBZone?.allowsEntry !== false);
      const gateBExitOpen = Boolean(gateBZone?.gateOpen);
      const alternateOpen = zoneId === 'gate-a' ? gateBEntryOpen : gateAOpen;
      const nextLedMsg = nextOpen
        ? zoneId === 'gate-a'
          ? buildNormalLedMessage({ eventName: ws.event.name, gateAOpen, gateBOpen: gateBExitOpen })
          : buildGateBNormalLedMessage()
        : buildGateClosedLedMessage(target, { alternateGateOpen: alternateOpen });
      const nextTone = nextOpen ? ('emerald' as const) : ('amber' as const);
      const nextLeds = ws.ledDisplays.map((led) =>
        led.zoneId === zoneId
          ? {
            ...led,
            message: nextLedMsg,
            tone: nextTone,
            isIncidentAlert: false,
            isCustomNotice: false,
            updatedAtIso: nowIso,
          }
          : led
      );
      const newPa = makePaAnnouncement(zoneId, nextLedMsg, nowIso, target.name);
      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        nextZones,
        ws.routes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: nextOpen ? 'GATE_OPENED' : 'GATE_CLOSED',
        entityType: 'zone',
        entityId: zoneId,
        previousState: target.gateOpen ? 'open' : 'closed',
        newState: nextOpen ? 'open' : 'closed',
      });
      return {
        ...ws,
        zones: nextZones,
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: appendOperatorAction(
          ws,
          s.simElapsedSec,
          nextOpen ? 'GATE_OPENED' : 'GATE_CLOSED',
          nowIso,
          { zoneId }
        ),
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
    s.pushToast({
      tone: toggledToOpen ? 'success' : 'warning',
      title: toggledToOpen ? `${toggledName} Opened` : `${toggledName} Closed`,
      detail: toggledToOpen
        ? 'Visitors can now walk through this gate.'
        : 'All new visitors and foot traffic at this gate are stopped.',
    });
  },

  toggleZoneRestrictionOverride: (zoneId) => {
    const s = get();
    const nowIso = new Date().toISOString();
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    let nextOverridden = false;
    let zoneName = zoneId;
    s.updateActiveWorkspace((ws) => {
      const target = ws.zones.find((z) => z.id === zoneId);
      if (!target || !target.incidentRestricted) return ws;
      nextOverridden = !target.restrictionOverridden;
      zoneName = target.name;
      const nextZones = ws.zones.map((z) => {
        if (z.id !== zoneId) return z;
        const nextGateOpen = z.isGate
          ? nextOverridden
            ? !z.manualGateClosed
            : false
          : z.gateOpen;
        return {
          ...z,
          restrictionOverridden: nextOverridden,
          gateOpen: nextGateOpen,
          lastUpdatedIso: nowIso,
        };
      });
      const responderOnScene = ws.responders.some(
        (r) =>
          (r.availability === 'on_scene' && r.currentZoneId === zoneId) ||
          (r.targetIncidentId && target.activeIncidentIds.includes(r.targetIncidentId) && r.availability === 'on_scene')
      );
      const gateAZone = nextZones.find((z) => z.id === 'gate-a');
      const gateBZone = nextZones.find((z) => z.id === 'gate-b');
      const gateAOpen = Boolean(gateAZone?.gateOpen && gateAZone?.allowsEntry !== false);
      const gateBEntryOpen = Boolean(gateBZone?.gateOpen && gateBZone?.allowsEntry !== false);
      const alternateOpen = zoneId === 'gate-a' ? gateBEntryOpen : gateAOpen;
      const nextMsg = nextOverridden
        ? buildIncidentOverrideLedMessage(target, { responderOnScene })
        : buildIncidentActiveLedMessage(target, { responderOnScene, alternateGateOpen: alternateOpen });
      const nextTone = nextOverridden ? ('amber' as const) : ('crimson' as const);
      const nextLeds = ws.ledDisplays.map((led) =>
        led.zoneId === zoneId
          ? {
            ...led,
            message: nextMsg,
            tone: nextTone,
            isIncidentAlert: !nextOverridden,
            isCustomNotice: false,
            updatedAtIso: nowIso,
          }
          : led
      );
      const newPa = makePaAnnouncement(zoneId, nextMsg, nowIso, target.name);
      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        nextZones,
        ws.routes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: nextOverridden ? 'INCIDENT_RESTRICTION_OVERRIDDEN' : 'INCIDENT_RESTRICTION_RESTORED',
        entityType: 'zone',
        entityId: zoneId,
        previousState: target.restrictionOverridden ? 'override_open' : 'restricted',
        newState: nextOverridden ? 'override_open' : 'restricted',
      });
      return {
        ...ws,
        zones: nextZones,
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
    s.pushToast({
      tone: nextOverridden ? 'info' : 'warning',
      title: nextOverridden
        ? `${zoneName} Kept Open (Override)`
        : `${zoneName} Restricted Until Fixed`,
      detail: nextOverridden
        ? 'Visitors can pass carefully while the volunteer team works on site.'
        : 'Hazard barrier active — crowd flow paused here until resolved.',
    });
  },

  updateLedDisplayMessage: (zoneId, message, tone = 'cyan') => {
    const cleanMsg = message.trim().toUpperCase();
    if (!cleanMsg) return;
    const s = get();
    const nowIso = new Date().toISOString();
    let updatedZoneName = zoneId;
    s.updateActiveWorkspace((ws) => {
      const zone = ws.zones.find((z) => z.id === zoneId);
      if (zone) updatedZoneName = zone.name;
      const nextLeds = ws.ledDisplays.map((led) =>
        led.zoneId === zoneId
          ? {
            ...led,
            message: cleanMsg,
            tone,
            isCustomNotice: true,
            isIncidentAlert: tone === 'crimson',
            updatedAtIso: nowIso,
          }
          : led
      );
      const newPa = makePaAnnouncement(zoneId, cleanMsg, nowIso, updatedZoneName);
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'LED_BOARD_UPDATED',
        entityType: 'zone',
        entityId: zoneId,
        previousState: 'auto',
        newState: cleanMsg.slice(0, 80),
      });
      return {
        ...ws,
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    s.pushToast({
      tone: 'success',
      title: '3D LED Board Updated',
      detail: `Public notice updated for ${updatedZoneName}.`,
    });
  },

  toggleStageEntryClosed: () => {
    const s = get();
    const nowIso = new Date().toISOString();
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    let nextClosed = true;
    s.updateActiveWorkspace((ws) => {
      const stage = ws.zones.find((z) => z.id === 'main-stage');
      if (!stage) return ws;
      nextClosed = !stage.stageEntryClosed;
      const nextZones = ws.zones.map((z) =>
        z.id === 'main-stage'
          ? {
            ...z,
            stageEntryClosed: nextClosed,
            stageEvacuating: nextClosed ? z.stageEvacuating : false,
            lastUpdatedIso: nowIso,
          }
          : z
      );
      const gateAOpen = Boolean(nextZones.find((z) => z.id === 'gate-a')?.gateOpen);
      const gateBOpen = Boolean(nextZones.find((z) => z.id === 'gate-b')?.gateOpen);
      const nextMsg = nextClosed
        ? 'MAIN STAGE ENTRY PAUSED — PLEASE WAIT IN CENTRAL PLAZA. THANK YOU FOR YOUR PATIENCE.'
        : buildNormalLedMessage({ eventName: ws.event.name, gateAOpen, gateBOpen });
      const nextLeds = ws.ledDisplays.map((led) =>
        (led.zoneId === 'central-plaza' || led.zoneId === 'main-stage') && !led.isIncidentAlert
          ? {
            ...led,
            message: nextMsg,
            tone: nextClosed ? ('amber' as const) : ('emerald' as const),
            isIncidentAlert: false,
            isCustomNotice: false,
            updatedAtIso: nowIso,
          }
          : led
      );
      const newPa = makePaAnnouncement('main-stage', nextMsg, nowIso, 'Main Stage');
      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        nextZones,
        ws.routes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: nextClosed ? 'STAGE_ENTRY_STOPPED' : 'STAGE_ENTRY_OPENED',
        entityType: 'zone',
        entityId: 'main-stage',
        previousState: stage.stageEntryClosed ? 'closed' : 'open',
        newState: nextClosed ? 'closed' : 'open',
      });
      return {
        ...ws,
        zones: nextZones,
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: appendOperatorAction(
          ws,
          s.simElapsedSec,
          nextClosed ? 'STAGE_ENTRY_STOPPED' : 'STAGE_ENTRY_OPENED',
          nowIso,
          { zoneId: 'main-stage' }
        ),
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
    s.pushToast({
      tone: nextClosed ? 'warning' : 'success',
      title: nextClosed ? 'Main Stage Entry Stopped' : 'Main Stage Entry Open',
      detail: nextClosed
        ? 'No new people can walk from Central Plaza into Main Stage.'
        : 'Visitors can enter Main Stage normally again.',
    });
  },

  toggleStageEvacuation: () => {
    const s = get();
    const nowIso = new Date().toISOString();
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    let nextEvac = true;
    s.updateActiveWorkspace((ws) => {
      const stage = ws.zones.find((z) => z.id === 'main-stage');
      if (!stage) return ws;
      nextEvac = !stage.stageEvacuating;
      const nextZones = ws.zones.map((z) => {
        if (z.id === 'main-stage') {
          return {
            ...z,
            stageEvacuating: nextEvac,
            stageEntryClosed: nextEvac,
            lastUpdatedIso: nowIso,
          };
        }
        if (z.id === 'gate-b' && nextEvac) {
          return { ...z, gateOpen: true, manualGateClosed: false, lastUpdatedIso: nowIso };
        }
        return z;
      });
      const gateAOpen = Boolean(nextZones.find((z) => z.id === 'gate-a')?.gateOpen);
      const gateBOpen = Boolean(nextZones.find((z) => z.id === 'gate-b')?.gateOpen);
      const evacLedMsg = nextEvac
        ? buildStageEvacuationLedMessage({ exitGateBOpen: gateBOpen })
        : buildNormalLedMessage({ eventName: ws.event.name, gateAOpen, gateBOpen });
      const nextLeds = ws.ledDisplays.map((led) =>
        (led.zoneId === 'main-stage' || led.zoneId === 'central-plaza' || led.zoneId === 'gate-b') &&
          !led.isIncidentAlert
          ? {
            ...led,
            message: evacLedMsg,
            tone: nextEvac ? ('cyan' as const) : ('emerald' as const),
            isIncidentAlert: false,
            isCustomNotice: false,
            updatedAtIso: nowIso,
          }
          : led
      );
      const paText = nextEvac
        ? 'Attention Main Stage guests: Main Stage is at capacity. Please follow the green arrows through Central Plaza to Exit Gate B. Thank you for your patience.'
        : 'Main Stage walkways are back to normal circulation.';
      const newPa = {
        id: nextUniqueId('pa'),
        zoneId: 'main-stage',
        language: 'en' as LanguageCode,
        englishCaption: paText,
        originalCaption: paText,
        timestampIso: nowIso,
        isVirtual: true as const,
      };
      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        nextZones,
        ws.routes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: nextEvac ? 'STAGE_EVACUATION_STARTED' : 'STAGE_EVACUATION_STOPPED',
        entityType: 'zone',
        entityId: 'main-stage',
        previousState: stage.stageEvacuating ? 'evacuating' : 'normal',
        newState: nextEvac ? 'evacuating -> plaza -> exit_gate_b' : 'normal',
      });
      const nextInterventions = nextEvac
        ? ws.interventions.filter((i) => !(i.zoneId === 'main-stage' && i.status === 'proposed'))
        : ws.interventions;
      return {
        ...ws,
        zones: nextZones,
        ledDisplays: nextLeds,
        interventions: nextInterventions,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: appendOperatorAction(
          ws,
          s.simElapsedSec,
          nextEvac ? 'STAGE_EVACUATION_STARTED' : 'STAGE_EVACUATION_STOPPED',
          nowIso,
          { zoneId: 'main-stage' }
        ),
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
    s.pushToast({
      tone: nextEvac ? 'success' : 'info',
      title: nextEvac ? 'Moving Crowd Out of Main Stage' : 'Stage Evacuation Paused',
      detail: nextEvac
        ? 'Visitors are turning around to walk through Central Plaza and Exit Gate B.'
        : 'Main Stage crowd clearing has stopped.',
    });
  },

  toggleFoodStallsRelocated: () => {
    const s = get();
    const nowIso = new Date().toISOString();
    let relocated = true;
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    s.updateActiveWorkspace((ws) => {
      const stalls = ws.zones.find((z) => z.id === 'vendor-dock');
      if (!stalls) return ws;
      relocated = !stalls.stallsRelocated;
      const targetCenter = relocated ? { x: 26, z: 10 } : { x: 26, z: -4 };
      const dz = targetCenter.z - stalls.center.z;
      const hw = stalls.size.width / 2;
      const hd = stalls.size.depth / 2;
      const targetPolygon: Point2D[] = [
        { x: targetCenter.x - hw, z: targetCenter.z - hd },
        { x: targetCenter.x + hw, z: targetCenter.z - hd },
        { x: targetCenter.x + hw, z: targetCenter.z + hd },
        { x: targetCenter.x - hw, z: targetCenter.z + hd },
      ];
      const nextZones = ws.zones.map((z) =>
        z.id === 'vendor-dock'
          ? {
            ...z,
            stallsRelocated: relocated,
            center: targetCenter,
            polygon: targetPolygon,
            lastUpdatedIso: nowIso,
          }
          : z
      );
      const zoneById = new Map(nextZones.map((z) => [z.id, z]));
      const nextRoutes = ws.routes.map((r) => {
        if (r.fromZoneId !== 'vendor-dock' && r.toZoneId !== 'vendor-dock') return r;
        let nextWaypoints = r.waypoints;
        if (r.id === 'route-plaza-vendor') {
          nextWaypoints = relocated ? [{ x: 14, z: 8 }] : [{ x: 14, z: 2 }];
        } else if (r.id === 'route-gatea-vendor') {
          nextWaypoints = relocated ? [{ x: 2, z: 16 }, { x: 16, z: 13 }] : [{ x: 2, z: 16 }, { x: 16, z: 10 }];
        } else if (r.id === 'route-gateb-vendor') {
          nextWaypoints = relocated ? [{ x: 26, z: 16 }] : [{ x: 26, z: 9 }];
        } else if (r.id === 'route-vendor-stage') {
          nextWaypoints = relocated ? [{ x: 18, z: -5 }] : [{ x: 18, z: -15 }];
        }
        const fromZ = zoneById.get(r.fromZoneId);
        const toZ = zoneById.get(r.toZoneId);
        const nextLen =
          fromZ && toZ
            ? computePolylineMeters([fromZ.center, ...nextWaypoints, toZ.center])
            : r.lengthMeters;
        return {
          ...r,
          waypoints: nextWaypoints,
          lengthMeters: nextLen,
        };
      });
      const nextResources = ws.resources.map((res) =>
        res.currentZoneId === 'vendor-dock' && res.availability !== 'on_site'
          ? {
            ...res,
            position: {
              x: res.position.x,
              z: res.position.z + dz,
            },
          }
          : res
      );
      const nextMsg = relocated
        ? 'FOOD & WATER STALLS MOVED TO QUIETER EAST LAWN — FOLLOW SIGNS.'
        : 'FOOD & WATER STALLS OPEN — STAY HYDRATED';
      const nextLeds = ws.ledDisplays.map((led) =>
        led.zoneId === 'vendor-dock' && !led.isIncidentAlert
          ? {
            ...led,
            message: nextMsg,
            tone: relocated ? ('amber' as const) : ('emerald' as const),
            isIncidentAlert: false,
            isCustomNotice: false,
            updatedAtIso: nowIso,
          }
          : led
      );
      const newPa = makePaAnnouncement('vendor-dock', nextMsg, nowIso, 'Food & Water Stalls');
      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        nextZones,
        nextRoutes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: relocated ? 'STALLS_MOVED_QUIETER_AREA' : 'STALLS_RETURNED',
        entityType: 'zone',
        entityId: 'vendor-dock',
        previousState: stalls.stallsRelocated ? 'relocated' : 'default',
        newState: relocated ? 'relocated (east lawn)' : 'default',
      });
      return {
        ...ws,
        zones: nextZones,
        routes: nextRoutes,
        resources: nextResources,
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: relocated
          ? appendOperatorAction(ws, s.simElapsedSec, 'STALLS_RELOCATED', nowIso, {
            zoneId: 'vendor-dock',
          })
          : ws.operatorTimeline,
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
    s.pushToast({
      tone: 'success',
      title: relocated ? 'Food & Water Stalls Moved to Quieter Area' : 'Food & Water Stalls Returned',
      detail: relocated
        ? 'Stalls shifted south along the quieter East Lawn to keep walkways clear.'
        : 'Stalls moved back to their original spot.',
    });
  },

  toggleRouteStatus: (routeId, nextStatus) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required to modify routes' });
      return;
    }
    const nowIso = new Date().toISOString();
    let updatedAgentsSnapshot: CrowdAgent[] | null = null;
    s.updateActiveWorkspace((ws) => {
      const route = ws.routes.find((r) => r.id === routeId);
      if (!route) return ws;
      const nextRoutes = ws.routes.map((r) => (r.id === routeId ? { ...r, status: nextStatus } : r));
      const extraNotifs: OperationalNotification[] = [];

      // Reroute active en_route responders dynamically around newly blocked/unblocked routes
      const nextResponders = ws.responders.map((resp) => {
        if (resp.availability !== 'en_route' || !resp.targetPosition || !resp.targetIncidentId) {
          return resp;
        }
        const inc = ws.incidents.find((i) => i.id === resp.targetIncidentId);
        if (!inc) return resp;
        const routeCheck = findShortestRoutePath(
          resp.currentZoneId,
          inc.zoneId,
          nextRoutes,
          'responder',
          ws.zones
        );
        if (!routeCheck.reachable) {
          extraNotifs.push({
            id: nextUniqueId(`notif-resp-iso-${resp.id}`),
            eventId: ws.event.id,
            type: 'route_blockage',
            priority: 'critical',
            title: `Responder Route Blocked: ${resp.name}`,
            message: `No safe route remains to ${inc.locationReference} after blocking ${route.name}.`,
            relatedEntityId: inc.id,
            relatedModule: 'incidents',
            timestampIso: nowIso,
            read: false,
            dedupeKey: `resp-iso-${resp.id}-${routeId}-${nowIso}`,
          });
          return resp;
        }
        const newPath = buildResponderWalkPath(
          resp.currentZoneId,
          inc.zoneId,
          resp.position,
          resp.targetPosition,
          nextRoutes,
          ws.zones
        );
        return {
          ...resp,
          walkPath: newPath,
          walkWaypointIdx: 0,
        };
      });

      updatedAgentsSnapshot = syncAgentsWithZones(
        s.agents,
        ws.zones,
        nextRoutes,
        ws.event.representationRatio,
        ws.event.simSeed + Math.floor(s.simElapsedSec),
        0.1,
        ws.interventions
      );

      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'ROUTE_STATUS_CHANGED',
        entityType: 'route',
        entityId: routeId,
        previousState: route.status,
        newState: nextStatus,
      });
      const blockNotifs: OperationalNotification[] =
        nextStatus === 'blocked'
          ? [
            {
              id: nextUniqueId(`notif-block-${routeId}`),
              eventId: ws.event.id,
              type: 'route_blockage',
              priority: 'critical',
              title: `Route Blocked: ${route.name}`,
              message: `Route marked blocked. Routing engine excluded this corridor and updated active responders.`,
              relatedEntityId: routeId,
              relatedModule: 'resources',
              timestampIso: nowIso,
              read: false,
              dedupeKey: `block-${routeId}-${Date.now()}`,
            },
          ]
          : [];
      const vendorEval = evaluateVendorDeliveries(ws.vendorDeliveries ?? [], nextRoutes, Date.now());
      const delayNotifs: OperationalNotification[] = vendorEval.newlyDelayed.map((d) => ({
        id: nextUniqueId(`notif-vd-${d.id}`),
        eventId: ws.event.id,
        type: 'resource_shortage',
        priority: 'warning',
        title: `Delivery Delayed: ${d.vendorName}`,
        message: d.delayReason ?? 'Delivery route blocked — safe non-emergency reroute required.',
        relatedEntityId: d.id,
        relatedModule: 'vendor-deliveries',
        timestampIso: nowIso,
        read: false,
        dedupeKey: `vd-delay-${d.id}-${Date.now()}`,
      }));
      return {
        ...ws,
        routes: nextRoutes,
        responders: nextResponders,
        vendorDeliveries: vendorEval.deliveries,
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: appendOperatorAction(
          ws,
          s.simElapsedSec,
          nextStatus === 'blocked' ? 'ROUTE_BLOCKED' : 'ROUTE_OPENED',
          nowIso,
          { routeId }
        ),
        notifications: [...blockNotifs, ...delayNotifs, ...extraNotifs, ...ws.notifications].slice(0, 40),
      };
    }, true);
    if (updatedAgentsSnapshot) {
      set({ agents: updatedAgentsSnapshot });
    }
  },

  updateZoneOccupancyManual: (zoneId, occupants, source) => {
    const s = get();
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const zones = ws.zones.map((z) => {
        if (z.id !== zoneId) return z;
        const metrics = calculateZoneMetrics(occupants, z.usableAreaSqm, z.configuredCapacity);
        const updatedBase = {
          ...z,
          currentOccupants: occupants,
          occupancyPercentage: metrics.occupancyPercentage,
          densityPerSqm: metrics.densityPerSqm,
          dataSource: source,
          lastUpdatedIso: nowIso,
          dataQuality: 'high' as const,
        };
        const fc = computeZoneForecast(
          updatedBase,
          0,
          ws.event.warningThresholdPct,
          ws.event.interventionThresholdPct,
          Date.now()
        );
        return { ...updatedBase, ...fc };
      });
      return { ...ws, zones };
    }, true);
    s.pushToast({ tone: 'success', title: 'Occupancy reading recorded', detail: `Source: ${source}` });
  },

  submitVolunteerCrowdCheck: (zoneId, occupancyPct, levelLabel) => {
    const s = get();
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const targetZone = ws.zones.find((z) => z.id === zoneId) ?? ws.zones.find((z) => z.id === 'central-plaza') ?? ws.zones[0];
      if (!targetZone) return ws;

      const nextZones = ws.zones.map((z) => {
        if (z.id !== targetZone.id) return z;
        const currentOccupants = Math.round((occupancyPct / 100) * z.configuredCapacity);
        const metrics = calculateZoneMetrics(currentOccupants, z.usableAreaSqm, z.configuredCapacity);
        const updatedBase = {
          ...z,
          currentOccupants,
          occupancyPercentage: metrics.occupancyPercentage,
          densityPerSqm: metrics.densityPerSqm,
          dataSource: 'volunteer_headcount' as const,
          lastUpdatedIso: nowIso,
          dataQuality: 'high' as const,
        };
        const fc = computeZoneForecast(
          updatedBase,
          0,
          ws.event.warningThresholdPct,
          ws.event.interventionThresholdPct,
          Date.now()
        );
        return { ...updatedBase, ...fc };
      });

      const newNotification: OperationalNotification = {
        id: nextUniqueId('notif'),
        eventId: ws.event.id,
        type: 'intervention_review',
        priority: occupancyPct >= 75 ? 'critical' : 'info',
        title: `Volunteer Crowd Check: ${targetZone.name} (${levelLabel} · ${occupancyPct}%)`,
        message: `Field volunteer reported crowd level at ${targetZone.name} is ${levelLabel} (${occupancyPct}% capacity).`,
        relatedEntityId: targetZone.id,
        relatedModule: 'crowd',
        timestampIso: nowIso,
        read: false,
        dedupeKey: `vol-check-${targetZone.id}-${Math.floor(Date.now() / 30_000)}`,
      };

      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'ZONE_OCCUPANCY_UPDATED',
        entityType: 'zone',
        entityId: targetZone.id,
        previousState: `${Math.round(targetZone.occupancyPercentage)}%`,
        newState: `${occupancyPct}% (${levelLabel})`,
      });

      return {
        ...ws,
        zones: nextZones,
        notifications: [newNotification, ...ws.notifications].slice(0, 50),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    s.pushToast({ tone: 'success', title: 'Crowd Check Submitted', detail: `Zone updated to ${occupancyPct}% (${levelLabel})` });
  },

  ingestFieldReport: async (input) => {
    const s = get();
    const ws = s.getActiveWorkspace();
    const targetEventId = ws.event.id;
    const startedDemoRunId = activeDemoRunId;
    const nowIso = new Date().toISOString();
    const isOffline = s.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false);
    const langHint = input.preferredLanguage ?? s.incomingLanguageHint;
    const cleanText = (input.text ?? '').trim();

    if (cleanText.length < 2 && !(input.audioBase64 && input.audioMimeType)) {
      s.pushToast({
        tone: 'warning',
        title: 'Message or audio clip required',
        detail: 'Enter a short description or record a voice clip before submitting.',
      });
      return null;
    }

    const dedupeKey = cleanText
      ? `${targetEventId}:${cleanText.toLowerCase().replace(/\s+/g, ' ')}`
      : `${targetEventId}:audio:${input.audioMimeType}:${input.audioBase64?.length ?? 0}:${Math.floor(Date.now() / 4000)}`;
    if (inFlightIngestKeys.has(dedupeKey)) {
      s.pushToast({
        tone: 'info',
        title: 'Duplicate report ignored',
        detail: 'This message is already being processed.',
      });
      return null;
    }
    inFlightIngestKeys.add(dedupeKey);

    const msgId = nextUniqueId('msg');
    const incidentId = nextUniqueId('inc');

    try {
      let parsed: ParsedIncidentResult;
      if (isOffline) {
        parsed = parseIncidentLocally({
          text: cleanText,
          preferredLanguage: langHint,
          zones: ws.zones,
          isVoiceSimulated: input.isVoiceSimulated,
          hasAudioClip: Boolean(input.audioBase64),
        });
        const qItem: OfflineQueueItem = {
          id: nextUniqueId('oq'),
          idempotencyKey: `idem-inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          eventId: targetEventId,
          kind: 'incident_report',
          payload: {
            text: cleanText,
            channel: input.channel,
            preferredLanguage: langHint,
            ...(input.audioBase64 && input.audioMimeType
              ? {
                  audioBase64: input.audioBase64,
                  audioMimeType: input.audioMimeType,
                  fieldMessageId: msgId,
                  incidentId,
                }
              : {}),
          },
          createdAtIso: nowIso,
          retryCount: 0,
          status: 'pending',
        };
        await enqueueOfflineItem(qItem);
        if (startedDemoRunId !== activeDemoRunId) return null;
        set((prev) => ({ offlineQueue: [...prev.offlineQueue, qItem] }));
        void saveLocalWorkspace(get().getActiveWorkspace());
      } else {
        try {
          const t0 = performance.now();
          const headers = await apiAuthHeaders(s.session, {
            'Content-Type': 'application/json',
          });
          const resp = await fetch('/api/v1/ingest', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              eventId: targetEventId,
              text: cleanText,
              preferredLanguage: langHint,
              channel: input.channel,
              imageBase64: input.imageBase64,
              imageMimeType: input.imageMimeType,
              audioBase64: input.audioBase64,
              audioMimeType: input.audioMimeType,
              senderName: input.senderName ?? s.session.displayName,
            }),
          });
          const lat = Math.round(performance.now() - t0);
          if (!resp.ok) {
            const errBody = await resp.json().catch(() => ({ error: 'Ingestion failed' }));
            if (resp.status === 429) {
              s.pushToast({ tone: 'warning', title: 'Rate limit reached', detail: errBody.error });
            }
            throw new Error(errBody.error || `HTTP ${resp.status}`);
          }
          const data = await resp.json();
          parsed = data.parsed as ParsedIncidentResult;
          set((prev) => ({
            geminiStatus: parsed.aiSource === 'gemini' ? 'verified' : prev.geminiStatus,
            telemetry: {
              ...prev.telemetry,
              aiIngestionLatenciesMs: [...prev.telemetry.aiIngestionLatenciesMs.slice(-29), data.latencyMs ?? lat],
            },
          }));
        } catch (err) {
          s.captureException('network', err instanceof Error ? err.message : 'Ingest fallback triggered', '/api/v1/ingest');
          parsed = parseIncidentLocally({
            text: cleanText,
            preferredLanguage: langHint,
            zones: ws.zones,
            isVoiceSimulated: input.isVoiceSimulated,
            hasAudioClip: Boolean(input.audioBase64),
          });
        }
      }

      if (startedDemoRunId !== activeDemoRunId) {
        return null;
      }

      const latestState = get();
      const targetWs = latestState.workspaces.find((w) => w.event.id === targetEventId);
      if (!targetWs) return null;

      const zone = targetWs.zones.find((z) => z.id === parsed.resolvedZoneId) ?? targetWs.zones[0];
      const pendingTranscription = Boolean(
        input.audioBase64 && cleanText.length < 2 && parsed.aiSource !== 'gemini'
      );
      const transcriptionSource: FieldMessage['transcriptionSource'] = input.isVoiceSimulated
        ? 'simulated_sample'
        : pendingTranscription
          ? 'pending_offline'
          : parsed.aiSource === 'gemini'
            ? 'gemini'
            : undefined;
      const fieldMsg: FieldMessage = {
        id: msgId,
        eventId: targetEventId,
        channel: input.channel,
        originalText: parsed.originalMessage,
        detectedLanguage: parsed.detectedLanguage,
        transcription: parsed.transcription,
        pendingTranscription,
        transcriptionSource,
        translatedText: parsed.englishTranslation,
        attachmentName: input.imageMimeType
          ? 'Photo Evidence'
          : input.audioMimeType
            ? 'Voice Clip'
            : undefined,
        senderName: input.senderName ?? latestState.session.displayName,
        senderUid: latestState.session.uid,
        createdAtIso: nowIso,
        aiSource: parsed.aiSource,
        modelUsed: parsed.modelUsed,
        confidence: parsed.confidence,
      };

      const matchedDelivery =
        parsed.category === 'vendor_delivery_issue'
          ? (targetWs.vendorDeliveries ?? []).find(
              (d) =>
                d.status !== 'delivered' &&
                (d.status === 'delayed' ||
                  d.destinationZoneId === zone.id ||
                  d.originZoneId === zone.id)
            ) ?? (targetWs.vendorDeliveries ?? []).find((d) => d.status !== 'delivered')
          : undefined;

      // Semantic deduplication: merge additional reports for an active unresolved incident in the same zone & category
      const existingActive = targetWs.incidents.find(
        (inc) =>
          inc.zoneId === zone.id &&
          inc.category === parsed.category &&
          inc.status !== 'resolved' &&
          inc.status !== 'closed' &&
          inc.status !== 'cancelled'
      );

      if (existingActive) {
        latestState.updateWorkspaceById(
          targetEventId,
          (curr) => {
            const noteLine = `[${input.channel}] ${parsed.englishTranslation}`;
            const updatedIncidents = curr.incidents.map((inc) =>
              inc.id === existingActive.id
                ? {
                  ...inc,
                  linkedVendorDeliveryId: inc.linkedVendorDeliveryId ?? matchedDelivery?.id,
                  notes: [...inc.notes, noteLine],
                  updatedAtIso: nowIso,
                }
                : inc
            );
            const audit = createAuditRecord({
              id: nextUniqueId('audit'),
              existingChain: curr.auditEvents,
              eventId: curr.event.id,
              timestampIso: nowIso,
              actorId: latestState.session.uid,
              actorRole: latestState.session.role,
              action: 'INCIDENT_REPORT_MERGED',
              entityType: 'incident',
              entityId: existingActive.id,
              previousState: `${existingActive.notes.length} notes`,
              newState: `merged follow-up in ${zone.name}`,
            });
            return {
              ...curr,
              fieldMessages: [fieldMsg, ...curr.fieldMessages],
              incidents: updatedIncidents,
              auditEvents: [...curr.auditEvents, audit],
            };
          },
          true
        );
        if (get().activeEventId === targetEventId) {
          set({ selectedIncidentId: existingActive.id, selectedZoneId: zone.id });
        }
        s.pushToast({
          tone: 'info',
          title: `Report added to active ${zone.shortCode} incident`,
          detail: 'Attached follow-up message without creating a duplicate pin.',
        });
        return get().getActiveWorkspace().incidents.find((i) => i.id === existingActive.id) ?? existingActive;
      }

      const newIncident: Incident = {
        id: incidentId,
        eventId: targetEventId,
        title: `${parsed.category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} · ${zone.shortCode}`,
        originalMessage: parsed.originalMessage,
        translatedMessage: parsed.englishTranslation,
        detectedLanguage: parsed.detectedLanguage,
        transcription: parsed.transcription,
        category: parsed.category,
        locationReference: parsed.locationReference,
        zoneId: zone.id,
        coordinates: {
          x: zone.center.x + ((targetWs.incidents.length % 3) - 1) * 2.2,
          z: zone.center.z + ((targetWs.incidents.length % 2) - 0.5) * 2.2,
        },
        severity: parsed.severity,
        urgencyScore: parsed.urgencyScore,
        confidence: parsed.confidence,
        requiredSkills: parsed.requiredSkills,
        suggestedResponse: parsed.suggestedResponse,
        evidenceSummary: parsed.relevantEvidence,
        missingInformation: parsed.missingInformation,
        requiresHumanReview: parsed.requiresHumanReview,
        reviewReasons: parsed.reviewReasons,
        aiSource: parsed.aiSource,
        modelUsed: parsed.modelUsed,
        linkedVendorDeliveryId: matchedDelivery?.id,
        status: parsed.requiresHumanReview ? 'reported' : 'triaged',
        slaBreached: false,
        notes: [],
        reportedByUid: latestState.session.uid,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        history: [
          {
            status: parsed.requiresHumanReview ? 'reported' : 'triaged',
            timestampIso: nowIso,
            actorId: latestState.session.uid,
            actorRole: latestState.session.role,
            note: `Ingested via ${input.channel} (${parsed.aiSource}${parsed.modelUsed ? ` · ${parsed.modelUsed}` : ''})`,
          },
        ],
      };

      let updatedAgentsOnRestrict: CrowdAgent[] | null = null;
      latestState.updateWorkspaceById(
        targetEventId,
        (curr) => {
          const nextZones = curr.zones.map((z) => {
            if (z.id !== zone.id) return z;
            return {
              ...z,
              activeIncidentIds: [incidentId, ...z.activeIncidentIds],
              incidentRestricted: true,
              restrictionOverridden: false,
              gateOpen: z.isGate ? false : z.gateOpen,
              entryRatePerMin: z.isGate ? 0 : z.entryRatePerMin,
              exitRatePerMin: z.isGate ? 0 : z.exitRatePerMin,
              lastUpdatedIso: nowIso,
            };
          });
          const gateAZone = nextZones.find((z) => z.id === 'gate-a');
          const gateBZone = nextZones.find((z) => z.id === 'gate-b');
          const gateAOpen = Boolean(gateAZone?.gateOpen && gateAZone?.allowsEntry !== false);
          const gateBEntryOpen = Boolean(gateBZone?.gateOpen && gateBZone?.allowsEntry !== false);
          const alternateOpen = zone.id === 'gate-a' ? gateBEntryOpen : gateAOpen;
          const incidentLedMsg = buildIncidentActiveLedMessage(zone, {
            responderOnScene: false,
            alternateGateOpen: alternateOpen,
          });
          const nextLeds = curr.ledDisplays.map((led) =>
            led.zoneId === zone.id
              ? {
                ...led,
                message: incidentLedMsg,
                tone: 'crimson' as const,
                isIncidentAlert: true,
                isCustomNotice: false,
                updatedAtIso: nowIso,
              }
              : led
          );
          const newPa = makePaAnnouncement(zone.id, incidentLedMsg, nowIso, zone.name);
          if (get().activeEventId === targetEventId) {
            updatedAgentsOnRestrict = syncAgentsWithZones(
              get().agents,
              nextZones,
              curr.routes,
              curr.event.representationRatio,
              curr.event.simSeed + Math.floor(get().simElapsedSec),
              0.1,
              curr.interventions
            );
          }

          const audit = createAuditRecord({
            id: nextUniqueId('audit'),
            existingChain: curr.auditEvents,
            eventId: curr.event.id,
            timestampIso: nowIso,
            actorId: latestState.session.uid,
            actorRole: latestState.session.role,
            action: 'INCIDENT_REPORTED',
            entityType: 'incident',
            entityId: incidentId,
            previousState: 'none',
            newState: `${newIncident.status} (${newIncident.severity}) in ${zone.name} [auto-restricted]`,
          });
          return {
            ...curr,
            fieldMessages: [fieldMsg, ...curr.fieldMessages],
            incidents: [newIncident, ...curr.incidents],
            zones: nextZones,
            ledDisplays: nextLeds,
            paAnnouncements: [newPa, ...curr.paAnnouncements].slice(0, 20),
            auditEvents: [...curr.auditEvents, audit],
            notifications: [
              {
                id: `notif-inc-${incidentId}`,
                eventId: curr.event.id,
                type: 'new_incident',
                priority: newIncident.severity === 'critical' ? 'critical' : 'warning',
                title: `New Incident: ${newIncident.title}`,
                message: newIncident.translatedMessage,
                relatedEntityId: incidentId,
                relatedModule: 'incidents',
                timestampIso: nowIso,
                read: false,
                dedupeKey: `inc-${incidentId}`,
              },
              ...curr.notifications,
            ],
          };
        },
        true
      );

      if (get().activeEventId === targetEventId) {
        set({
          selectedIncidentId: incidentId,
          selectedZoneId: zone.id,
          ...(updatedAgentsOnRestrict ? { agents: updatedAgentsOnRestrict } : {}),
        });
      }

      // Auto-dispatch nearest available volunteer so they physically walk to the dropped 3D pin
      const shouldAutoDispatch = input.autoDispatch ?? input.channel === 'whatsapp_virtual';
      if (shouldAutoDispatch && get().activeEventId === targetEventId) {
        const freshWs = get().getActiveWorkspace();
        const targetInc = freshWs.incidents.find((i) => i.id === incidentId);
        if (targetInc) {
          const ranking = rankRespondersForIncident(
            targetInc,
            freshWs.responders,
            freshWs.routes,
            freshWs.zones
          );
          const topResp = ranking.recommendations[0];
          if (topResp) {
            get().assignResponderToIncident(incidentId, topResp.responderId, true, true);
            get().transitionIncident(incidentId, 'acknowledged', {
              note: 'Volunteer notified automatically from message',
              silent: true,
            });
            get().transitionIncident(incidentId, 'en_route', {
              note: 'Volunteer walking to pin on 3D map',
              silent: true,
            });
          }
        }
      }

      s.pushToast({
        tone: parsed.requiresHumanReview ? 'warning' : 'success',
        title: shouldAutoDispatch
          ? `Pin Dropped & Volunteer Sent to ${zone.name}`
          : parsed.requiresHumanReview
            ? `New Report Logged (${zone.name})`
            : `Issue Added at ${zone.name}`,
        detail: newIncident.translatedMessage,
      });
      return newIncident;
    } finally {
      inFlightIngestKeys.delete(dedupeKey);
    }
  },

  confirmIncidentReview: (incidentId, zoneId) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required to confirm triage' });
      return;
    }
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const target = ws.incidents.find((i) => i.id === incidentId);
      if (!target) return ws;
      const confirmedZone = zoneId ? ws.zones.find((z) => z.id === zoneId) : ws.zones.find((z) => z.id === target.zoneId);
      const updatedInc =
        target.status === 'reported'
          ? applyIncidentTransition(target, 'triaged', s.session.uid, s.session.role, nowIso, {
            note: 'Human coordinator confirmed zone & triage classification.',
          })
          : { ...target, updatedAtIso: nowIso };
      updatedInc.requiresHumanReview = false;
      updatedInc.reviewReasons = [];
      if (confirmedZone) {
        updatedInc.zoneId = confirmedZone.id;
        updatedInc.locationReference = confirmedZone.name;
        updatedInc.coordinates = { ...confirmedZone.center };
      }
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'INCIDENT_REVIEW_CONFIRMED',
        entityType: 'incident',
        entityId: incidentId,
        previousState: target.status,
        newState: `triaged (${updatedInc.zoneId})`,
      });
      return {
        ...ws,
        incidents: ws.incidents.map((i) => (i.id === incidentId ? updatedInc : i)),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
  },

  assignResponderToIncident: (incidentId, responderId, simulatedLabel = false, silent = false) => {
    const s = get();
    if (s.session.role !== 'coordinator' && !simulatedLabel) {
      s.pushToast({ tone: 'error', title: 'Coordinator role required to assign responders' });
      return;
    }
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const incident = ws.incidents.find((i) => i.id === incidentId);
      const responder = ws.responders.find((r) => r.id === responderId);
      if (!incident || !responder) return ws;

      const prepped =
        incident.status === 'reported'
          ? applyIncidentTransition(incident, 'triaged', s.session.uid, s.session.role, nowIso, {
            note: 'Auto-triaged on coordinator assignment.',
          })
          : incident;

      const assignment = createAssignmentRecord({
        id: nextUniqueId('asgn'),
        eventId: ws.event.id,
        incidentId,
        responder,
        nowIso,
      });

      const assignedIncident = applyIncidentTransition(
        { ...prepped, requiresHumanReview: false },
        'assigned',
        s.session.uid,
        s.session.role,
        nowIso,
        {
          assignedResponderId: responder.id,
          assignmentId: assignment.id,
          note: `${simulatedLabel ? '[Simulated Judge Assignment] ' : ''}Assigned to ${responder.name}; 60s SLA started.`,
        }
      );

      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'RESPONDER_ASSIGNED',
        entityType: 'incident',
        entityId: incidentId,
        previousState: incident.status,
        newState: `assigned -> ${responder.name}`,
      });

      return {
        ...ws,
        incidents: ws.incidents.map((i) => (i.id === incidentId ? assignedIncident : i)),
        assignments: [assignment, ...ws.assignments],
        responders: ws.responders.map((r) =>
          r.id === responder.id
            ? { ...r, availability: 'assigned', activeWorkload: r.activeWorkload + 1 }
            : r
        ),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);

    if (!silent) {
      s.pushToast({ tone: 'success', title: 'Volunteer sent to location' });
    }
  },

  transitionIncident: (incidentId, nextStatus, options) => {
    const s = get();
    const nowIso = new Date().toISOString();
    let resyncedAgents: CrowdAgent[] | null = null;
    try {
      s.updateActiveWorkspace((ws) => {
        const inc = ws.incidents.find((i) => i.id === incidentId);
        if (!inc) throw new Error('Incident not found.');

        const updated = applyIncidentTransition(
          inc,
          nextStatus,
          s.session.uid,
          s.session.role,
          nowIso,
          options
        );

        const nextIncidents = ws.incidents.map((i) => (i.id === incidentId ? updated : i));

        const nextAssignments = ws.assignments.map((a) => {
          if (a.id !== inc.assignmentId) return a;
          const mappedStatus =
            nextStatus === 'acknowledged' ||
              nextStatus === 'en_route' ||
              nextStatus === 'on_scene' ||
              nextStatus === 'resolved' ||
              nextStatus === 'cancelled'
              ? nextStatus
              : a.status;
          const ackSec =
            nextStatus === 'acknowledged'
              ? Math.max(1, Math.round((Date.parse(nowIso) - Date.parse(a.assignedAtIso)) / 1000))
              : a.acknowledgmentDurationSec;
          const resSec =
            nextStatus === 'resolved'
              ? Math.max(1, Math.round((Date.parse(nowIso) - Date.parse(a.assignedAtIso)) / 1000))
              : a.resolutionDurationSec;
          return {
            ...a,
            status: mappedStatus,
            acknowledgedAtIso: nextStatus === 'acknowledged' ? nowIso : a.acknowledgedAtIso,
            resolvedAtIso: nextStatus === 'resolved' ? nowIso : a.resolvedAtIso,
            acknowledgmentDurationSec: ackSec,
            resolutionDurationSec: resSec,
          };
        });

        const destZone = ws.zones.find((z) => z.id === inc.zoneId);
        const nextResponders = ws.responders.map((r) => {
          if (r.id !== inc.assignedResponderId) return r;
          if (nextStatus === 'en_route') {
            const walkPath = buildResponderWalkPath(
              r.currentZoneId,
              inc.zoneId,
              r.position,
              inc.coordinates,
              ws.routes,
              ws.zones
            );
            return {
              ...r,
              availability: 'en_route' as const,
              targetPosition: { ...inc.coordinates },
              walkPath,
              walkWaypointIdx: 0,
              targetIncidentId: inc.id,
            };
          }
          if (nextStatus === 'on_scene') {
            return {
              ...r,
              availability: 'on_scene' as const,
              currentZoneId: inc.zoneId,
              position: { ...inc.coordinates },
              targetPosition: undefined,
              walkPath: undefined,
              walkWaypointIdx: undefined,
            };
          }
          if (nextStatus === 'resolved' || nextStatus === 'closed' || nextStatus === 'cancelled') {
            return {
              ...r,
              availability: 'available' as const,
              targetPosition: undefined,
              walkPath: undefined,
              walkWaypointIdx: undefined,
              targetIncidentId: undefined,
              currentZoneId: destZone ? destZone.id : r.currentZoneId,
              activeWorkload: Math.max(0, r.activeWorkload - 1),
              completedCount: nextStatus === 'resolved' ? r.completedCount + 1 : r.completedCount,
            };
          }
          return r;
        });

        let nextZones = ws.zones;
        let nextLeds = ws.ledDisplays;
        let nextPa = ws.paAnnouncements;

        const gateAZoneNow = nextZones.find((z) => z.id === 'gate-a');
        const gateBZoneNow = nextZones.find((z) => z.id === 'gate-b');
        const gateAOpenNow = Boolean(gateAZoneNow?.gateOpen && gateAZoneNow?.allowsEntry !== false);
        const gateBEntryOpenNow = Boolean(gateBZoneNow?.gateOpen && gateBZoneNow?.allowsEntry !== false);

        if (nextStatus === 'on_scene' && destZone) {
          const altOpen = destZone.id === 'gate-a' ? gateBEntryOpenNow : gateAOpenNow;
          const onSceneMsg = destZone.restrictionOverridden
            ? buildIncidentOverrideLedMessage(destZone, { responderOnScene: true })
            : buildIncidentActiveLedMessage(destZone, { responderOnScene: true, alternateGateOpen: altOpen });
          nextLeds = nextLeds.map((led) =>
            led.zoneId === destZone.id && !led.isCustomNotice
              ? { ...led, message: onSceneMsg, updatedAtIso: nowIso }
              : led
          );
        }

        if (nextStatus === 'resolved' || nextStatus === 'closed' || nextStatus === 'cancelled') {
          const remainingActiveInZone = nextIncidents.some(
            (other) =>
              other.id !== incidentId &&
              other.zoneId === inc.zoneId &&
              other.status !== 'resolved' &&
              other.status !== 'closed' &&
              other.status !== 'cancelled'
          );

          nextZones = ws.zones.map((z) => {
            if (z.id !== inc.zoneId) return z;
            const filteredIds = z.activeIncidentIds.filter((id) => id !== incidentId);
            if (remainingActiveInZone) {
              return { ...z, activeIncidentIds: filteredIds, lastUpdatedIso: nowIso };
            }
            const shouldReopenGate = z.isGate ? !z.manualGateClosed : z.gateOpen;
            return {
              ...z,
              activeIncidentIds: filteredIds,
              incidentRestricted: false,
              restrictionOverridden: false,
              gateOpen: shouldReopenGate,
              lastUpdatedIso: nowIso,
            };
          });

          if (!remainingActiveInZone && destZone && destZone.incidentRestricted) {
            const resolvedLedMsg = buildIncidentResolvedLedMessage(destZone);
            nextLeds = ws.ledDisplays.map((led) =>
              led.zoneId === destZone.id
                ? {
                  ...led,
                  message: resolvedLedMsg,
                  tone: 'emerald' as const,
                  isIncidentAlert: false,
                  isCustomNotice: false,
                  updatedAtIso: nowIso,
                }
                : led
            );
            nextPa = [
              makePaAnnouncement(destZone.id, resolvedLedMsg, nowIso, destZone.name),
              ...ws.paAnnouncements,
            ].slice(0, 20);
            resyncedAgents = syncAgentsWithZones(
              s.agents,
              nextZones,
              ws.routes,
              ws.event.representationRatio,
              ws.event.simSeed + Math.floor(s.simElapsedSec),
              0.1,
              ws.interventions
            );
          }
        }

        const audit = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: ws.auditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: s.session.role,
          action: `INCIDENT_${nextStatus.toUpperCase()}`,
          entityType: 'incident',
          entityId: incidentId,
          previousState: inc.status,
          newState: nextStatus,
        });

        return {
          ...ws,
          zones: nextZones,
          ledDisplays: nextLeds,
          paAnnouncements: nextPa,
          incidents: nextIncidents,
          assignments: nextAssignments,
          responders: nextResponders,
          auditEvents: [...ws.auditEvents, audit],
        };
      }, true);

      if (resyncedAgents) {
        set({ agents: resyncedAgents });
      }

      if (s.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        const qItem: OfflineQueueItem = {
          id: nextUniqueId('oq'),
          idempotencyKey: `idem-asgn-${incidentId}-${nextStatus}-${Date.now()}`,
          eventId: get().activeEventId,
          kind: 'assignment_update',
          payload: {
            incidentId,
            nextStatus,
            resolutionNotes: options?.resolutionNotes,
            note: options?.note,
          },
          createdAtIso: nowIso,
          retryCount: 0,
          status: 'pending',
        };
        void enqueueOfflineItem(qItem);
        set((prev) => ({ offlineQueue: [...prev.offlineQueue, qItem] }));
        void saveLocalWorkspace(get().getActiveWorkspace());
      }

      if (!options?.silent) {
        const plainStatus =
          nextStatus === 'resolved'
            ? 'Issue marked Fixed — Area Reopened'
            : nextStatus === 'en_route'
              ? 'Volunteer walking to pin'
              : nextStatus === 'on_scene'
                ? 'Volunteer arrived on site'
                : `Updated to ${nextStatus.replace('_', ' ')}`;
        s.pushToast({ tone: 'success', title: plainStatus });
      }
    } catch (err) {
      s.pushToast({
        tone: 'error',
        title: 'Transition rejected',
        detail: err instanceof Error ? err.message : 'Invalid state transition',
      });
    }
  },

  approveInterventionAction: (interventionId, options) => {
    const s = get();
    if (s.session.role !== 'coordinator' && !options?.isSimulatedJudgeApproval) {
      s.pushToast({ tone: 'error', title: 'Coordinator approval required' });
      return;
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let blockedReason: string | undefined;

    s.updateActiveWorkspace((ws) => {
      const target = ws.interventions.find((i) => i.id === interventionId);
      if (!target) return ws;

      const res = approveIntervention(
        target,
        ws.interventions,
        s.session.uid,
        s.session.displayName,
        nowMs,
        Boolean(options?.isSimulatedJudgeApproval),
        options?.modifiedAction
      );
      if (!res.allowed || !res.updated) {
        blockedReason = res.reason;
        return ws;
      }

      const approved = res.updated;
      const isCorridor = approved.targetZoneId === 'emergency-corridor';

      // Check if the other relief route is already active or being activated together
      const otherReliefActive = ws.interventions.some(
        (i) =>
          i.id !== interventionId &&
          i.zoneId === approved.zoneId &&
          (i.status === 'approved' || i.status === 'modified') &&
          ((isCorridor && i.targetZoneId !== 'emergency-corridor') ||
           (!isCorridor && i.targetZoneId === 'emergency-corridor')) &&
          i.actuationProgressPct < 100
      );
      const isDualActive = otherReliefActive;

      // Open Exit Gate B & Main Stage evacuation
      const nextZones = ws.zones.map((z) => {
        if (approved.zoneId === 'main-stage' && z.id === 'main-stage') {
          return {
            ...z,
            stageEntryClosed: true,
            stageEvacuating: z.stageEvacuating || !isCorridor,
            lastUpdatedIso: nowIso,
          };
        }
        if (
          (approved.type === 'open_alternate_gate' || approved.zoneId === 'main-stage') &&
          z.id === 'gate-b'
        ) {
          return { ...z, gateOpen: true, lastUpdatedIso: nowIso };
        }
        return z;
      });

      // Update virtual LED display (never overwrite active crimson incident alerts)
      const gateBOpenAfter = Boolean(nextZones.find((z) => z.id === 'gate-b')?.gateOpen);
      const ledMsg = isDualActive
        ? 'DUAL RELIEF ACTIVE · EXIT VIA GATE B OR EMERGENCY CORRIDOR'
        : isCorridor
          ? approved.ledMessage
          : approved.zoneId === 'main-stage'
            ? buildStageEvacuationLedMessage({ exitGateBOpen: gateBOpenAfter })
            : approved.ledMessage;
      const nextLeds = ws.ledDisplays.map((led) =>
        (led.zoneId === approved.zoneId ||
          led.zoneId === 'central-plaza' ||
          (approved.zoneId === 'main-stage' && led.zoneId === 'gate-b')) &&
          !led.isIncidentAlert
          ? {
            ...led,
            message: ledMsg,
            tone: isDualActive ? ('amber' as const) : isCorridor ? ('amber' as const) : ('cyan' as const),
            isIncidentAlert: false,
            isCustomNotice: false,
            updatedAtIso: nowIso,
            sourceInterventionId: approved.id,
          }
          : led
      );

      // Add captioned virtual PA announcement
      const paCaption = isDualActive
        ? 'Attention visitors: both Exit Gate B and the Emergency Corridor are open for crowd relief. Follow the floor arrows.'
        : approved.paAnnouncementText;
      const newPa = {
        id: nextUniqueId('pa'),
        zoneId: approved.zoneId,
        language: 'en' as LanguageCode,
        englishCaption: paCaption,
        originalCaption: paCaption,
        timestampIso: nowIso,
        isVirtual: true as const,
      };

      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: approved.isSimulatedJudgeApproval ? 'INTERVENTION_SIMULATED_APPROVAL' : 'INTERVENTION_APPROVED',
        entityType: 'intervention',
        entityId: approved.id,
        previousState: target.status,
        newState: `${approved.status}: ${approved.recommendedAction}`,
      });

      return {
        ...ws,
        zones: nextZones,
        interventions: ws.interventions
          .map((i) => (i.id === interventionId ? approved : i))
          .filter(
            (i) =>
              !(
                i.id !== interventionId &&
                i.zoneId === approved.zoneId &&
                i.status === 'proposed' &&
                ((approved.targetZoneId === 'emergency-corridor' && i.targetZoneId === 'emergency-corridor') ||
                 (approved.targetZoneId !== 'emergency-corridor' && i.targetZoneId !== 'emergency-corridor'))
              )
          ),
        ledDisplays: nextLeds,
        paAnnouncements: [newPa, ...ws.paAnnouncements].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
        operatorTimeline: appendOperatorAction(
          ws,
          s.simElapsedSec,
          'INTERVENTION_APPROVED',
          nowIso,
          { zoneId: approved.zoneId }
        ),
      };
    }, true);

    if (blockedReason) {
      s.pushToast({ tone: 'warning', title: 'Action already running', detail: blockedReason });
    } else {
      const latestWs = s.getActiveWorkspace();
      const approvedTarget = latestWs.interventions.find((i) => i.id === interventionId);
      const isCorridor = approvedTarget?.targetZoneId === 'emergency-corridor';
      const dualNow = latestWs.interventions.filter(
        (i) =>
          i.zoneId === approvedTarget?.zoneId &&
          (i.status === 'approved' || i.status === 'modified') &&
          i.actuationProgressPct < 100
      ).length > 1;

      set({
        agents: syncAgentsWithZones(
          s.agents,
          latestWs.zones,
          latestWs.routes,
          latestWs.event.representationRatio,
          latestWs.event.simSeed + Math.floor(s.simElapsedSec),
          0.1,
          latestWs.interventions
        ),
      });
      s.pushToast({
        tone: 'success',
        title: dualNow
          ? 'Dual Crowd Relief Active (Gate B + Emergency Corridor)'
          : isCorridor
            ? 'Emergency Corridor Diversion Active'
            : 'Crowd Relief Started (Gate B)',
        detail: dualNow
          ? 'Both Exit Gate B outflow and Emergency Corridor diversion are operating concurrently with synchronized floor guidance.'
          : isCorridor
            ? 'Amber floor chevrons and LED boards are routing overflow into the Emergency Corridor under volunteer supervision.'
            : 'Signs updated and people are now moving calmly out to Exit Gate B.',
      });
    }
  },

  triggerCrowdReliefOption: (zoneId, destination) => {
    const s = get();
    const ws = s.getActiveWorkspace();
    const isCorridor = destination === 'emergency-corridor';

    // Check if an existing proposed intervention matches this destination
    const matchingProposed = ws.interventions.find(
      (i) =>
        i.zoneId === zoneId &&
        i.status === 'proposed' &&
        (isCorridor ? i.targetZoneId === 'emergency-corridor' : i.targetZoneId !== 'emergency-corridor')
    );
    if (matchingProposed) {
      s.approveInterventionAction(matchingProposed.id);
      return;
    }

    // Check if relief is already approved/running
    const activeExisting = ws.interventions.find(
      (i) =>
        i.zoneId === zoneId &&
        (i.status === 'approved' || i.status === 'modified') &&
        (isCorridor ? i.targetZoneId === 'emergency-corridor' : i.targetZoneId !== 'emergency-corridor') &&
        i.actuationProgressPct < 100
    );
    if (activeExisting) {
      s.pushToast({
        tone: 'info',
        title: 'Relief already in progress',
        detail: `${activeExisting.recommendedAction} is currently active (${activeExisting.actuationProgressPct}%).`,
      });
      return;
    }

    // Generate new intervention on demand and approve
    const targetZone = ws.zones.find((z) => z.id === zoneId);
    if (!targetZone) return;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const newIntervention: Intervention = {
      id: `int-${zoneId}-${isCorridor ? 'corridor' : 'gate-b'}-${nowMs}`,
      eventId: ws.event.id,
      zoneId,
      zoneName: targetZone.name,
      type: 'led_reroute',
      triggeringEvidence: `Manual coordinator trigger for ${targetZone.name}.`,
      currentOccupancyPct: targetZone.occupancyPercentage,
      forecastOccupancyPct: targetZone.forecast5mPercentage ?? targetZone.occupancyPercentage,
      recommendedAction: isCorridor
        ? `Option 2: Move Crowd to Emergency Corridor (Supervised Route).`
        : `Option 1: Pause ${targetZone.name} entry and move crowd out toward Exit Gate B (Standard Outflow).`,
      estimatedImpact: isCorridor
        ? `Diverts crowd overflow into the supervised Emergency Corridor, reducing congestion in ${targetZone.name}.`
        : `Moves crowd out from ${targetZone.name} through Central Plaza to Exit Gate B.`,
      confidence: 0.92,
      assumptions: ['Route clear', 'Marshals in place'],
      targetZoneId: isCorridor ? 'emergency-corridor' : 'gate-b',
      routeCapacityNote: isCorridor
        ? 'Emergency Corridor open for supervised visitor diversion.'
        : 'Walkways clear and ready; Emergency Lane kept separate.',
      safetyChecks: ['Field volunteers ready', 'Signage updated'],
      implementationDurationSec: 60,
      status: 'proposed',
      actuationProgressPct: 0,
      ledMessage: isCorridor
        ? 'EMERGENCY CORRIDOR OPEN FOR OVERFLOW · FOLLOW AMBER ARROWS'
        : zoneId === 'main-stage'
          ? 'MAIN STAGE AT CAPACITY — PLEASE FOLLOW GREEN ARROWS TO PLAZA & EXIT GATE B. THANK YOU FOR YOUR PATIENCE.'
          : 'CENTRAL PLAZA SURGE · FOLLOW GREEN ARROWS TO EXIT GATE B',
      paAnnouncementText: isCorridor
        ? `Attention ${targetZone.name} visitors: please follow the amber arrows into the supervised Emergency Corridor for safe movement.`
        : `Attention ${targetZone.name} visitors: please follow the green arrows toward Exit Gate B.`,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    s.updateActiveWorkspace((w) => ({
      ...w,
      interventions: [newIntervention, ...w.interventions],
    }));

    // Immediately approve it
    s.approveInterventionAction(newIntervention.id);
  },

  rejectInterventionAction: (interventionId) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required' });
      return;
    }
    const nowIso = new Date().toISOString();
    s.updateActiveWorkspace((ws) => {
      const target = ws.interventions.find((i) => i.id === interventionId);
      if (!target) return ws;
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'INTERVENTION_REJECTED',
        entityType: 'intervention',
        entityId: interventionId,
        previousState: target.status,
        newState: 'rejected (routing unchanged)',
      });
      return {
        ...ws,
        interventions: ws.interventions.map((i) =>
          i.id === interventionId ? { ...i, status: 'rejected', updatedAtIso: nowIso } : i
        ),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    s.pushToast({ tone: 'info', title: 'Suggestion dismissed', detail: 'Walking paths stay unchanged.' });
  },

  emergencyStopInterventionAction: (interventionId) => {
    const s = get();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    s.updateActiveWorkspace((ws) => {
      const target = ws.interventions.find((i) => i.id === interventionId);
      if (!target) return ws;
      const stopped = triggerEmergencyStop(target, nowMs);

      // Check if another intervention remains active for this zone
      const remainingGateB = ws.interventions.find(
        (i) =>
          i.id !== interventionId &&
          i.zoneId === target.zoneId &&
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId !== 'emergency-corridor' &&
          i.actuationProgressPct < 100
      );
      const remainingCorridor = ws.interventions.find(
        (i) =>
          i.id !== interventionId &&
          i.zoneId === target.zoneId &&
          (i.status === 'approved' || i.status === 'modified') &&
          i.targetZoneId === 'emergency-corridor' &&
          i.actuationProgressPct < 100
      );
      const remainingActive = remainingGateB || remainingCorridor;

      const nextZones =
        target.zoneId === 'main-stage'
          ? ws.zones.map((z) =>
            z.id === 'main-stage'
              ? {
                  ...z,
                  stageEvacuating: Boolean(remainingGateB),
                  stageEntryClosed: Boolean(remainingActive),
                }
              : z
          )
          : ws.zones;
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'INTERVENTION_EMERGENCY_STOP',
        entityType: 'intervention',
        entityId: interventionId,
        previousState: target.status,
        newState: 'emergency_stopped',
      });
      const gateAOpen = Boolean(nextZones.find((z) => z.id === 'gate-a')?.gateOpen);
      const gateBOpen = Boolean(nextZones.find((z) => z.id === 'gate-b')?.gateOpen);
      const normalMsg = buildNormalLedMessage({ eventName: ws.event.name, gateAOpen, gateBOpen });
      return {
        ...ws,
        zones: nextZones,
        interventions: ws.interventions.map((i) => (i.id === interventionId ? stopped : i)),
        ledDisplays: ws.ledDisplays.map((led) => {
          if (led.isIncidentAlert) return led;
          if (led.sourceInterventionId === interventionId || (remainingActive && led.zoneId === target.zoneId)) {
            if (remainingActive) {
              const isCorr = remainingActive.targetZoneId === 'emergency-corridor';
              return {
                ...led,
                message: remainingActive.ledMessage,
                tone: isCorr ? ('amber' as const) : ('cyan' as const),
                updatedAtIso: nowIso,
                sourceInterventionId: remainingActive.id,
              };
            }
            return {
              ...led,
              message: normalMsg,
              tone: 'emerald' as const,
              isIncidentAlert: false,
              isCustomNotice: false,
              updatedAtIso: nowIso,
              sourceInterventionId: undefined,
            };
          }
          return led;
        }),
        paAnnouncements: [
          makePaAnnouncement(
            target.zoneId,
            remainingActive ? remainingActive.paAnnouncementText : normalMsg,
            nowIso,
            target.zoneName
          ),
          ...ws.paAnnouncements,
        ].slice(0, 20),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    s.pushToast({
      tone: 'warning',
      title: 'Relief Route Stopped',
      detail: 'Selected relief route stopped. Any other active relief continues operating.',
    });
  },

  dispatchResourceUnit: (resourceId, destinationZoneId, quantity, bountyInr) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required to dispatch resources' });
      return;
    }
    const nowIso = new Date().toISOString();
    let errorMsg: string | undefined;

    s.updateActiveWorkspace((ws) => {
      const resUnit = ws.resources.find((r) => r.id === resourceId);
      if (!resUnit) {
        errorMsg = 'Resource not found.';
        return ws;
      }
      const outcome = validateAndDispatchResource({
        resource: resUnit,
        destinationZoneId,
        quantityToDispatch: quantity,
        zones: ws.zones,
        routes: ws.routes,
        bountyAmountInr: bountyInr,
        nowIso,
      });
      if (!outcome.ok || !outcome.updatedResource || !outcome.ledgerEntry) {
        errorMsg = outcome.error;
        return ws;
      }
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'RESOURCE_DISPATCH_PROPOSED',
        entityType: 'resource',
        entityId: resourceId,
        previousState: resUnit.bountyStatus,
        newState: `proposed -> ${destinationZoneId} (₹${bountyInr} simulated)`,
      });
      return {
        ...ws,
        resources: ws.resources.map((r) => (r.id === resourceId ? outcome.updatedResource! : r)),
        bountyLedger: [outcome.ledgerEntry, ...ws.bountyLedger],
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);

    if (errorMsg) {
      s.pushToast({ tone: 'error', title: 'Dispatch blocked', detail: errorMsg });
    } else {
      s.pushToast({ tone: 'success', title: 'Micro-bounty dispatch proposed (Simulated)' });
    }
  },

  advanceResourceBountyAction: (resourceId, nextStatus, evidence) => {
    const s = get();
    const nowIso = new Date().toISOString();
    let errorMsg: string | undefined;
    s.updateActiveWorkspace((ws) => {
      const resUnit = ws.resources.find((r) => r.id === resourceId);
      if (!resUnit) return ws;
      const out = advanceBountyStatus(resUnit, nextStatus, ws.zones, evidence);
      if (!out.ok || !out.updatedResource) {
        errorMsg = out.error;
        return ws;
      }
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: `BOUNTY_${nextStatus.toUpperCase()}`,
        entityType: 'resource',
        entityId: resourceId,
        previousState: resUnit.bountyStatus,
        newState: nextStatus,
      });
      return {
        ...ws,
        resources: ws.resources.map((r) => (r.id === resourceId ? out.updatedResource! : r)),
        bountyLedger: ws.bountyLedger.map((b) =>
          b.resourceId === resourceId && b.status === resUnit.bountyStatus
            ? { ...b, status: nextStatus }
            : b
        ),
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);
    if (errorMsg) {
      s.pushToast({ tone: 'error', title: 'Invalid bounty transition', detail: errorMsg });
    } else {
      s.pushToast({ tone: 'success', title: `Bounty updated: ${nextStatus}` });
    }
  },

  rerouteVendorDelivery: (deliveryId) => {
    const s = get();
    if (s.session.role !== 'coordinator') {
      s.pushToast({ tone: 'error', title: 'Coordinator role required to reroute vendor deliveries' });
      return;
    }
    const nowIso = new Date().toISOString();
    let errorMsg: string | undefined;
    let reroutedVendor = deliveryId;
    let routePathText = '';

    s.updateActiveWorkspace((ws) => {
      const deliveries = ws.vendorDeliveries ?? [];
      const target = deliveries.find((d) => d.id === deliveryId);
      if (!target) {
        errorMsg = 'Vendor delivery record not found.';
        return ws;
      }
      reroutedVendor = target.vendorName;
      const reroute = findVendorReroutePath(
        target.originZoneId,
        target.destinationZoneId,
        ws.routes,
        ws.zones
      );
      if (!reroute.reachable || reroute.usedEmergencyCorridor) {
        errorMsg =
          reroute.warning ??
          'No open non-emergency service lane available; Emergency Lane remains reserved.';
        return ws;
      }
      routePathText = reroute.zoneIds.join(' -> ');
      const updatedDeliveries = deliveries.map((d) =>
        d.id === deliveryId
          ? {
              ...d,
              assignedRouteIds: reroute.routeIds,
              routeZoneIds: reroute.zoneIds,
              etaMinutes: reroute.etaMinutes,
              status: d.status === 'delayed' || d.status === 'scheduled' ? ('dispatched' as const) : d.status,
              delayReason: undefined,
              updatedAtIso: nowIso,
            }
          : d
      );
      const audit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: ws.auditEvents,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: 'VENDOR_DELIVERY_REROUTED',
        entityType: 'resource',
        entityId: deliveryId,
        previousState: target.routeZoneIds.join(' -> '),
        newState: `${routePathText} [Emergency Lane excluded]`,
      });
      return {
        ...ws,
        vendorDeliveries: updatedDeliveries,
        auditEvents: [...ws.auditEvents, audit],
      };
    }, true);

    if (errorMsg) {
      s.pushToast({ tone: 'error', title: 'Vendor reroute blocked', detail: errorMsg });
    } else {
      s.pushToast({
        tone: 'success',
        title: `Rerouted ${reroutedVendor}`,
        detail: `Safe service lane: ${routePathText} (Emergency Lane kept clear).`,
      });
    }
  },

  updateVendorDeliveryStatus: (deliveryId, nextStatus, options) => {
    const s = get();
    const nowIso = new Date().toISOString();
    let errorMsg: string | undefined;
    let vendorLabel = deliveryId;
    let completedReadinessTitle: string | undefined;

    s.updateActiveWorkspace((ws) => {
      const deliveries = ws.vendorDeliveries ?? [];
      const target = deliveries.find((d) => d.id === deliveryId);
      if (!target) {
        errorMsg = 'Vendor delivery record not found.';
        return ws;
      }
      vendorLabel = target.vendorName;
      const result = applyVendorDeliveryTransition(
        target,
        nextStatus,
        s.session.displayName,
        nowIso,
        options?.note
      );
      if (!result.ok) {
        errorMsg = result.error;
        return ws;
      }

      let nextReadiness = ws.readinessChecklist;
      let nextAudit = ws.auditEvents;

      const statusAudit = createAuditRecord({
        id: nextUniqueId('audit'),
        existingChain: nextAudit,
        eventId: ws.event.id,
        timestampIso: nowIso,
        actorId: s.session.uid,
        actorRole: s.session.role,
        action: `VENDOR_DELIVERY_${nextStatus.toUpperCase()}`,
        entityType: 'resource',
        entityId: deliveryId,
        previousState: target.status,
        newState: `${nextStatus}${options?.note ? ` (${options.note})` : ''}`,
      });
      nextAudit = [...nextAudit, statusAudit];

      if (nextStatus === 'delivered' && target.linkedReadinessItemId) {
        const linkedItem = ws.readinessChecklist.find((c) => c.id === target.linkedReadinessItemId);
        if (linkedItem && !linkedItem.completed) {
          completedReadinessTitle = linkedItem.title;
          nextReadiness = ws.readinessChecklist.map((c) =>
            c.id === target.linkedReadinessItemId
              ? { ...c, completed: true, updatedAtIso: nowIso }
              : c
          );
          const readyAudit = createAuditRecord({
            id: nextUniqueId('audit'),
            existingChain: nextAudit,
            eventId: ws.event.id,
            timestampIso: nowIso,
            actorId: s.session.uid,
            actorRole: 'system',
            action: 'READINESS_ITEM_AUTO_COMPLETED',
            entityType: 'readiness',
            entityId: linkedItem.id,
            previousState: 'pending',
            newState: `completed via delivery ${target.vendorName}`,
          });
          nextAudit = [...nextAudit, readyAudit];
        }
      }

      return {
        ...ws,
        vendorDeliveries: deliveries.map((d) => (d.id === deliveryId ? result.updated : d)),
        readinessChecklist: nextReadiness,
        auditEvents: nextAudit,
      };
    }, true);

    if (errorMsg) {
      s.pushToast({ tone: 'error', title: 'Delivery update rejected', detail: errorMsg });
      return;
    }

    if (
      !options?.offlineSource &&
      (s.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false))
    ) {
      const qItem: OfflineQueueItem = {
        id: nextUniqueId('oq'),
        idempotencyKey: `idem-vd-${deliveryId}-${nextStatus}-${Date.now()}`,
        eventId: s.activeEventId,
        kind: 'vendor_delivery_update',
        payload: {
          deliveryId,
          nextStatus,
          note: options?.note,
        },
        createdAtIso: nowIso,
        retryCount: 0,
        status: 'pending',
      };
      void enqueueOfflineItem(qItem);
      set((prev) => ({ offlineQueue: [...prev.offlineQueue, qItem] }));
      void saveLocalWorkspace(get().getActiveWorkspace());
    }

    s.pushToast({
      tone: 'success',
      title: `${vendorLabel}: marked ${nextStatus.replace(/_/g, ' ')}`,
      detail: completedReadinessTitle
        ? `Readiness auto-checked: "${completedReadinessTitle}"`
        : undefined,
    });
  },

  toggleReadinessItem: (itemId) => {
    const s = get();
    const nowIso = new Date().toISOString();
    let toggledCompleted = false;
    let foundItem = false;
    s.updateActiveWorkspace((ws) => ({
      ...ws,
      readinessChecklist: ws.readinessChecklist.map((item) => {
        if (item.id !== itemId) return item;
        foundItem = true;
        toggledCompleted = !item.completed;
        return { ...item, completed: toggledCompleted, updatedAtIso: nowIso };
      }),
    }), true);

    if (foundItem && (s.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false))) {
      const qItem: OfflineQueueItem = {
        id: nextUniqueId('oq'),
        idempotencyKey: `idem-ready-${itemId}-${Date.now()}`,
        eventId: s.activeEventId,
        kind: 'readiness_toggle',
        payload: { itemId, completed: toggledCompleted },
        createdAtIso: nowIso,
        retryCount: 0,
        status: 'pending',
      };
      void enqueueOfflineItem(qItem);
      set((prev) => ({ offlineQueue: [...prev.offlineQueue, qItem] }));
      void saveLocalWorkspace(get().getActiveWorkspace());
    }
  },

  markNotificationRead: (id) => {
    get().updateActiveWorkspace((ws) => ({
      ...ws,
      notifications: ws.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  },

  clearReadNotifications: () => {
    get().updateActiveWorkspace((ws) => ({
      ...ws,
      notifications: ws.notifications.filter((n) => !n.read),
    }));
  },

  setSimulateNetworkDrop: (drop) => {
    set((s) => ({
      simulateNetworkDrop: drop,
      operatingMode: computeOperatingMode({
        simulateNetworkDrop: drop,
        session: s.session,
        firestoreReachable: s.firestoreReachable,
        offlineQueueCount: s.offlineQueue.length,
      }),
    }));
    if (!drop && get().offlineQueue.length > 0) {
      void get().syncOfflineQueue();
    } else {
      get().pushToast({
        tone: drop ? 'warning' : 'success',
        title: drop ? 'Network drop simulated' : 'Connectivity restored',
        detail: drop
          ? 'Actions will queue locally in IndexedDB with idempotency keys.'
          : 'Online operations resumed.',
      });
    }
  },

  syncOfflineQueue: async () => {
    const s = get();
    if (s.simulateNetworkDrop || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      s.pushToast({ tone: 'warning', title: 'Cannot sync while offline' });
      return;
    }
    const pending = s.offlineQueue.filter((q) => q.status === 'pending' || q.status === 'failed');
    if (pending.length === 0) return;

    set({ operatingMode: 'syncing' });
    let syncedCount = 0;
    let duplicateSkipped = 0;
    const conflictNotes = new Map<string, string>();
    const failedIds = new Set<string>();
    const syncedIds = new Set<string>();

    for (const item of pending) {
      if (syncedIdempotencyKeys.has(item.idempotencyKey)) {
        await removeOfflineItem(item.id);
        syncedIds.add(item.id);
        duplicateSkipped += 1;
        continue;
      }

      try {
        const targetWs = get().workspaces.find((w) => w.event.id === item.eventId);
        if (!targetWs) {
          conflictNotes.set(item.id, 'Target event workspace no longer exists.');
          continue;
        }

        if (item.kind === 'incident_report') {
          const text = typeof item.payload.text === 'string' ? item.payload.text : '';
          const channel = typeof item.payload.channel === 'string' ? item.payload.channel : 'volunteer_pwa';
          const preferredLanguage = typeof item.payload.preferredLanguage === 'string' ? item.payload.preferredLanguage : 'auto';
          const audioBase64 = typeof item.payload.audioBase64 === 'string' ? item.payload.audioBase64 : undefined;
          const audioMimeType = typeof item.payload.audioMimeType === 'string' ? item.payload.audioMimeType : undefined;
          const fieldMessageId = typeof item.payload.fieldMessageId === 'string' ? item.payload.fieldMessageId : undefined;
          const incidentId = typeof item.payload.incidentId === 'string' ? item.payload.incidentId : undefined;

          if ((text.trim().length > 0 || (audioBase64 && audioMimeType)) && typeof fetch === 'function') {
            const headers = await apiAuthHeaders(s.session, { 'Content-Type': 'application/json' });
            const resp = await fetch('/api/v1/ingest', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                eventId: item.eventId,
                text,
                preferredLanguage,
                channel,
                ...(audioBase64 && audioMimeType ? { audioBase64, audioMimeType } : {}),
              }),
            }).catch(() => null);
            if (resp && resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
              const errBody = await resp.json().catch(() => ({ error: 'Validation rejected by server' }));
              conflictNotes.set(item.id, errBody.error || `Rejected (HTTP ${resp.status})`);
              continue;
            }
            if (resp && resp.ok && (fieldMessageId || incidentId)) {
              const data = await resp.json().catch(() => null);
              const parsed = data?.parsed as ParsedIncidentResult | undefined;
              if (parsed) {
                get().updateWorkspaceById(item.eventId, (curr) => ({
                  ...curr,
                  fieldMessages: curr.fieldMessages.map((fm) =>
                    fm.id === fieldMessageId
                      ? {
                          ...fm,
                          originalText: parsed.originalMessage || fm.originalText,
                          detectedLanguage: parsed.detectedLanguage,
                          transcription: parsed.transcription ?? parsed.originalMessage,
                          pendingTranscription: false,
                          transcriptionSource: parsed.aiSource === 'gemini' ? 'gemini' : 'pending_offline',
                          translatedText: parsed.englishTranslation,
                          aiSource: parsed.aiSource,
                          modelUsed: parsed.modelUsed,
                          confidence: parsed.confidence,
                        }
                      : fm
                  ),
                  incidents: curr.incidents.map((inc) =>
                    inc.id === incidentId
                      ? {
                          ...inc,
                          originalMessage: parsed.originalMessage || inc.originalMessage,
                          translatedMessage: parsed.englishTranslation,
                          detectedLanguage: parsed.detectedLanguage,
                          transcription: parsed.transcription,
                          category: parsed.category,
                          severity: parsed.severity,
                          aiSource: parsed.aiSource,
                          modelUsed: parsed.modelUsed,
                          requiresHumanReview: parsed.requiresHumanReview,
                          reviewReasons: parsed.reviewReasons,
                          updatedAtIso: new Date().toISOString(),
                        }
                      : inc
                  ),
                }));
              }
            }
          }
        } else if (item.kind === 'assignment_update') {
          const incidentId = typeof item.payload.incidentId === 'string' ? item.payload.incidentId : '';
          const queuedStatus = item.payload.nextStatus as IncidentStatus | undefined;
          const liveInc = targetWs.incidents.find((i) => i.id === incidentId);
          if (!liveInc) {
            conflictNotes.set(item.id, 'Incident no longer exists in workspace.');
            continue;
          }
          if (
            (liveInc.status === 'closed' || liveInc.status === 'cancelled') &&
            queuedStatus !== liveInc.status
          ) {
            conflictNotes.set(
              item.id,
              `Conflict: incident was already marked ${liveInc.status} while offline.`
            );
            continue;
          }
        } else if (item.kind === 'readiness_toggle') {
          const itemId = typeof item.payload.itemId === 'string' ? item.payload.itemId : '';
          const exists = targetWs.readinessChecklist.some((c) => c.id === itemId);
          if (!exists) {
            conflictNotes.set(item.id, 'Checklist item no longer exists.');
            continue;
          }
        } else if (item.kind === 'vendor_delivery_update') {
          const deliveryId = typeof item.payload.deliveryId === 'string' ? item.payload.deliveryId : '';
          const nextStatus = item.payload.nextStatus as VendorDeliveryStatus | undefined;
          const note = typeof item.payload.note === 'string' ? item.payload.note : undefined;
          const liveDelivery = (targetWs.vendorDeliveries ?? []).find((d) => d.id === deliveryId);
          if (!liveDelivery || !nextStatus) {
            conflictNotes.set(item.id, 'Vendor delivery record no longer exists.');
            continue;
          }
          if (
            (liveDelivery.status === 'delivered' || liveDelivery.status === 'rejected') &&
            liveDelivery.status !== nextStatus
          ) {
            conflictNotes.set(
              item.id,
              `Conflict: ${liveDelivery.vendorName} was already marked ${liveDelivery.status} before offline sync.`
            );
            continue;
          }
          if (liveDelivery.status !== nextStatus) {
            const transition = applyVendorDeliveryTransition(
              liveDelivery,
              nextStatus,
              s.session.displayName,
              new Date().toISOString(),
              note
            );
            if (!transition.ok) {
              conflictNotes.set(item.id, transition.error);
              continue;
            }
            get().updateWorkspaceById(item.eventId, (curr) => {
              const nowIso = new Date().toISOString();
              let nextReadiness = curr.readinessChecklist;
              if (nextStatus === 'delivered' && liveDelivery.linkedReadinessItemId) {
                nextReadiness = curr.readinessChecklist.map((c) =>
                  c.id === liveDelivery.linkedReadinessItemId
                    ? { ...c, completed: true, updatedAtIso: nowIso }
                    : c
                );
              }
              return {
                ...curr,
                vendorDeliveries: (curr.vendorDeliveries ?? []).map((d) =>
                  d.id === deliveryId ? transition.updated : d
                ),
                readinessChecklist: nextReadiness,
              };
            });
          }
        }

        if (!s.session.isDemo && s.session.emailVerified && s.firestoreReachable) {
          await syncWorkspaceToFirestore(targetWs);
        }
        syncedIdempotencyKeys.add(item.idempotencyKey);
        await removeOfflineItem(item.id);
        syncedIds.add(item.id);
        syncedCount += 1;
      } catch (err) {
        failedIds.add(item.id);
        get().captureException(
          'sync',
          err instanceof Error ? err.message : 'Offline item sync failed',
          `offlineQueue/${item.id}`
        );
      }
    }

    if (syncedCount > 0 || duplicateSkipped > 0) {
      persistSyncedIdempotencyKeys();
    }

    if (syncedCount > 0 || conflictNotes.size > 0) {
      const nowIso = new Date().toISOString();
      get().updateActiveWorkspace((ws) => {
        const audit = createAuditRecord({
          id: nextUniqueId('audit'),
          existingChain: ws.auditEvents,
          eventId: ws.event.id,
          timestampIso: nowIso,
          actorId: s.session.uid,
          actorRole: s.session.role,
          action: 'OFFLINE_QUEUE_SYNCHRONIZED',
          entityType: 'system',
          entityId: ws.event.id,
          previousState: `${pending.length} queued`,
          newState: `${syncedCount} synced, ${duplicateSkipped} deduplicated, ${conflictNotes.size} conflict(s)`,
        });
        return { ...ws, auditEvents: [...ws.auditEvents, audit] };
      });
    }

    set((prev) => {
      const remainingQueue = prev.offlineQueue
        .filter((q) => !syncedIds.has(q.id))
        .map((q) => {
          const cNote = conflictNotes.get(q.id);
          if (cNote) {
            return { ...q, status: 'conflict' as const, errorNote: cNote };
          }
          if (failedIds.has(q.id)) {
            return { ...q, retryCount: q.retryCount + 1, status: 'failed' as const };
          }
          return q;
        });
      return {
        offlineQueue: remainingQueue,
        telemetry: { ...prev.telemetry, lastSyncIso: new Date().toISOString() },
        operatingMode: computeOperatingMode({
          simulateNetworkDrop: prev.simulateNetworkDrop,
          session: prev.session,
          firestoreReachable: prev.firestoreReachable,
          offlineQueueCount: remainingQueue.length,
        }),
      };
    });

    if (conflictNotes.size > 0) {
      s.pushToast({
        tone: 'warning',
        title: `Synced ${syncedCount}; ${conflictNotes.size} conflict(s) detected`,
        detail: 'Check conflicting offline queue items in Volunteer Portal or Inspector.',
      });
    } else if (failedIds.size > 0) {
      s.pushToast({
        tone: 'warning',
        title: `Synced ${syncedCount}; ${failedIds.size} item(s) retained for retry`,
        detail: 'Failed items remain safely in IndexedDB until connectivity stabilizes.',
      });
    } else {
      s.pushToast({
        tone: 'success',
        title: `Synchronized ${syncedCount} queued offline action(s)`,
        detail:
          duplicateSkipped > 0
            ? `Idempotency verified (${duplicateSkipped} duplicate skipped).`
            : 'Idempotency keys verified; zero duplicate submissions.',
      });
    }
  },

  getIntegrationsList: () => {
    const s = get();
    const isOffline = s.simulateNetworkDrop;
    return [
      {
        id: 'firebase_auth',
        name: 'Firebase Authentication',
        status: !hasValidFirebaseConfig()
          ? 'unavailable'
          : s.session.isDemo
            ? 'available'
            : 'connected',
        detail: s.session.isDemo
          ? 'Configured via environment variables; currently running Demo Session.'
          : `Signed in as ${s.session.email} (${s.session.emailVerified ? 'Verified' : 'Unverified'})`,
        setupSteps: [
          'Provisioned via Google AI Studio Firebase RPC.',
          'Sign in via Profile Menu -> Real Firebase Login (Google or Email).',
        ],
      },
      {
        id: 'firestore',
        name: 'Cloud Firestore',
        status: isOffline
          ? 'unavailable'
          : s.firestoreReachable && s.firebaseRulesReady && !s.session.isDemo
            ? 'connected'
            : s.firestoreReachable
              ? 'available'
              : 'error',
        detail: s.firebaseReadinessMessage,
        setupSteps: [
          'firestore.rules governs event-scoped RBAC and append-only audit logs.',
          'Deploy rules (`firebase deploy --only firestore:rules`) and sign in with a verified email.',
        ],
      },
      {
        id: 'gemini_ai',
        name: 'Gemini Multimodal AI',
        status: isOffline
          ? 'unavailable'
          : s.geminiStatus === 'verified'
            ? 'connected'
            : s.geminiStatus === 'configured'
              ? 'configured'
              : s.geminiStatus === 'error'
                ? 'error'
                : 'unavailable',
        detail:
          s.geminiStatus === 'verified'
            ? 'Server-side @google/genai verified live for multilingual parsing.'
            : s.geminiStatus === 'configured'
              ? 'GEMINI_API_KEY configured on server (unverified live call yet); local parser fallback ready.'
              : s.geminiStatus === 'error'
                ? 'Last live Gemini call failed; deterministic local parser fallback active.'
                : 'GEMINI_API_KEY missing or unset; deterministic local parser fallback active.',
        setupSteps: [
          'Set GEMINI_API_KEY in AI Studio Secrets panel.',
          'Submit a field report to verify live server extraction.',
        ],
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp Business Gateway',
        status: s.whatsappConfigured ? 'configured' : 'simulated',
        detail: s.whatsappConfigured
          ? 'WhatsApp Business webhook env vars present on server (requires external Meta verification).'
          : 'Virtual WhatsApp inbox active. Real webhook credentials not configured.',
        setupSteps: [
          'Configure WHATSAPP_VERIFY_TOKEN & WHATSAPP_ACCESS_TOKEN on server.',
        ],
      },
      {
        id: 'sms',
        name: 'SMS Alert Gateway',
        status: s.smsConfigured ? 'configured' : 'simulated',
        detail: s.smsConfigured
          ? 'Twilio SMS env vars present on server (requires external carrier check).'
          : 'Offline queue active — SMS gateway simulated.',
        setupSteps: ['Configure TWILIO_ACCOUNT_SID & TWILIO_AUTH_TOKEN on server.'],
      },
      {
        id: 'virtual_led',
        name: 'Virtual 3D LED Signage',
        status: 'simulated',
        detail: 'Updates virtual 3D gantry/plaza/stall displays on approved actions & incidents.',
        setupSteps: ['Physical LED controllers require separately authorized local adapter.'],
      },
      {
        id: 'virtual_pa',
        name: 'Virtual PA + Live Captions',
        status: 'simulated',
        detail: 'Browser speech synthesis (when unmuted) + accessible closed captions.',
        setupSteps: ['Real PA hardware requires isolated hardware controller bridge.'],
      },
      {
        id: 'offline_storage',
        name: 'IndexedDB + Service Worker PWA',
        status: 'connected',
        detail: `Local workspace persistence active (${s.offlineQueue.length} queued items).`,
        setupSteps: ['Automatic offline shell caching via /sw.js.'],
      },
      {
        id: 'hosting',
        name: 'Runtime Hosting',
        status: 'connected',
        detail: 'Express + Vite full-stack server on port 3000.',
        setupSteps: ['Use `npm run build` and `npm run start` for production deployment.'],
      },
    ];
  },

  startJudgeDemo: (language = 'en') => {
    activeDemoRunId += 1;
    const s = get();
    const preDemoState = {
      simRunning: s.simRunning,
      simSpeed: s.simSpeed,
      simElapsedSec: s.simElapsedSec,
      surgeLevel: s.surgeLevel,
      arrivalMultiplier: s.arrivalMultiplier,
      departureMultiplier: s.departureMultiplier,
      activeEventId: s.activeEventId,
      selectedZoneId: s.selectedZoneId,
      selectedIncidentId: s.selectedIncidentId,
      cameraPreset: s.cameraPreset,
      activeModule: s.activeModule,
      leftHudOpen: s.leftHudOpen,
      rightHudOpen: s.rightHudOpen,
      mobilePreviewOpen: s.mobilePreviewOpen,
      session: s.session,
    };
    const backup = JSON.parse(JSON.stringify(s.getActiveWorkspace())) as EventWorkspaceBundle;
    const cleanDemoWs = createSeedWorkspace({
      eventId: 'bhubaneswar-summit-2026',
      name: 'Bhubaneswar Institutional Summit 2026',
    });
    lastSnapshotSimSecByEvent.set(cleanDemoWs.event.id, 0);

    set((prev) => ({
      workspaces: prev.workspaces.map((w) =>
        w.event.id === cleanDemoWs.event.id ? cleanDemoWs : w
      ),
      activeEventId: cleanDemoWs.event.id,
      session: DEMO_COORDINATOR,
      selectedZoneId: 'central-plaza',
      selectedIncidentId: null,
      cameraPreset: 'isometric',
      cameraPresetNonce: prev.cameraPresetNonce + 1,
      activeModule: 'command-center',
      leftHudOpen: true,
      rightHudOpen: true,
      mobilePreviewOpen: false,
      simRunning: true,
      simSpeed: 2,
      simElapsedSec: 0,
      surgeLevel: 25,
      arrivalMultiplier: 1.0,
      departureMultiplier: 1.0,
      agents: syncAgentsWithZones(
        [],
        cleanDemoWs.zones,
        cleanDemoWs.routes,
        cleanDemoWs.event.representationRatio,
        cleanDemoWs.event.simSeed,
        0.1,
        cleanDemoWs.interventions
      ),
      judgeDemo: {
        active: true,
        paused: false,
        elapsedSec: 0,
        language,
        stageIndex: 0,
        stageTitle: '01 · Situational Awareness & 3D Twin',
        stageCaption:
          'Stage 1 (0–15s): Bhubaneswar Summit 2026 — live crowd physics, occupancy gauges & pre-event readiness.',
        snapshotBackup: backup,
        preDemoState,
      },
    }));
  },

  pauseJudgeDemo: () =>
    set((s) => ({ judgeDemo: { ...s.judgeDemo, paused: true }, simRunning: false })),
  resumeJudgeDemo: () =>
    set((s) => ({ judgeDemo: { ...s.judgeDemo, paused: false }, simRunning: true })),

  exitJudgeDemo: () => {
    activeDemoRunId += 1;
    const s = get();
    const backup = s.judgeDemo.snapshotBackup;
    const pre = s.judgeDemo.preDemoState;
    set((prev) => {
      const restoredWorkspaces = backup
        ? prev.workspaces.map((w) => (w.event.id === backup.event.id ? backup : w))
        : prev.workspaces;
      const targetWs =
        restoredWorkspaces.find((w) => w.event.id === (pre?.activeEventId ?? prev.activeEventId)) ??
        restoredWorkspaces[0];
      return {
        workspaces: restoredWorkspaces,
        activeEventId: pre?.activeEventId ?? prev.activeEventId,
        session: pre?.session ?? prev.session,
        simRunning: pre?.simRunning ?? true,
        simSpeed: pre?.simSpeed ?? 1,
        simElapsedSec: pre?.simElapsedSec ?? 0,
        surgeLevel: pre?.surgeLevel ?? 25,
        arrivalMultiplier: pre?.arrivalMultiplier ?? 1.0,
        departureMultiplier: pre?.departureMultiplier ?? 1.0,
        selectedZoneId: pre?.selectedZoneId ?? 'central-plaza',
        selectedIncidentId: pre?.selectedIncidentId ?? null,
        cameraPreset: pre?.cameraPreset ?? 'isometric',
        cameraPresetNonce: prev.cameraPresetNonce + 1,
        activeModule: pre?.activeModule ?? 'command-center',
        leftHudOpen: pre?.leftHudOpen ?? true,
        rightHudOpen: pre?.rightHudOpen ?? true,
        mobilePreviewOpen: pre?.mobilePreviewOpen ?? false,
        agents: targetWs
          ? syncAgentsWithZones(
            [],
            targetWs.zones,
            targetWs.routes,
            targetWs.event.representationRatio,
            targetWs.event.simSeed,
            0.1,
            targetWs.interventions
          )
          : prev.agents,
        judgeDemo: {
          active: false,
          paused: false,
          elapsedSec: 0,
          language: 'en',
          stageIndex: 0,
          stageTitle: 'Ready',
          stageCaption: '',
        },
      };
    });
  },

  restartJudgeDemo: () => {
    const lang = get().judgeDemo.language;
    get().exitJudgeDemo();
    get().startJudgeDemo(lang);
  },

  skipJudgeDemoStage: () => {
    const s = get();
    const milestones = [0, 15, 35, 55, 75, 90];
    const nextIdx = Math.min(milestones.length - 1, s.judgeDemo.stageIndex + 1);
    const targetSec = milestones[nextIdx];
    const delta = Math.max(0.5, targetSec - s.judgeDemo.elapsedSec);
    get().advanceJudgeDemoTick(delta);
  },

  advanceJudgeDemoTick: (dtSec) => {
    const s = get();
    if (!s.judgeDemo.active || s.judgeDemo.paused) return;
    const prevT = s.judgeDemo.elapsedSec;
    const nextT = Math.min(90, prevT + dtSec);
    const lang = s.judgeDemo.language;

    const SAMPLE_BY_LANG: Record<Exclude<SupportedLanguage, 'auto'>, string> = {
      en: 'A water pipe has burst near Gate A, and the crowd is increasing. Please send maintenance and crowd-control support.',
      hi: 'गेट ए के पास पानी की पाइप फट गई है और भीड़ बढ़ रही है। कृपया सहायता भेजें।',
      or: 'ଗେଟ୍ ଏ ପାଖରେ ପାଣି ପାଇପ୍ ଫାଟିଯାଇଛି, ଭିଡ଼ ବଢୁଛି। ଦୟାକରି ସହାୟତା ପଠାନ୍ତୁ।',
      bn: 'গেট এ-এর কাছে পানির পাইপ ফেটে গেছে এবং ভিড় বাড়ছে। অনুগ্রহ করে সাহায্য পাঠান।',
    };

    let stageIndex = s.judgeDemo.stageIndex;
    let stageTitle = s.judgeDemo.stageTitle;
    let stageCaption = s.judgeDemo.stageCaption;

    // Stage 2 (15–35s): Multilingual Incident Intelligence + Auto-Restriction + Volunteer Walk
    if (prevT < 15 && nextT >= 15) {
      stageIndex = 1;
      stageTitle = '02 · Multilingual Incident & Auto-Lockdown';
      stageCaption =
        'Stage 2 (15–35s): Field report near Gate A -> red hazard barrier -> Vol. Priya walking to pin.';
      s.triggerCameraPreset('gate_a');
      set({ selectedZoneId: 'gate-a', activeModule: 'command-center' });

      if (dtSec > 5) {
        // Synchronous local creation during stage-skip so later milestones in the same jump find the incident
        const wsNow = get().getActiveWorkspace();
        if (wsNow.incidents.length === 0) {
          const parsed = parseIncidentLocally({
            text: SAMPLE_BY_LANG[lang],
            preferredLanguage: lang,
            zones: wsNow.zones,
            isVoiceSimulated: true,
          });
          const gateA = wsNow.zones.find((z) => z.id === 'gate-a') ?? wsNow.zones[0];
          const incId = nextUniqueId('inc');
          const nowIso = new Date().toISOString();
          const incObj: Incident = {
            id: incId,
            eventId: wsNow.event.id,
            title: `${parsed.category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} · ${gateA.shortCode}`,
            originalMessage: parsed.originalMessage,
            translatedMessage: parsed.englishTranslation,
            detectedLanguage: parsed.detectedLanguage,
            category: parsed.category,
            locationReference: parsed.locationReference,
            zoneId: gateA.id,
            coordinates: { ...gateA.center },
            severity: parsed.severity,
            urgencyScore: parsed.urgencyScore,
            confidence: parsed.confidence,
            requiredSkills: parsed.requiredSkills,
            suggestedResponse: parsed.suggestedResponse,
            evidenceSummary: parsed.relevantEvidence,
            missingInformation: parsed.missingInformation,
            requiresHumanReview: false,
            reviewReasons: [],
            aiSource: 'local-fallback',
            status: 'triaged',
            slaBreached: false,
            notes: [],
            reportedByUid: s.session.uid,
            createdAtIso: nowIso,
            updatedAtIso: nowIso,
            history: [{ status: 'triaged', timestampIso: nowIso, actorId: s.session.uid, actorRole: s.session.role, note: 'Demo fast-forward' }],
          };
          let updatedAgentsOnSkip: CrowdAgent[] | null = null;
          get().updateActiveWorkspace((curr) => {
            const nextZones = curr.zones.map((z) =>
              z.id === 'gate-a'
                ? {
                  ...z,
                  activeIncidentIds: [incId],
                  incidentRestricted: true,
                  restrictionOverridden: false,
                  gateOpen: false,
                  entryRatePerMin: 0,
                  exitRatePerMin: 0,
                  lastUpdatedIso: nowIso,
                }
                : z
            );
            const gateBZone = nextZones.find((z) => z.id === 'gate-b');
            const gateBEntryOpen = Boolean(gateBZone?.gateOpen && gateBZone?.allowsEntry !== false);
            const incidentLedMsg = buildIncidentActiveLedMessage(gateA, {
              responderOnScene: false,
              alternateGateOpen: gateBEntryOpen,
            });
            const nextLeds = curr.ledDisplays.map((led) =>
              led.zoneId === 'gate-a'
                ? {
                  ...led,
                  message: incidentLedMsg,
                  tone: 'crimson' as const,
                  isIncidentAlert: true,
                  isCustomNotice: false,
                  updatedAtIso: nowIso,
                }
                : led
            );
            const newPa = makePaAnnouncement('gate-a', incidentLedMsg, nowIso, gateA.name);
            const audit = createAuditRecord({
              id: nextUniqueId('audit'),
              existingChain: curr.auditEvents,
              eventId: curr.event.id,
              timestampIso: nowIso,
              actorId: s.session.uid,
              actorRole: s.session.role,
              action: 'INCIDENT_REPORTED',
              entityType: 'incident',
              entityId: incId,
              previousState: 'none',
              newState: `${incObj.status} (${incObj.severity}) in ${gateA.name} [auto-restricted]`,
            });
            updatedAgentsOnSkip = syncAgentsWithZones(
              get().agents,
              nextZones,
              curr.routes,
              curr.event.representationRatio,
              curr.event.simSeed + Math.floor(get().simElapsedSec),
              0.1,
              curr.interventions
            );
            return {
              ...curr,
              incidents: [incObj, ...curr.incidents],
              zones: nextZones,
              ledDisplays: nextLeds,
              paAnnouncements: [newPa, ...curr.paAnnouncements].slice(0, 20),
              auditEvents: [...curr.auditEvents, audit],
            };
          });
          if (updatedAgentsOnSkip) {
            set({ agents: updatedAgentsOnSkip });
          }
        }
      } else {
        void s.ingestFieldReport({
          text: SAMPLE_BY_LANG[lang],
          channel: 'voice_note',
          preferredLanguage: lang,
          senderName: 'Field Marshal (Demo)',
          isVoiceSimulated: true,
          autoDispatch: true,
        });
      }
    }

    // 25s: Brief Mobile Volunteer PWA view while volunteer approaches Gate A
    if (prevT < 25 && nextT >= 25 && dtSec <= 5) {
      const ws = get().getActiveWorkspace();
      const inc = ws.incidents[0];
      if (inc && (inc.status === 'reported' || inc.status === 'triaged')) {
        const ranking = rankRespondersForIncident(inc, ws.responders, ws.routes, ws.zones);
        const topResp = ranking.recommendations[0];
        if (topResp) get().assignResponderToIncident(inc.id, topResp.responderId, true);
      }
      set({ mobilePreviewOpen: true });
    }

    // Stage 3 (35–55s): Main Stage Surge + Crowd Relief + Hydration Dispatch
    if (prevT < 35 && nextT >= 35) {
      stageIndex = 2;
      stageTitle = '03 · Main Stage Surge, Relief & Exit Regulation';
      stageCaption =
        'Stage 3 (35–55s): Main Stage surge -> Plaza meters flow to Exit Gate B while live exit telemetry & Hydration Cart respond.';
      set({ mobilePreviewOpen: false, selectedZoneId: 'main-stage' });
      get().triggerCameraPreset('main_stage');
      get().setSurgeLevel(86);
      get().updateActiveWorkspace((ws) => ({
        ...ws,
        zones: ws.zones.map((z) => {
          if (z.id !== 'main-stage') return z;
          const nextOcc = Math.max(z.currentOccupants, Math.round(z.configuredCapacity * 0.9));
          const metrics = calculateZoneMetrics(nextOcc, z.usableAreaSqm, z.configuredCapacity);
          return {
            ...z,
            currentOccupants: nextOcc,
            occupancyPercentage: metrics.occupancyPercentage,
            densityPerSqm: metrics.densityPerSqm,
            entryRatePerMin: 56,
            exitRatePerMin: 18,
          };
        }),
      }));
      get().tickSimulation(2);
      const wsStage = get().getActiveWorkspace();
      const pendingMainStage = wsStage.interventions.find(
        (i) => i.status === 'proposed' && i.zoneId === 'main-stage'
      );
      const pendingInt = pendingMainStage ?? wsStage.interventions.find((i) => i.status === 'proposed');
      if (pendingInt) {
        get().approveInterventionAction(pendingInt.id, { isSimulatedJudgeApproval: true });
      }
      if (!get().getActiveWorkspace().zones.find((z) => z.id === 'main-stage')?.stageEvacuating) {
        get().toggleStageEvacuation();
      }
      const waterUnit = wsStage.resources.find(
        (r) => r.category === 'water_vendor' && r.availability === 'available'
      );
      if (waterUnit) {
        get().dispatchResourceUnit(waterUnit.id, 'central-plaza', 40, 150);
      }
    }

    // Stage 3B (47–55s): Vendor Delivery Delay, Non-Emergency Reroute & Medical Readiness Auto-Check
    if (prevT < 47 && nextT >= 47) {
      stageTitle = '03B · Vendor Delivery Reroute & Readiness';
      stageCaption =
        'Stage 3B (47–55s): Delayed Medical Tent water delivery rerouted safely (Emergency Lane excluded) -> marked Delivered -> Readiness checked.';
      const wsVd = get().getActiveWorkspace();
      const delayedMedWater = (wsVd.vendorDeliveries ?? []).find(
        (d) => d.id.endsWith('-vd-med-water') && d.status !== 'delivered'
      );
      if (delayedMedWater) {
        get().rerouteVendorDelivery(delayedMedWater.id);
        get().updateVendorDeliveryStatus(delayedMedWater.id, 'delivered', {
          note: 'Demo delivery confirmed at Medical Tent; readiness verified.',
        });
      }
    }

    // Stage 4 (55–75s): Volunteer Fixes Gate A Issue -> Auto-Reopen + Offline Sync Verified
    if (prevT < 55 && nextT >= 55) {
      stageIndex = 3;
      stageTitle = '04 · Incident Fixed, Gate Reopened & Offline Sync';
      stageCaption =
        'Stage 4 (55–75s): Gate A repair complete -> red hazard cleared & gate reopened automatically.';
      get().triggerCameraPreset('gate_a');
      set({ selectedZoneId: 'gate-a', activeModule: 'command-center' });
      const wsNow = get().getActiveWorkspace();
      const activeInc = wsNow.incidents.find(
        (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'cancelled'
      );
      if (activeInc) {
        let curStatus = activeInc.status;
        if (curStatus === 'reported') {
          get().confirmIncidentReview(activeInc.id, activeInc.zoneId);
          curStatus = 'triaged';
        }
        if (curStatus === 'triaged') {
          const rnk = rankRespondersForIncident(activeInc, wsNow.responders, wsNow.routes, wsNow.zones);
          if (rnk.recommendations[0]) {
            get().assignResponderToIncident(activeInc.id, rnk.recommendations[0].responderId, true, true);
            curStatus = 'assigned';
          }
        }
        if (curStatus === 'assigned') {
          get().transitionIncident(activeInc.id, 'acknowledged', { silent: true });
          curStatus = 'acknowledged';
        }
        if (curStatus === 'acknowledged') {
          get().transitionIncident(activeInc.id, 'en_route', { silent: true });
          curStatus = 'en_route';
        }
        if (curStatus === 'en_route') {
          get().transitionIncident(activeInc.id, 'on_scene', { silent: true });
          curStatus = 'on_scene';
        }
        if (curStatus === 'on_scene') {
          get().transitionIncident(activeInc.id, 'resolved', {
            resolutionNotes: 'Pipe clamped and perimeter reopened safely.',
          });
        }
      }
    }

    // Stage 5 (75–90s): Counterfactual Decision Lab + SHA-256 Audit Integrity
    if (prevT < 75 && nextT >= 75) {
      stageIndex = 4;
      stageTitle = '05 · Counterfactual Replay & Audit Verification';
      stageCaption =
        'Stage 5 (75–90s): Comparing baseline vs alternative scenarios from identical seed & snapshots.';
      set({ activeModule: 'replay' });
    }

    if (prevT < 83 && nextT >= 83) {
      stageTitle = '05 · Operational Impact & SHA-256 Audit Ledger';
      stageCaption = 'Verifying tamper-evident SHA-256 audit chain across all recorded actions.';
      set({ activeModule: 'reports' });
      const wsAudit = get().getActiveWorkspace();
      const auditCheck = verifyAuditChain(wsAudit.auditEvents);
      if (!auditCheck.valid) {
        s.pushToast({ tone: 'error', title: 'Audit integrity check failed', detail: auditCheck.reason });
      }
    }

    if (nextT >= 90) {
      stageIndex = 5;
      stageTitle = 'Demonstration Complete';
      stageCaption = 'Kshetra-Morph — Sense. Understand. Predict. Act. Learn. All manual controls remain active.';
      set((prev) => ({
        judgeDemo: {
          ...prev.judgeDemo,
          elapsedSec: 90,
          paused: true,
          stageIndex,
          stageTitle,
          stageCaption,
        },
      }));
      return;
    }

    set((prev) => ({
      judgeDemo: {
        ...prev.judgeDemo,
        elapsedSec: nextT,
        stageIndex,
        stageTitle,
        stageCaption,
      },
    }));
  },
}));
