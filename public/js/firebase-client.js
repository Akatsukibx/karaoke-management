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
  writeBatch,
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

export function extractRoomIdFromLocation(loc = window.location) {
  const params = new URLSearchParams(loc.search || '');
  const fromQuery = (params.get('room') || '').trim().toUpperCase();
  if (fromQuery) return fromQuery;
  const match = String(loc.pathname || '').match(/^\/(?:t|r|p)\/([a-zA-Z0-9_-]{6,32})\/?$/);
  return match ? match[1].toUpperCase() : '';
}

export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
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
        syncTimeSec: 0,
        syncAt: serverTimestamp(),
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
    throw new Error('รหัสห้องไม่ถูกต้อง (เช่น AB12CD)');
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

const playbackQueues = new Map();

function buildNextPlayback(cur = {}, patch = {}) {
  const curSeekSeq = Math.max(0, Math.min(1000000000, Math.round(Number(cur.seekSeq) || 0)));
  const wantsSeekBump = Boolean(patch.__bumpSeek) || (patch.seekSeq !== undefined && Number(patch.seekSeq) > curSeekSeq);
  const nextSeekSeq = wantsSeekBump ? Math.min(1000000000, curSeekSeq + 1) : curSeekSeq;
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
  if (patch.syncTimeSec !== undefined) {
    next.syncTimeSec = Math.max(0, Math.min(7200, Math.round((Number(patch.syncTimeSec) || 0) * 100) / 100));
    next.syncAt = patch.syncAt || serverTimestamp();
  } else if (
    typeof cur.syncTimeSec === 'number'
    && Number.isFinite(cur.syncTimeSec)
    && cur.syncAt
    && typeof cur.syncAt.toMillis === 'function'
  ) {
    next.syncTimeSec = Math.max(0, Math.min(7200, cur.syncTimeSec));
    next.syncAt = cur.syncAt;
  }
  return next;
}

