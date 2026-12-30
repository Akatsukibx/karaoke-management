import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  arrayUnion,
  runTransaction,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

// Normalize 127.0.0.1 to localhost before Google Sign-In
export function ensureLocalhostOrigin() {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
    window.location.replace(url.toString());
    return true;
  }
  return false;
}

ensureLocalhostOrigin();

let initPromise = null;
let appInstance = null;
let authInstance = null;
let dbInstance = null;

export async function getFirebaseClients() {
  if (!initPromise) {
    initPromise = (async () => {
      const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('ไม่สามารถโหลดการตั้งค่าระบบได้');
      }
      const config = await res.json();
      appInstance = initializeApp(config);
      authInstance = getAuth(appInstance);
      dbInstance = getFirestore(appInstance, config.firestoreDatabaseId);
      return { app: appInstance, auth: authInstance, db: dbInstance };
    })();
  }
  return initPromise;
}

export function handleFirestoreError(error, operationType, path) {
  const u = authInstance?.currentUser || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId || null,
      providerInfo: (u?.providerData || []).map((p) => ({
        providerId: p.providerId || null,
        email: p.email || null,
      })),
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isEmbeddedPreview() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function showOpenInBrowserFallback(containerEl) {
  if (!containerEl) return;
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
  }
  containerEl.innerHTML = '';
  const link = document.createElement('a');
  link.href = standaloneUrl.toString();
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = 'btn btn-cyan';
  link.textContent = 'เปิดในเบราว์เซอร์เพื่อเข้าสู่ระบบ';
  containerEl.appendChild(link);
  containerEl.classList.remove('hidden');
}

export async function signInWithGoogle(fallbackContainerEl = null) {
  if (ensureLocalhostOrigin()) return null;
  const { auth } = await getFirebaseClients();
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    fallbackContainerEl?.classList.add('hidden');
    return result.user;
  } catch (err) {
    const code = err?.code || '';
    if (
      isEmbeddedPreview() ||
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      showOpenInBrowserFallback(fallbackContainerEl);
    }
    throw err;
  }
}

export async function signOutUser() {
  const { auth } = await getFirebaseClients();
  await signOut(auth);
}

export async function watchAuthState(callback) {
  const { auth } = await getFirebaseClients();
  return onAuthStateChanged(auth, callback);
}

