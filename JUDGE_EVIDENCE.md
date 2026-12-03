# Kshetra-Morph V2 — Judge Evidence Package (`TX-MGT-02`)

**Project:** Kshetra-Morph — *Sense. Understand. Predict. Act. Learn.*  
**Track:** TechXpress Vortex — Problem Statement `TX-MGT-02` (Integrated Event Operations Management & Real-Time Incident Response System for Large-Scale Institutional Events)  
**Prototype Budget:** ₹0 (Zero paid external services or cloud billing)

---

## 1. Judge Rubric Alignment & Technical Proof

| Criterion | Implemented Evidence | Authoritative Code & Verified Behavior |
|---|---|---|
| **Spatial Digital Twin (3D + 2D)** | Direct Three.js clay-miniature campus with composite Gate A/B archways, Main Stage Pavilion, Plaza Monument, Medical Tent, Food & Water Stalls, Volunteer Hub, Emergency Corridor, instanced attendees, emerald responders, red pins/barriers, glowing directional arrows, adaptive 3D LED canvases, `OVER CAPACITY (>100%)` zone badges, and synchronized 2D tactical SVG fallback. | `src/features/digital-twin/VenueTwinCanvas.tsx`, `clayModels.ts`, `VenueMap2D.tsx` |
| **Mathematical Simulation Rigor** | Strict conservation of population (`sum(next) == sum(prev) + arrivals - departures`), destination headroom enforcement capping zone occupancy at `<= 100%` during normal step physics (excess diverted/held upstream in `waitingQueue`), `OVER CAPACITY (>100%)` explicit alert when a zone is saturated or manual count overrides above capacity, exact `MovementEvent` emissions reconciling 3D particles via largest-remainder apportionment, `allowsEntry: false` exit-only Gate B enforcement, empty-venue zero-particle invariant, and 5-minute unclamped deterministic forecasts. | `src/simulation/crowdEngine.ts`, `src/simulation/routing.ts`, `tests/domain.test.ts` (Tests 2, 3, 11–14, 17, 19, 20, 23, 24, 33–36, 44) |
| **Vendor Logistics & Readiness Sync** | Dedicated Vendor Delivery Tracker & Volunteer Mobile Gate Check-In (`scheduled -> dispatched -> at_gate -> unloading -> delivered` / `delayed`), automatic delay flagging on blocked or past-due routes, non-emergency lane shortest-path rerouting (`emergency_only` strictly excluded), offline conflict detection on reconnect, and automatic readiness checklist completion (e.g. `chk-water-med`) with SHA-256 audit logging. | `src/domain/vendorDeliveryEngine.ts`, `src/features/vendor/VendorDeliveriesDrawer.tsx`, `src/features/volunteer/VolunteerPortal.tsx` (Tests 39, 40) |
| **Multilingual AI + Real Mic Voice & Safe Fallback** | English (`en`), Hindi (`hi`), Odia (`or`), Bengali (`bn`) + romanized phrases across Virtual WhatsApp, Quick Issue Form, and Volunteer PWA; real browser `MediaRecorder` base64 audio capture (30s limit) + Web `SpeechRecognition` draft preview; server-side `@google/genai` fallback chain (`gemini-4-hydrogen` with 1 transient retry -> `gemini-2.5-flash` -> deterministic `local-fallback`), offline audio queueing + auto-transcription on reconnect, and semantic deduplication. | `server/geminiIngest.ts`, `src/domain/localIncidentParser.ts`, `src/features/incidents/useVoiceReportInput.ts` (Tests 5, 27, 41–43) |
| **Responder Dispatch, Dynamic Rerouting & SLA** | Validated 8-state incident lifecycle (`reported -> ... -> resolved -> closed`), 60s SLA tracking, and automatic mid-walk rerouting of `en_route` volunteers if a corridor is blocked. | `src/domain/incidentMachine.ts`, `src/store/useKshetraStore.ts` (Tests 6, 26) |
| **Human-Approved Actuation & Relocation** | Explainable relief cards with 60s progress, 120s cooldown, unobstructed E-Stop, plus synchronized East Lawn relocation of Food & Water Stalls (polygon, connected route lengths, resources, 3D/2D canvas). | `src/domain/interventionEngine.ts`, `src/store/useKshetraStore.ts` (Tests 7, 15, 25) |
| **Counterfactual Lab, After-Action Report & Audit Ledger** | Isolated baseline vs. alternative counterfactual replay (`seed`-matched + anchored to `operatorTimeline`); connected-mode `POST /api/v1/audit/append` enforces verified identity, rejects fabricated hashes/sequences (`400`/`401`/`403`); After-Action Report (`Download JSON`, `Export CSV`, `Print Report`) + SHA-256 chain verification (`verifyAuditChain`). | `server.ts`, `src/features/reports/ReportsAuditDrawer.tsx`, `src/domain/counterfactualEngine.ts`, `src/domain/auditLedger.ts` (Tests 1, 9, 21, 28, 31, 38) |
| **Mobile PWA, Offline Queue & Firestore RBAC** | Installable `/volunteer` PWA (`sw.js`, `manifest.webmanifest`), IndexedDB persistence including `synced_idempotency_keys` across refreshes, `online`/`offline` listeners, conflict flagging, plus membership/channel-gated `firestore.rules` & `firebase-applet-config.example.json` cloud readiness probe. | `public/sw.js`, `src/repositories/indexedDbRepo.ts`, `src/lib/firebase.ts`, `firestore.rules`, `firebase-blueprint.json` (Tests 29, 30, 40) |

