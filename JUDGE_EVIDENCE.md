# Kshetra-Morph V2 — Judge Evidence Package (`TX-MGT-02`)

**Project:** Kshetra-Morph — *Sense. Understand. Predict. Act. Learn.*  
**Track:** TechXpress Vortex — Problem Statement `TX-MGT-02` (Integrated Event Operations Management & Real-Time Incident Response System for Large-Scale Institutional Events)  
**Prototype Budget:** ₹0 (Zero paid external services or cloud billing)

---

## 1. Judge Rubric Alignment & Technical Proof

| Criterion | Implemented Evidence | Authoritative Code & Verified Behavior |
|---|---|---|
| **Spatial Digital Twin (3D + 2D)** | Direct Three.js clay-miniature campus with composite Gate A/B archways, Main Stage Pavilion, Plaza Monument, Medical Tent, Food & Water Stalls, Volunteer Hub, Emergency Corridor, instanced attendees, emerald volunteers, red pins/barriers, glowing directional arrows, adaptive 3D LED canvases, and synchronized 2D tactical SVG fallback. | `src/features/digital-twin/VenueTwinCanvas.tsx`, `clayModels.ts`, `VenueMap2D.tsx` |
| **Mathematical Simulation Rigor** | Strict conservation of population (`sum(next) == sum(prev) + arrivals - departures`), exact `MovementEvent` emissions reconciling 3D particles via largest-remainder apportionment, strict route capacity bottlenecks + `waitingQueue`, `allowsEntry: false` exit-only Gate B enforcement, empty-venue zero-particle invariant, and 5-minute deterministic forecasts with `stale`/`insufficient` guards. | `src/simulation/crowdEngine.ts`, `src/simulation/routing.ts`, `tests/domain.test.ts` (Tests 2, 3, 11–14, 17, 19, 20, 23, 24) |
| **Multilingual Intelligence + Safe Fallback** | English (`en`), Hindi (`hi`), Odia (`or`), and Bengali (`bn`) parsing across Virtual WhatsApp, voice simulation, and manual text; server-side `@google/genai` configured with `gemini-4-hydrogen` + deterministic `local-fallback` + concurrent/same-zone-category deduplication. | `server/geminiIngest.ts`, `src/domain/localIncidentParser.ts`, `src/store/useKshetraStore.ts` (Tests 5, 27, Live HTTP EN/HI/OR/BN `POST /api/v1/ingest` -> `gate-a`) |
| **Responder Dispatch, Dynamic Rerouting & SLA** | Validated 8-state incident lifecycle (`reported -> ... -> resolved -> closed`), 60s SLA tracking, and automatic mid-walk rerouting of `en_route` volunteers if a corridor is blocked. | `src/domain/incidentMachine.ts`, `src/store/useKshetraStore.ts` (Tests 6, 26) |
| **Human-Approved Actuation & Relocation** | Explainable relief cards with 60s progress, 120s cooldown, unobstructed E-Stop, plus synchronized East Lawn relocation of Food & Water Stalls (polygon, connected route lengths, resources, 3D/2D canvas). | `src/domain/interventionEngine.ts`, `src/store/useKshetraStore.ts` (Tests 7, 15, 25) |
| **Counterfactual Lab & Trusted Audit Ledger** | Isolated baseline vs. alternative counterfactual replay seeded identically and anchored to `operatorTimeline`; connected-mode `POST /api/v1/audit/append` enforces verified identity, rejects fabricated client hashes/sequences/actors (`400`/`401`/`403`), serializes concurrency, persists atomically, and verifies SHA-256 chains (`verifyAuditChain`). | `server.ts`, `src/domain/schemas.ts`, `src/domain/counterfactualEngine.ts`, `src/domain/auditLedger.ts` (Tests 1, 9, 21, 28, 31) |
| **Mobile PWA, Offline Queue & Firestore RBAC** | Installable `/volunteer` PWA (`sw.js`, `manifest.webmanifest`), IndexedDB persistence including `synced_idempotency_keys` across refreshes, `online`/`offline` listeners, conflict flagging, plus membership/channel-gated `firestore.rules` & deterministic `seq-N` DB hash chaining. | `public/sw.js`, `src/repositories/indexedDbRepo.ts`, `firestore.rules`, `firebase-blueprint.json` (Tests 29, 30) |

---

## 2. Reproducible Simulation & Performance Benchmarks (For PPT)

All measurements below were captured directly via `npx tsx` on `2026-11-30` against the production simulation and audit modules (`seed = 202611`).

