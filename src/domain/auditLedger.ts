import type { AuditEvent, UserRole } from './types';

/**
 * Pure TypeScript synchronous SHA-256 implementation so canonical hash chaining
 * runs identically across browser, Service Worker, Express server, and node:test.
 */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function canonicalAuditPayload(record: Omit<AuditEvent, 'hash'>): string {
  return JSON.stringify({
    id: record.id,
    sequence: record.sequence,
    eventId: record.eventId,
    timestampIso: record.timestampIso,
    actorId: record.actorId,
    actorRole: record.actorRole,
    action: record.action,
    entityType: record.entityType,
    entityId: record.entityId,
    previousState: record.previousState,
    newState: record.newState,
    prevHash: record.prevHash,
  });
}

export const GENESIS_PREV_HASH = '0'.repeat(64);

export function createAuditRecord(params: {
  id: string;
  existingChain: AuditEvent[];
  eventId: string;
  timestampIso: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  entityType: string;
  entityId: string;
  previousState: string;
  newState: string;
}): AuditEvent {
  const ordered = [...params.existingChain].sort((a, b) => a.sequence - b.sequence);
  const last = ordered[ordered.length - 1];
  const sequence = last ? last.sequence + 1 : 1;
  const prevHash = last ? last.hash : GENESIS_PREV_HASH;
  const base: Omit<AuditEvent, 'hash'> = {
    id: params.id,
    sequence,
    eventId: params.eventId,
    timestampIso: params.timestampIso,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    previousState: params.previousState,
    newState: params.newState,
    prevHash,
  };
  return {
    ...base,
    hash: sha256Hex(canonicalAuditPayload(base)),
  };
}

export interface AuditVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSequence: number | null;
  reason: string;
  latestHash: string;
}

export function verifyAuditChain(events: AuditEvent[]): AuditVerificationResult {
  if (events.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      brokenAtSequence: null,
      reason: 'Ledger is empty.',
      latestHash: GENESIS_PREV_HASH,
    };
  }
  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  let expectedPrev = GENESIS_PREV_HASH;
  let expectedSeq = 1;

  for (const entry of ordered) {
    if (entry.sequence !== expectedSeq) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSequence: entry.sequence,
        reason: `Sequence gap or duplicate detected: expected #${expectedSeq}, got #${entry.sequence}.`,
        latestHash: expectedPrev,
      };
    }
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSequence: entry.sequence,
        reason: `Previous hash link mismatch at sequence #${entry.sequence}.`,
        latestHash: expectedPrev,
      };
    }
    const { hash, ...rest } = entry;
    const recomputed = sha256Hex(canonicalAuditPayload(rest));
    if (recomputed !== hash) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        brokenAtSequence: entry.sequence,
        reason: `Content hash mismatch at sequence #${entry.sequence}: record was modified after signing.`,
        latestHash: expectedPrev,
      };
    }
    expectedPrev = hash;
    expectedSeq += 1;
  }

  return {
    valid: true,
    checkedCount: ordered.length,
    brokenAtSequence: null,
    reason: `All ${ordered.length} chained records passed SHA-256 hash and sequence verification.`,
    latestHash: expectedPrev,
  };
}

/**
 * Generates an isolated tamper-detection sandbox dataset without touching real audit logs.
 */
export function buildIsolatedTamperTestDataset(eventId: string): {
  intact: AuditEvent[];
  tampered: AuditEvent[];
} {
  const e1 = createAuditRecord({
    id: 'tamper-test-1',
    existingChain: [],
    eventId,
    timestampIso: '2026-11-30T08:00:00.000Z',
    actorId: 'sandbox-coord',
    actorRole: 'coordinator',
    action: 'EVENT_INITIALIZED',
    entityType: 'event',
    entityId: eventId,
    previousState: 'none',
    newState: 'live',
  });
  const e2 = createAuditRecord({
    id: 'tamper-test-2',
    existingChain: [e1],
    eventId,
    timestampIso: '2026-11-30T08:02:00.000Z',
    actorId: 'sandbox-coord',
    actorRole: 'coordinator',
    action: 'INTERVENTION_APPROVED',
    entityType: 'intervention',
    entityId: 'int-sandbox-1',
    previousState: 'proposed',
    newState: 'approved',
  });
  const e3 = createAuditRecord({
    id: 'tamper-test-3',
    existingChain: [e1, e2],
    eventId,
    timestampIso: '2026-11-30T08:04:00.000Z',
    actorId: 'sandbox-vol',
    actorRole: 'volunteer',
    action: 'INCIDENT_RESOLVED',
    entityType: 'incident',
    entityId: 'inc-sandbox-1',
    previousState: 'on_scene',
    newState: 'resolved',
  });

  const intact = [e1, e2, e3];
  const tampered = [
    e1,
    { ...e2, newState: 'rejected (tampered)' }, // altered payload without updating downstream hashes
    e3,
  ];
  return { intact, tampered };
}
