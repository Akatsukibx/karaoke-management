import { WsClient } from './ws-client.js';
import { PitchEngine } from './pitch-engine.js';

const PIN_KEY = 'karaoke_pin';
const videoEl = document.getElementById('karaoke-video');

const pinOverlay = document.getElementById('pin-overlay');
const pinForm = document.getElementById('pin-form');
const pinInput = document.getElementById('pin-input');
const pinError = document.getElementById('pin-error');

const unlockOverlay = document.getElementById('tv-unlock');
const btnUnlock = document.getElementById('btn-unlock');
const unlockQrImg = document.getElementById('unlock-qr-img');
const unlockPin = document.getElementById('unlock-pin');
const unlockUrl = document.getElementById('unlock-url');

const idleSection = document.getElementById('tv-idle');
const idlePin = document.getElementById('idle-pin');
const idleConnDot = document.getElementById('idle-conn-dot');
const idleConnText = document.getElementById('idle-conn-text');
const idleTunnelPill = document.getElementById('idle-tunnel-pill');
const idleRemoteCount = document.getElementById('idle-remote-count');
const idleQrImg = document.getElementById('idle-qr-img');

const loadingSection = document.getElementById('tv-loading');
const loadingBg = document.getElementById('loading-bg');
const loadingTitle = document.getElementById('loading-title');
const loadingSubtitle = document.getElementById('loading-subtitle');
const loadingBar = document.getElementById('loading-bar');
const btnLoadingSkip = document.getElementById('btn-loading-skip');

const topHud = document.getElementById('tv-top-hud');
const hudPlayState = document.getElementById('hud-play-state');
const hudTitle = document.getElementById('hud-title');
const keyBadge = document.getElementById('key-badge');
const btnToggleQr = document.getElementById('btn-toggle-qr');
const btnFullscreen = document.getElementById('btn-fullscreen');

const nextTicker = document.getElementById('tv-next-ticker');
const nextText = document.getElementById('tv-next-text');
const qrCorner = document.getElementById('tv-qr-corner');
const cornerQrImg = document.getElementById('corner-qr-img');
const cornerPin = document.getElementById('corner-pin');
const centerToast = document.getElementById('tv-center-toast');

const pitchEngine = new PitchEngine();
let currentPin = '';
let wsClient = null;
let unlocked = false;
let lastState = null;
let loadedQueueId = null;
let lastPitch = 0;
let lastQrUrl = '';
let hudFadeTimer = null;
let toastTimer = null;
let timeReportTimer = null;

window.__karaokeTv = {
  pitchEngine,
  getState: () => lastState,
  getLoadedQueueId: () => loadedQueueId,
};

function formatKey(semitones) {
  if (semitones > 0) return `+${semitones}`;
  return String(semitones);
}

function showCenterToast(title, subtitle = '', duration = 1800) {
  centerToast.innerHTML = '';
  const main = document.createTextNode(title);
  centerToast.appendChild(main);
  if (subtitle) {
    const sub = document.createElement('small');
    sub.textContent = subtitle;
    centerToast.appendChild(sub);
  }
  centerToast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    centerToast.classList.remove('show');
  }, duration);
}

