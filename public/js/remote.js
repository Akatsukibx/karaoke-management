import {
  watchAuthState,
  signInWithGoogle,
  joinRoom,
  subscribeRoom,
  subscribeQueue,
  addSongToRoom,
  advanceRoomSong,
  updateRoomPlayback,
  removeQueueSong,
  bumpQueueSongToTop,
  authFetch,
  isValidRoomId,
} from './firebase-client.js';

const connDot = document.getElementById('conn-dot');
const connText = document.getElementById('conn-text');
const btnTvQr = document.getElementById('btn-tv-qr');
const btnShareQr = document.getElementById('btn-share-qr');

const authBanner = document.getElementById('auth-banner');
const btnGoogleSignin = document.getElementById('btn-google-signin');
const authFallback = document.getElementById('auth-fallback');

const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const btnSearch = document.getElementById('btn-search');
const btnQuickAdd = document.getElementById('btn-quick-add');
const filterPills = [...document.querySelectorAll('.pill')];
const resultsContainer = document.getElementById('results-container');

const nowThumb = document.getElementById('now-thumb');
const nowTitle = document.getElementById('now-title');
const nowStatus = document.getElementById('now-status');

const btnReplay = document.getElementById('btn-replay');
const btnPlayPause = document.getElementById('btn-play-pause');
const btnSkip = document.getElementById('btn-skip');

const bridgeStatusText = document.getElementById('bridge-status-text');
const btnPitchDown = document.getElementById('btn-pitch-down');
const btnPitchUp = document.getElementById('btn-pitch-up');
const btnPitchReset = document.getElementById('btn-pitch-reset');
const keyValue = document.getElementById('key-value');
const keyHint = document.getElementById('key-hint');
const bridgeWarningBox = document.getElementById('bridge-warning-box');
const btnSearchKey = document.getElementById('btn-search-key');

const btnMute = document.getElementById('btn-mute');
const volumeSlider = document.getElementById('volume-slider');
const volumeLabel = document.getElementById('volume-label');

const tabQueue = document.getElementById('tab-queue');
const tabHistory = document.getElementById('tab-history');
const queueCount = document.getElementById('queue-count');
const historyCount = document.getElementById('history-count');
const queuePanel = document.getElementById('queue-panel');
const historyPanel = document.getElementById('history-panel');
const queueList = document.getElementById('queue-list');
const historyList = document.getElementById('history-list');

const qrModal = document.getElementById('qr-modal');
const shareQrImg = document.getElementById('share-qr-img');
const shareQrUrl = document.getElementById('share-qr-url');
const btnCopyUrl = document.getElementById('btn-copy-url');
const btnCloseQr = document.getElementById('btn-close-qr');

const toastEl = document.getElementById('toast');

const params = new URLSearchParams(window.location.search);
const roomId = (params.get('room') || '').trim().toUpperCase();
let currentUser = null;
let filterMode = 'karaoke';
let roomData = null;
let queuedSongs = [];
let historySongs = [];
let roomUnsub = null;
let queueUnsub = null;
let toastTimer = null;
let lastShareUrl = '';

