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
   - Deterministic seeded PRNG (`mulberry32`) emitting exact `MovementEvent` records (`external_arrival`, `internal_transfer`, `external_departure`) with strict population conservation across every timestep, destination headroom capping zone occupancy at `<= 100%` (excess held upstream in `waitingQueue`), `OVER CAPACITY (>100%)` zone warnings when saturated or manually overridden, and explicit zero-particle behavior on empty venues.
   - 5-minute deterministic forecasts, waiting-queue tracking outside closed gates or bottlenecked corridors, Exit Gate B `allowsEntry: false` exit-only enforcement, and explicit `stale` / `insufficient` data quality indicators.
   - Synchronized 3D particle reconciliation (`syncAgentsWithZones`) using largest-remainder apportionment and smooth mid-walk turnarounds when paths lock.

3. **Vendor Logistics & Gate Check-In (`src/domain/vendorDeliveryEngine.ts`, `VendorDeliveriesDrawer.tsx`)**
   - Tracks event deliveries across **water, medical, food, AV/power, and sanitation** (`scheduled -> dispatched -> at_gate -> unloading -> delivered` / `delayed`).
   - Automatically detects delayed deliveries when assigned routes are blocked or ETA passes scheduled arrival, computes alternate shortest-path vendor reroutes strictly excluding `emergency_only` corridors, syncs 1-tap gate check-in from the Mobile Volunteer PWA (with offline conflict detection), and auto-completes linked readiness items (e.g., `chk-water-med`) on delivery.

4. **Multilingual Voice & Incident Intelligence (`server/geminiIngest.ts`, `src/domain/localIncidentParser.ts`)**
   - Supports **English (`en`)**, **Hindi (`hi`)**, **Odia (`or`)**, and **Bengali (`bn`)** plus romanized phrases across Virtual WhatsApp, Quick Issue Form, Voice Note recording, and Volunteer PWA.
   - Captures real browser microphone audio clips via `MediaRecorder` (base64, max 30s) with optional Web `SpeechRecognition` draft captions, and queues audio clips offline in IndexedDB for automatic re-transcription upon reconnect.
   - Uses server-side `@google/genai` fallback chain (`gemini-4-hydrogen` with 1 transient retry -> `gemini-2.5-flash` -> deterministic multilingual `local-fallback`) with `modelUsed` attribution and same-zone-category deduplication.

5. **Incident Lifecycle, Dynamic Rerouting & 60s SLA (`src/domain/incidentMachine.ts`)**
   - Enforced 8-state machine: `reported -> triaged -> assigned -> acknowledged -> en_route -> on_scene -> resolved -> closed` (with mandatory resolution notes).
   - Dijkstra responder ranking with automatic mid-walk rerouting if a corridor is blocked while a volunteer is `en_route`, plus 60-second acknowledgment SLA countdown and escalation alerts.

6. **Human-in-the-Loop Actuation, Dynamic Relocations & After-Action Accountability (`src/domain/interventionEngine.ts`, `ReportsAuditDrawer.tsx`)**
   - Explainable crowd-relief cards with 60s gradual actuation, 120s per-zone cooldown, and unobstructed Emergency Stop.
   - Moving Food & Water Stalls to East Lawn synchronously updates zone center, polygon bounds, connected route distances/waypoints, resource coordinates, and crowd targets.
   - **After-Action Report (`Download JSON`, `Export CSV`, `Print Report`)** & tamper-evident SHA-256 hash-chained audit ledger (`src/domain/auditLedger.ts`) summarizing readiness, peak crowd, vendor punctuality, incident SLA timelines, and coordinator approvals.

7. **Counterfactual Decision Lab (`src/domain/counterfactualEngine.ts`)**
   - Isolated What-If replay applying recorded live operator actions (`operatorTimeline`) onto the baseline scenario and comparing against alternative gate, route, and volunteer parameters from identical PRNG seed.

8. **Mobile Volunteer PWA (`/volunteer` + 390px Preview) & Offline Queue (`src/repositories/indexedDbRepo.ts`)**
   - Installable PWA (`public/manifest.webmanifest`, `public/sw.js`) with IndexedDB offline queuing for incident reports (including audio clips), assignment status updates, readiness toggles, and vendor gate check-ins, with server/state conflict detection (`conflict`) on reconnect.

---

## Tech & Services Honesty Matrix

| Capability | Status | Details |
|---|---|---|
| Browser Voice Audio Recording (`MediaRecorder`) | **REAL** | Captures real mic audio (`webm`/`ogg`/`mp4`, 30s max) sent to `/api/v1/ingest` or queued in IndexedDB when offline. |
| Browser Live Speech Preview (`SpeechRecognition`) | **REAL (Best-Effort)** | Live draft transcript in supported Chrome/Edge browsers; falls back seamlessly to audio upload for server parsing. |
| Crowd Simulation, Conservation & 5m Forecast | **REAL** | Seeded conserved math engine (`<= 100%` zone headroom cap) + 3D/2D spatial twin. |
| Vendor Logistics & Safe Rerouting | **REAL** | Real state transitions, delay detection, readiness auto-completion, and non-emergency Dijkstra pathfinding. |
| Offline Persistence & Sync Conflict Detection | **REAL** | Real browser IndexedDB store (`workspaces` + `offlineQueue`) with reconnect conflict detection. |
| SHA-256 Hash-Chained Audit Ledger & Reports | **REAL** | Pure TypeScript synchronous SHA-256 chaining, verification, JSON/CSV export, and print view. |
| Gemini Multimodal Transcription & Triage | **LOCAL FALLBACK** (Real when `GEMINI_API_KEY` set) | Server `@google/genai` uses `gemini-4-hydrogen` -> `gemini-2.5-flash` when configured, or deterministic EN/HI/OR/BN local parser when unconfigured. |
| Firebase Auth & Cloud Firestore Sync | **NEEDS CONFIG** | Enabled when `firebase-applet-config.json` (or `VITE_FIREBASE_*` env) is present and `firestore.rules` is deployed; runs local Demo Mode otherwise. |
| WhatsApp / SMS Feeds | **SIMULATED** | Virtual in-app channel inbox & sample sender for testing multilingual intake with zero carrier costs. |
| LED Signage, PA Captions & ₹ Resource Bounties | **SIMULATED** | In-canvas 3D LED displays, captioned PA logs, and simulated ₹ micro-bounties gated by human coordinator approval. |

