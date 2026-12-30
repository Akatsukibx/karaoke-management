import { WsClient } from './ws-client.js';

const PIN_KEY = 'karaoke_pin';

const pinOverlay = document.getElementById('pin-overlay');
const pinForm = document.getElementById('pin-form');
const pinInput = document.getElementById('pin-input');
const pinError = document.getElementById('pin-error');

const connDot = document.getElementById('conn-dot');
const connText = document.getElementById('conn-text');
const tvWarning = document.getElementById('tv-warning');
const btnTvQr = document.getElementById('btn-tv-qr');
const btnShareQr = document.getElementById('btn-share-qr');

const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const btnSearch = document.getElementById('btn-search');
const btnQuickAdd = document.getElementById('btn-quick-add');
const filterPills = [...document.querySelectorAll('.pill')];
const resultsContainer = document.getElementById('results-container');

const nowThumb = document.getElementById('now-thumb');
const nowTitle = document.getElementById('now-title');
const nowStatus = document.getElementById('now-status');
const seekSlider = document.getElementById('seek-slider');
const timeCurrent = document.getElementById('time-current');
const timeDuration = document.getElementById('time-duration');

const btnReplay = document.getElementById('btn-replay');
const btnPlayPause = document.getElementById('btn-play-pause');
const btnSkip = document.getElementById('btn-skip');

const btnPitchDown = document.getElementById('btn-pitch-down');
const btnPitchUp = document.getElementById('btn-pitch-up');
const btnPitchReset = document.getElementById('btn-pitch-reset');
const keyValue = document.getElementById('key-value');
const keyHint = document.getElementById('key-hint');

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
const btnClearQueue = document.getElementById('btn-clear-queue');

const qrModal = document.getElementById('qr-modal');
const shareQrImg = document.getElementById('share-qr-img');
const shareQrUrl = document.getElementById('share-qr-url');
const btnCopyUrl = document.getElementById('btn-copy-url');
const btnCloseQr = document.getElementById('btn-close-qr');

const toastEl = document.getElementById('toast');

let currentPin = '';
let filterMode = 'karaoke';
let wsClient = null;
let roomState = null;
let toastTimer = null;
let isSeeking = false;
let lastShareUrl = '';