function showToast(text, level = 'info') {
  toastEl.textContent = text;
  toastEl.className = `toast-banner show ${level}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
}

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function cleanTitleForKeySearch(title) {
  return String(title || '')
    .replace(/\[.*?\]|\(.*?\)/g, ' ')
    .replace(/official\s*mv|คาราโอเกะ|karaoke|lyrics|เนื้อเพลง/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

async function ensureAuth() {
  if (currentUser) return currentUser;
  const user = await signInWithGoogle(authFallback);
  currentUser = user;
  return user;
}

function renderSearchResults(items) {
  resultsContainer.innerHTML = '';
  resultsContainer.classList.remove('hidden');
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ไม่พบเพลงที่ค้นหา ลองเปลี่ยนคำค้นดูนะครับ';
    resultsContainer.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'song-item';

    const img = document.createElement('img');
    img.className = 'song-thumb';
    img.src = item.thumbnail;
    img.alt = '';
    img.loading = 'lazy';

    const meta = document.createElement('div');
    meta.className = 'song-meta';

    const title = document.createElement('div');
    title.className = 'song-title';
    title.textContent = item.title;

    const sub = document.createElement('div');
    sub.className = 'song-sub';
    sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' • ');

    const actions = document.createElement('div');
    actions.className = 'song-actions';

    const addBtn = document.createElement('button');
    addBtn.className = 'mini-btn add';
    addBtn.textContent = '+ ต่อคิว';
    addBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        const { startedImmediately } = await addSongToRoom(roomId, user, item, 'queue', queuedSongs, roomData?.currentSong);
        showToast(startedImmediately ? `กำลังเปิด: ${item.title}` : `เพิ่มเข้าคิว: ${item.title}`, 'success');
      } catch {
        showToast('เพิ่มเพลงไม่สำเร็จ', 'error');
      }
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'mini-btn next';
    nextBtn.textContent = '⤴ ถัดไป';
    nextBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        await addSongToRoom(roomId, user, item, 'play_next', queuedSongs, roomData?.currentSong);
        showToast(`แทรกคิวถัดไป: ${item.title}`, 'success');
      } catch {
        showToast('แทรกคิวไม่สำเร็จ', 'error');
      }
    });

    const nowBtn = document.createElement('button');
    nowBtn.className = 'mini-btn';
    nowBtn.textContent = '▶ เล่นเลย';
    nowBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        await addSongToRoom(roomId, user, item, 'play_now', queuedSongs, roomData?.currentSong);
        showToast(`กำลังเปิด: ${item.title}`, 'success');
        resultsContainer.classList.add('hidden');
      } catch {
        showToast('เปิดเพลงไม่สำเร็จ', 'error');
      }
    });

    actions.append(addBtn, nextBtn, nowBtn);
    meta.append(title, sub, actions);
    row.append(img, meta);
    resultsContainer.appendChild(row);
  }
}

function renderRoom() {
  if (!roomData) return;
  const song = roomData.currentSong || null;
  const pb = roomData.playback || {};
  const pitch = Number(pb.pitchSemitones) || 0;
  const volume = Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85;
  const isMuted = Boolean(pb.isMuted);
  const bridgeActive = Boolean(pb.pitchBridgeActive);

  btnTvQr.classList.toggle('active', pb.showQr !== false);

  if (song) {
    nowTitle.textContent = song.title;
    if (song.thumbnail) {
      nowThumb.src = song.thumbnail;
      nowThumb.classList.remove('hidden');
    } else {
      nowThumb.classList.add('hidden');
    }
    nowStatus.textContent = pb.isPlaying ? '● กำลังเล่นอยู่' : '❚❚ หยุดชั่วคราว';
    btnReplay.disabled = false;
    btnPlayPause.disabled = false;
    btnSkip.disabled = false;
    btnPlayPause.textContent = pb.isPlaying ? '⏸ หยุด' : '▶️ เล่น';
  } else {
    nowThumb.classList.add('hidden');
    nowTitle.textContent = 'ยังไม่มีเพลง — พิมพ์ค้นหาด้านบนได้เลย';
    nowStatus.textContent = '';
    btnReplay.disabled = true;
    btnPlayPause.disabled = true;
    btnSkip.disabled = true;
    btnPlayPause.textContent = '▶️ เล่น';
  }

  keyValue.textContent = formatKey(pitch);
  keyValue.classList.toggle('shifted', pitch !== 0);
  keyHint.textContent = pitch === 0 ? 'คีย์ต้นฉบับ' : (pitch < 0 ? 'ต่ำลง (semitone)' : 'สูงขึ้น (semitone)');
  btnPitchDown.disabled = pitch <= -6;
  btnPitchUp.disabled = pitch >= 6;
  btnPitchReset.disabled = pitch === 0;

  if (bridgeActive) {
    bridgeStatusText.textContent = '● เปลี่ยนคีย์สดเปิดอยู่';
    bridgeStatusText.style.color = 'var(--accent-green)';
    bridgeWarningBox.classList.add('hidden');
    btnSearchKey.classList.add('hidden');
  } else {
    bridgeStatusText.textContent = '○ ยังไม่ได้เชื่อมเสียงบนจอทีวี';
    bridgeStatusText.style.color = '#fbbf24';
    if (pitch !== 0) {
      bridgeWarningBox.textContent = '⚠️ จอทีวียังไม่ได้เปิด "เปลี่ยนคีย์สด" — เสียงเพลงจะยังเป็นคีย์เดิมจนกว่าจะกดปุ่ม 🎹 เปลี่ยนคีย์สด บนหน้าจอ Chrome ของคอมพิวเตอร์ (หรือกดหาคลิปคีย์นี้ด้านล่าง)';
      bridgeWarningBox.classList.remove('hidden');
    } else {
      bridgeWarningBox.classList.add('hidden');
    }
    btnSearchKey.classList.toggle('hidden', !(song && pitch !== 0));
    if (song && pitch !== 0) {
      btnSearchKey.textContent = `🔍 หาคลิป “คีย์ ${formatKey(pitch)}” ของเพลงนี้บน YouTube`;
    }
  }

  volumeSlider.value = isMuted ? 0 : volume;
  volumeLabel.textContent = isMuted ? 'ปิด' : `${volume}%`;
  btnMute.textContent = isMuted || volume === 0 ? '🔇' : '🔊';
}

function renderLists() {
  queueCount.textContent = String(queuedSongs.length);
  queueList.innerHTML = '';
  if (queuedSongs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'คิวว่างอยู่ — พิมพ์ชื่อเพลงแล้วกด ⚡ จัดให้เลย!';
    queueList.appendChild(empty);
  } else {
    queuedSongs.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'song-item';

      const img = document.createElement('img');
      img.className = 'song-thumb';
      img.src = item.thumbnail;
      img.alt = '';
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'song-meta';
      const title = document.createElement('div');
      title.className = 'song-title';
      title.textContent = `${idx + 1}. ${item.title}`;
      const sub = document.createElement('div');
      sub.className = 'song-sub';
      sub.textContent = [item.channel, item.durationText, `โดย ${item.requestedBy}`].filter(Boolean).join(' • ');

      const actions = document.createElement('div');
      actions.className = 'song-actions';
      if (idx > 0) {
        const upBtn = document.createElement('button');
        upBtn.className = 'mini-btn next';
        upBtn.textContent = '▲ ขึ้นบน';
        upBtn.addEventListener('click', () => bumpQueueSongToTop(roomId, item.id, queuedSongs).catch(() => {}));
        actions.appendChild(upBtn);
      }
      if (currentUser && (item.requestedByUid === currentUser.uid || roomData?.ownerId === currentUser.uid)) {
        const delBtn = document.createElement('button');
        delBtn.className = 'mini-btn danger';
        delBtn.textContent = '✕ ลบ';
        delBtn.addEventListener('click', () => removeQueueSong(roomId, item.id).catch(() => {}));
        actions.appendChild(delBtn);
      }

      meta.append(title, sub, actions);
      row.append(img, meta);
      queueList.appendChild(row);
    });
  }

  historyCount.textContent = String(historySongs.length);
  historyList.innerHTML = '';
  if (historySongs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ยังไม่มีประวัติเพลงที่เล่นจบ';
    historyList.appendChild(empty);
  } else {
    historySongs.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'song-item';

      const img = document.createElement('img');
      img.className = 'song-thumb';
      img.src = item.thumbnail;
      img.alt = '';

      const meta = document.createElement('div');
      meta.className = 'song-meta';
      const title = document.createElement('div');
      title.className = 'song-title';
      title.textContent = item.title;
      const sub = document.createElement('div');
      sub.className = 'song-sub';
      sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' • ');
      const actions = document.createElement('div');
      actions.className = 'song-actions';
      const againBtn = document.createElement('button');
      againBtn.className = 'mini-btn add';
      againBtn.textContent = '+ ร้องซ้ำ';
      againBtn.addEventListener('click', async () => {
        try {
          const user = await ensureAuth();
          if (!user) return;
          await addSongToRoom(roomId, user, item, 'queue', queuedSongs, roomData?.currentSong);
          showToast(`เพิ่มเข้าคิวอีกครั้ง: ${item.title}`, 'success');
        } catch {
          showToast('เพิ่มเพลงไม่สำเร็จ', 'error');
        }
      });
      actions.appendChild(againBtn);
      meta.append(title, sub, actions);
      row.append(img, meta);
      historyList.appendChild(row);
    });
  }
}

async function runSearch(overrideQuery = null, overrideMode = null, pitch = 0) {
  const q = (overrideQuery ?? searchInput.value).trim();
  if (!q) {
    searchInput.focus();
    return;
  }
  btnSearch.disabled = true;
  btnSearch.textContent = '...';
  try {
    const user = await ensureAuth();
    if (!user) return;
    const mode = overrideMode || filterMode;
    const res = await authFetch(`/api/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(mode)}&pitch=${encodeURIComponent(pitch)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'ค้นหาไม่สำเร็จ');
    renderSearchResults(data.items);
  } catch (err) {
    showToast(err.message || 'ค้นหาเพลงไม่สำเร็จ', 'error');
  } finally {
    btnSearch.disabled = false;
    btnSearch.textContent = '🔍 ค้นหา';
  }
}

