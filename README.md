# Kshetra-Morph — Spatial Operating System for Event Operations

> **Sense. Understand. Predict. Act. Learn.**  
> Built for **TechXpress Vortex (Problem Statement TX-MGT-02)**  
> **Operating Budget:** ₹0 (zero paid APIs, billing disabled)

Kshetra-Morph is a full-stack spatial operating system that transforms institutional event management from reactive communication into predictive, human-approved spatial coordination.

---

## Core Capabilities

1. **Interactive Clay-Miniature 3D Venue Digital Twin (`src/features/digital-twin/VenueTwinCanvas.tsx`, `clayModels.ts`)**
   - Architectural direct Three.js scene with Main Stage Pavilion, Entry Gate A & Exit Gate B Archways, Central Plaza Monument, Medical Tent, Food & Water Stalls, Volunteer Hub, Emergency Lane, instanced miniature crowd attendees, emerald-vested responders, glowing green reroute arrows, crimson incident pins/barriers, adaptive live 3D LED display canvases, and smooth exponential camera presets.
   - Automatic Software-WebGL pacing and an interactive **2D Tactical SVG Fallback** (`VenueMap2D.tsx`) synchronized dynamically with zone relocations and blocked paths.

2. **Conserved Crowd Simulation & Predictive Engine (`src/simulation/crowdEngine.ts`, `routing.ts`)**
   - Deterministic seeded PRNG (`mulberry32`) emitting exact `MovementEvent` records (`external_arrival`, `internal_transfer`, `external_departure`) with strict population conservation across every timestep and explicit zero-particle behavior on empty venues.
   - 5-minute deterministic forecasts, waiting-queue tracking outside closed gates or bottlenecked corridors, Exit Gate B `allowsEntry: false` exit-only enforcement, and explicit `stale` / `insufficient` data quality indicators.
   - Synchronized 3D particle reconciliation (`syncAgentsWithZones`) using largest-remainder apportionment and smooth mid-walk turnarounds when paths lock.

3. **Multilingual AI & Local-Fallback Incident Intelligence (`server/geminiIngest.ts`, `src/domain/localIncidentParser.ts`)**
   - Supports **English (`en`)**, **Hindi (`hi`)**, **Odia (`or`)**, and **Bengali (`bn`)** across Virtual WhatsApp, quick reports, simulated voice notes, and photo reports.
   - Uses server-side `@google/genai` when `GEMINI_API_KEY` is configured and transparently falls back to a deterministic multilingual parser when offline or unconfigured (`aiSource: "local-fallback"`).
   - Enforces concurrent in-flight and same-zone-category semantic deduplication so duplicate messages append notes rather than spawning duplicate 3D pins.

4. **Incident Lifecycle, Dynamic Rerouting & 60s SLA (`src/domain/incidentMachine.ts`)**
   - Enforced state machine: `reported -> triaged -> assigned -> acknowledged -> en_route -> on_scene -> resolved -> closed` (with mandatory resolution notes).
   - Dijkstra responder ranking with automatic mid-walk rerouting if a corridor is blocked while a volunteer is `en_route`, plus 60-second acknowledgment SLA countdown and escalation alerts.

5. **Human-in-the-Loop Actuation, Dynamic Relocations & Audit (`src/domain/interventionEngine.ts`, `auditLedger.ts`)**
   - Explainable crowd-relief cards with 60s gradual actuation, 120s per-zone cooldown, and unobstructed Emergency Stop.
   - Moving Food & Water Stalls to East Lawn synchronously updates zone center, polygon bounds, connected route distances/waypoints, resource coordinates, and crowd targets.
   - SHA-256 tamper-evident hash-chained audit ledger (`src/domain/auditLedger.ts`) with live verification currency tracking.

6. **Counterfactual Decision Lab (`src/domain/counterfactualEngine.ts`)**
   - Isolated What-If replay applying recorded live operator actions (`operatorTimeline`) onto the baseline scenario and comparing against alternative gate, route, and volunteer parameters from identical PRNG seed.