function showToast(text, level = 'info') {
  toastEl.textContent = text;
  toastEl.className = `toast-banner show ${level}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2400);
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function apiFetch(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
    'x-room-pin': currentPin,
  };
  return fetch(url, { ...options, headers });
}

async function verifyPin(pin) {
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function renderStatusPill(status, progress) {
  const span = document.createElement('span');
  span.className = 'status-pill';
  if (status === 'ready') {
    span.classList.add('ready');
    span.textContent = 'พร้อมเล่น';
  } else if (status === 'downloading') {
    span.classList.add('downloading');
    span.textContent = `โหลด ${progress || 0}%`;
  } else if (status === 'error') {
    span.classList.add('error');
    span.textContent = 'โหลดไม่ได้';
  } else {
    span.textContent = 'รอเตรียม';
  }
  return span;
}

function renderSearchResults(items) {
  resultsContainer.innerHTML = '';
  if (!items || items.length === 0) {
    resultsContainer.classList.remove('hidden');
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ไม่พบเพลงที่ค้นหา ลองเปลี่ยนคำค้นดูนะครับ';
    resultsContainer.appendChild(empty);
    return;
  }

  resultsContainer.classList.remove('hidden');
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
    addBtn.addEventListener('click', () => {
      wsClient?.send({ type: 'ADD_SONG', song: item, mode: 'queue' });
      showToast(`เพิ่มเข้าคิว: ${item.title}`, 'success');
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'mini-btn next';
    nextBtn.textContent = '⤴ ถัดไป';
    nextBtn.addEventListener('click', () => {
      wsClient?.send({ type: 'ADD_SONG', song: item, mode: 'play_next' });
      showToast(`แทรกคิวถัดไป: ${item.title}`, 'success');
    });

    const nowBtn = document.createElement('button');
    nowBtn.className = 'mini-btn';
    nowBtn.textContent = '▶ เล่นเลย';
    nowBtn.addEventListener('click', () => {
      wsClient?.send({ type: 'ADD_SONG', song: item, mode: 'play_now' });
      showToast(`กำลังเปิด: ${item.title}`, 'success');
      resultsContainer.classList.add('hidden');
    });

    actions.append(addBtn, nextBtn, nowBtn);
    meta.append(title, sub, actions);
    row.append(img, meta);
    resultsContainer.appendChild(row);
  }
}

function renderState(state) {
  roomState = state;
  const song = state.currentSong;
  const pb = state.playback;

  // TV warning
  const tvMissing = !state.tv.connected || !state.tv.ready;
  tvWarning.classList.toggle('hidden', !tvMissing);
  btnTvQr.classList.toggle('active', Boolean(state.tv.showQr));

  if (state.tunnelUrl && connDot.classList.contains('online')) {
    connDot.className = 'status-dot tunnel';
    connText.textContent = 'Tunnel';
  }

  // Now playing
  if (song) {
    nowTitle.textContent = song.title;
    if (song.thumbnail) {
      nowThumb.src = song.thumbnail;
      nowThumb.classList.remove('hidden');
    } else {
      nowThumb.classList.add('hidden');
    }
    if (song.mediaStatus === 'ready') {
      nowStatus.textContent = pb.isPlaying ? '● กำลังเล่นอยู่' : '❚❚ หยุดชั่วคราว';
    } else if (song.mediaStatus === 'downloading') {
      nowStatus.textContent = `⏬ กำลังเตรียมเพลง... ${song.mediaProgress || 0}%`;
    } else if (song.mediaStatus === 'error') {
      nowStatus.textContent = `⚠️ โหลดไม่ได้: ${song.mediaError || ''}`;
    } else {
      nowStatus.textContent = 'กำลังส่งคำสั่งไปยังเซิร์ฟเวอร์...';
    }
    btnReplay.disabled = false;
    btnPlayPause.disabled = false;
    btnSkip.disabled = false;
    seekSlider.disabled = false;
    btnPlayPause.textContent = pb.isPlaying ? '⏸ หยุด' : '▶️ เล่น';
  } else {
    nowThumb.classList.add('hidden');
    nowTitle.textContent = 'ยังไม่มีเพลง — พิมพ์ค้นหาด้านบนได้เลย';
    nowStatus.textContent = '';
    btnReplay.disabled = true;
    btnPlayPause.disabled = true;
    btnSkip.disabled = true;
    seekSlider.disabled = true;
    btnPlayPause.textContent = '▶️ เล่น';
    seekSlider.value = 0;
    timeCurrent.textContent = '0:00';
    timeDuration.textContent = '0:00';
  }

  if (!isSeeking && song) {
    const dur = pb.duration || 0;
    seekSlider.max = dur > 0 ? Math.floor(dur) : 100;
    seekSlider.value = dur > 0 ? Math.min(dur, pb.currentTime || 0) : 0;
    timeCurrent.textContent = formatTime(pb.currentTime);
    timeDuration.textContent = formatTime(dur);
  }

  // Key control deck
  keyValue.textContent = formatKey(pb.pitchSemitones);
  keyValue.classList.toggle('shifted', pb.pitchSemitones !== 0);
  if (pb.pitchSemitones === 0) keyHint.textContent = 'คีย์ต้นฉบับ';
  else if (pb.pitchSemitones < 0) keyHint.textContent = 'ต่ำลง (semitone)';
  else keyHint.textContent = 'สูงขึ้น (semitone)';
  btnPitchDown.disabled = pb.pitchSemitones <= -6;
  btnPitchUp.disabled = pb.pitchSemitones >= 6;
  btnPitchReset.disabled = pb.pitchSemitones === 0;

  // Volume
  volumeSlider.value = pb.isMuted ? 0 : pb.volume;
  volumeLabel.textContent = pb.isMuted ? 'ปิด' : `${pb.volume}%`;
  btnMute.textContent = pb.isMuted || pb.volume === 0 ? '🔇' : '🔊';

  // Queue
  queueCount.textContent = String(state.queue.length);
  btnClearQueue.classList.toggle('hidden', state.queue.length === 0);
  queueList.innerHTML = '';
  if (state.queue.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'คิวว่างอยู่ — พิมพ์ชื่อเพลงแล้วกด ⚡ จัดให้เลย!';
    queueList.appendChild(empty);
  } else {
    state.queue.forEach((item, index) => {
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
      title.textContent = `${index + 1}. ${item.title}`;

      const sub = document.createElement('div');
      sub.className = 'song-sub';
      sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' • ');
      sub.appendChild(renderStatusPill(item.mediaStatus, item.mediaProgress));

      const actions = document.createElement('div');
      actions.className = 'song-actions';

      if (index > 0) {
        const upBtn = document.createElement('button');
        upBtn.className = 'mini-btn next';
        upBtn.textContent = '▲ ขึ้นบน';
        upBtn.addEventListener('click', () => wsClient?.send({ type: 'MOVE_QUEUE_ITEM', queueId: item.queueId, direction: 'top' }));
        actions.appendChild(upBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.className = 'mini-btn danger';
      delBtn.textContent = '✕ ลบ';
      delBtn.addEventListener('click', () => wsClient?.send({ type: 'REMOVE_QUEUE_ITEM', queueId: item.queueId }));
      actions.appendChild(delBtn);

      meta.append(title, sub, actions);
      row.append(img, meta);
      queueList.appendChild(row);
    });
  }

  // History
  historyCount.textContent = String(state.history.length);
  historyList.innerHTML = '';
  if (state.history.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ยังไม่มีประวัติเพลงที่เล่นจบ';
    historyList.appendChild(empty);
  } else {
    state.history.forEach((item) => {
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
      againBtn.addEventListener('click', () => {
        wsClient?.send({ type: 'ADD_SONG', song: item, mode: 'queue' });
        showToast(`เพิ่มเข้าคิวอีกครั้ง: ${item.title}`, 'success');
      });
      actions.appendChild(againBtn);
      meta.append(title, sub, actions);
      row.append(img, meta);
      historyList.appendChild(row);
    });
  }
}

async function runSearch() {
  const q = searchInput.value.trim();
  if (!q) {
    searchInput.focus();
    return;
  }
  btnSearch.disabled = true;
  btnSearch.textContent = '...';
  try {
    const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(filterMode)}`);
    if (res.status === 401) {
      sessionStorage.removeItem(PIN_KEY);
      pinOverlay.classList.remove('hidden');
      return;
    }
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
    const res = await apiFetch('/api/quick-add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, filterMode, mode: 'queue' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'ไม่พบเพลง');
    showToast(
      data.startedImmediately ? `กำลังเปิด: ${data.chosen.title}` : `เพิ่มเข้าคิวแล้ว: ${data.chosen.title}`,
      'success',
    );
    searchInput.value = '';
    resultsContainer.classList.add('hidden');
  } catch (err) {
    showToast(err.message || 'จัดให้ไม่สำเร็จ', 'error');
  } finally {
    btnQuickAdd.disabled = false;
    btnQuickAdd.textContent = origText;
  }
}