async function runQuickAdd() {
  const q = searchInput.value.trim();
  if (!q) {
    showToast('พิมพ์ชื่อเพลงก่อนนะครับ', 'error');
    searchInput.focus();
    return;
  }
  btnQuickAdd.disabled = true;
  const origText = btnQuickAdd.textContent;
  btnQuickAdd.textContent = '⚡ กำลังหาคาราโอเกะที่ดีที่สุด...';
  try {
    const user = await ensureAuth();
    if (!user) return;
    const res = await authFetch('/api/quick-pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, filterMode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'ไม่พบเพลง');
    const { startedImmediately } = await addSongToRoom(roomId, user, data.chosen, 'queue', queuedSongs, roomData?.currentSong);
    showToast(startedImmediately ? `กำลังเปิด: ${data.chosen.title}` : `เพิ่มเข้าคิวแล้ว: ${data.chosen.title}`, 'success');
    searchInput.value = '';
    resultsContainer.classList.add('hidden');
  } catch (err) {
    showToast(err.message || 'จัดให้ไม่สำเร็จ', 'error');
  } finally {
    btnQuickAdd.disabled = false;
    btnQuickAdd.textContent = origText;
  }
}

async function connectRoom(user) {
  roomUnsub?.();
  queueUnsub?.();
  if (!isValidRoomId(roomId)) {
    connDot.className = 'status-dot offline';
    connText.textContent = 'ไม่มีรหัสห้อง';
    showToast('ไม่พบรหัสห้อง กรุณาสแกน QR ใหม่จากจอทีวี', 'error');
    return;
  }
  try {
    const joined = await joinRoom(user, roomId);
    if (!joined) {
      connDot.className = 'status-dot offline';
      connText.textContent = 'ไม่พบห้อง';
      showToast('ไม่พบห้องนี้ในระบบ ตรวจสอบรหัสอีกครั้ง', 'error');
      return;
    }
    connDot.className = 'status-dot online';
    connText.textContent = roomId;

    roomUnsub = await subscribeRoom(roomId, (data) => {
      roomData = data;
      renderRoom();
      renderLists();
    });
    queueUnsub = await subscribeQueue(roomId, ({ queued, history }) => {
      queuedSongs = queued;
      historySongs = history;
      renderLists();
    });
  } catch (err) {
    connDot.className = 'status-dot offline';
    showToast(err.message || 'เข้าห้องไม่สำเร็จ', 'error');
  }
}

btnGoogleSignin.addEventListener('click', () => signInWithGoogle(authFallback).catch(() => {}));
searchForm.addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
btnQuickAdd.addEventListener('click', runQuickAdd);

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    filterPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    filterMode = pill.dataset.mode || 'karaoke';
    if (searchInput.value.trim()) runSearch();
  });
});

