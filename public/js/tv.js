import {
  watchAuthState,
  signInWithGoogle,
  createRoom,
  joinRoom,
  subscribeRoom,
  subscribeQueue,
  advanceRoomSong,
  updateRoomPlayback,
  authFetch,
  isValidRoomId,
} from './firebase-client.js';

const idleSection = document.getElementById('tv-idle');
const idleRoomCode = document.getElementById('idle-room-code');
const idleConnDot = document.getElementById('idle-conn-dot');
const idleConnText = document.getElementById('idle-conn-text');
const idleBridgePill = document.getElementById('idle-bridge-pill');
const idleQrImg = document.getElementById('idle-qr-img');
const idleQrPlaceholder = document.getElementById('idle-qr-placeholder');
const btnIdleStart = document.getElementById('btn-idle-start');
const btnIdleBridge = document.getElementById('btn-idle-bridge');
const idleAuthFallback = document.getElementById('idle-auth-fallback');

const unlockOverlay = document.getElementById('tv-unlock');
const unlockDesc = document.getElementById('unlock-desc');
const btnUnlock = document.getElementById('btn-unlock');
const unlockRoomCode = document.getElementById('unlock-room-code');
const unlockAuthFallback = document.getElementById('unlock-auth-fallback');
const btnUnlockBridge = document.getElementById('btn-unlock-bridge');

const errorSection = document.getElementById('tv-error');
const errorTitle = document.getElementById('error-title');
const errorSubtitle = document.getElementById('error-subtitle');
const btnErrorSkip = document.getElementById('btn-error-skip');
const btnErrorOpenYt = document.getElementById('btn-error-open-yt');

const topHud = document.getElementById('tv-top-hud');
const hudPlayState = document.getElementById('hud-play-state');
const hudTitle = document.getElementById('hud-title');
const keyBadge = document.getElementById('key-badge');
const btnPitchBridge = document.getElementById('btn-pitch-bridge');
const btnToggleQr = document.getElementById('btn-toggle-qr');
const btnFullscreen = document.getElementById('btn-fullscreen');
const bridgeBanner = document.getElementById('tv-bridge-banner');
const bridgeBannerText = document.getElementById('bridge-banner-text');
const btnBannerBridge = document.getElementById('btn-banner-bridge');
const bannerBridgeLink = document.getElementById('banner-bridge-link');

const nextTicker = document.getElementById('tv-next-ticker');
const nextText = document.getElementById('tv-next-text');
const qrCorner = document.getElementById('tv-qr-corner');
const cornerQrImg = document.getElementById('corner-qr-img');
const cornerRoomCode = document.getElementById('corner-room-code');
const centerToast = document.getElementById('tv-center-toast');

const supportsTabAudioCapture = Boolean(navigator.mediaDevices?.getDisplayMedia)
  && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  && (/Chrome|Edg|Chromium/i.test(navigator.userAgent));

const params = new URLSearchParams(window.location.search);
let roomId = (params.get('room') || '').trim().toUpperCase();
let currentUser = null;
let roomData = null;
let queuedSongs = [];
let roomUnsub = null;
let queueUnsub = null;
let bridgeChannel = null;
let bridgeMonitorTimer = null;
let localBridgeLastSeen = 0;
let unlockedAt = 0;
let staleResetCooldownUntil = 0;
let unlocked = false;
let ytPlayer = null;
let ytReady = false;
let ytReadyResolvers = [];
let loadedQueueId = null;
let lastSeekSeq = 0;
let lastPitch = 0;
let qrLoadedForRoom = '';
let hudFadeTimer = null;
let toastTimer = null;

// YouTube IFrame API hook
function waitForYtReady() {
  if (ytReady && ytPlayer) return Promise.resolve(ytPlayer);
  return new Promise((resolve) => {
    ytReadyResolvers.push(resolve);
  });
}