---

## How This Connects to Real Venues (Future Integration Adapters)

- **Crowd Sensors (`OccupancyDataSource` -> `external_sensor_adapter`, `cctv_future_adapter`)**: Replace synthetic arrival rates by posting turnstile, RFID/QR ticket scans, or edge CCTV headcounts to `PATCH /api/v1/zones/:zoneId/occupancy`.
- **Meta WhatsApp Business / Carrier SMS Webhook**: Forward verified inbound webhook payloads directly into `POST /api/v1/ingest` with `channel: "whatsapp_virtual"` or `"sms_virtual"` for zero-change multilingual AI triage.
- **Physical LED Boards & Campus PA Bridges**: Subscribe an MQTT/serial controller adapter to approved `intervention` state events (`ledDisplays` / `paAnnouncements`) after coordinator confirmation.

---

## Architecture & Security Boundaries

- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4, Zustand, direct Three.js, React Router, Firebase Web SDK.
- **Backend (`server.ts`, `server/geminiIngest.ts`)**: Express server on port `3000` (Vite middleware in dev, `dist/` static serving in production).
  - Enforces Firebase ID token verification (`verifyBearerToken`), `eventId` validation (`400` if missing/invalid), per-session isolation (`x-demo-session-id`) for anonymous demo workspaces, strict verified UID ownership (`401`/`403` fail-closed) on connected events, Zod request validation, and sliding-window rate limits keyed by verified UID or IP.
  - `GEMINI_API_KEY` remains strictly server-side; client bundles never contain AI keys, and raw audio base64 is never logged or persisted in incidents or audit records.

### REST Endpoints (`/api/v1/*`)
- `GET /api/v1/health` — Server readiness, rate limits, `geminiConfigured`, `geminiModel`, and `geminiFallbackModels`.
- `GET /api/v1/integrations` — Status summary for Gemini, Firebase, WhatsApp, SMS, and virtual actuator adapters.
- `GET /api/v1/events`, `POST /api/v1/events` — Session- and owner-scoped event listing/creation.
- `GET /api/v1/zones`, `PATCH /api/v1/zones/:zoneId/occupancy` — Zone & route state queries and validated manual counts.
- `GET /api/v1/vendor-deliveries` — Event-scoped vendor delivery schedule and route status feed.
- `POST /api/v1/ingest` — Multilingual text/audio/photo extraction via Gemini fallback chain or deterministic local parser.
- `GET /api/v1/incidents`, `/responders`, `/assignments`, `/interventions`, `/resources`, `/simulation` — Event-scoped read endpoints.
- `POST /api/v1/replay`, `POST /api/v1/counterfactual/run` — Isolated counterfactual replay anchored with recorded operator actions.
- `GET /api/v1/audit`, `POST /api/v1/audit/append`, `POST /api/v1/audit/verify` — SHA-256 audit chain export, trusted server append, and verification.

---

## Firebase Setup & Security Rules

1. Copy `firebase-applet-config.example.json` to `firebase-applet-config.json` (git-ignored) and populate your Firebase Web App credentials, or set `VITE_FIREBASE_*` environment variables.
2. Deploy Firestore rules from an authenticated project owner session:
   ```bash
   firebase deploy --only firestore:rules
   ```
3. `firestore.rules` enforces:
   - Verified email requirement (`email_verified == true`) for cloud reads/writes.
   - Owner-UID / membership isolation across events and subcollections.
   - Controlled volunteer incident & vendor delivery transitions.
   - Client writes denied on `auditEvents` (`allow create, update, delete: if false`) so audit chains remain tamper-evident.

---

## Testing & Verification

```bash
# Run all 45 automated domain, vendor, multilingual, Gemini fallback, reset & API tests (node:test via tsx)
npm test

# Run reproducible 1,000-tick physics, counterfactual & SHA-256 audit benchmarks
npm run bench

# Optional Playwright/Chromium browser smoke check (cleanly skips if Chromium is unavailable)
npm run smoke:e2e

# Type-check & production Vite build
npm run lint
npm run build

# Start full-stack server (port 3000)
npm run dev
```

---

## 90-Second Judge Demonstration

Click **90s Judge Demo** in the top bar (selectable in `EN`, `HI`, `OR`, or `BN`) to step through situational awareness, multilingual incident ingestion, Vendor Delivery gate logistics & Mobile Volunteer PWA preview, Main Stage crowd relief + Exit Gate B routing, incident resolution + auto-reopen, Counterfactual Replay, and SHA-256 audit verification. Exiting restores the exact pre-demo workspace, speed, surge slider, selection, and HUD state.

