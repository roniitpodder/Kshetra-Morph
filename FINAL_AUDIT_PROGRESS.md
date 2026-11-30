# Kshetra-Morph V2 — Final Audit & Fix Progress

**Date:** 2026-11-30  
**Scope:** TechXpress Vortex (`TX-MGT-02`) Final Release Verification, Connected-Mode Security Hardening, Benchmarks & Judge-Readiness  
**Final Status:** `npm run lint` (`0` errors), `npm test` (`32/32` passing), `npm run build` (`vite build` clean), live Express/`dist` + PWA HTTP smoke checks (`200 OK`).

---

## Execution Checklist

- [x] **Baseline & Full Inspection**: Imported repository, audited all domain, simulation, 3D/2D twin, Express backend, Firebase/IndexedDB repository, PWA, and UI drawer modules.
- [x] **Priority 0 — Simulation Physics, 3D-to-Math Sync, Gate A/B & Stalls Relocation**:
  - [x] Emit conserved `movementEvents` from `stepCrowdSimulation` and remove arbitrary low-occupant flow floors.
  - [x] Reconcile `syncAgentsWithZones` strictly with `movementEvents` & per-zone ratios (zero Gate B -> Gate A recycling, zero phantom Stage evacuations).
  - [x] Fix Exit Gate B `allowsEntry: false` semantics and require explicit entry capability in `ledSignage.ts`.
  - [x] Sync dynamic 3D & 2D route geometry, lengths, resource coordinates, and zone polygons when Food & Water Stalls relocate.
- [x] **Priority 1 & Task 3 — Backend Authorization, Session Isolation & Firestore Rules**:
  - [x] Require validated `eventId`, isolate anonymous demo sessions, and enforce owner UID auth checks in `server.ts`.
  - [x] Hardened `firestore.rules`, `firebase-blueprint.json`, and `src/repositories/firebaseRepo.ts` (`members`, `reportingChannels`, incident/field-message membership/channel gates, assignment transition & terminal state locks, deterministic `seq-N` audit doc IDs, DB-enforced `prevHash` chaining, cross-event `ownerId`/`eventId` checks).
  - [x] Enforce strict repository separation (`local` vs `connected`), send `x-demo-session-id` / Bearer tokens, and guard Node `navigator.onLine` / `window` timers in `useKshetraStore.ts`.
- [x] **Task 2 — Trusted Server-Side Audit Append & Persistence (Connected Mode)**:
  - [x] Added `auditAppendRequestSchema` (`.strict()`) in `src/domain/schemas.ts` rejecting client-supplied `hash`, `prevHash`, `sequence`, `actorId`, `timestampIso`, `ownerId`, and `id` (`400`).
  - [x] Added `POST /api/v1/audit/append` in `server.ts` with verified Bearer identity (`401`/`403`), owner authorization, per-event serialized append queue, canonical SHA-256 computation, atomic durable JSON persistence, and Firestore REST sync (`events/{eventId}/auditEvents?documentId=seq-N`).
  - [x] Wired `useKshetraStore.ts` to reconcile server-signed audit events in connected mode while keeping local demo mode 100% synchronous.
- [x] **Task 1 — 90-Second Judge Demo & Post-Exit Manual Controls**:
  - [x] Fixed `advanceJudgeDemoTick` Stage 2 fast-forward (`dtSec > 5`) to update Gate A `crimson` LED, PA announcement, `INCIDENT_REPORTED` audit record, and 3D crowd particles.
  - [x] Fixed `advanceJudgeDemoTick` Stage 3 intervention selection to prioritize `main-stage` and guarantee `stageEvacuating` activation even when another zone's intervention is proposed earlier.
  - [x] Verified consecutive 90s demo runs, replay, SHA-256 audit check, clean `exitJudgeDemo()`, and post-exit manual controls (`toggleGateOpen`, `setSurgeLevel`) via automated Test 32.
- [x] **Task 4 & Task 5 — Gemini Identifier, Multilingual Fallback & Offline PWA Persistence**:
  - [x] Verified `GEMINI_MODEL` (`gemini-4-hydrogen`), `GET /api/v1/health`, `GET /api/v1/integrations`, and `POST /api/v1/ingest` across `en`, `hi`, `or`, `bn` (`local-fallback` active when `GEMINI_API_KEY` is unset).
  - [x] Persisted `syncedIdempotencyKeys` in IndexedDB (`meta` store), added `window` `online`/`offline` listeners for automatic status/queue sync, and flushed `saveLocalWorkspace` on offline queue writes.
- [x] **Task 6 — Hygiene, Responsive Layout, Benchmarks, Tests & Docs**:
  - [x] Removed unused prompt/reference assets from `public/assets/aistudio`.
  - [x] Tightened `LeftIncidentHud` and `RightCrowdHud` to `max-h-full` inside `<main>` so HUDs never overlap the bottom Judge Demo dock at `1366x768`, `1440x900`, or `390x844`.
  - [x] Generated reproducible simulation, counterfactual, step latency, and SHA-256 audit verification benchmarks in `JUDGE_EVIDENCE.md`.
  - [x] Expanded `tests/domain.test.ts` from 30 to `32 / 32` passing tests and verified `npm run lint`, `npm test`, and `npm run build`.