export async function authFetch(url, options = {}) {
  const { auth } = await getFirebaseClients();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('กรุณาเข้าสู่ระบบด้วย Google ก่อน');
  }
  const token = await user.getIdToken();
  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${token}`,
  };
  return fetch(url, { ...options, headers });
}

export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return 'K-' + Array.from(buf, (b) => chars[b % chars.length]).join('');
}

export function isValidRoomId(roomId) {
  return typeof roomId === 'string' && /^[a-zA-Z0-9_-]{6,32}$/.test(roomId);
}

export async function createRoom(user, roomName = 'ห้องคาราโอเกะ') {
  const { db } = await getFirebaseClients();
  const roomId = generateRoomId();
  const cleanName = String(roomName || 'ห้องคาราโอเกะ').trim().slice(0, 80) || 'ห้องคาราโอเกะ';
  const ownerName = String(user.displayName || 'เจ้าของห้อง').trim().slice(0, 80) || 'เจ้าของห้อง';
  const path = `rooms/${roomId}`;

  try {
    await setDoc(doc(db, 'rooms', roomId), {
      roomId,
      name: cleanName,
      ownerId: user.uid,
      ownerName,
      memberIds: [user.uid],
      bannedIds: [],
      currentSong: null,
      playback: {
        isPlaying: false,
        pitchSemitones: 0,
        volume: 85,
        isMuted: false,
        seekSeq: 0,
        seekTarget: 0,
        showQr: true,
        pitchBridgeActive: false,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return roomId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function joinRoom(user, roomId) {
  if (!isValidRoomId(roomId)) {
    throw new Error('รหัสห้องไม่ถูกต้อง (ตัวอย่าง: K-AB12CD34)');
  }
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  const path = `rooms/${roomId}`;
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data();
    const banned = Array.isArray(data.bannedIds) ? data.bannedIds : [];
    if (banned.includes(user.uid)) {
      throw new Error('คุณถูกระงับไม่ให้เข้าร่วมห้องนี้');
    }
    const members = Array.isArray(data.memberIds) ? data.memberIds : [];
    if (!members.includes(user.uid)) {
      if (members.length >= 50) {
        throw new Error('ห้องนี้เต็มแล้ว (สูงสุด 50 คน)');
      }
      await updateDoc(roomRef, {
        memberIds: arrayUnion(user.uid),
        updatedAt: serverTimestamp(),
      });
    }
    return { id: snap.id, ...data };
  } catch (err) {
    if (err?.message && !String(err.message).includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listMyRooms(user) {
  const { db } = await getFirebaseClients();
  const q = query(collection(db, 'rooms'), where('memberIds', 'array-contains', user.uid));
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rooms');
  }
}

export async function subscribeRoom(roomId, onData, onError) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  return onSnapshot(
    roomRef,
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `rooms/${roomId}`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

export async function subscribeQueue(roomId, onData, onError) {
  const { db } = await getFirebaseClients();
  const q = query(collection(db, 'rooms', roomId, 'queue'), where('roomId', '==', roomId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const queued = items
        .filter((i) => i.status === 'queued')
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const history = items
        .filter((i) => i.status === 'played')
        .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0))
        .slice(0, 20);
      onData({ queued, history });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `rooms/${roomId}/queue`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

function sanitizeHttpsUrl(url) {
  const s = String(url || '').trim().slice(0, 500);
  return s.startsWith('https://') ? s : '';
}

function sanitizeSongPayload(song, user) {
  return {
    videoId: String(song.videoId || '').slice(0, 20),
    title: String(song.title || song.videoId).slice(0, 200),
    channel: String(song.channel || '').slice(0, 120),
    durationText: String(song.durationText || '').slice(0, 20),
    durationSec: Math.max(0, Math.min(7200, Number(song.durationSec) || 0)),
    thumbnail: sanitizeHttpsUrl(song.thumbnail),
    requestedBy: String(user.displayName || 'ผู้ร้อง').trim().slice(0, 80) || 'ผู้ร้อง',
    requestedByUid: user.uid,
  };
}

export async function addSongToRoom(roomId, user, song, mode = 'queue', currentQueue = [], currentSong = null) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  const queueCol = collection(db, 'rooms', roomId, 'queue');
  const clean = sanitizeSongPayload(song, user);

  try {
    if (mode === 'play_now' || !currentSong) {
      const queueId = crypto.randomUUID ? crypto.randomUUID() : `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const roomSnap = await getDoc(roomRef);
      const roomData = roomSnap.data() || {};
      const pb = roomData.playback || {};
      // Record previous song as played if it was active
      if (roomData.currentSong) {
        await addDoc(queueCol, {
          roomId,
          videoId: String(roomData.currentSong.videoId).slice(0, 20),
          title: String(roomData.currentSong.title).slice(0, 200),
          channel: String(roomData.currentSong.channel || '').slice(0, 120),
          durationText: String(roomData.currentSong.durationText || '').slice(0, 20),
          durationSec: Math.max(0, Math.min(7200, Number(roomData.currentSong.durationSec) || 0)),
          thumbnail: sanitizeHttpsUrl(roomData.currentSong.thumbnail),
          status: 'played',
          order: Date.now(),
          requestedBy: String(roomData.currentSong.requestedBy || 'ผู้ร้อง').trim().slice(0, 80) || 'ผู้ร้อง',
          requestedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await updateDoc(roomRef, {
        currentSong: { queueId, ...clean },
        playback: {
          isPlaying: true,
          pitchSemitones: 0,
          volume: Number.isFinite(Number(pb.volume)) ? Math.max(0, Math.min(100, Math.round(pb.volume))) : 85,
          isMuted: Boolean(pb.isMuted),
          seekSeq: (Number(pb.seekSeq) || 0) + 1,
          seekTarget: 0,
          showQr: pb.showQr !== undefined ? Boolean(pb.showQr) : true,
          pitchBridgeActive: Boolean(pb.pitchBridgeActive),
        },
        updatedAt: serverTimestamp(),
      });
      return { startedImmediately: true };
    }

    const now = Date.now();
    const minOrder = currentQueue.length > 0 ? Math.min(...currentQueue.map((q) => Number(q.order) || now)) : now;
    const order = mode === 'play_next' ? Math.max(0, minOrder - 1000) : now;

    await addDoc(queueCol, {
      roomId,
      ...clean,
      status: 'queued',
      order,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { startedImmediately: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/queue`);
  }
}

export async function updateRoomPlayback(roomId, patch) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const cur = snap.data().playback || {};
      const curSeekSeq = Math.max(0, Math.min(1000000000, Math.round(Number(cur.seekSeq) || 0)));
      const nextSeekSeq = patch.seekSeq !== undefined && Number(patch.seekSeq) > curSeekSeq
        ? Math.min(1000000000, curSeekSeq + 1)
        : curSeekSeq;
      const curVol = Number.isFinite(Number(cur.volume)) ? Math.round(Number(cur.volume)) : 85;
      const next = {
        isPlaying: patch.isPlaying !== undefined ? Boolean(patch.isPlaying) : Boolean(cur.isPlaying),
        pitchSemitones: patch.pitchSemitones !== undefined
          ? Math.max(-6, Math.min(6, Math.round(Number(patch.pitchSemitones) || 0)))
          : Math.max(-6, Math.min(6, Math.round(Number(cur.pitchSemitones) || 0))),
        volume: patch.volume !== undefined
          ? Math.max(0, Math.min(100, Math.round(Number(patch.volume) || 0)))
          : Math.max(0, Math.min(100, curVol)),
        isMuted: patch.isMuted !== undefined ? Boolean(patch.isMuted) : Boolean(cur.isMuted),
        seekSeq: nextSeekSeq,
        seekTarget: patch.seekTarget !== undefined
          ? Math.max(0, Math.min(7200, Number(patch.seekTarget) || 0))
          : Math.max(0, Math.min(7200, Number(cur.seekTarget) || 0)),
        showQr: patch.showQr !== undefined ? Boolean(patch.showQr) : (cur.showQr !== undefined ? Boolean(cur.showQr) : true),
        pitchBridgeActive: patch.pitchBridgeActive !== undefined ? Boolean(patch.pitchBridgeActive) : Boolean(cur.pitchBridgeActive),
      };
      tx.update(roomRef, { playback: next, updatedAt: serverTimestamp() });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function advanceRoomSong(roomId, expectedQueueId = null) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  const queueCol = collection(db, 'rooms', roomId, 'queue');

  try {
    const qSnap = await getDocs(query(queueCol, where('roomId', '==', roomId)));
    const nextItem = qSnap.docs
      .map((d) => ({ id: d.id, ref: d.ref, ...d.data() }))
      .filter((i) => i.status === 'queued')
      .sort((a, b) => (a.order || 0) - (b.order || 0))[0] || null;

    let oldSong = null;
    await runTransaction(db, async (tx) => {
      const rSnap = await tx.get(roomRef);
      if (!rSnap.exists()) return;
      const rData = rSnap.data();
      if (expectedQueueId && (!rData.currentSong || rData.currentSong.queueId !== expectedQueueId)) {
        return; // Prevent duplicate end events from double-skipping
      }
      let freshNext = null;
      if (nextItem) {
        const nextSnap = await tx.get(nextItem.ref);
        if (nextSnap.exists() && nextSnap.data().status === 'queued') {
          freshNext = { id: nextSnap.id, ref: nextItem.ref, ...nextSnap.data() };
        }
      }
      oldSong = rData.currentSong;
      const pb = rData.playback || {};
      const nextCurrent = freshNext
        ? {
            queueId: freshNext.id,
            videoId: freshNext.videoId,
            title: freshNext.title,
            channel: freshNext.channel || '',
            durationText: freshNext.durationText || '',
            durationSec: Math.max(0, Math.min(7200, Number(freshNext.durationSec) || 0)),
            thumbnail: sanitizeHttpsUrl(freshNext.thumbnail),
            requestedBy: String(freshNext.requestedBy || 'ผู้ร้อง').trim().slice(0, 80) || 'ผู้ร้อง',
            requestedByUid: freshNext.requestedByUid || authInstance?.currentUser?.uid || 'unknown',
          }
        : null;

      if (freshNext) {
        tx.update(freshNext.ref, { status: 'played', updatedAt: serverTimestamp() });
      }
      tx.update(roomRef, {
        currentSong: nextCurrent,
        playback: {
          isPlaying: Boolean(nextCurrent),
          pitchSemitones: 0,
          volume: Number.isFinite(Number(pb.volume)) ? Math.max(0, Math.min(100, Math.round(pb.volume))) : 85,
          isMuted: Boolean(pb.isMuted),
          seekSeq: Math.min(1000000000, (Number(pb.seekSeq) || 0) + 1),
          seekTarget: 0,
          showQr: pb.showQr !== undefined ? Boolean(pb.showQr) : true,
          pitchBridgeActive: Boolean(pb.pitchBridgeActive),
        },
        updatedAt: serverTimestamp(),
      });
    });

    if (oldSong && oldSong.queueId) {
      // Ensure the finished song is also recorded if it wasn't originally from a queue doc
      const maybeDoc = await getDoc(doc(db, 'rooms', roomId, 'queue', oldSong.queueId));
      if (!maybeDoc.exists() && oldSong.requestedByUid) {
        // Keep history lean; skip creating duplicate if owned by another user
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}`);
  }
}

export async function removeQueueSong(roomId, itemId) {
  const { db } = await getFirebaseClients();
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'queue', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `rooms/${roomId}/queue/${itemId}`);
  }
}

export async function bumpQueueSongToTop(roomId, itemId, currentQueue = []) {
  const { db } = await getFirebaseClients();
  const minOrder = currentQueue.length > 0 ? Math.min(...currentQueue.map((q) => Number(q.order) || Date.now())) : Date.now();
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'queue', itemId), {
      order: Math.max(0, minOrder - 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}/queue/${itemId}`);
  }
}