export async function addSongToRoom(
  roomId,
  user,
  song,
  mode = 'queue',
  currentQueue = [],
  currentSong = null,
  roomSnapshot = null,
) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  const queueCol = collection(db, 'rooms', roomId, 'queue');
  const clean = sanitizeSongPayload(song, user);

  try {
    if (mode === 'play_now' || !currentSong) {
      const queueId = crypto.randomUUID
        ? crypto.randomUUID()
        : `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const roomData = roomSnapshot || (await getDoc(roomRef)).data() || {};
      const prevSong = roomData.currentSong || null;
      const pb = roomData.playback || {};
      const nextPlayback = buildNextPlayback(pb, {
        isPlaying: true,
        pitchSemitones: 0,
        seekTarget: 0,
        syncTimeSec: 0,
        syncAt: serverTimestamp(),
        __bumpSeek: true,
      });

      // Update active song first so TV starts loading in 1 round-trip
      await updateDoc(roomRef, {
        currentSong: { queueId, ...clean },
        playback: nextPlayback,
        updatedAt: serverTimestamp(),
      });

      // Record previous song in history asynchronously without blocking playback
      if (prevSong && prevSong.videoId) {
        addDoc(queueCol, {
          roomId,
          videoId: String(prevSong.videoId).slice(0, 20),
          title: String(prevSong.title || prevSong.videoId).slice(0, 200),
          channel: String(prevSong.channel || '').slice(0, 120),
          durationText: String(prevSong.durationText || '').slice(0, 20),
          durationSec: Math.max(0, Math.min(7200, Number(prevSong.durationSec) || 0)),
          thumbnail: sanitizeHttpsUrl(prevSong.thumbnail),
          status: 'played',
          order: Date.now(),
          requestedBy: String(prevSong.requestedBy || 'ผู้ร้อง').trim().slice(0, 80) || 'ผู้ร้อง',
          requestedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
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

async function runPlaybackTransaction(db, roomRef, patch) {
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const cur = snap.data().playback || {};
    const next = buildNextPlayback(cur, patch);
    tx.update(roomRef, { playback: next, updatedAt: serverTimestamp() });
  });
}

async function flushPlaybackQueue(roomId) {
  const state = playbackQueues.get(roomId);
  if (!state || state.inFlight || !state.pendingPatch) return;

  state.inFlight = true;
  const patch = state.pendingPatch;
  const basePlayback = state.latestBase;
  const resolvers = state.resolvers;
  state.pendingPatch = null;
  state.resolvers = [];

  try {
    const { db } = await getFirebaseClients();
    const roomRef = doc(db, 'rooms', roomId);
    const hasPendingSyncAt = basePlayback
      && typeof basePlayback.syncTimeSec === 'number'
      && !(basePlayback.syncAt && typeof basePlayback.syncAt.toMillis === 'function');
    if (basePlayback && !hasPendingSyncAt) {
      const next = buildNextPlayback(basePlayback, patch);
      try {
        await updateDoc(roomRef, { playback: next, updatedAt: serverTimestamp() });
        state.latestBase = next;
      } catch (err) {
        if (err?.code === 'permission-denied') {
          await runPlaybackTransaction(db, roomRef, patch);
          state.latestBase = null;
        } else {
          throw err;
        }
      }
    } else {
      await runPlaybackTransaction(db, roomRef, patch);
    }
    resolvers.forEach((r) => r.resolve());
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
    } catch (wrapped) {
      resolvers.forEach((r) => r.reject(wrapped));
    }
  } finally {
    state.inFlight = false;
    if (state.pendingPatch) {
      flushPlaybackQueue(roomId);
    } else {
      playbackQueues.delete(roomId);
    }
  }
}

export function updateRoomPlayback(roomId, patch, basePlayback = null) {
  return new Promise((resolve, reject) => {
    let state = playbackQueues.get(roomId);
    if (!state) {
      state = { inFlight: false, pendingPatch: null, latestBase: null, resolvers: [] };
      playbackQueues.set(roomId, state);
    }
    const normalized = { ...patch };
    if (basePlayback && normalized.seekSeq !== undefined) {
      const baseSeq = Math.max(0, Math.round(Number(basePlayback.seekSeq) || 0));
      if (Number(normalized.seekSeq) > baseSeq) {
        normalized.__bumpSeek = true;
      }
      delete normalized.seekSeq;
    }
    if (basePlayback && (!state.latestBase || (Number(basePlayback.seekSeq) || 0) >= (Number(state.latestBase.seekSeq) || 0))) {
      state.latestBase = state.inFlight ? state.latestBase : { ...basePlayback };
    }
    state.pendingPatch = state.pendingPatch
      ? { ...state.pendingPatch, ...normalized, __bumpSeek: Boolean(state.pendingPatch.__bumpSeek || normalized.__bumpSeek) }
      : normalized;
    state.resolvers.push({ resolve, reject });
    flushPlaybackQueue(roomId);
  });
}

export async function advanceRoomSong(roomId, expectedQueueId = null, { roomSnapshot = null, nextItem = null } = {}) {
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  const queueCol = collection(db, 'rooms', roomId, 'queue');

  const makeCurrent = (item) => (item
    ? {
        queueId: item.id,
        videoId: item.videoId,
        title: item.title,
        channel: item.channel || '',
        durationText: item.durationText || '',
        durationSec: Math.max(0, Math.min(7200, Number(item.durationSec) || 0)),
        thumbnail: sanitizeHttpsUrl(item.thumbnail),
        requestedBy: String(item.requestedBy || 'ผู้ร้อง').trim().slice(0, 80) || 'ผู้ร้อง',
        requestedByUid: item.requestedByUid || authInstance?.currentUser?.uid || 'unknown',
      }
    : null);

  // Fast 1-RTT atomic batch when live snapshot and next item are available
  if (roomSnapshot && (!expectedQueueId || roomSnapshot.currentSong?.queueId === expectedQueueId)) {
    try {
      const batch = writeBatch(db);
      const nextCurrent = makeCurrent(nextItem);
      const pb = roomSnapshot.playback || {};
      const nextPlayback = buildNextPlayback(pb, {
        isPlaying: Boolean(nextCurrent),
        pitchSemitones: 0,
        seekTarget: 0,
        syncTimeSec: 0,
        syncAt: serverTimestamp(),
        __bumpSeek: true,
      });
      if (nextItem && nextItem.id) {
        batch.update(doc(db, 'rooms', roomId, 'queue', nextItem.id), {
          status: 'played',
          updatedAt: serverTimestamp(),
        });
      }
      batch.update(roomRef, {
        currentSong: nextCurrent,
        playback: nextPlayback,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return;
    } catch {
      // Fall back to transaction on stale queue state or concurrent update
    }
  }

  try {
    const qSnap = await getDocs(query(queueCol, where('roomId', '==', roomId)));
    const candidate = qSnap.docs
      .map((d) => ({ id: d.id, ref: d.ref, ...d.data() }))
      .filter((i) => i.status === 'queued')
      .sort((a, b) => (a.order || 0) - (b.order || 0))[0] || null;

    await runTransaction(db, async (tx) => {
      const rSnap = await tx.get(roomRef);
      if (!rSnap.exists()) return;
      const rData = rSnap.data();
      if (expectedQueueId && (!rData.currentSong || rData.currentSong.queueId !== expectedQueueId)) {
        return;
      }
      let freshNext = null;
      if (candidate) {
        const nextSnap = await tx.get(candidate.ref);
        if (nextSnap.exists() && nextSnap.data().status === 'queued') {
          freshNext = { id: nextSnap.id, ref: candidate.ref, ...nextSnap.data() };
        }
      }
      const nextCurrent = makeCurrent(freshNext);
      const pb = rData.playback || {};
      const nextPlayback = buildNextPlayback(pb, {
        isPlaying: Boolean(nextCurrent),
        pitchSemitones: 0,
        seekTarget: 0,
        syncTimeSec: 0,
        syncAt: serverTimestamp(),
        __bumpSeek: true,
      });

      if (freshNext) {
        tx.update(freshNext.ref, { status: 'played', updatedAt: serverTimestamp() });
      }
      tx.update(roomRef, {
        currentSong: nextCurrent,
        playback: nextPlayback,
        updatedAt: serverTimestamp(),
      });
    });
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

export async function deleteRoom(roomId) {
  if (!isValidRoomId(roomId)) {
    throw new Error('รหัสห้องไม่ถูกต้อง');
  }
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  try {
    const qSnap = await getDocs(collection(db, 'rooms', roomId, 'queue'));
    // Delete queue/history docs before parent room so isRoomOwner() still passes in rules
    for (let i = 0; i < qSnap.docs.length; i += 450) {
      const batch = writeBatch(db);
      for (const d of qSnap.docs.slice(i, i + 450)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(roomRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `rooms/${roomId}`);
  }
}

export async function reorderQueueSongs(roomId, orderedIds) {
  if (!isValidRoomId(roomId)) {
    throw new Error('รหัสห้องไม่ถูกต้อง');
  }
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
  const { db } = await getFirebaseClients();
  const baseOrder = Math.max(1000, Date.now() - orderedIds.length * 1000);
  try {
    for (let i = 0; i < orderedIds.length; i += 450) {
      const batch = writeBatch(db);
      const chunk = orderedIds.slice(i, i + 450);
      chunk.forEach((id, offset) => {
        batch.update(doc(db, 'rooms', roomId, 'queue', id), {
          order: baseOrder + (i + offset) * 1000,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}/queue`);
  }
}

export async function syncTvPlaybackClock(roomId, currentTimeSec) {
  if (!isValidRoomId(roomId)) return;
  const cleanSec = Math.max(0, Math.min(7200, Math.round((Number(currentTimeSec) || 0) * 100) / 100));
  const { db } = await getFirebaseClients();
  const roomRef = doc(db, 'rooms', roomId);
  await updateDoc(roomRef, {
    'playback.syncTimeSec': cleanSec,
    'playback.syncAt': serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