### A. 5-Minute Stage Surge Physics Benchmark (`dt = 1s`, `300s`, `arrivalPressureMultiplier = 2.5`, Main Stage starting at `90.0%`)

| Condition | Start Stage % | Peak Stage % | End Stage % | Peak Plaza % | Time Stage >= 75% | Total Arrived | Total Departed (Exit B) |
|---|---|---|---|---|---|---|---|
| **Baseline (No Stage Relief)** | `90.0%` | `145.3%` | `145.3%` | `52.7%` | `5.00 min` | `528` | `343` |
| **Intervention (`stageEvacuating + Gate B Open`)** | `90.0%` | `89.5%` | `0.6%` | `63.8%` | `0.42 min` (`25s`) | `176` | `1,966` |

### B. 15-Minute Counterfactual Decision Lab Benchmark (`seed = 202611`, `DEFAULT_COUNTERFACTUAL_SCENARIOS[0]`)

| Gate A Arrival Multiplier | Baseline Peak Plaza % | Intervention Peak Plaza % | Baseline Peak Waiting Queue | Intervention Peak Waiting Queue | Baseline Departed | Intervention Departed | Replay Compute Time |
|---|---|---|---|---|---|---|---|
| `1.0x` (Normal) | `52.9%` | `52.9%` | `31` | `0` (`-100%`) | `607` | `607` | `4.42 ms` |
| `2.0x` (Heavy) | `52.9%` | `52.9%` | `31` | `71` | `607` | `650` | `2.43 ms` |
| `3.5x` (Extreme) | `52.9%` | `52.9%` | `31` | `404` | `607` | `702` | `2.55 ms` |

### C. Engine & Cryptographic Audit Compute Latency

| Benchmark | Sample Size | Measured Result |
|---|---|---|
| `stepCrowdSimulation` + `syncAgentsWithZones` | `600` consecutive 1s ticks (`202` 3D particles) | **`0.387 ms` avg / `0.495 ms` p95** |
| `verifyAuditChain` (SHA-256 chain verification) | `50` / `200` / `500` chained records (warmed) | **`9.59 ms` / `2.23 ms` / `4.92 ms`** |

---

## 3. Observed Verification Evidence

1. **TypeScript Static Check (`npm run lint` -> `tsc --noEmit`)**: Passed with `0` errors.
2. **Automated Test Suite (`npm test` -> `tsx --test tests/domain.test.ts`)**: `32 / 32` tests passed (`~2.01s`), preserving all 30 baseline scenarios and adding Tests 31–32 for trusted server audit append (`401`/`403`/`400`/concurrency/restart persistence) and repeated 90s Judge Demo runs + post-exit manual controls.
3. **Production Build (`npm run build` / `compile_applet`)**: Passed (`vite build`, 1,828 modules -> `dist/`). Unused asset directory `public/assets/aistudio` verified removed (`existsSync === false`).
4. **Live Express Production & API Probes**:
   - `GET /`, `/volunteer`, `/manifest.webmanifest`, `/sw.js`, `/api/v1/health`, `/api/v1/integrations`, `/api/v1/zones?eventId=bhubaneswar-summit-2026`, `POST /api/v1/replay`: all returned HTTP `200`.
   - `GET /api/v1/health` & `/api/v1/integrations` confirmed `geminiModel: "gemini-4-hydrogen"`, `geminiConfigured: false`, `status: "unconfigured"`.
   - `POST /api/v1/ingest` verified English, Hindi, Odia, and Bengali pipe-burst Gate A samples resolving accurately to `detectedLanguage` (`en`/`hi`/`or`/`bn`), `resolvedZoneId: "gate-a"`, `category: "water_supply_issue"`, `severity: "high"` via `aiSource: "local-fallback"`.

## 4. Honest Remaining Limitations

- **Gemini Cloud API Key Unset**: `GEMINI_API_KEY` is not provisioned in this sandbox environment, so `/api/v1/ingest` verified the deterministic `local-fallback` path rather than live Gemini cloud inference.
- **No Headless Browser Binary**: Chromium/Playwright is not installed in this container; WebGL rendering and responsive viewport layouts (`1366x768`, `1440x900`, `390x844`) were verified via static layout/CSS inspection, build verification, and programmatic store/server tests rather than headless browser DOM screenshots.
- **Firebase Project Rules Deployment**: `firestore.rules` and `firebase-blueprint.json` are hardened and saved locally, but remote rule deployment to Firebase project `project-e2bdc628-d9c5-4930-b23` returned permission denied (`The caller does not have permission`) because the imported project is owned by a different account; the project owner must deploy `firestore.rules` from their own authenticated Firebase console/CLI.

