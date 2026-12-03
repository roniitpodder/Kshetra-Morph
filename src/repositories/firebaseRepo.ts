import {
  createUserWithEmailAndPassword,
  deleteUser,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  getFirebaseServices,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { EventWorkspaceBundle, Incident, UserRole, UserSession } from '../domain/types';

export function subscribeToAuthSession(
  onSession: (session: UserSession | null) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services) {
    onSession(null);
    return () => undefined;
  }

  return onAuthStateChanged(services.auth, async (fbUser: User | null) => {
    if (!fbUser) {
      onSession(null);
      return;
    }
    let role: UserRole = 'volunteer';
    const email = fbUser.email ?? '';

    try {
      const userDoc = await getDoc(doc(services.db, 'users', fbUser.uid));
      if (userDoc.exists()) {
        const data = userDoc.data();
        if (data.role === 'coordinator' || data.role === 'volunteer' || data.role === 'viewer') {
          role = data.role;
        }
      } else if (fbUser.emailVerified) {
        try {
          const adminDoc = await getDoc(doc(services.db, 'admins', fbUser.uid));
          if (adminDoc.exists()) {
            role = 'coordinator';
          }
        } catch {
          // Default to lowest-privilege volunteer role when admin doc does not exist
        }
        await setDoc(doc(services.db, 'users', fbUser.uid), {
          uid: fbUser.uid,
          displayName: fbUser.displayName || email.split('@')[0] || 'Operator',
          role,
          preferredLanguage: 'en',
          updatedAt: new Date().toISOString(),
        });
        await setDoc(doc(services.db, 'users', fbUser.uid, 'private', 'info'), {
          uid: fbUser.uid,
          email,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch {
      // Preserve session even if profile read/write is gated on unverified email
    }

    onSession({
      uid: fbUser.uid,
      displayName: fbUser.displayName || email.split('@')[0] || 'Operator',
      email,
      emailVerified: fbUser.emailVerified,
      role,
      isDemo: false,
      preferredLanguage: 'en',
    });
  });
}

export async function signInWithGoogleFirebase(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  const provider = new GoogleAuthProvider();
  await signInWithPopup(services.auth, provider);
}

export async function signInWithEmailFirebase(email: string, password: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  await signInWithEmailAndPassword(services.auth, email, password);
}

export async function signUpWithEmailFirebase(
  email: string,
  password: string,
  displayName: string
): Promise<void> {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  const cred = await createUserWithEmailAndPassword(services.auth, email, password);
  if (displayName) {
    await updateProfile(cred.user, { displayName });
  }
  await sendEmailVerification(cred.user);
}

export async function sendVerificationEmailFirebase(): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) {
    throw new Error('No active Firebase user.');
  }
  await sendEmailVerification(services.auth.currentUser);
}

export async function refreshFirebaseUserVerification(): Promise<boolean> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return false;
  await services.auth.currentUser.reload();
  return services.auth.currentUser.emailVerified;
}

export async function sendPasswordResetFirebase(email: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  await sendPasswordResetEmail(services.auth, email);
}

export async function signOutFirebase(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}

export async function deleteFirebaseUserAccount(): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) {
    throw new Error('No authenticated Firebase account to delete.');
  }
  const uid = services.auth.currentUser.uid;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'private', 'info'));
    await deleteDoc(doc(services.db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
  await deleteUser(services.auth.currentUser);
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return null;
  try {
    return await services.auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function syncWorkspaceToFirestore(bundle: EventWorkspaceBundle): Promise<void> {
  const services = getFirebaseServices();
  const user = services?.auth.currentUser;
  if (!services || !user || !user.emailVerified) return;
  const uid = user.uid;
  const eventId = bundle.event.id;
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(services.db);
    batch.set(doc(services.db, 'events', eventId), {
      id: eventId,
      name: bundle.event.name,
      eventType: bundle.event.eventType,
      venueName: bundle.event.venueName,
      city: bundle.event.city,
      ownerId: uid,
      status: bundle.event.status,
      warningThresholdPct: bundle.event.warningThresholdPct,
      interventionThresholdPct: bundle.event.interventionThresholdPct,
      createdAt: bundle.event.createdAtIso,
      updatedAt: nowIso,
    });

    batch.set(doc(services.db, 'events', eventId, 'members', uid), {
      uid,
      eventId,
      ownerId: uid,
      role: 'coordinator',
      status: 'active',
      invitedByUid: uid,
      createdAt: bundle.event.createdAtIso,
      updatedAt: nowIso,
    });

    for (const z of bundle.zones) {
      batch.set(doc(services.db, 'events', eventId, 'zones', z.id), {
        id: z.id,
        eventId,
        ownerId: uid,
        name: z.name,
        usableAreaSqm: z.usableAreaSqm,
        configuredCapacity: z.configuredCapacity,
        currentOccupants: z.currentOccupants,
        dataSource: z.dataSource,
        updatedAt: nowIso,
      });
    }

    for (const inc of bundle.incidents.slice(0, 25)) {
      batch.set(doc(services.db, 'events', eventId, 'incidents', inc.id), {
        id: inc.id,
        eventId,
        ownerId: uid,
        title: inc.title,
        originalMessage: inc.originalMessage,
        translatedMessage: inc.translatedMessage,
        detectedLanguage: inc.detectedLanguage,
        category: inc.category,
        zoneId: inc.zoneId,
        severity: inc.severity,
        status: inc.status,
        assignedResponderId: inc.assignedResponderId ?? '',
        reportedByUid: inc.reportedByUid || uid,
        resolutionNotes: inc.resolutionNotes ?? '',
        createdAt: inc.createdAtIso,
        updatedAt: inc.updatedAtIso,
      });
    }

    for (const vd of bundle.vendorDeliveries.slice(0, 25)) {
      batch.set(doc(services.db, 'events', eventId, 'vendorDeliveries', vd.id), {
        id: vd.id,
        eventId,
        ownerId: uid,
        vendorName: vd.vendorName,
        itemSummary: vd.itemSummary,
        category: vd.category,
        quantityLabel: vd.quantityLabel,
        originZoneId: vd.originZoneId,
        destinationZoneId: vd.destinationZoneId,
        scheduledArrivalIso: vd.scheduledArrivalIso,
        ...(vd.actualArrivalIso ? { actualArrivalIso: vd.actualArrivalIso } : {}),
        status: vd.status,
        ...(vd.delayReason ? { delayReason: vd.delayReason } : {}),
        etaMinutes: vd.etaMinutes,
        ...(vd.receivedBy ? { receivedBy: vd.receivedBy } : {}),
        ...(vd.evidenceNote ? { evidenceNote: vd.evidenceNote } : {}),
        updatedAt: vd.updatedAtIso,
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `events/${eventId}`);
  }
}

export function subscribeEventIncidents(
  eventId: string,
  onIncidents: (incidents: Partial<Incident>[]) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) {
    return () => undefined;
  }
  const path = `events/${eventId}/incidents`;
  return onSnapshot(
    collection(services.db, path),
    (snap) => {
      const items = snap.docs.map((d) => d.data() as Partial<Incident>);
      onIncidents(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function fetchOwnedEventsFromFirestore(uid: string): Promise<number> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser) return 0;
  const path = 'events';
  try {
    const snap = await getDocs(collection(services.db, path));
    return snap.docs.filter((d) => d.data().ownerId === uid).length;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