function createYtPlayer() {
  if (ytPlayer || !window.YT?.Player) return;
  ytPlayer = new window.YT.Player('yt-player', {
    width: '100%',
    height: '100%',
    playerVars: {
      autoplay: 1,
      controls: 1,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
    },
    events: {
      onReady: () => {
        ytReady = true;
        while (ytReadyResolvers.length > 0) {
          ytReadyResolvers.shift()(ytPlayer);
        }
        if (roomData && unlocked) applyRoomState(roomData);
      },
      onStateChange: (event) => {
        if (event.data === window.YT.PlayerState.ENDED && roomData?.currentSong) {
          advanceRoomSong(roomId, roomData.currentSong.queueId).catch(() => {});
        }
      },
      onError: (event) => {
        const song = roomData?.currentSong;
        if (!song) return;
        const code = event.data;
        if (code === 101 || code === 150) {
          errorTitle.textContent = 'คลิปนี้ปิดการเล่นนอก YouTube';
          errorSubtitle.textContent = `“${song.title}” ไม่อนุญาตให้ฝังบนเว็บ — กดข้ามเพลง หรือลองค้นหาเวอร์ชันคาราโอเกะอื่นจากมือถือ`;
        } else {
          errorTitle.textContent = 'ไม่สามารถเล่นคลิปนี้ได้';
          errorSubtitle.textContent = `เกิดข้อผิดพลาดจาก YouTube (รหัส ${code}) — กดข้ามเพลงได้เลย`;
        }
        btnErrorOpenYt.href = `https://www.youtube.com/watch?v=${encodeURIComponent(song.videoId)}`;
        errorSection.classList.remove('hidden');
        topHud.classList.remove('faded');
      },
    },
  });
}

const prevReady = window.onYouTubeIframeAPIReady;
window.onYouTubeIframeAPIReady = () => {
  prevReady?.();
  createYtPlayer();
};
if (window.YT?.Player) createYtPlayer();

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function showCenterToast(title, subtitle = '', duration = 1800) {
  centerToast.innerHTML = '';
  centerToast.appendChild(document.createTextNode(title));
  if (subtitle) {
    const sub = document.createElement('small');
    sub.textContent = subtitle;
    centerToast.appendChild(sub);
  }
  centerToast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => centerToast.classList.remove('show'), duration);
}

function wakeHud() {
  topHud.classList.remove('faded');
  nextTicker.classList.remove('faded');
  if (hudFadeTimer) clearTimeout(hudFadeTimer);
  if (roomData?.currentSong && roomData.playback?.isPlaying) {
    hudFadeTimer = setTimeout(() => {
      topHud.classList.add('faded');
      nextTicker.classList.add('faded');
    }, 4500);
  }
}