function wakeHud() {
  topHud.classList.remove('faded');
  nextTicker.classList.remove('faded');
  if (hudFadeTimer) clearTimeout(hudFadeTimer);
  if (lastState?.currentSong && lastState.playback.isPlaying && lastState.currentSong.mediaStatus === 'ready') {
    hudFadeTimer = setTimeout(() => {
      topHud.classList.add('faded');
      nextTicker.classList.add('faded');
    }, 4500);
  }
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

async function refreshQr(targetUrl) {
  if (!currentPin || (targetUrl && targetUrl === lastQrUrl)) return;
  try {
    const res = await fetch(`/api/qr?target=remote&pin=${encodeURIComponent(currentPin)}`);
    if (!res.ok) return;
    const data = await res.json();
    lastQrUrl = targetUrl || data.url;
    idleQrImg.src = data.dataUrl;
    cornerQrImg.src = data.dataUrl;
    unlockQrImg.src = data.dataUrl;
    unlockUrl.textContent = data.url;
  } catch {
    // Retry on next state update
  }
}

function applyPlaybackState(state) {
  const song = state.currentSong;
  const pb = state.playback;

  // Pins & URLs
  idlePin.textContent = state.roomPin;
  cornerPin.textContent = state.roomPin;
  unlockPin.textContent = state.roomPin;
  idleRemoteCount.textContent = String(state.remoteCount || 0);
  idleTunnelPill.classList.toggle('hidden', !state.tunnelUrl);
  qrCorner.classList.toggle('hidden', !state.tv.showQr);

  if (state.remoteJoinUrl && state.remoteJoinUrl !== lastQrUrl) {
    refreshQr(state.remoteJoinUrl);
  }

  // Key badge & toast on change
  const keyText = `Key: ${formatKey(pb.pitchSemitones)}`;
  keyBadge.textContent = keyText;
  keyBadge.classList.toggle('shifted', pb.pitchSemitones !== 0);

  if (pb.pitchSemitones !== lastPitch) {
    if (song) {
      if (pb.pitchSemitones === 0) {
        showCenterToast('🎹 คีย์ต้นฉบับ', 'Key: 0');
      } else {
        showCenterToast(`🎹 คีย์ ${formatKey(pb.pitchSemitones)}`, pb.pitchSemitones > 0 ? 'สูงขึ้น' : 'ต่ำลง');
      }
      wakeHud();
    }
    lastPitch = pb.pitchSemitones;
  }

  pitchEngine.setPitchSemitones(pb.pitchSemitones);
  pitchEngine.setVolume(pb.volume, pb.isMuted);

  // Next up ticker
  if (state.queue.length > 0) {
    nextText.textContent = state.queue.slice(0, 3).map((q, i) => `${i + 1}. ${q.title}`).join('   •   ');
    nextTicker.classList.remove('hidden');
  } else {
    nextTicker.classList.add('hidden');
  }

  // No active song -> idle lounge
  if (!song) {
    if (loadedQueueId !== null) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
      loadedQueueId = null;
    }
    idleSection.classList.remove('hidden');
    loadingSection.classList.add('hidden');
    hudTitle.textContent = 'รอเลือกเพลง';
    hudPlayState.textContent = '🎤 พร้อมใช้งาน';
    topHud.classList.remove('faded');
    return;
  }

  idleSection.classList.add('hidden');
  hudTitle.textContent = song.title;

  if (song.mediaStatus === 'ready') {
    loadingSection.classList.add('hidden');

    if (loadedQueueId !== song.queueId) {
      loadedQueueId = song.queueId;
      videoEl.src = `/api/media/${encodeURIComponent(song.videoId)}?pin=${encodeURIComponent(currentPin)}`;
      videoEl.load();
      wakeHud();
      showCenterToast('🎵 เพลงใหม่', song.title.slice(0, 42), 2200);
    }

    if (unlocked) {
      if (pb.isPlaying) {
        hudPlayState.textContent = '🎵 กำลังเล่น';
        pitchEngine.resume();
        if (videoEl.paused) {
          videoEl.play().catch((err) => {
            console.warn('[TV] play() blocked:', err);
          });
        }
      } else {
        hudPlayState.textContent = '⏸ หยุดชั่วคราว';
        if (!videoEl.paused) {
          videoEl.pause();
        }
        topHud.classList.remove('faded');
        nextTicker.classList.remove('faded');
      }
    }
  } else {
    // Downloading, pending, or error
    if (loadedQueueId !== null && loadedQueueId !== song.queueId) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      loadedQueueId = null;
    }
    loadingSection.classList.remove('hidden');
    loadingTitle.textContent = song.title;
    if (song.thumbnail) {
      loadingBg.style.backgroundImage = `url("${song.thumbnail}")`;
    }
    if (song.mediaStatus === 'error') {
      hudPlayState.textContent = '⚠️ โหลดไม่สำเร็จ';
      loadingSubtitle.textContent = `ไม่สามารถเปิดเพลงนี้ได้: ${song.mediaError || 'ลองข้ามเพลงถัดไป'}`;
      loadingBar.style.width = '0%';
    } else {
      const pct = Math.max(2, song.mediaProgress || 0);
      hudPlayState.textContent = '⏬ กำลังเตรียม';
      loadingSubtitle.textContent = `กำลังดึงวิดีโอจาก YouTube... ${song.mediaProgress || 0}%`;
      loadingBar.style.width = `${pct}%`;
    }
    topHud.classList.remove('faded');
  }
}

