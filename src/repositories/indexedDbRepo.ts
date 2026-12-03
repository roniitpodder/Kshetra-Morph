import { sha256Hex } from '../domain/auditLedger';
import { createSecondaryFestivalWorkspace, createSeedWorkspace } from '../domain/seedData';
import type { EventWorkspaceBundle, OfflineQueueItem } from '../domain/types';

const DB_NAME = 'kshetra_morph_local_v1';
const DB_VERSION = 1;
const STORE_WORKSPACES = 'workspaces';
const STORE_OFFLINE_QUEUE = 'offline_queue';
const STORE_META = 'meta';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
        db.createObjectStore(STORE_WORKSPACES, { keyPath: 'event.id' });
      }
      if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
        db.createObjectStore(STORE_OFFLINE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB transaction failed'));
  });
}

export async function loadAllLocalWorkspaces(): Promise<EventWorkspaceBundle[]> {
  try {
    const rows = await withStore<EventWorkspaceBundle[]>(STORE_WORKSPACES, 'readonly', (s) => s.getAll());
    if (rows && rows.length > 0) return rows;

    const defaultWs = createSeedWorkspace();
    const festivalWs = createSecondaryFestivalWorkspace();
    await saveLocalWorkspace(defaultWs);
    await saveLocalWorkspace(festivalWs);
    return [defaultWs, festivalWs];
  } catch {
    return [createSeedWorkspace(), createSecondaryFestivalWorkspace()];
  }
}

export async function saveLocalWorkspace(bundle: EventWorkspaceBundle): Promise<void> {
  try {
    await withStore(STORE_WORKSPACES, 'readwrite', (s) => s.put(bundle));
  } catch {
    // Graceful no-op in non-IDB SSR/test contexts
  }
}

export async function resetLocalDemoWorkspaces(): Promise<EventWorkspaceBundle[]> {
  const defaultWs = createSeedWorkspace();
  const festivalWs = createSecondaryFestivalWorkspace();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_WORKSPACES, STORE_OFFLINE_QUEUE], 'readwrite');
      tx.objectStore(STORE_WORKSPACES).clear();
      tx.objectStore(STORE_OFFLINE_QUEUE).clear();
      tx.objectStore(STORE_WORKSPACES).put(defaultWs);
      tx.objectStore(STORE_WORKSPACES).put(festivalWs);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback
  }
  return [defaultWs, festivalWs];
}

export async function resetCompleteLocalStorageAndCaches(): Promise<EventWorkspaceBundle[]> {
  const defaultWs = createSeedWorkspace();
  const festivalWs = createSecondaryFestivalWorkspace();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_WORKSPACES, STORE_OFFLINE_QUEUE, STORE_META], 'readwrite');
      tx.objectStore(STORE_WORKSPACES).clear();
      tx.objectStore(STORE_OFFLINE_QUEUE).clear();
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_WORKSPACES).put(defaultWs);
      tx.objectStore(STORE_WORKSPACES).put(festivalWs);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback when IndexedDB is unavailable (e.g. Node tests)
  }

  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.clear();
      window.sessionStorage?.clear();
      if ('caches' in window && typeof window.caches?.keys === 'function') {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    }
  } catch {
    // Ignore restricted storage contexts
  }

  return [defaultWs, festivalWs];
}

export async function loadOfflineQueue(): Promise<OfflineQueueItem[]> {
  try {
    const items = await withStore<OfflineQueueItem[]>(STORE_OFFLINE_QUEUE, 'readonly', (s) => s.getAll());
    return items ?? [];
  } catch {
    return [];
  }
}

export async function enqueueOfflineItem(item: OfflineQueueItem): Promise<void> {
  try {
    await withStore(STORE_OFFLINE_QUEUE, 'readwrite', (s) => s.put(item));
  } catch {
    // Ignore when IDB missing
  }
}

export async function removeOfflineItem(id: string): Promise<void> {
  try {
    await withStore(STORE_OFFLINE_QUEUE, 'readwrite', (s) => s.delete(id));
  } catch {
    // Ignore
  }
}

export async function saveMetaValue(key: string, value: unknown): Promise<void> {
  try {
    await withStore(STORE_META, 'readwrite', (s) => s.put({ key, value }));
  } catch {
    // Ignore
  }
}

export async function loadMetaValue<T>(key: string): Promise<T | null> {
  try {
    const res = await withStore<{ key: string; value: T } | undefined>(STORE_META, 'readonly', (s) =>
      s.get(key)
    );
    return res ? res.value : null;
  } catch {
    return null;
  }
}

export function buildVerifiedSnapshotExport(bundle: EventWorkspaceBundle): {
  schemaVersion: string;
  exportedAtIso: string;
  eventId: string;
  recordCounts: Record<string, number>;
  checksumSha256: string;
  bundle: EventWorkspaceBundle;
} {
  const exportedAtIso = new Date().toISOString();
  const canonicalBundleStr = JSON.stringify(bundle);
  const checksumSha256 = sha256Hex(canonicalBundleStr);
  return {
    schemaVersion: 'kshetra-morph.snapshot.v1',
    exportedAtIso,
    eventId: bundle.event.id,
    recordCounts: {
      zones: bundle.zones.length,
      routes: bundle.routes.length,
      incidents: bundle.incidents.length,
      responders: bundle.responders.length,
      interventions: bundle.interventions.length,
      resources: bundle.resources.length,
      auditEvents: bundle.auditEvents.length,
      snapshots: bundle.snapshots.length,
    },
    checksumSha256,
    bundle,
  };
}