function startSession(pin) {
  currentPin = pin;
  sessionStorage.setItem(PIN_KEY, pin);
  pinOverlay.classList.add('hidden');

  wsClient = new WsClient({
    role: 'remote',
    pin,
    onStatus: (status) => {
      connDot.className = 'status-dot';
      if (status === 'connected') {
        connDot.classList.add(roomState?.tunnelUrl ? 'tunnel' : 'online');
        connText.textContent = roomState?.tunnelUrl ? 'Tunnel' : 'ออนไลน์';
      } else if (status === 'reconnecting' || status === 'connecting') {
        connText.textContent = 'กำลังต่อ...';
      } else {
        connDot.classList.add('offline');
        connText.textContent = 'หลุด';
      }
    },
    onAuthError: () => {
      sessionStorage.removeItem(PIN_KEY);
      pinOverlay.classList.remove('hidden');
      pinError.textContent = 'รหัสห้องไม่ถูกต้อง';
    },
    onMessage: (msg) => {
      if (msg.type === 'STATE') {
        renderState(msg.payload);
      } else if (msg.type === 'TIME' && !isSeeking) {
        const dur = msg.duration || 0;
        seekSlider.max = dur > 0 ? Math.floor(dur) : 100;
        seekSlider.value = dur > 0 ? Math.min(dur, msg.currentTime || 0) : 0;
        timeCurrent.textContent = formatTime(msg.currentTime);
        timeDuration.textContent = formatTime(dur);
      } else if (msg.type === 'TOAST') {
        showToast(msg.text, msg.level);
      }
    },
  });
  wsClient.connect();
}