---

## 2. Reproducible Simulation & Performance Benchmarks (`npm run bench`)

All measurements below were captured directly via `npm run bench` (`tsx scripts/runBenchmarks.ts`) on `2026-12-03` against the production simulation and audit modules (`seed = 202611`).

### A. 5-Minute Stage Surge Physics Benchmark (`dt = 1s`, `300s`, `arrivalPressureMultiplier = 2.5`, Main Stage starting at `90.0%`)

| Condition | Start Stage % | Peak Stage % | End Stage % | Peak Plaza % | Max Zone % | Time Stage >= 75% | Total Arrived | Total Departed (Exit B) |
|---|---|---|---|---|---|---|---|---|
| **Baseline (No Stage Relief)** | `90.0%` | `100.0%` | `100.0%` | `57.0%` | `100.0%` | `5.00 min` | `528` | `428` |
| **Intervention (`stageEvacuating + Gate B Open`)** | `90.0%` | `90.0%` | `0.6%` | `72.1%` | `90.0%` | `0.42 min` (`25s`) | `176` | `1,753` |

### B. 15-Minute Counterfactual Decision Lab Benchmark (`seed = 202611`, `DEFAULT_COUNTERFACTUAL_SCENARIOS[0]`)

| Gate A Arrival Multiplier | Baseline Peak Plaza % | Intervention Peak Plaza % | Baseline Peak Waiting Queue | Intervention Peak Waiting Queue | Baseline Departed | Intervention Departed | Replay Compute Time |
|---|---|---|---|---|---|---|---|
| `1.0x` (Normal) | `52.9%` | `52.9%` | `91` | `90` | `767` | `769` | `6.97 ms` |
| `2.0x` (Heavy) | `52.9%` | `60.9%` | `91` | `696` | `767` | `1,379` | `4.23 ms` |
| `3.5x` (Extreme) | `52.9%` | `62.3%` | `91` | `1,764` | `767` | `1,201` | `3.63 ms` |

### C. 1,000-Tick Engine & Cryptographic Audit Compute Latency

| Benchmark | Sample Size | Measured Result |
|---|---|---|
| `stepCrowdSimulation` + `syncAgentsWithZones` (`conservationViolations = 0`, `maxObservedZonePct = 100.0%`) | `1,000` consecutive 1s ticks (`172` end particles) | **`0.402 ms` avg / `0.726 ms` p95** |
| `createAuditRecord` / `verifyAuditChain` (SHA-256 chain) | `50` / `200` / `500` chained records | Create **`17.40 ms` / `4.35 ms` / `13.65 ms`** · Verify **`12.00 ms` / `2.96 ms` / `7.12 ms`** |

---

## 3. Observed Verification Evidence

1. **TypeScript Static Check (`npm run lint` -> `tsc --noEmit`)**: Passed with `0` errors.
2. **Automated Test Suite (`npm test` -> `tsx --test tests/domain.test.ts`)**: **`45 / 45` tests passed**, including vendor delivery delay/non-emergency reroute enforcement (Test 39), readiness auto-completion + offline vendor conflict flagging (Test 40), multilingual EN/HI/OR/BN + romanized classification without placeholder tags (Test 41), Zod audio-only schema validation (Test 42), Gemini 503 retry + `gemini-2.5-flash` fallback chain + local fallback (Test 43), `<= 100%` zone headroom cap under 5.0x surge (Test 44), and complete project/cache/session reset via `POST /api/v1/reset` (Test 45).
3. **Production Build (`npm run build` / `compile_applet`)**: Verified via Vite + TypeScript lint/compilation.
4. **Benchmark Harness (`npm run bench`) & Smoke Script (`npm run smoke:e2e`)**: `npm run bench` passed with 0 conservation violations; `npm run smoke:e2e` checked for Chromium/Playwright and exited cleanly (`Skipped: Chromium binary not installed in this environment`).

## 4. Honest Remaining Limitations

- **Gemini Cloud API Key Unset**: `GEMINI_API_KEY` is not provisioned in this sandbox environment, so live server `/api/v1/ingest` requests execute `local-fallback` when unconfigured; the Gemini fallback chain (`gemini-4-hydrogen` -> `gemini-2.5-flash`) was verified via unit tests using a mocked `aiClientOverride`.
- **No Headless Browser Binary**: Chromium/Playwright is not installed in this container (`npm run smoke:e2e` detects this and skips without fabricating browser screenshots). Live microphone recording uses standard browser `MediaRecorder` + `SpeechRecognition` APIs when opened in a user browser.
- **Firebase Config & Rules Deployment**: `firebase-applet-config.json` is excluded from git (copy `firebase-applet-config.example.json` to configure your Firebase project) and `firestore.rules` must be deployed via `firebase deploy --only firestore:rules` by an authenticated project owner before live cloud sync.