7. **Mobile Volunteer PWA (`/volunteer` + 390px Preview) & Offline Queue (`src/repositories/indexedDbRepo.ts`)**
   - Installable PWA (`public/manifest.webmanifest`, `public/sw.js`) with IndexedDB offline queuing for incident reports, assignment status updates, and readiness checklist toggles, plus server/state conflict detection (`conflict`) on reconnect.

---

## Architecture & Security Boundaries

- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4, Zustand, direct Three.js, React Router, Firebase Web SDK.
- **Backend (`server.ts`, `server/geminiIngest.ts`)**: Express server on port `3000` (Vite middleware in dev, `dist/` static serving in production).
  - Enforces Firebase ID token verification (`verifyBearerToken`), `eventId` validation (`400` if missing/invalid), per-session isolation (`x-demo-session-id`) for anonymous demo workspaces, strict verified UID ownership (`401`/`403` fail-closed) on connected events, Zod request validation, and sliding-window rate limits keyed by verified UID or IP.
  - `GEMINI_API_KEY` remains strictly server-side; client bundles never contain AI keys.

### REST Endpoints (`/api/v1/*`)
- `GET /api/v1/health` — Server readiness, rate limits, and `geminiConfigured` flag.
- `GET /api/v1/integrations` — Status summary for Gemini, WhatsApp, and SMS adapters.
- `GET /api/v1/events`, `POST /api/v1/events` — Session- and owner-scoped event listing/creation.
- `GET /api/v1/zones`, `PATCH /api/v1/zones/:zoneId/occupancy` — Zone & route state queries and validated manual counts.
- `POST /api/v1/ingest` — Multilingual report extraction via Gemini or deterministic local parser.
- `GET /api/v1/incidents`, `/responders`, `/assignments`, `/interventions`, `/resources`, `/simulation` — Event-scoped read endpoints.
- `POST /api/v1/replay`, `POST /api/v1/counterfactual/run` — Isolated counterfactual replay anchored with recorded operator actions.
- `GET /api/v1/audit`, `POST /api/v1/audit/verify` — SHA-256 audit chain export and verification.

---

## Firebase Integration & Security Rules

- Provisioned config resides in `firebase-applet-config.json` (client web config only; no paid billing required).
- `firestore.rules` enforces:
  - Verified email requirement (`email_verified == true`) for cloud reads/writes.
  - Owner-UID isolation across events and subcollections (`ownerId == request.auth.uid`).
  - Controlled volunteer incident status transitions (`isValidIncidentTransition`).
  - Client writes denied on `auditEvents` (`allow create, update, delete: if false`) so audit chains remain tamper-evident.

---

## Testing & Verification

```bash
# Run all 30 automated domain, store & API tests (node:test via tsx)
npm test

# Type-check & production Vite build
npm run lint
npm run build

# Start full-stack server (port 3000)
npm run dev
```

---

## 90-Second Judge Demonstration

Click **90s Judge Demo** in the top bar (selectable in `EN`, `HI`, `OR`, or `BN`) to step through situational awareness, multilingual incident ingestion, mobile Volunteer PWA preview, Main Stage crowd relief + Exit Gate B routing, incident resolution + auto-reopen, Counterfactual Replay, and SHA-256 audit verification. Exiting restores the exact pre-demo workspace, speed, surge slider, selection, and HUD state.

---

## Honest Environment & Adapter Notes

- **Virtual Actuators**: 3D LED displays, captioned PA announcements, Virtual WhatsApp/SMS feeds, and ₹ micro-bounties are software simulations inside the prototype.
- **Gemini AI**: Uses server-side `GEMINI_API_KEY` when provided; otherwise executes the deterministic multilingual parser fallback (`aiSource: "local-fallback"`).
- **Automated Verification Scope**: Verified via `npm run lint` (`tsc --noEmit`), `npm test` (30/30 Node tests covering simulation, store actions, offline conflict replay, and Express API boundaries), `npm run build`, and live production Express/dist HTTP smoke checks. Automated headless Chromium/Playwright rendering was not executed in this container because Chromium/Playwright binaries are not installed in the sandbox.
