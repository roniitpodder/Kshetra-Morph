import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createSeedWorkspace, createSecondaryFestivalWorkspace } from './src/domain/seedData';
import {
  auditAppendRequestSchema,
  auditVerifyRequestSchema,
  counterfactualRunRequestSchema,
  createEventSchema,
  ingestReportRequestSchema,
  safeIdSchema,
  zoneOccupancyUpdateSchema,
} from './src/domain/schemas';
import { calculateZoneMetrics } from './src/simulation/crowdEngine';
import {
  runCounterfactualComparison,
  DEFAULT_COUNTERFACTUAL_SCENARIOS,
} from './src/domain/counterfactualEngine';
import { createAuditRecord, verifyAuditChain } from './src/domain/auditLedger';
import {
  getGeminiStatusSummary,
  ingestIncidentWithGeminiOrFallback,
  isGeminiConfigured,
} from './server/geminiIngest';
import type { AuditEvent, EventWorkspaceBundle } from './src/domain/types';

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface ServerAppOptions {
  verifyToken?: (
    req: Request
  ) => Promise<{ status: 'none' | 'valid' | 'invalid'; user?: VerifiedFirebaseIdentity }>;
  auditStoreFilePath?: string;
  firestoreAuditWriter?: (params: {
    eventId: string;
    ownerId: string;
    record: AuditEvent;
    bearerToken?: string;
  }) => Promise<{ ok: boolean; status: number; skipped?: boolean; error?: string }>;
  firestoreEventOwnerLookup?: (params: {
    eventId: string;
    bearerToken?: string;
  }) => Promise<{ exists: boolean; ownerId?: string }>;
}

interface StoredAuditLedgerEntry {
  ownerId: string;
  events: AuditEvent[];
}

declare global {
  namespace Express {
    interface Request {
      verifiedAuth?: VerifiedFirebaseIdentity;
      demoSessionId?: string;
    }
  }
}