// Event Wiring
searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch();
});

btnQuickAdd.addEventListener('click', runQuickAdd);

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    filterPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    filterMode = pill.dataset.mode || 'karaoke';
    if (searchInput.value.trim()) runSearch();
  });
});

btnReplay.addEventListener('click', () => wsClient?.send({ type: 'REPLAY' }));
btnPlayPause.addEventListener('click', () => wsClient?.send({ type: 'TOGGLE_PLAY' }));
btnSkip.addEventListener('click', () => wsClient?.send({ type: 'SKIP' }));

btnPitchDown.addEventListener('click', () => wsClient?.send({ type: 'STEP_PITCH', delta: -1 }));
btnPitchUp.addEventListener('click', () => wsClient?.send({ type: 'STEP_PITCH', delta: 1 }));
btnPitchReset.addEventListener('click', () => wsClient?.send({ type: 'RESET_PITCH' }));

btnMute.addEventListener('click', () => wsClient?.send({ type: 'TOGGLE_MUTE' }));
volumeSlider.addEventListener('input', () => {
  const val = Number(volumeSlider.value);
  volumeLabel.textContent = `${val}%`;
  wsClient?.send({ type: 'SET_VOLUME', volume: val });
});

seekSlider.addEventListener('pointerdown', () => { isSeeking = true; });
seekSlider.addEventListener('input', () => {
  timeCurrent.textContent = formatTime(seekSlider.value);
});
seekSlider.addEventListener('change', () => {
  wsClient?.send({ type: 'SEEK', seconds: Number(seekSlider.value) });
  isSeeking = false;
});

btnTvQr.addEventListener('click', () => wsClient?.send({ type: 'TOGGLE_TV_QR' }));

btnShareQr.addEventListener('click', async () => {
  qrModal.classList.remove('hidden');
  try {
    const res = await apiFetch('/api/qr?target=remote');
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
qrModal.addEventListener('click', (e) => {
  if (e.target === qrModal) qrModal.classList.add('hidden');
});

btnClearQueue.addEventListener('click', () => {
  wsClient?.send({ type: 'CLEAR_QUEUE' });
  showToast('ล้างคิวเพลงแล้ว');
});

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

pinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const candidate = pinInput.value.trim();
  if (!candidate) return;
  if (await verifyPin(candidate)) {
    pinError.textContent = '';
    startSession(candidate);
  } else {
    pinError.textContent = 'รหัสห้องไม่ถูกต้อง';
    pinInput.select();
  }
});

// Boot
(async () => {
  const params = new URLSearchParams(window.location.search);
  const candidate = (params.get('pin') || sessionStorage.getItem(PIN_KEY) || '').trim();
  if (candidate && (await verifyPin(candidate))) {
    startSession(candidate);
  } else {
    pinOverlay.classList.remove('hidden');
    pinInput.focus();
  }
})();