btnReplay.addEventListener('click', () => {
  if (!roomData) return;
  updateRoomPlayback(roomId, {
    seekSeq: (roomData.playback?.seekSeq || 0) + 1,
    seekTarget: 0,
    isPlaying: true,
  }).catch(() => {});
});
btnPlayPause.addEventListener('click', () => {
  if (!roomData) return;
  updateRoomPlayback(roomId, { isPlaying: !roomData.playback?.isPlaying }).catch(() => {});
});
btnSkip.addEventListener('click', () => {
  advanceRoomSong(roomId).catch(() => {});
});

btnPitchDown.addEventListener('click', () => {
  if (!roomData) return;
  const currentPitch = Number(roomData.playback?.pitchSemitones) || 0;
  if (!roomData.playback?.pitchBridgeActive && currentPitch === 0) {
    showToast('กดปุ่ม 🎹 เปลี่ยนคีย์สด บนหน้าจอ Chrome ของคอม 1 ครั้ง เพื่อให้เสียงเปลี่ยนจริง', 'info');
  }
  updateRoomPlayback(roomId, { pitchSemitones: currentPitch - 1 }).catch(() => {});
});
btnPitchUp.addEventListener('click', () => {
  if (!roomData) return;
  const currentPitch = Number(roomData.playback?.pitchSemitones) || 0;
  if (!roomData.playback?.pitchBridgeActive && currentPitch === 0) {
    showToast('กดปุ่ม 🎹 เปลี่ยนคีย์สด บนหน้าจอ Chrome ของคอม 1 ครั้ง เพื่อให้เสียงเปลี่ยนจริง', 'info');
  }
  updateRoomPlayback(roomId, { pitchSemitones: currentPitch + 1 }).catch(() => {});
});
btnPitchReset.addEventListener('click', () => {
  updateRoomPlayback(roomId, { pitchSemitones: 0 }).catch(() => {});
});
btnSearchKey.addEventListener('click', () => {
  if (!roomData?.currentSong) return;
  const cleaned = cleanTitleForKeySearch(roomData.currentSong.title);
  const p = roomData.playback?.pitchSemitones || 0;
  searchInput.value = cleaned;
  runSearch(cleaned, 'key', p);
});