async function fetchQrForRoom(id) {
  if (!id || qrLoadedForRoom === id || !currentUser) return;
  try {
    const res = await authFetch(`/api/qr?target=remote&roomId=${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const data = await res.json();
    qrLoadedForRoom = id;
    idleQrImg.src = data.dataUrl;
    idleQrImg.classList.remove('hidden');
    idleQrPlaceholder.classList.add('hidden');
    cornerQrImg.src = data.dataUrl;
  } catch {
    // Will retry on next room update
  }
}

function openPitchBridgePopup() {
  if (!isValidRoomId(roomId)) {
    showCenterToast('ยังไม่มีห้อง', 'กดเริ่มเปิดจอทีวีก่อนนะครับ');
    return;
  }
  const bridgeUrl = `/pitch-bridge?room=${encodeURIComponent(roomId)}`;
  bannerBridgeLink.href = bridgeUrl;
  const win = window.open(bridgeUrl, 'karaokePitchBridge');
  if (!win) {
    bannerBridgeLink.classList.remove('hidden');
    bridgeBanner.classList.remove('hidden');
    bridgeBannerText.textContent = 'เบราว์เซอร์บล็อกการเปิดแท็บใหม่ — กดปุ่มลิงก์นี้เพื่อเปิดหน้าเชื่อมเสียง';
    btnBannerBridge.classList.add('hidden');
    showCenterToast('เปิดแท็บถูกบล็อก', 'กดปุ่ม "เปิดหน้าเชื่อมเสียง" บนแถบแจ้งเตือน');
  } else {
    bannerBridgeLink.classList.add('hidden');
    win.focus?.();
  }
}

function updateBridgeBanner(song, pitch, effectiveBridgeActive) {
  const shouldShow = unlocked && Boolean(song) && pitch !== 0 && !effectiveBridgeActive;
  if (!shouldShow) {
    // Keep banner visible only if fallback link is active because popup was blocked
    if (bannerBridgeLink.classList.contains('hidden')) {
      bridgeBanner.classList.add('hidden');
    }
    return;
  }
  bridgeBanner.classList.remove('hidden');
  if (supportsTabAudioCapture) {
    bridgeBannerText.textContent = `⚠️ มือถือตั้งคีย์ ${formatKey(pitch)} — กดเชื่อมเสียง 1 ครั้งเพื่อให้ดนตรีเปลี่ยนคีย์สด`;
    btnBannerBridge.classList.toggle('hidden', !bannerBridgeLink.classList.contains('hidden'));
  } else {
    bridgeBannerText.textContent = `ℹ️ เบราว์เซอร์นี้ไม่รองรับเปลี่ยนคีย์สด — เปิดจอทีวีใน Chrome บนคอม หรือกดค้นหาคลิปคีย์ ${formatKey(pitch)} บนมือถือ`;
    btnBannerBridge.classList.add('hidden');
    bannerBridgeLink.classList.add('hidden');
  }
}

function applyRoomState(state) {
  if (!state) return;
  const song = state.currentSong || null;
  const pb = state.playback || {};
  const pitch = Number(pb.pitchSemitones) || 0;
  const volume = Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85;
  const isMuted = Boolean(pb.isMuted);
  const bridgeActive = Boolean(pb.pitchBridgeActive);
  const effectiveBridgeActive = bridgeActive || (localBridgeLastSeen > 0 && Date.now() - localBridgeLastSeen < 6500);

  if (bridgeChannel) {
    try {
      bridgeChannel.postMessage({
        type: 'tv-playback',
        pitchSemitones: pitch,
        volume,
        isMuted,
      });
    } catch {
      // Ignore closed channel
    }
  }

  idleRoomCode.textContent = state.roomId;
  cornerRoomCode.textContent = state.roomId;
  unlockRoomCode.textContent = state.roomId;
  idleConnDot.className = 'status-dot online';
  idleConnText.textContent = 'พร้อมรับคำสั่ง';
  idleBridgePill.classList.toggle('hidden', !effectiveBridgeActive);
  btnPitchBridge.textContent = effectiveBridgeActive ? '🎹 เปลี่ยนคีย์สด: เปิดอยู่' : '🎹 เปิดเปลี่ยนคีย์สด';
  btnPitchBridge.style.borderColor = effectiveBridgeActive ? 'var(--accent-cyan)' : '';
  btnPitchBridge.style.color = effectiveBridgeActive ? 'var(--accent-cyan)' : '';

  if (qrLoadedForRoom !== state.roomId) {
    fetchQrForRoom(state.roomId);
  }

  qrCorner.classList.toggle('hidden', pb.showQr === false || !qrLoadedForRoom);

  keyBadge.textContent = `Key: ${formatKey(pitch)}`;
  keyBadge.classList.toggle('shifted', pitch !== 0);
  updateBridgeBanner(song, pitch, effectiveBridgeActive);

  if (pitch !== lastPitch) {
    if (song) {
      if (pitch === 0) {
        showCenterToast('🎹 คีย์ต้นฉบับ', 'Key: 0');
      } else {
        showCenterToast(
          `🎹 คีย์ ${formatKey(pitch)}`,
          effectiveBridgeActive ? 'ปรับเสียงสดแล้ว' : 'กด "เปิดเปลี่ยนคีย์สด" ด้านบนเพื่อเปลี่ยนคีย์จริง',
          effectiveBridgeActive ? 1800 : 2800,
        );
      }
      wakeHud();
    }
    lastPitch = pitch;
  }

  // Next ticker
  if (queuedSongs.length > 0) {
    nextText.textContent = queuedSongs.slice(0, 3).map((q, i) => `${i + 1}. ${q.title}`).join('   •   ');
    nextTicker.classList.remove('hidden');
  } else {
    nextTicker.classList.add('hidden');
  }

  if (!song) {
    if (loadedQueueId !== null && ytReady && ytPlayer) {
      ytPlayer.stopVideo?.();
      loadedQueueId = null;
    }
    errorSection.classList.add('hidden');
    idleSection.classList.remove('hidden');
    hudTitle.textContent = 'รอเลือกเพลง';
    hudPlayState.textContent = '🎤 พร้อมใช้งาน';
    topHud.classList.remove('faded');
    return;
  }

  idleSection.classList.add('hidden');
  hudTitle.textContent = song.title;

  if (!unlocked || !ytReady || !ytPlayer) return;

  if (loadedQueueId !== song.queueId) {
    loadedQueueId = song.queueId;
    errorSection.classList.add('hidden');
    ytPlayer.loadVideoById({ videoId: song.videoId, startSeconds: 0 });
    lastSeekSeq = Number(pb.seekSeq) || 0;
    wakeHud();
    showCenterToast('🎵 เพลงใหม่', song.title.slice(0, 42), 2000);
  } else if (Number(pb.seekSeq) > lastSeekSeq) {
    lastSeekSeq = Number(pb.seekSeq);
    ytPlayer.seekTo?.(Number(pb.seekTarget) || 0, true);
  }

  // Volume: keep TV player full level when Pitch Bridge owns final output gain
  if (bridgeActive) {
    ytPlayer.unMute?.();
    ytPlayer.setVolume?.(100);
  } else {
    if (pb.isMuted) ytPlayer.mute?.();
    else ytPlayer.unMute?.();
    ytPlayer.setVolume?.(Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85);
  }

  if (pb.isPlaying) {
    hudPlayState.textContent = '🎵 กำลังเล่น';
    const st = ytPlayer.getPlayerState?.();
    if (st !== window.YT?.PlayerState?.PLAYING && st !== window.YT?.PlayerState?.BUFFERING) {
      ytPlayer.playVideo?.();
    }
  } else {
    hudPlayState.textContent = '⏸ หยุดชั่วคราว';
    ytPlayer.pauseVideo?.();
    topHud.classList.remove('faded');
    nextTicker.classList.remove('faded');
  }
}

function setupBridgeMonitor(id) {
  bridgeChannel?.close();
  bridgeChannel = null;
  if (bridgeMonitorTimer) {
    clearInterval(bridgeMonitorTimer);
    bridgeMonitorTimer = null;
  }
  localBridgeLastSeen = 0;
  if (typeof BroadcastChannel === 'undefined') return;

  bridgeChannel = new BroadcastChannel(`karaoketube-bridge-${id}`);
  bridgeChannel.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'bridge-started') {
      localBridgeLastSeen = Date.now();
      showCenterToast('✅ เชื่อมเปลี่ยนคีย์สดแล้ว!', 'ปรับคีย์จากมือถือได้ทันที', 2400);
      if (roomData) applyRoomState(roomData);
    } else if (msg.type === 'bridge-heartbeat') {
      localBridgeLastSeen = Date.now();
    } else if (msg.type === 'bridge-stopped') {
      localBridgeLastSeen = 0;
      if (roomData?.playback?.pitchBridgeActive) {
        updateRoomPlayback(roomId, { pitchBridgeActive: false }).catch(() => {});
      }
      showCenterToast('หยุดระบบเปลี่ยนคีย์สดแล้ว', 'กด "เปิดเปลี่ยนคีย์สด" ได้ตลอดเวลา', 2200);
      if (roomData) applyRoomState(roomData);
    }
  });

  bridgeMonitorTimer = setInterval(() => {
    if (!unlocked || !bridgeChannel) return;
    try {
      bridgeChannel.postMessage({ type: 'tv-ping' });
    } catch {
      return;
    }
    const now = Date.now();
    if (
      roomData?.playback?.pitchBridgeActive === true
      && unlockedAt > 0
      && now - unlockedAt > 6000
      && now - localBridgeLastSeen > 6500
      && now >= staleResetCooldownUntil
    ) {
      staleResetCooldownUntil = now + 15000;
      updateRoomPlayback(roomId, { pitchBridgeActive: false }).catch(() => {});
    }
  }, 3000);
}

async function attachRoom(id) {
  roomUnsub?.();
  queueUnsub?.();
  roomId = id;
  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set('room', id);
  window.history.replaceState({}, '', newUrl.toString());

  idleRoomCode.textContent = id;
  cornerRoomCode.textContent = id;
  unlockRoomCode.textContent = id;

  setupBridgeMonitor(id);
  await joinRoom(currentUser, id);
  await fetchQrForRoom(id);

  roomUnsub = await subscribeRoom(id, (data) => {
    roomData = data;
    if (!data) {
      showCenterToast('ไม่พบห้องนี้', 'สร้างห้องใหม่จากหน้าแรกได้ครับ');
      return;
    }
    applyRoomState(data);
  });

  queueUnsub = await subscribeQueue(id, ({ queued }) => {
    queuedSongs = queued;
    if (roomData) applyRoomState(roomData);
  });
}

async function handleStartOrUnlock(fallbackEl) {
  try {
    if (!currentUser) {
      const user = await signInWithGoogle(fallbackEl);
      if (!user) return;
      currentUser = user;
    }
    if (!isValidRoomId(roomId)) {
      roomId = await createRoom(currentUser, 'ห้องคาราโอเกะ');
    }
    unlocked = true;
    unlockedAt = Date.now();
    unlockOverlay.classList.add('hidden');
    btnIdleStart.classList.add('hidden');
    await attachRoom(roomId);
    await waitForYtReady();
    if (roomData) applyRoomState(roomData);
    showCenterToast('🎤 พร้อมร้องแล้ว!', 'สแกน QR Code จากมือถือเพื่อสั่งเพลง', 2000);
  } catch {
    showCenterToast('เริ่มใช้งานไม่สำเร็จ', 'ลองเข้าสู่ระบบด้วย Google อีกครั้ง');
  }
}

btnIdleStart.addEventListener('click', () => handleStartOrUnlock(idleAuthFallback));
btnUnlock.addEventListener('click', () => handleStartOrUnlock(unlockAuthFallback));
btnIdleBridge.addEventListener('click', openPitchBridgePopup);
btnUnlockBridge.addEventListener('click', openPitchBridgePopup);
btnPitchBridge.addEventListener('click', openPitchBridgePopup);
btnBannerBridge.addEventListener('click', openPitchBridgePopup);

btnErrorSkip.addEventListener('click', () => {
  if (isValidRoomId(roomId)) advanceRoomSong(roomId).catch(() => {});
});

btnToggleQr.addEventListener('click', () => {
  if (roomData && isValidRoomId(roomId)) {
    updateRoomPlayback(roomId, { showQr: roomData.playback?.showQr === false }).catch(() => {});
  }
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

window.addEventListener('mousemove', wakeHud);
window.addEventListener('keydown', (event) => {
  if (!unlocked || !roomData || !isValidRoomId(roomId)) return;
  const key = event.key.toLowerCase();
  if (key === 'f') btnFullscreen.click();
  else if (key === 'q') btnToggleQr.click();
  else if (event.code === 'Space') {
    event.preventDefault();
    updateRoomPlayback(roomId, { isPlaying: !roomData.playback?.isPlaying }).catch(() => {});
  } else if (event.key === 'ArrowRight') {
    advanceRoomSong(roomId).catch(() => {});
  } else if (event.key === 'ArrowUp') {
    updateRoomPlayback(roomId, { pitchSemitones: (roomData.playback?.pitchSemitones || 0) + 1 }).catch(() => {});
  } else if (event.key === 'ArrowDown') {
    updateRoomPlayback(roomId, { pitchSemitones: (roomData.playback?.pitchSemitones || 0) - 1 }).catch(() => {});
  }
});

watchAuthState(async (user) => {
  currentUser = user;
  if (!user) {
    roomUnsub?.();
    queueUnsub?.();
    roomUnsub = null;
    queueUnsub = null;
    if (isValidRoomId(roomId)) {
      unlockRoomCode.textContent = roomId;
      unlockDesc.textContent = 'เข้าสู่ระบบด้วย Google และกดเริ่ม 1 ครั้งเพื่อเปิดเสียง YouTube';
      unlockOverlay.classList.remove('hidden');
    }
    return;
  }

  if (isValidRoomId(roomId)) {
    unlockRoomCode.textContent = roomId;
    if (!unlocked) {
      unlockDesc.textContent = 'คลิกปุ่มด้านล่าง 1 ครั้งเพื่อปลดล็อกเสียงและเริ่มรับคำสั่งจากมือถือ';
      unlockOverlay.classList.remove('hidden');
    }
    await fetchQrForRoom(roomId);
  }
});