export function createKshetraServerApp(options: ServerAppOptions = {}) {
  const app = express();
  const RATE_LIMIT_WINDOW_MS = 60_000;
  const RATE_LIMIT_MAX_GENERAL = Number(process.env.RATE_LIMIT_PER_MIN || 60);
  const RATE_LIMIT_MAX_AI = Number(process.env.AI_RATE_LIMIT_PER_MIN || 15);

  app.use(express.json({ limit: '4mb' }));

  interface CachedFirebaseCfg {
    apiKey: string;
    projectId: string;
    firestoreDatabaseId: string;
  }

  let cachedFirebaseConfig: CachedFirebaseCfg | null | undefined;

  function getFirebaseConfig(): CachedFirebaseCfg | null {
    if (cachedFirebaseConfig !== undefined) {
      return cachedFirebaseConfig;
    }

    const apiKey = process.env.VITE_FIREBASE_API_KEY?.trim();
    const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
    const firestoreDatabaseId =
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
      '(default)';

    if (
      apiKey &&
      apiKey.length > 10 &&
      projectId &&
      projectId !== 'remixed-project-id'
    ) {
      cachedFirebaseConfig = {
        apiKey,
        projectId,
        firestoreDatabaseId,
      };
    } else {
      cachedFirebaseConfig = null;
    }

    return cachedFirebaseConfig;
  }

  const verifiedTokenCache = new Map<string, VerifiedFirebaseIdentity & { expiresAt: number }>();

  function extractBearerToken(req: Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (!authHeader) return undefined;
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    return match ? match[1].trim() : undefined;
  }

  async function verifyBearerToken(
    req: Request
  ): Promise<{ status: 'none' | 'valid' | 'invalid'; user?: VerifiedFirebaseIdentity }> {
    if (options.verifyToken) {
      return options.verifyToken(req);
    }
    const authHeader = req.headers.authorization;
    if (!authHeader) return { status: 'none' };
    const idToken = extractBearerToken(req);
    if (!idToken || idToken.length > 4096) return { status: 'invalid' };

    const cached = verifiedTokenCache.get(idToken);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        status: 'valid',
        user: { uid: cached.uid, email: cached.email, emailVerified: cached.emailVerified },
      };
    }

    const apiKey = getFirebaseConfig()?.apiKey;
    if (!apiKey) return { status: 'invalid' };

    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!resp.ok) return { status: 'invalid' };
      const data = (await resp.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
      };
      const fbUser = data.users?.[0];
      if (!fbUser?.localId) return { status: 'invalid' };
      const identity: VerifiedFirebaseIdentity = {
        uid: fbUser.localId,
        email: fbUser.email ?? '',
        emailVerified: Boolean(fbUser.emailVerified),
      };
      verifiedTokenCache.set(idToken, { ...identity, expiresAt: Date.now() + 60_000 });
      return { status: 'valid', user: identity };
    } catch {
      return { status: 'invalid' };
    }
  }

  app.use('/api/v1', async (req: Request, res: Response, next: NextFunction) => {
    const verification = await verifyBearerToken(req);
    if (verification.status === 'invalid') {
      return res.status(401).json({ error: 'Invalid or expired authorization bearer token.' });
    }
    req.verifiedAuth = verification.user;

    const rawDemoHeader = req.headers['x-demo-session-id'];
    if (typeof rawDemoHeader === 'string' && rawDemoHeader.trim().length >= 8) {
      const parsedHeader = safeIdSchema.safeParse(rawDemoHeader.trim());
      if (parsedHeader.success) {
        req.demoSessionId = parsedHeader.data;
      }
    }
    next();
  });

  // In-memory rate-limit buckets keyed strictly by verified uid (or req.ip for unauthenticated callers)
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();

  function rateLimitMiddleware(maxRequests: number, tier: string) {
    return (req: Request, res: Response, next: NextFunction) => {
      const verifiedSubject = req.verifiedAuth?.uid ? `uid:${req.verifiedAuth.uid}` : `ip:${req.ip || 'anon'}`;
      const actorKey = `${tier}:${verifiedSubject}`;
      const now = Date.now();
      const entry = rateBuckets.get(actorKey);
      if (!entry || entry.resetAt <= now) {
        rateBuckets.set(actorKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
        res.setHeader('X-RateLimit-Limit', String(maxRequests));
        res.setHeader('X-RateLimit-Remaining', String(maxRequests - 1));
        return next();
      }
      if (entry.count >= maxRequests) {
        const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: `Rate limit exceeded (${maxRequests} requests/min on ${tier}). Retry in ${retryAfterSec}s.`,
          retryAfterSec,
        });
      }
      entry.count += 1;
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - entry.count)));
      next();
    };
  }

  // Public read-only seed templates & session-isolated workspaces
  const seedTemplates = new Map<string, EventWorkspaceBundle>();
  const defaultSeed = createSeedWorkspace();
  const festSeed = createSecondaryFestivalWorkspace();
  seedTemplates.set(defaultSeed.event.id, defaultSeed);
  seedTemplates.set(festSeed.event.id, festSeed);

  // Connected / user-owned workspaces + demo-session-isolated workspaces
  const connectedWorkspaces = new Map<string, EventWorkspaceBundle>();
  const demoSessionWorkspaces = new Map<string, Map<string, EventWorkspaceBundle>>();

  // Durable server-side connected audit ledger + per-event append serialization lock
  const auditStoreFilePath =
    options.auditStoreFilePath ||
    process.env.KSHETRA_AUDIT_STORE_PATH ||
    path.join(os.tmpdir(), 'kshetra-morph-connected-audit.json');
  const connectedAuditStore = new Map<string, StoredAuditLedgerEntry>();
  const auditAppendLocks = new Map<string, Promise<unknown>>();

  try {
    if (fs.existsSync(auditStoreFilePath)) {
      const parsedStore = JSON.parse(fs.readFileSync(auditStoreFilePath, 'utf8')) as Record<
        string,
        StoredAuditLedgerEntry
      >;
      for (const [evId, entry] of Object.entries(parsedStore)) {
        if (entry && typeof entry.ownerId === 'string' && Array.isArray(entry.events)) {
          connectedAuditStore.set(evId, entry);
        }
      }
    }
  } catch {
    // Start with clean store if unreadable
  }

  function flushAuditStoreAtomic(): void {
    const dir = path.dirname(auditStoreFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const serialized = JSON.stringify(Object.fromEntries(connectedAuditStore.entries()), null, 2);
    const tmpPath = `${auditStoreFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, auditStoreFilePath);
  }

  function withEventAuditLock<T>(eventId: string, fn: () => Promise<T>): Promise<T> {
    const prev = auditAppendLocks.get(eventId) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    auditAppendLocks.set(eventId, run);
    return run.finally(() => {
      if (auditAppendLocks.get(eventId) === run) {
        auditAppendLocks.delete(eventId);
      }
    });
  }

  async function lookupFirestoreEventOwner(params: {
    eventId: string;
    bearerToken?: string;
  }): Promise<{ exists: boolean; ownerId?: string }> {
    if (options.firestoreEventOwnerLookup) {
      return options.firestoreEventOwnerLookup(params);
    }
    const cfg = getFirebaseConfig();
    if (!cfg || !params.bearerToken) {
      return { exists: false };
    }
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/events/${encodeURIComponent(
        params.eventId
      )}`;
      const resp = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${params.bearerToken}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) return { exists: false };
      const doc = (await resp.json()) as {
        fields?: { ownerId?: { stringValue?: string } };
      };
      const ownerId = doc.fields?.ownerId?.stringValue;
      return ownerId ? { exists: true, ownerId } : { exists: false };
    } catch {
      return { exists: false };
    }
  }

  async function writeAuditToFirestore(params: {
    eventId: string;
    ownerId: string;
    record: AuditEvent;
    bearerToken?: string;
  }): Promise<{ ok: boolean; status: number; skipped?: boolean; error?: string }> {
    if (options.firestoreAuditWriter) {
      return options.firestoreAuditWriter(params);
    }
    const cfg = getFirebaseConfig();
    if (!cfg || !params.bearerToken) {
      return { ok: true, status: 0, skipped: true };
    }
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/events/${encodeURIComponent(
        params.eventId
      )}/auditEvents?documentId=${encodeURIComponent(params.record.id)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.bearerToken}`,
        },
        body: JSON.stringify({
          fields: {
            id: { stringValue: params.record.id },
            eventId: { stringValue: params.record.eventId },
            ownerId: { stringValue: params.ownerId },
            sequence: { integerValue: String(params.record.sequence) },
            actorId: { stringValue: params.record.actorId },
            actorRole: { stringValue: params.record.actorRole },
            action: { stringValue: params.record.action },
            entityType: { stringValue: params.record.entityType },
            entityId: { stringValue: params.record.entityId },
            previousState: { stringValue: params.record.previousState },
            newState: { stringValue: params.record.newState },
            prevHash: { stringValue: params.record.prevHash },
            hash: { stringValue: params.record.hash },
            timestampIso: { stringValue: params.record.timestampIso },
            timestamp: { stringValue: params.record.timestampIso },
          },
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        return {
          ok: false,
          status: resp.status,
          error: errBody || `Firestore audit append rejected (HTTP ${resp.status}).`,
        };
      }
      return { ok: true, status: resp.status, skipped: false };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Firestore audit REST error.',
      };
    }
  }

  function getCallerDemoKey(req: Request): string {
    return req.demoSessionId ? `demo:${req.demoSessionId}` : `ip:${req.ip || 'anon'}`;
  }

  function getOrCreateDemoSessionMap(demoKey: string): Map<string, EventWorkspaceBundle> {
    let map = demoSessionWorkspaces.get(demoKey);
    if (!map) {
      map = new Map<string, EventWorkspaceBundle>();
      demoSessionWorkspaces.set(demoKey, map);
    }
    return map;
  }

  function resolveAuthorizedWorkspace(
    req: Request,
    res: Response,
    rawEventId: unknown,
    options: { writeRequired?: boolean } = {}
  ): EventWorkspaceBundle | null {
    if (typeof rawEventId !== 'string' || rawEventId.trim().length === 0) {
      res.status(400).json({ error: 'eventId query or body parameter is required.' });
      return null;
    }
    const idCheck = safeIdSchema.safeParse(rawEventId.trim());
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid eventId format.' });
      return null;
    }
    const eventId = idCheck.data;

    // 1. Connected user-owned workspace (strict UID + verified email fail-closed authorization)
    const connectedWs = connectedWorkspaces.get(eventId);
    if (connectedWs) {
      if (!req.verifiedAuth) {
        res.status(401).json({ error: 'Authentication required to access this event workspace.' });
        return null;
      }
      if (!req.verifiedAuth.emailVerified || req.verifiedAuth.uid !== connectedWs.event.ownerId) {
        res.status(403).json({ error: 'Forbidden: you are not authorized to access this event workspace.' });
        return null;
      }
      return connectedWs;
    }

    // 2. Demo session-isolated workspace (never leaks across anonymous sessions)
    const demoKey = getCallerDemoKey(req);
    const sessionMap = demoSessionWorkspaces.get(demoKey);
    const sessionWs = sessionMap?.get(eventId);
    if (sessionWs) {
      return sessionWs;
    }

    // Check if this eventId belongs to ANOTHER demo session -> deny access cleanly (403/404)
    for (const [otherKey, otherMap] of demoSessionWorkspaces.entries()) {
      if (otherKey !== demoKey && otherMap.has(eventId) && !seedTemplates.has(eventId)) {
        res.status(403).json({ error: 'Forbidden: workspace belongs to a different session.' });
        return null;
      }
    }

    // 3. Built-in public seed workspace template (clone per demo session on write)
    const template = seedTemplates.get(eventId);
    if (template) {
      if (options.writeRequired) {
        const clone = JSON.parse(JSON.stringify(template)) as EventWorkspaceBundle;
        getOrCreateDemoSessionMap(demoKey).set(eventId, clone);
        return clone;
      }
      return template;
    }

    res.status(404).json({ error: 'Event not found.' });
    return null;
  }

  const apiMetrics = {
    requestCount: 0,
    aiLatenciesMs: [] as number[],
    apiLatenciesMs: [] as number[],
  };

  app.use('/api/v1', (req, res, next) => {
    const start = Date.now();
    apiMetrics.requestCount += 1;
    res.on('finish', () => {
      apiMetrics.apiLatenciesMs.push(Date.now() - start);
      if (apiMetrics.apiLatenciesMs.length > 50) apiMetrics.apiLatenciesMs.shift();
    });
    next();
  });

  app.use('/api/v1', rateLimitMiddleware(RATE_LIMIT_MAX_GENERAL, 'api'));

  app.get('/api/v1/health', (_req, res) => {
    const gemini = getGeminiStatusSummary();
    res.json({
      ok: true,
      service: 'kshetra-morph-api',
      timestampIso: new Date().toISOString(),
      geminiConfigured: isGeminiConfigured(),
      geminiModel: gemini.model,
      geminiFallbackModels: gemini.fallbackModels,
      lastModelUsed: gemini.lastModelUsed,
      rateLimitPerMin: RATE_LIMIT_MAX_GENERAL,
      aiRateLimitPerMin: RATE_LIMIT_MAX_AI,
    });
  });

  app.get('/api/v1/integrations', (_req, res) => {
    const gemini = getGeminiStatusSummary();
    const whatsappReady = Boolean(process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_ACCESS_TOKEN);
    const smsReady = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
    res.json({
      gemini,
      whatsapp: {
        configured: whatsappReady,
        status: whatsappReady ? 'configured' : 'simulated',
      },
      sms: {
        configured: smsReady,
        status: smsReady ? 'configured' : 'simulated',
      },
    });
  });

  app.get('/api/v1/events', (req, res) => {
    const callerUid = req.verifiedAuth?.emailVerified ? req.verifiedAuth.uid : undefined;
    const demoKey = getCallerDemoKey(req);
    const sessionMap = demoSessionWorkspaces.get(demoKey);

    const eventsMap = new Map<string, EventWorkspaceBundle['event']>();
    for (const [id, ws] of seedTemplates.entries()) {
      eventsMap.set(id, ws.event);
    }
    if (sessionMap) {
      for (const [id, ws] of sessionMap.entries()) {
        eventsMap.set(id, ws.event);
      }
    }
    if (callerUid) {
      for (const [id, ws] of connectedWorkspaces.entries()) {
        if (ws.event.ownerId === callerUid) {
          eventsMap.set(id, ws.event);
        }
      }
    }
    res.json({ events: Array.from(eventsMap.values()) });
  });

  app.post('/api/v1/events', (req, res) => {
    const parsed = createEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid event payload' });
    }
    if (req.verifiedAuth && !req.verifiedAuth.emailVerified) {
      return res.status(403).json({ error: 'Verified email required to create a persistent event.' });
    }

    const slug = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const id = `${slug || 'event'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const isAuthenticated = Boolean(req.verifiedAuth?.emailVerified);
    const ownerId = isAuthenticated ? req.verifiedAuth!.uid : 'demo-coordinator-01';

    const ws = createSeedWorkspace({
      eventId: id,
      name: parsed.data.name,
      eventType: parsed.data.eventType,
      venueName: parsed.data.venueName,
      city: parsed.data.city,
      ownerId,
    });
    ws.event.dateLabel = parsed.data.dateLabel;
    ws.event.warningThresholdPct = parsed.data.warningThresholdPct;
    ws.event.interventionThresholdPct = parsed.data.interventionThresholdPct;

    if (isAuthenticated) {
      connectedWorkspaces.set(id, ws);
      if (!connectedAuditStore.has(id)) {
        connectedAuditStore.set(id, { ownerId, events: ws.auditEvents });
        flushAuditStoreAtomic();
      }
    } else {
      getOrCreateDemoSessionMap(getCallerDemoKey(req)).set(id, ws);
    }
    return res.status(201).json({ event: ws.event, workspace: ws });
  });

  app.get('/api/v1/zones', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ zones: ws.zones, routes: ws.routes });
  });

  app.patch('/api/v1/zones/:zoneId/occupancy', (req, res) => {
    const parsed = zoneOccupancyUpdateSchema.safeParse({
      zoneId: req.params.zoneId,
      occupants: req.body?.occupants,
      source: req.body?.source ?? 'manual_update',
    });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid zone update' });
    }
    const ws = resolveAuthorizedWorkspace(req, res, req.body?.eventId, { writeRequired: true });
    if (!ws) return;

    const zone = ws.zones.find((z) => z.id === parsed.data.zoneId);
    if (!zone) return res.status(404).json({ error: 'Zone not found' });

    const metrics = calculateZoneMetrics(parsed.data.occupants, zone.usableAreaSqm, zone.configuredCapacity);
    zone.currentOccupants = parsed.data.occupants;
    zone.occupancyPercentage = metrics.occupancyPercentage;
    zone.densityPerSqm = metrics.densityPerSqm;
    zone.dataSource = parsed.data.source;
    zone.dataQuality = parsed.data.source === 'synthetic_simulation' ? 'moderate' : 'high';
    zone.lastUpdatedIso = new Date().toISOString();

    res.json({ zone });
  });

  app.post('/api/v1/ingest', rateLimitMiddleware(RATE_LIMIT_MAX_AI, 'ai-ingest'), async (req, res) => {
    const parsedBody = ingestReportRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      return res.status(400).json({ error: parsedBody.error.issues[0]?.message ?? 'Invalid report payload' });
    }
    const ws = resolveAuthorizedWorkspace(req, res, parsedBody.data.eventId);
    if (!ws) return;

    const result = await ingestIncidentWithGeminiOrFallback({
      text: parsedBody.data.text ?? '',
      preferredLanguage: parsedBody.data.preferredLanguage,
      zones: ws.zones,
      imageBase64: parsedBody.data.imageBase64,
      imageMimeType: parsedBody.data.imageMimeType,
      audioBase64: parsedBody.data.audioBase64,
      audioMimeType: parsedBody.data.audioMimeType,
      isVoiceSimulated: parsedBody.data.channel === 'voice_note',
    });
    apiMetrics.aiLatenciesMs.push(result.latencyMs);
    if (apiMetrics.aiLatenciesMs.length > 50) apiMetrics.aiLatenciesMs.shift();
    res.json({
      parsed: result.parsed,
      latencyMs: result.latencyMs,
      fallbackReason: result.fallbackReason,
      modelUsed: result.modelUsed,
    });
  });

  app.get('/api/v1/incidents', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ incidents: ws.incidents });
  });

  app.get('/api/v1/responders', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ responders: ws.responders });
  });

  app.get('/api/v1/assignments', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ assignments: ws.assignments });
  });

  app.get('/api/v1/interventions', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ interventions: ws.interventions });
  });

  app.get('/api/v1/resources', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ resources: ws.resources, bountyLedger: ws.bountyLedger });
  });

  app.get('/api/v1/vendor-deliveries', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ vendorDeliveries: ws.vendorDeliveries });
  });

  app.get('/api/v1/simulation', (req, res) => {
    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    res.json({ snapshots: ws.snapshots });
  });

  function handleCounterfactualRun(req: Request, res: Response) {
    const parsed = counterfactualRunRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid counterfactual parameters.' });
    }
    const ws = resolveAuthorizedWorkspace(req, res, parsed.data.eventId);
    if (!ws) return;
    const scenario = parsed.data.scenario ?? DEFAULT_COUNTERFACTUAL_SCENARIOS[0];
    const comparison = runCounterfactualComparison({
      initialZones: ws.zones,
      initialRoutes: ws.routes,
      scenario,
      seed: ws.event.simSeed,
      warningThresholdPct: ws.event.warningThresholdPct,
      interventionThresholdPct: ws.event.interventionThresholdPct,
      horizonMinutes: parsed.data.horizonMinutes,
      recordedTimeline: ws.operatorTimeline,
    });
    return res.json({ comparison });
  }

  app.post('/api/v1/replay', handleCounterfactualRun);
  app.post('/api/v1/counterfactual/run', handleCounterfactualRun);

  app.post('/api/v1/audit/append', async (req, res) => {
    if (!req.verifiedAuth) {
      return res.status(401).json({ error: 'Authentication required to append to the trusted server audit ledger.' });
    }
    if (!req.verifiedAuth.emailVerified) {
      return res.status(403).json({ error: 'Verified email required to append to the trusted server audit ledger.' });
    }
    const parsed = auditAppendRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid audit append payload (client hashes/sequences/actors are forbidden).',
      });
    }

    const { eventId, action, entityType, entityId, previousState, newState, actorRole } = parsed.data;
    const bearerToken = extractBearerToken(req);

    // Resolve authoritative event owner (reject public demo seeds or cross-event writes)
    const connectedWs = connectedWorkspaces.get(eventId);
    const storedEntry = connectedAuditStore.get(eventId);
    let ownerId = connectedWs?.event.ownerId ?? storedEntry?.ownerId;

    if (!ownerId) {
      const firestoreLookup = await lookupFirestoreEventOwner({ eventId, bearerToken });
      if (firestoreLookup.exists && firestoreLookup.ownerId) {
        ownerId = firestoreLookup.ownerId;
      }
    }

    if (!ownerId) {
      return res.status(404).json({
        error: 'Connected event workspace not found. Create or sync a Firebase-backed event first.',
      });
    }
    if (ownerId !== req.verifiedAuth.uid) {
      return res.status(403).json({
        error: 'Forbidden: you are not authorized to append audit events to this event workspace.',
      });
    }

    try {
      const result = await withEventAuditLock(eventId, async () => {
        const currentStored = connectedAuditStore.get(eventId);
        const existingChain = currentStored?.events ?? connectedWs?.auditEvents ?? [];
        const preCheck = verifyAuditChain(existingChain);
        if (!preCheck.valid) {
          return {
            ok: false as const,
            status: 409,
            error: `Existing audit chain integrity check failed: ${preCheck.reason}`,
          };
        }

        const nextSeq =
          existingChain.length > 0 ? existingChain[existingChain.length - 1].sequence + 1 : 1;
        const record = createAuditRecord({
          id: `seq-${nextSeq}`,
          existingChain,
          eventId,
          timestampIso: new Date().toISOString(),
          actorId: req.verifiedAuth!.uid,
          actorRole: actorRole ?? 'coordinator',
          action,
          entityType,
          entityId,
          previousState,
          newState,
        });

        const nextChain = [...existingChain, record];
        const verification = verifyAuditChain(nextChain);
        if (!verification.valid) {
          return {
            ok: false as const,
            status: 500,
            error: `Post-append audit verification failed: ${verification.reason}`,
          };
        }

        const firestoreRes = await writeAuditToFirestore({
          eventId,
          ownerId: ownerId!,
          record,
          bearerToken,
        });
        if (!firestoreRes.ok) {
          return {
            ok: false as const,
            status: firestoreRes.status === 401 || firestoreRes.status === 403 ? firestoreRes.status : 502,
            error: firestoreRes.error ?? 'Firestore audit persistence failed.',
          };
        }

        connectedAuditStore.set(eventId, { ownerId: ownerId!, events: nextChain });
        flushAuditStoreAtomic();
        if (connectedWs) {
          connectedWs.auditEvents = nextChain;
        }

        return {
          ok: true as const,
          auditEvent: record,
          verification,
          firestoreSynced: !firestoreRes.skipped,
        };
      });

      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.status(201).json({
        auditEvent: result.auditEvent,
        verification: result.verification,
        firestoreSynced: result.firestoreSynced,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Server audit append failed.',
      });
    }
  });

  app.get('/api/v1/audit', (req, res) => {
    const rawEventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : '';
    const stored = rawEventId ? connectedAuditStore.get(rawEventId) : undefined;
    if (stored && !connectedWorkspaces.has(rawEventId)) {
      if (!req.verifiedAuth) {
        return res.status(401).json({ error: 'Authentication required to read connected audit logs.' });
      }
      if (!req.verifiedAuth.emailVerified || req.verifiedAuth.uid !== stored.ownerId) {
        return res.status(403).json({ error: 'Forbidden: you are not authorized to read these audit logs.' });
      }
      return res.json({
        auditEvents: stored.events,
        verification: verifyAuditChain(stored.events),
      });
    }

    const ws = resolveAuthorizedWorkspace(req, res, req.query.eventId);
    if (!ws) return;
    const events = stored?.events ?? ws.auditEvents;
    res.json({
      auditEvents: events,
      verification: verifyAuditChain(events),
    });
  });

  app.post('/api/v1/audit/verify', (req, res) => {
    const parsed = auditVerifyRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid audit verification payload.' });
    }
    if (parsed.data.auditEvents) {
      return res.json({ verification: verifyAuditChain(parsed.data.auditEvents) });
    }
    const eventId = parsed.data.eventId ?? '';
    const stored = eventId ? connectedAuditStore.get(eventId) : undefined;
    if (stored && !connectedWorkspaces.has(eventId)) {
      if (!req.verifiedAuth) {
        return res.status(401).json({ error: 'Authentication required to verify connected audit logs.' });
      }
      if (!req.verifiedAuth.emailVerified || req.verifiedAuth.uid !== stored.ownerId) {
        return res.status(403).json({ error: 'Forbidden: you are not authorized to verify these audit logs.' });
      }
      return res.json({ verification: verifyAuditChain(stored.events) });
    }
    const ws = resolveAuthorizedWorkspace(req, res, parsed.data.eventId);
    if (!ws) return;
    const events = stored?.events ?? ws.auditEvents;
    return res.json({ verification: verifyAuditChain(events) });
  });

  app.post('/api/v1/reset', (req, res) => {
    const demoKey = getCallerDemoKey(req);
    const hadDemoSession = demoSessionWorkspaces.delete(demoKey);
    let clearedConnectedCount = 0;

    if (req.verifiedAuth?.emailVerified) {
      const uid = req.verifiedAuth.uid;
      for (const [evId, ws] of connectedWorkspaces.entries()) {
        if (ws.event.ownerId === uid) {
          connectedWorkspaces.delete(evId);
          clearedConnectedCount += 1;
        }
      }
      let auditModified = false;
      for (const [evId, entry] of connectedAuditStore.entries()) {
        if (entry.ownerId === uid) {
          connectedAuditStore.delete(evId);
          auditModified = true;
        }
      }
      if (auditModified) {
        flushAuditStoreAtomic();
      }
    }

    return res.json({
      ok: true,
      resetScope: req.verifiedAuth?.emailVerified ? 'authenticated_and_session' : 'demo_session',
      hadDemoSession,
      clearedConnectedCount,
      timestampIso: new Date().toISOString(),
    });
  });

  app.get('/api/v1/telemetry', (_req, res) => {
    res.json({
      requestCount: apiMetrics.requestCount,
      apiLatenciesMs: apiMetrics.apiLatenciesMs,
      aiLatenciesMs: apiMetrics.aiLatenciesMs,
    });
  });

  return app;
}

async function startServer() {
  const app = createKshetraServerApp();
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kshetra-Morph server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.KSHETRA_SKIP_SERVER_LISTEN !== '1') {
  void startServer();
}