btnMute.addEventListener('click', () => {
  if (!roomData) return;
  updateRoomPlayback(roomId, { isMuted: !roomData.playback?.isMuted }).catch(() => {});
});
volumeSlider.addEventListener('change', () => {
  const val = Number(volumeSlider.value);
  volumeLabel.textContent = `${val}%`;
  updateRoomPlayback(roomId, { volume: val, isMuted: val === 0 }).catch(() => {});
});

btnTvQr.addEventListener('click', () => {
  if (!roomData) return;
  updateRoomPlayback(roomId, { showQr: roomData.playback?.showQr === false }).catch(() => {});
});

btnShareQr.addEventListener('click', async () => {
  qrModal.classList.remove('hidden');
  try {
    const user = await ensureAuth();
    if (!user) return;
    const res = await authFetch(`/api/qr?target=remote&roomId=${encodeURIComponent(roomId)}`);
    const data = await res.json();
    if (res.ok) {
      shareQrImg.src = data.dataUrl;
      shareQrUrl.textContent = data.url;
      lastShareUrl = data.url;
    }
  } catch {
    showToast('โหลด QR ไม่สำเร็จ', 'error');
  }
});

btnCopyUrl.addEventListener('click', async () => {
  if (!lastShareUrl) return;
  try {
    await navigator.clipboard.writeText(lastShareUrl);
    showToast('คัดลอกลิงก์แล้ว!', 'success');
  } catch {
    showToast('คัดลอกไม่สำเร็จ', 'error');
  }
});

btnCloseQr.addEventListener('click', () => qrModal.classList.add('hidden'));
qrModal.addEventListener('click', (e) => { if (e.target === qrModal) qrModal.classList.add('hidden'); });

tabQueue.addEventListener('click', () => {
  tabQueue.classList.add('active');
  tabHistory.classList.remove('active');
  queuePanel.classList.remove('hidden');
  historyPanel.classList.add('hidden');
});
tabHistory.addEventListener('click', () => {
  tabHistory.classList.add('active');
  tabQueue.classList.remove('active');
  historyPanel.classList.remove('hidden');
  queuePanel.classList.add('hidden');
});

connText.textContent = roomId || 'ไม่มีห้อง';

watchAuthState((user) => {
  currentUser = user;
  if (!user) {
    roomUnsub?.();
    queueUnsub?.();
    roomUnsub = null;
    queueUnsub = null;
    authBanner.classList.remove('hidden');
    connDot.className = 'status-dot';
    return;
  }
  authBanner.classList.add('hidden');
  connectRoom(user);
});