function startSession(pin) {
  currentPin = pin;
  sessionStorage.setItem(PIN_KEY, pin);
  pinOverlay.classList.add('hidden');
  unlockOverlay.classList.remove('hidden');
  refreshQr('');

  wsClient = new WsClient({
    role: 'tv',
    pin,
    onStatus: (status) => {
      idleConnDot.className = 'status-dot';
      if (status === 'connected') {
        idleConnDot.classList.add(lastState?.tunnelUrl ? 'tunnel' : 'online');
        idleConnText.textContent = 'เชื่อมต่อแล้ว';
        if (unlocked) wsClient.send({ type: 'TV_READY' });
      } else if (status === 'reconnecting' || status === 'connecting') {
        idleConnText.textContent = 'กำลังเชื่อมต่อใหม่...';
      } else {
        idleConnDot.classList.add('offline');
        idleConnText.textContent = 'ขาดการเชื่อมต่อ';
      }
    },
    onAuthError: () => {
      sessionStorage.removeItem(PIN_KEY);
      unlockOverlay.classList.add('hidden');
      pinOverlay.classList.remove('hidden');
      pinError.textContent = 'รหัสห้องไม่ถูกต้อง';
    },
    onMessage: (msg) => {
      if (msg.type === 'STATE') {
        const prevPlaying = lastState?.playback?.isPlaying;
        const prevSongId = lastState?.currentSong?.queueId;
        lastState = msg.payload;
        applyPlaybackState(lastState);

        if (unlocked && prevSongId && lastState.currentSong?.queueId === prevSongId && prevPlaying !== lastState.playback.isPlaying) {
          showCenterToast(lastState.playback.isPlaying ? '▶️ เล่นต่อ' : '⏸ หยุดชั่วคราว', '', 1100);
        }
        if (lastState.tunnelUrl) {
          idleConnDot.className = 'status-dot tunnel';
        }
      } else if (msg.type === 'SEEK' && Number.isFinite(msg.seconds)) {
        if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
          videoEl.currentTime = Math.min(videoEl.duration, Math.max(0, msg.seconds));
        } else {
          videoEl.currentTime = Math.max(0, msg.seconds);
        }
      }
    },
  });
  wsClient.connect();
}

// 1-Click Unlock Audio & PitchEngine
btnUnlock.addEventListener('click', async () => {
  const mode = await pitchEngine.init(videoEl);
  unlocked = true;
  unlockOverlay.classList.add('hidden');
  wsClient?.send({ type: 'TV_READY' });
  showCenterToast(
    mode === 'worklet' ? '🎤 พร้อมร้อง! (AudioWorklet)' : mode === 'script-processor' ? '🎤 พร้อมร้อง!' : '🎤 พร้อมร้อง (เสียงปกติ)',
    mode === 'bypass' ? 'เบราว์เซอร์นี้ไม่รองรับเปลี่ยนคีย์' : 'รอคำสั่งจากมือถือได้เลย',
    2000,
  );

  if (lastState) {
    applyPlaybackState(lastState);
  }

  if (!timeReportTimer) {
    timeReportTimer = setInterval(() => {
      if (lastState?.currentSong && !videoEl.paused && Number.isFinite(videoEl.currentTime)) {
        wsClient?.send({
          type: 'TV_TIME_UPDATE',
          currentTime: videoEl.currentTime,
          duration: Number.isFinite(videoEl.duration) ? videoEl.duration : 0,
        });
      }
    }, 1000);
  }
});

videoEl.addEventListener('ended', () => {
  if (lastState?.currentSong) {
    wsClient?.send({ type: 'TV_SONG_ENDED', queueId: lastState.currentSong.queueId });
  }
});

videoEl.addEventListener('mousemove', wakeHud);
window.addEventListener('mousemove', wakeHud);

btnLoadingSkip.addEventListener('click', () => {
  wsClient?.send({ type: 'SKIP' });
});

btnToggleQr.addEventListener('click', () => {
  wsClient?.send({ type: 'TOGGLE_TV_QR' });
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

window.addEventListener('keydown', (event) => {
  if (!unlocked) return;
  if (event.target instanceof HTMLInputElement) return;
  const key = event.key.toLowerCase();
  if (key === 'f') {
    btnFullscreen.click();
  } else if (key === 'q') {
    btnToggleQr.click();
  } else if (event.code === 'Space') {
    event.preventDefault();
    wsClient?.send({ type: 'TOGGLE_PLAY' });
  } else if (event.key === 'ArrowRight') {
    wsClient?.send({ type: 'SKIP' });
  } else if (event.key === 'ArrowUp') {
    wsClient?.send({ type: 'STEP_PITCH', delta: 1 });
  } else if (event.key === 'ArrowDown') {
    wsClient?.send({ type: 'STEP_PITCH', delta: -1 });
  }
});

pinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const candidate = pinInput.value.trim();
  if (!candidate) return;
  const ok = await verifyPin(candidate);
  if (ok) {
    pinError.textContent = '';
    startSession(candidate);
  } else {
    pinError.textContent = 'รหัสห้องไม่ถูกต้อง ลองใหม่อีกครั้ง';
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
