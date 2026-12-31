import {
  watchAuthState,
  signInWithGoogle,
  createRoom,
  joinRoom,
  subscribeRoom,
  subscribeQueue,
  addSongToRoom,
  removeQueueSong,
  advanceRoomSong,
  updateRoomPlayback,
  syncTvPlaybackClock,
  authFetch,
  isValidRoomId,
  extractRoomIdFromLocation,
} from './firebase-client.js';

const SVG_SEARCH_SM = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const SVG_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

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
const btnMobileSwitch = document.getElementById('btn-mobile-switch');
const unlockRoomCode = document.getElementById('unlock-room-code');
const unlockQrImg = document.getElementById('unlock-qr-img');
const unlockQrPlaceholder = document.getElementById('unlock-qr-placeholder');
const unlockAuthFallback = document.getElementById('unlock-auth-fallback');

const errorSection = document.getElementById('tv-error');
const errorTitle = document.getElementById('error-title');
const errorSubtitle = document.getElementById('error-subtitle');
const btnErrorSkip = document.getElementById('btn-error-skip');
const btnErrorOpenYt = document.getElementById('btn-error-open-yt');

const topHud = document.getElementById('tv-top-hud');
const hudPlayDot = document.getElementById('hud-play-dot');
const hudTitle = document.getElementById('hud-title');
const btnTvSearch = document.getElementById('btn-tv-search');
const btnTvQueue = document.getElementById('btn-tv-queue');
const tvQueueBadge = document.getElementById('tv-queue-badge');
const btnKeyMenu = document.getElementById('btn-key-menu');
const keyLiveDot = document.getElementById('key-live-dot');
const keyBadgeText = document.getElementById('key-badge-text');
const btnToggleQr = document.getElementById('btn-toggle-qr');
const btnFullscreen = document.getElementById('btn-fullscreen');

const keyPopover = document.getElementById('tv-key-popover');
const popoverKeySection = document.getElementById('popover-key-section');
const btnTvKeyReset = document.getElementById('btn-tv-key-reset');
const btnTvKeyDown = document.getElementById('btn-tv-key-down');
const btnTvKeyUp = document.getElementById('btn-tv-key-up');
const tvKeyReadout = document.getElementById('tv-key-readout');
const presetButtons = [...document.querySelectorAll('.key-preset-btn')];
const popoverBridgeDot = document.getElementById('popover-bridge-dot');
const popoverBridgeStatus = document.getElementById('popover-bridge-status');
const btnModeExt = document.getElementById('btn-mode-ext');
const btnModeShare = document.getElementById('btn-mode-share');
const popoverGestureHint = document.getElementById('popover-gesture-hint');
const popoverBridgeLink = document.getElementById('popover-bridge-link');

const tvSearchPopover = document.getElementById('tv-search-popover');
const btnTvSearchClose = document.getElementById('btn-tv-search-close');
const tvSearchForm = document.getElementById('tv-search-form');
const tvSearchInput = document.getElementById('tv-search-input');
const btnTvSearchSubmit = document.getElementById('btn-tv-search-submit');
const tvSuggestList = document.getElementById('tv-suggest-list');
const tvSearchResults = document.getElementById('tv-search-results');

const tvQueuePopover = document.getElementById('tv-queue-popover');
const tvQueueCountLabel = document.getElementById('tv-queue-count-label');
const btnTvQueueClose = document.getElementById('btn-tv-queue-close');
const tvQueueNow = document.getElementById('tv-queue-now');
const tvQueueList = document.getElementById('tv-queue-list');

const bridgePill = document.getElementById('tv-bridge-pill');
const bridgePillText = document.getElementById('bridge-pill-text');
const btnPillExt = document.getElementById('btn-pill-ext');
const btnPillShare = document.getElementById('btn-pill-share');
const pillBridgeLink = document.getElementById('pill-bridge-link');

const extModal = document.getElementById('tv-ext-modal');
const btnExtUseShare = document.getElementById('btn-ext-use-share');
const btnExtModalClose = document.getElementById('btn-ext-modal-close');
const btnCopyExtUrl = document.getElementById('btn-copy-ext-url');

const tvUpNext = document.getElementById('tv-up-next');
const tvUpNextThumb = document.getElementById('tv-up-next-thumb');
const tvUpNextEta = document.getElementById('tv-up-next-eta');
const tvUpNextTitle = document.getElementById('tv-up-next-title');
const tvUpNextSub = document.getElementById('tv-up-next-sub');
const nextTicker = document.getElementById('tv-next-ticker');
const nextText = document.getElementById('tv-next-text');
const qrCorner = document.getElementById('tv-qr-corner');
const cornerQrImg = document.getElementById('corner-qr-img');
const cornerRoomCode = document.getElementById('corner-room-code');
const centerToast = document.getElementById('tv-center-toast');
const tvTypeCatcher = document.getElementById('tv-type-catcher');

const isMobileClient = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
const supportsTabAudioCapture = Boolean(navigator.mediaDevices?.getDisplayMedia)
  && !isMobileClient
  && (/Chrome|Edg|Chromium/i.test(navigator.userAgent));

let roomId = extractRoomIdFromLocation();
if (isValidRoomId(roomId) && window.location.pathname !== `/t/${roomId}`) {
  window.history.replaceState({}, '', `/t/${encodeURIComponent(roomId)}`);
}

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
let popoverOpen = false;
let searchPopoverOpen = false;
let queuePopoverOpen = false;
let tvSuggestTimer = null;
let tvLiveSearchTimer = null;
let tvSuggestAbort = null;
let tvSearchAbort = null;
let tvSuggestSeq = 0;
let tvSearchSeq = 0;
let tvLastSearchedQuery = '';
let upNextVisible = false;
const UP_NEXT_THRESHOLD_SEC = 20;
let ytPlayer = null;
let ytReady = false;
let ytReadyResolvers = [];
let loadedQueueId = null;
let endedQueueId = null;
let advancingQueueId = null;
let lastSeekSeq = 0;
let lastPitch = 0;
let lastYtVolume = null;
let lastYtMuted = null;
let lastYtPlaying = null;
let lastBroadcastKey = '';
let lastExtSentKey = '';
let qrLoadedForRoom = '';
let hudFadeTimer = null;
let toastTimer = null;

// Extension vs Tab Share mode state
let extensionDetected = Boolean(document.documentElement?.dataset?.ktExtension);
let extensionHooked = false;
let extensionNeedsGesture = false;
let preferredAudioMode = 'auto'; // 'auto' | 'extension' | 'share'

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function clampPitch(n) {
  return Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
}

function isTabShareActive() {
  return localBridgeLastSeen > 0 && Date.now() - localBridgeLastSeen < 6500;
}

function isExtensionModeActive() {
  return extensionDetected && preferredAudioMode !== 'share' && !isTabShareActive();
}

function isBridgeEffective() {
  return isExtensionModeActive() || isTabShareActive() || Boolean(roomData?.playback?.pitchBridgeActive);
}

function sendExtensionState(enabled, pitchSemitones) {
  if (!extensionDetected) return;
  const clamped = clampPitch(pitchSemitones);
  const key = `${enabled}:${clamped}`;
  if (key === lastExtSentKey) return;
  lastExtSentKey = key;
  try {
    window.postMessage(
      {
        source: 'karaoketube-page',
        type: 'set-state',
        enabled: Boolean(enabled),
        pitchSemitones: clamped,
      },
      window.location.origin,
    );
  } catch {
    // Ignore postMessage errors
  }
}

function pingExtension() {
  try {
    window.postMessage({ source: 'karaoketube-page', type: 'page-hello' }, window.location.origin);
  } catch {
    // Ignore postMessage errors
  }
}

function syncExtensionDetected() {
  extensionDetected = true;
  if (preferredAudioMode !== 'share' && !isTabShareActive()) {
    const pitch = clampPitch(roomData?.playback?.pitchSemitones);
    sendExtensionState(true, pitch);
    if (unlocked && roomData && isValidRoomId(roomId) && !roomData.playback?.pitchBridgeActive) {
      updateRoomPlayback(roomId, { pitchBridgeActive: true }, roomData.playback).catch(() => {});
    }
  }
  if (roomData) {
    applyRoomState(roomData);
  } else {
    renderKeyControls(0, isBridgeEffective());
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== 'karaoketube-ext') return;

  if (data.type === 'ext-hello') {
    syncExtensionDetected();
  } else if (data.type === 'ext-status') {
    extensionHooked = Boolean(data.hooked);
    extensionNeedsGesture = Boolean(data.needsGesture);
    const pitch = clampPitch(roomData?.playback?.pitchSemitones);
    renderKeyControls(pitch, isBridgeEffective());
  }
});

pingExtension();
setTimeout(pingExtension, 500);
renderKeyControls(0, isBridgeEffective());
armTvKeyboardSearch();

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
          if (clockSyncPlayTimer) {
            clearTimeout(clockSyncPlayTimer);
            clockSyncPlayTimer = null;
          }
          if (clockSyncFollowupTimer) {
            clearTimeout(clockSyncFollowupTimer);
            clockSyncFollowupTimer = null;
          }
          const finishedQueueId = roomData.currentSong.queueId;
          endedQueueId = finishedQueueId;
          lastYtPlaying = false;
          if (queuedSongs.length === 0) {
            ytPlayer?.stopVideo?.();
          }
          if (advancingQueueId === finishedQueueId) {
            updateUpNextBanner();
            return;
          }
          advancingQueueId = finishedQueueId;
          advanceRoomSong(roomId, finishedQueueId, {
            roomSnapshot: roomData,
            nextItem: queuedSongs[0] || null,
          })
            .catch(() => {
              setTimeout(() => {
                if (roomData?.currentSong?.queueId !== finishedQueueId) return;
                advanceRoomSong(roomId, finishedQueueId, {
                  roomSnapshot: roomData,
                  nextItem: queuedSongs[0] || null,
                }).catch(() => {});
              }, 1500);
            })
            .finally(() => {
              if (advancingQueueId === finishedQueueId) {
                advancingQueueId = null;
              }
            });
        } else if (event.data === window.YT.PlayerState.PLAYING) {
          if (clockSyncPlayTimer) clearTimeout(clockSyncPlayTimer);
          if (clockSyncFollowupTimer) clearTimeout(clockSyncFollowupTimer);
          lastClockObservedSec = null;
          clockSyncPlayTimer = setTimeout(() => {
            clockSyncPlayTimer = null;
            reportTvPlaybackClock(true);
          }, 150);
          clockSyncFollowupTimer = setTimeout(() => {
            clockSyncFollowupTimer = null;
            reportTvPlaybackClock(true);
          }, 1200);
        } else if (event.data === window.YT.PlayerState.PAUSED) {
          if (clockSyncPlayTimer) {
            clearTimeout(clockSyncPlayTimer);
            clockSyncPlayTimer = null;
          }
          if (clockSyncFollowupTimer) {
            clearTimeout(clockSyncFollowupTimer);
            clockSyncFollowupTimer = null;
          }
          reportTvPlaybackClock(true);
        }
        updateUpNextBanner();
      },
      onError: (event) => {
        const song = roomData?.currentSong;
        if (!song) return;
        const code = event.data;
        if (code === 101 || code === 150) {
          errorTitle.textContent = 'คลิปนี้ปิดการฝังวิดีโอ';
          errorSubtitle.textContent = `“${song.title}” ข้ามเพลงหรือเลือกเวอร์ชันอื่นจากมือถือ`;
        } else {
          errorTitle.textContent = 'เล่นคลิปนี้ไม่ได้';
          errorSubtitle.textContent = `รหัสข้อผิดพลาด ${code}`;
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

function showCenterToast(title, subtitle = '', duration = 1500) {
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
  if (!popoverOpen && !searchPopoverOpen && !queuePopoverOpen && roomData?.currentSong && roomData.playback?.isPlaying) {
    hudFadeTimer = setTimeout(() => {
      if (popoverOpen || searchPopoverOpen || queuePopoverOpen) return;
      topHud.classList.add('faded');
      nextTicker.classList.add('faded');
    }, 4500);
  }
}

function clearTvSuggestions() {
  if (tvSuggestTimer) {
    clearTimeout(tvSuggestTimer);
    tvSuggestTimer = null;
  }
  tvSuggestAbort?.abort();
  tvSuggestAbort = null;
  tvSuggestSeq++;
  if (tvSuggestList) {
    tvSuggestList.innerHTML = '';
    tvSuggestList.classList.add('hidden');
  }
}

function clearTvSearch({ clearInput = false } = {}) {
  clearTvSuggestions();
  if (tvLiveSearchTimer) {
    clearTimeout(tvLiveSearchTimer);
    tvLiveSearchTimer = null;
  }
  tvSearchAbort?.abort();
  tvSearchAbort = null;
  tvSearchSeq++;
  tvLastSearchedQuery = '';
  if (tvSearchResults) {
    tvSearchResults.innerHTML = '';
    tvSearchResults.classList.add('hidden');
  }
  if (clearInput && tvSearchInput) {
    tvSearchInput.value = '';
  }
}

function renderTvSuggestions(items) {
  if (!tvSuggestList) return;
  tvSuggestList.innerHTML = '';
  if (!items || items.length === 0) {
    tvSuggestList.classList.add('hidden');
    return;
  }
  for (const text of items.slice(0, 3)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tv-suggest-item';
    btn.setAttribute('role', 'option');
    btn.innerHTML = SVG_SEARCH_SM;
    const span = document.createElement('span');
    span.textContent = text;
    btn.appendChild(span);
    btn.addEventListener('click', () => {
      tvSuggestList.querySelectorAll('.tv-suggest-item.active').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      tvSearchInput.value = text;
      if (tvLiveSearchTimer) {
        clearTimeout(tvLiveSearchTimer);
        tvLiveSearchTimer = null;
      }
      runTvSearch(text);
    });
    tvSuggestList.appendChild(btn);
  }
  tvSuggestList.classList.remove('hidden');
}

function renderTvSearchResults(items) {
  if (!tvSearchResults) return;
  tvSearchResults.innerHTML = '';
  tvSearchResults.classList.remove('hidden');
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tv-search-no-karaoke';
    const strong = document.createElement('strong');
    strong.textContent = 'ไม่มีเวอร์ชั่นคาราโอเกะ';
    const sub = document.createElement('span');
    sub.textContent = 'ตรวจสอบทั้ง คาราโอเกะ, Karaoke และ Instrumental แล้วไม่พบ';
    empty.append(strong, sub);
    tvSearchResults.appendChild(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'tv-search-item';

    const img = document.createElement('img');
    img.className = 'tv-search-thumb';
    img.src = item.thumbnail;
    img.alt = '';
    img.loading = 'lazy';

    const meta = document.createElement('div');
    meta.className = 'tv-search-meta';
    const title = document.createElement('div');
    title.className = 'tv-search-title';
    title.textContent = item.title;
    const sub = document.createElement('div');
    sub.className = 'tv-search-sub';
    sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' · ');
    meta.append(title, sub);

    const pill = document.createElement('span');
    pill.className = 'tv-search-add-pill';
    pill.textContent = '+ คิว';

    row.append(img, meta, pill);
    row.addEventListener('click', async () => {
      if (!currentUser || !isValidRoomId(roomId)) {
        showCenterToast('กรุณากดเริ่มใช้งานก่อน', '');
        return;
      }
      row.disabled = true;
      pill.textContent = '...';
      try {
        const { startedImmediately } = await addSongToRoom(
          roomId,
          currentUser,
          item,
          'queue',
          queuedSongs,
          roomData?.currentSong,
          roomData,
        );
        clearTvSearch({ clearInput: true });
        setSearchPopoverOpen(false);
        showCenterToast(
          startedImmediately ? 'กำลังเปิดเพลง' : 'เพิ่มเข้าคิวแล้ว',
          String(item.title || '').slice(0, 44),
          1800,
        );
      } catch {
        row.disabled = false;
        pill.textContent = '+ คิว';
        showCenterToast('เพิ่มเพลงไม่สำเร็จ', '');
      }
    });
    tvSearchResults.appendChild(row);
  }
}

async function runTvSearch(overrideQuery = null, { live = false } = {}) {
  const q = (overrideQuery ?? tvSearchInput?.value ?? '').trim();
  if (!q) {
    if (!live) tvSearchInput?.focus();
    return;
  }
  if (!currentUser || !isValidRoomId(roomId)) {
    if (!live) showCenterToast('กรุณากดเริ่มใช้งานก่อน', '');
    return;
  }
  if (live && q === tvLastSearchedQuery) return;

  tvSearchAbort?.abort();
  const controller = new AbortController();
  tvSearchAbort = controller;
  const mySeq = ++tvSearchSeq;

  if (!live) {
    if (btnTvSearchSubmit) btnTvSearchSubmit.disabled = true;
  }
  if (tvSearchResults && (!live || tvSearchResults.classList.contains('hidden') || !tvSearchResults.children.length)) {
    tvSearchResults.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'tv-search-empty';
    loading.textContent = 'กำลังตรวจสอบเวอร์ชั่นคาราโอเกะ...';
    tvSearchResults.appendChild(loading);
    tvSearchResults.classList.remove('hidden');
  }
  try {
    // TV search is strictly karaoke-only with multi-pass verification
    const res = await authFetch(
      `/api/search?q=${encodeURIComponent(q)}&mode=karaoke&strict=1&pitch=0`,
      { signal: controller.signal },
    );
    const data = await res.json();
    if (mySeq !== tvSearchSeq) return;
    if (live && tvSearchInput.value.trim() !== q) return;
    if (!res.ok) throw new Error(data.message || 'ค้นหาไม่สำเร็จ');
    tvLastSearchedQuery = q;
    renderTvSearchResults(data.items);
  } catch (err) {
    if (err?.name === 'AbortError' || mySeq !== tvSearchSeq) return;
    if (!live) showCenterToast('ค้นหาไม่สำเร็จ', '');
  } finally {
    if (!live && mySeq === tvSearchSeq && btnTvSearchSubmit) {
      btnTvSearchSubmit.disabled = false;
    }
    if (tvSearchAbort === controller) {
      tvSearchAbort = null;
    }
  }
}

function scheduleTvTypeahead() {
  const q = tvSearchInput.value.trim();
  if (!q) {
    clearTvSearch();
    return;
  }
  if (tvSuggestTimer) {
    clearTimeout(tvSuggestTimer);
    tvSuggestTimer = null;
  }
  if (tvLiveSearchTimer) {
    clearTimeout(tvLiveSearchTimer);
    tvLiveSearchTimer = null;
  }
  if (!currentUser) return;

  tvSuggestTimer = setTimeout(async () => {
    tvSuggestAbort?.abort();
    const controller = new AbortController();
    tvSuggestAbort = controller;
    const mySeq = ++tvSuggestSeq;
    try {
      const res = await authFetch(`/api/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      if (!res.ok || mySeq !== tvSuggestSeq || tvSearchInput.value.trim() !== q) return;
      const data = await res.json();
      if (mySeq !== tvSuggestSeq || tvSearchInput.value.trim() !== q) return;
      renderTvSuggestions(data.items);
    } catch {
      // Ignore abort or suggestion network errors
    } finally {
      if (tvSuggestAbort === controller) {
        tvSuggestAbort = null;
      }
    }
  }, 160);

  if (q.length >= 2) {
    tvLiveSearchTimer = setTimeout(() => {
      runTvSearch(q, { live: true });
    }, 420);
  }
}

function armTvKeyboardSearch() {
  if (isMobileClient || !tvTypeCatcher) return;
  if (!unlockOverlay.classList.contains('hidden')) return;
  if (!extModal.classList.contains('hidden')) return;
  if (popoverOpen || searchPopoverOpen || queuePopoverOpen) return;
  try {
    tvTypeCatcher.focus({ preventScroll: true });
  } catch {
    tvTypeCatcher.focus();
  }
}

function flushTypeCatcher() {
  if (!tvTypeCatcher || !tvSearchInput) return;
  const typed = tvTypeCatcher.value;
  tvTypeCatcher.value = '';
  if (!typed || !typed.trim()) return;
  if (!unlockOverlay.classList.contains('hidden') || !extModal.classList.contains('hidden')) return;
  if (!searchPopoverOpen) {
    setSearchPopoverOpen(true, { deferFocus: false });
  } else {
    tvSearchInput.focus();
  }
  const nextVal = tvSearchInput.value + typed;
  tvSearchInput.value = nextVal;
  try {
    tvSearchInput.setSelectionRange(nextVal.length, nextVal.length);
  } catch {
    // Ignore unsupported setSelectionRange
  }
  scheduleTvTypeahead();
}

function renderTvQueuePopover() {
  const count = queuedSongs.length;
  if (tvQueueBadge) {
    tvQueueBadge.textContent = String(count);
    tvQueueBadge.classList.toggle('has-items', count > 0);
  }
  if (tvQueueCountLabel) {
    tvQueueCountLabel.textContent = `${count} เพลง`;
  }
  if (!tvQueueNow || !tvQueueList) return;

  const song = roomData?.currentSong || null;
  if (song) {
    tvQueueNow.innerHTML = '';
    if (song.thumbnail) {
      const img = document.createElement('img');
      img.className = 'tv-queue-thumb';
      img.src = song.thumbnail;
      img.alt = '';
      tvQueueNow.appendChild(img);
    }
    const meta = document.createElement('div');
    meta.className = 'tv-queue-meta';
    const label = document.createElement('div');
    label.className = 'tv-queue-now-label';
    label.textContent = 'กำลังเล่น';
    const title = document.createElement('div');
    title.className = 'tv-queue-title';
    title.textContent = song.title || song.videoId;
    meta.append(label, title);
    tvQueueNow.appendChild(meta);
    tvQueueNow.classList.remove('hidden');
  } else {
    tvQueueNow.innerHTML = '';
    tvQueueNow.classList.add('hidden');
  }

  tvQueueList.innerHTML = '';
  if (count === 0) {
    const empty = document.createElement('div');
    empty.className = 'tv-search-empty';
    empty.textContent = 'ยังไม่มีเพลงในคิว';
    tvQueueList.appendChild(empty);
    return;
  }

  queuedSongs.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'tv-queue-item';
    if (item.thumbnail) {
      const img = document.createElement('img');
      img.className = 'tv-queue-thumb';
      img.src = item.thumbnail;
      img.alt = '';
      img.loading = 'lazy';
      row.appendChild(img);
    }
    const meta = document.createElement('div');
    meta.className = 'tv-queue-meta';
    const title = document.createElement('div');
    title.className = 'tv-queue-title';
    title.textContent = `${idx + 1}. ${item.title}`;
    const sub = document.createElement('div');
    sub.className = 'tv-queue-sub';
    sub.textContent = [item.channel, item.durationText, item.requestedBy].filter(Boolean).join(' · ');
    meta.append(title, sub);
    row.appendChild(meta);

    if (currentUser && isValidRoomId(roomId)) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'tv-queue-del-btn';
      delBtn.title = 'ลบออกจากคิว';
      delBtn.setAttribute('aria-label', 'ลบออกจากคิว');
      delBtn.innerHTML = SVG_TRASH;
      delBtn.addEventListener('click', async () => {
        const prev = queuedSongs;
        queuedSongs = queuedSongs.filter((s) => s.id !== item.id);
        renderTvQueuePopover();
        try {
          await removeQueueSong(roomId, item.id);
          showCenterToast('ลบออกจากคิวแล้ว', '', 1200);
        } catch {
          queuedSongs = prev;
          renderTvQueuePopover();
          showCenterToast('ลบเพลงไม่สำเร็จ', '', 1400);
        }
      });
      row.appendChild(delBtn);
    }

    tvQueueList.appendChild(row);
  });
}

function setQueuePopoverOpen(next) {
  queuePopoverOpen = Boolean(next);
  tvQueuePopover?.classList.toggle('hidden', !queuePopoverOpen);
  btnTvQueue?.setAttribute('aria-expanded', String(queuePopoverOpen));
  if (queuePopoverOpen) {
    if (popoverOpen) setPopoverOpen(false);
    if (searchPopoverOpen) setSearchPopoverOpen(false);
    renderTvQueuePopover();
    topHud.classList.remove('faded');
    if (hudFadeTimer) clearTimeout(hudFadeTimer);
  } else {
    wakeHud();
    armTvKeyboardSearch();
  }
}

function setSearchPopoverOpen(next, { deferFocus = true } = {}) {
  searchPopoverOpen = Boolean(next);
  tvSearchPopover?.classList.toggle('hidden', !searchPopoverOpen);
  btnTvSearch?.setAttribute('aria-expanded', String(searchPopoverOpen));
  if (searchPopoverOpen) {
    if (popoverOpen) setPopoverOpen(false);
    if (queuePopoverOpen) setQueuePopoverOpen(false);
    topHud.classList.remove('faded');
    if (hudFadeTimer) clearTimeout(hudFadeTimer);
    if (deferFocus) {
      setTimeout(() => tvSearchInput?.focus(), 20);
    } else {
      tvSearchInput?.focus();
    }
  } else {
    clearTvSearch({ clearInput: true });
    tvSearchInput?.blur();
    wakeHud();
    armTvKeyboardSearch();
  }
}

function updateUpNextBanner() {
  const nextSong = queuedSongs[0] || null;
  const canCheck = unlocked && ytReady && ytPlayer && roomData?.currentSong && nextSong;
  if (!canCheck) {
    upNextVisible = false;
    tvUpNext?.classList.add('hidden');
    nextTicker.classList.toggle('hidden', queuedSongs.length === 0 || !roomData?.currentSong);
    return;
  }

  const duration = Number(ytPlayer.getDuration?.() || 0);
  const currentTime = Number(ytPlayer.getCurrentTime?.() || 0);
  const remaining = duration - currentTime;
  const state = ytPlayer.getPlayerState?.();
  const activeState = state === 1 || state === 2 || state === 3;
  const show = duration > 5 && currentTime > 1 && remaining > 0 && remaining <= UP_NEXT_THRESHOLD_SEC && activeState;

  if (show) {
    upNextVisible = true;
    tvUpNextEta.textContent = `ใน ${Math.ceil(remaining)} วิ`;
    tvUpNextTitle.textContent = nextSong.title || nextSong.videoId;
    tvUpNextSub.textContent = [nextSong.channel, nextSong.requestedBy ? `โดย ${nextSong.requestedBy}` : '']
      .filter(Boolean)
      .join(' · ');
    if (nextSong.thumbnail) {
      tvUpNextThumb.src = nextSong.thumbnail;
      tvUpNextThumb.classList.remove('hidden');
    } else {
      tvUpNextThumb.classList.add('hidden');
    }
    tvUpNext?.classList.remove('hidden');
    nextTicker.classList.add('hidden');
  } else {
    upNextVisible = false;
    tvUpNext?.classList.add('hidden');
    nextTicker.classList.toggle('hidden', queuedSongs.length === 0);
  }
}

let lastClockSyncSentAt = 0;
let lastClockSyncVideoSec = null;
let lastClockSyncQueueId = null;
let lastClockObservedSec = null;
let lastClockObservedAt = 0;
let clockSyncPlayTimer = null;
let clockSyncFollowupTimer = null;

function reportTvPlaybackClock(force = false) {
  if (!unlocked || !ytReady || !ytPlayer || !roomData?.currentSong || !isValidRoomId(roomId) || !currentUser) {
    return;
  }
  const st = ytPlayer.getPlayerState?.();
  if (st !== 1 && st !== 2) return;
  const curSec = Number(ytPlayer.getCurrentTime?.());
  if (!Number.isFinite(curSec) || curSec < 0) return;

  const now = Date.now();
  const queueId = roomData.currentSong.queueId;
  const songChanged = queueId !== lastClockSyncQueueId;

  if (songChanged) {
    if (now - lastClockSyncSentAt < 300) return;
  } else if (now - lastClockSyncSentAt < 800) {
    return;
  }

  if (!force && !songChanged) {
    if (st === 1) {
      if (now - lastClockSyncSentAt < 4000) return;
    } else if (lastClockSyncVideoSec !== null && Math.abs(curSec - lastClockSyncVideoSec) <= 0.4) {
      return;
    }
  }

  lastClockSyncSentAt = now;
  lastClockSyncVideoSec = curSec;
  lastClockSyncQueueId = queueId;
  lastClockObservedSec = curSec;
  lastClockObservedAt = now;
  syncTvPlaybackClock(roomId, curSec).catch(() => {});
}

function tickTvClockSync() {
  if (!unlocked || !ytReady || !ytPlayer || !roomData?.currentSong || document.visibilityState !== 'visible') {
    return;
  }
  const st = ytPlayer.getPlayerState?.();
  const curSec = Number(ytPlayer.getCurrentTime?.());
  if (!Number.isFinite(curSec) || curSec < 0) return;

  const now = Date.now();
  const queueId = roomData.currentSong.queueId;
  let force = false;
  if (st === 1 && lastClockObservedSec !== null && lastClockSyncQueueId === queueId) {
    const expected = lastClockObservedSec + (now - lastClockObservedAt) / 1000;
    if (Math.abs(curSec - expected) > 1.5) {
      force = true;
    }
  }
  reportTvPlaybackClock(force);
  if (st === 1) {
    lastClockObservedSec = curSec;
    lastClockObservedAt = now;
  }
}

setInterval(() => {
  updateUpNextBanner();
  tickTvClockSync();
}, 1000);

function setPopoverOpen(next) {
  popoverOpen = Boolean(next);
  keyPopover.classList.toggle('hidden', !popoverOpen);
  btnKeyMenu.setAttribute('aria-expanded', String(popoverOpen));
  if (popoverOpen) {
    if (searchPopoverOpen) setSearchPopoverOpen(false);
    if (queuePopoverOpen) setQueuePopoverOpen(false);
    topHud.classList.remove('faded');
    if (hudFadeTimer) clearTimeout(hudFadeTimer);
    renderKeyControls(clampPitch(roomData?.playback?.pitchSemitones), isBridgeEffective());
  } else {
    wakeHud();
    armTvKeyboardSearch();
  }
  if (roomData) {
    const pb = roomData.playback || {};
    updateBridgePill(roomData.currentSong, clampPitch(pb.pitchSemitones), isBridgeEffective());
  }
}

function openExtModal() {
  extModal.classList.remove('hidden');
}

function closeExtModal() {
  extModal.classList.add('hidden');
  armTvKeyboardSearch();
}

function renderKeyControls(pitch, effectiveBridgeActive) {
  const extActive = isExtensionModeActive();
  const shareActive = isTabShareActive();
  const pitchConnected = extActive || shareActive;

  popoverKeySection?.classList.toggle('hidden', !pitchConnected);

  keyBadgeText.textContent = `คีย์ ${formatKey(pitch)}`;
  btnKeyMenu.classList.toggle('shifted', pitch !== 0);
  keyLiveDot.className = pitchConnected ? 'status-dot online' : 'status-dot';

  tvKeyReadout.textContent = formatKey(pitch);
  tvKeyReadout.classList.toggle('shifted', pitch !== 0);
  btnTvKeyDown.disabled = pitch <= -6;
  btnTvKeyUp.disabled = pitch >= 6;
  btnTvKeyReset.disabled = pitch === 0;

  for (const btn of presetButtons) {
    btn.classList.toggle('active', Number(btn.dataset.pitch) === pitch);
  }

  popoverBridgeDot.className = pitchConnected ? 'status-dot online' : 'status-dot';
  if (extActive) {
    popoverBridgeStatus.textContent = 'เชื่อมเสียงแล้ว · Extension';
  } else if (shareActive) {
    popoverBridgeStatus.textContent = 'เชื่อมเสียงแล้ว · แชร์แท็บ';
  } else if (!supportsTabAudioCapture) {
    popoverBridgeStatus.textContent = 'ใช้ Chrome บนคอม';
  } else {
    popoverBridgeStatus.textContent = 'ยังไม่เชื่อมเสียง';
  }

  btnModeExt.textContent = extensionDetected ? 'Extension' : 'ติดตั้ง Extension';
  btnModeExt.classList.toggle('active', extActive);
  btnModeShare.textContent = shareActive ? 'หยุดแชร์' : 'แชร์เสียงแท็บ';
  btnModeShare.classList.toggle('active', shareActive);
  btnModeShare.classList.toggle('hidden', !supportsTabAudioCapture && !shareActive);

  popoverGestureHint.classList.toggle('hidden', !(extActive && extensionNeedsGesture));
}

function updateBridgePill(song, pitch, effectiveBridgeActive) {
  const blockedVisible = !pillBridgeLink.classList.contains('hidden');
  const shouldShow = unlocked && Boolean(song) && pitch !== 0 && !effectiveBridgeActive && !popoverOpen;
  if (!shouldShow && !blockedVisible) {
    bridgePill.classList.add('hidden');
    return;
  }
  if (blockedVisible) {
    bridgePill.classList.remove('hidden');
    return;
  }
  bridgePill.classList.remove('hidden');
  if (supportsTabAudioCapture) {
    bridgePillText.textContent = `คีย์ ${formatKey(pitch)} · ยังไม่เชื่อมเสียง`;
    btnPillExt.textContent = extensionDetected ? 'Extension' : 'ติดตั้ง Extension';
    btnPillExt.classList.remove('hidden');
    btnPillShare.classList.remove('hidden');
  } else {
    bridgePillText.textContent = 'ใช้ Chrome บนคอมเพื่อเปลี่ยนคีย์สด';
    btnPillExt.classList.add('hidden');
    btnPillShare.classList.add('hidden');
  }
}

function updateMobileSwitchLink(id) {
  if (!id || !isMobileClient) {
    btnMobileSwitch.classList.add('hidden');
    return;
  }
  btnMobileSwitch.href = `/r/${encodeURIComponent(id)}`;
  btnMobileSwitch.classList.remove('hidden');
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
    unlockQrImg.src = data.dataUrl;
    unlockQrImg.classList.remove('hidden');
    unlockQrPlaceholder.classList.add('hidden');
    cornerQrImg.src = data.dataUrl;
  } catch {
    // Will retry on next update
  }
}

function openPitchBridgeWindow() {
  if (!isValidRoomId(roomId)) {
    showCenterToast('เริ่มใช้งานก่อน', '');
    return;
  }
  const bridgeUrl = `/p/${encodeURIComponent(roomId)}`;
  popoverBridgeLink.href = bridgeUrl;
  pillBridgeLink.href = bridgeUrl;
  const left = Math.max(20, window.screenX + window.outerWidth - 400);
  const top = Math.max(40, window.screenY + 72);
  const win = window.open(
    bridgeUrl,
    'karaokePitchBridge',
    `width=380,height=320,left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no`,
  );
  if (!win) {
    popoverBridgeLink.classList.remove('hidden');
    pillBridgeLink.classList.remove('hidden');
    bridgePill.classList.remove('hidden');
    bridgePillText.textContent = 'เบราว์เซอร์บล็อกหน้าต่าง';
    btnPillShare.classList.add('hidden');
    btnPillExt.classList.add('hidden');
    showCenterToast('เปิดหน้าต่างถูกบล็อก', 'กดปุ่มเปิดลิงก์');
  } else {
    popoverBridgeLink.classList.add('hidden');
    pillBridgeLink.classList.add('hidden');
    win.focus?.();
  }
}

function activateExtensionMode() {
  if (!extensionDetected) {
    openExtModal();
    return;
  }
  preferredAudioMode = 'extension';
  if (isTabShareActive()) {
    try {
      bridgeChannel?.postMessage({ type: 'tv-stop-bridge' });
    } catch {
      // Ignore closed channel
    }
    localBridgeLastSeen = 0;
  }
  const pitch = clampPitch(roomData?.playback?.pitchSemitones);
  lastExtSentKey = '';
  sendExtensionState(true, pitch);
  if (roomData && isValidRoomId(roomId) && !roomData.playback?.pitchBridgeActive) {
    const prev = { ...(roomData.playback || {}) };
    roomData.playback = { ...prev, pitchBridgeActive: true };
    updateRoomPlayback(roomId, { pitchBridgeActive: true }, prev).catch(() => {});
  }
  showCenterToast('เปิดโหมด Extension แล้ว', '', 1400);
  if (roomData) applyRoomState(roomData);
}

function activateShareMode() {
  closeExtModal();
  if (isTabShareActive()) {
    try {
      bridgeChannel?.postMessage({ type: 'tv-stop-bridge' });
    } catch {
      // Ignore closed channel
    }
    return;
  }
  preferredAudioMode = 'share';
  lastExtSentKey = '';
  sendExtensionState(false, 0);
  if (roomData) applyRoomState(roomData);
  openPitchBridgeWindow();
}

function setPitchFromTv(nextPitch) {
  if (!roomData || !isValidRoomId(roomId)) return;
  const clamped = clampPitch(nextPitch);
  const prevPlayback = roomData.playback ? { ...roomData.playback } : {};
  roomData.playback = { ...prevPlayback, pitchSemitones: clamped };
  if (isExtensionModeActive()) {
    sendExtensionState(true, clamped);
  }
  applyRoomState(roomData);
  updateRoomPlayback(roomId, { pitchSemitones: clamped }, prevPlayback).catch(() => {});
}

function broadcastPlaybackIfChanged(pitch, volume, isMuted) {
  if (!bridgeChannel) return;
  const key = `${pitch}:${volume}:${isMuted}`;
  if (key === lastBroadcastKey) return;
  lastBroadcastKey = key;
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

function applyRoomState(state) {
  if (!state) return;
  const song = state.currentSong || null;
  const pb = state.playback || {};
  const pitch = clampPitch(pb.pitchSemitones);
  const volume = Number.isFinite(Number(pb.volume)) ? Math.max(0, Math.min(100, Math.round(Number(pb.volume)))) : 85;
  const isMuted = Boolean(pb.isMuted);
  const extActive = isExtensionModeActive();
  const shareActive = isTabShareActive();
  const effectiveBridgeActive = isBridgeEffective();

  if (extActive) {
    sendExtensionState(true, pitch);
  }
  broadcastPlaybackIfChanged(pitch, volume, isMuted);

  idleRoomCode.textContent = state.roomId;
  cornerRoomCode.textContent = state.roomId;
  unlockRoomCode.textContent = state.roomId;
  idleConnDot.className = 'status-dot online';
  idleConnText.textContent = 'พร้อมใช้งาน';
  idleBridgePill.classList.toggle('hidden', !effectiveBridgeActive);
  idleBridgePill.textContent = extActive ? 'เชื่อมเสียงแล้ว · Extension' : 'เชื่อมเสียงแล้ว';
  btnIdleBridge.classList.toggle('hidden', !supportsTabAudioCapture);
  btnIdleBridge.textContent = extActive ? 'โหมด Extension พร้อม' : 'เชื่อมเสียงเปลี่ยนคีย์';
  updateMobileSwitchLink(state.roomId);

  if (qrLoadedForRoom !== state.roomId) {
    fetchQrForRoom(state.roomId);
  }

  qrCorner.classList.toggle('hidden', pb.showQr === false || !qrLoadedForRoom);
  renderKeyControls(pitch, effectiveBridgeActive);
  updateBridgePill(song, pitch, effectiveBridgeActive);

  if (pitch !== lastPitch) {
    if (song) {
      showCenterToast(
        pitch === 0 ? 'คีย์ 0' : `คีย์ ${formatKey(pitch)}`,
        effectiveBridgeActive || pitch === 0 ? '' : 'ยังไม่เชื่อมเสียง',
        1500,
      );
      wakeHud();
    }
    lastPitch = pitch;
  }

  if (queuedSongs.length > 0) {
    nextText.textContent = queuedSongs.slice(0, 3).map((q, i) => `${i + 1}. ${q.title}`).join('   /   ');
    nextTicker.classList.toggle('hidden', upNextVisible || !song);
  } else {
    nextTicker.classList.add('hidden');
  }
  updateUpNextBanner();
  renderTvQueuePopover();

  if (!song) {
    endedQueueId = null;
    advancingQueueId = null;
    if (clockSyncPlayTimer) {
      clearTimeout(clockSyncPlayTimer);
      clockSyncPlayTimer = null;
    }
    if (clockSyncFollowupTimer) {
      clearTimeout(clockSyncFollowupTimer);
      clockSyncFollowupTimer = null;
    }
    lastClockSyncVideoSec = null;
    lastClockSyncQueueId = null;
    lastClockObservedSec = null;
    if (loadedQueueId !== null && ytReady && ytPlayer) {
      ytPlayer.stopVideo?.();
      loadedQueueId = null;
      lastYtPlaying = null;
    }
    errorSection.classList.add('hidden');
    idleSection.classList.remove('hidden');
    hudTitle.textContent = 'รอเลือกเพลง';
    hudPlayDot.className = 'status-dot';
    topHud.classList.remove('faded');
    return;
  }

  idleSection.classList.add('hidden');
  hudTitle.textContent = song.title;

  if (!unlocked || !ytReady || !ytPlayer) return;

  if (loadedQueueId !== song.queueId) {
    loadedQueueId = song.queueId;
    endedQueueId = null;
    advancingQueueId = null;
    errorSection.classList.add('hidden');
    ytPlayer.loadVideoById({ videoId: song.videoId, startSeconds: 0 });
    lastSeekSeq = Number(pb.seekSeq) || 0;
    lastYtPlaying = true;
    wakeHud();
    showCenterToast(song.title.slice(0, 36), '', 1800);
  } else if (Number(pb.seekSeq) > lastSeekSeq) {
    lastSeekSeq = Number(pb.seekSeq);
    endedQueueId = null;
    advancingQueueId = null;
    ytPlayer.seekTo?.(Number(pb.seekTarget) || 0, true);
  }

  // Only lock YouTube player volume to 100 when Tab Share owns final output gain
  const targetMuted = shareActive ? false : isMuted;
  const targetVol = shareActive ? 100 : volume;
  if (lastYtMuted !== targetMuted) {
    if (targetMuted) ytPlayer.mute?.();
    else ytPlayer.unMute?.();
    lastYtMuted = targetMuted;
  }
  if (lastYtVolume !== targetVol) {
    ytPlayer.setVolume?.(targetVol);
    lastYtVolume = targetVol;
  }

  const wantsPlay = Boolean(pb.isPlaying);
  if (wantsPlay) {
    if (endedQueueId === song.queueId) {
      hudPlayDot.className = 'status-dot';
      topHud.classList.remove('faded');
      return;
    }
    hudPlayDot.className = 'status-dot online';
    if (lastYtPlaying !== true) {
      const st = ytPlayer.getPlayerState?.();
      if (
        st !== window.YT?.PlayerState?.PLAYING
        && st !== window.YT?.PlayerState?.BUFFERING
        && st !== window.YT?.PlayerState?.ENDED
      ) {
        ytPlayer.playVideo?.();
      }
      lastYtPlaying = true;
    }
  } else {
    hudPlayDot.className = 'status-dot warm';
    if (lastYtPlaying !== false) {
      ytPlayer.pauseVideo?.();
      lastYtPlaying = false;
    }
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
  lastBroadcastKey = '';
  if (typeof BroadcastChannel === 'undefined') return;

  bridgeChannel = new BroadcastChannel(`karaoketube-bridge-${id}`);
  bridgeChannel.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'bridge-started') {
      localBridgeLastSeen = Date.now();
      preferredAudioMode = 'share';
      lastExtSentKey = '';
      sendExtensionState(false, 0);
      showCenterToast('เชื่อมเสียงแล้ว · แชร์แท็บ', '', 1600);
      if (roomData) applyRoomState(roomData);
    } else if (msg.type === 'bridge-heartbeat') {
      localBridgeLastSeen = Date.now();
    } else if (msg.type === 'bridge-stopped') {
      localBridgeLastSeen = 0;
      if (extensionDetected) {
        preferredAudioMode = 'extension';
        lastExtSentKey = '';
        sendExtensionState(true, clampPitch(roomData?.playback?.pitchSemitones));
        showCenterToast('สลับกลับโหมด Extension', '', 1500);
      } else if (roomData?.playback?.pitchBridgeActive) {
        updateRoomPlayback(roomId, { pitchBridgeActive: false }, roomData.playback).catch(() => {});
        showCenterToast('หยุดเชื่อมเสียงแล้ว', '', 1500);
      } else {
        showCenterToast('หยุดเชื่อมเสียงแล้ว', '', 1500);
      }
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
      !isExtensionModeActive()
      && roomData?.playback?.pitchBridgeActive === true
      && unlockedAt > 0
      && now - unlockedAt > 6000
      && now - localBridgeLastSeen > 6500
      && now >= staleResetCooldownUntil
    ) {
      staleResetCooldownUntil = now + 15000;
      updateRoomPlayback(roomId, { pitchBridgeActive: false }, roomData.playback).catch(() => {});
    }
  }, 3000);
}

async function attachRoom(id) {
  roomUnsub?.();
  queueUnsub?.();
  roomId = id;
  if (window.location.pathname !== `/t/${id}`) {
    window.history.replaceState({}, '', `/t/${encodeURIComponent(id)}`);
  }

  idleRoomCode.textContent = id;
  cornerRoomCode.textContent = id;
  unlockRoomCode.textContent = id;
  updateMobileSwitchLink(id);

  setupBridgeMonitor(id);
  await joinRoom(currentUser, id);
  await fetchQrForRoom(id);

  roomUnsub = await subscribeRoom(id, (data) => {
    roomData = data;
    if (!data) {
      showCenterToast('ไม่พบห้องนี้', '');
      return;
    }
    if (isExtensionModeActive() && !data.playback?.pitchBridgeActive) {
      updateRoomPlayback(id, { pitchBridgeActive: true }, data.playback).catch(() => {});
    }
    applyRoomState(data);
  });

  queueUnsub = await subscribeQueue(id, ({ queued }) => {
    queuedSongs = queued;
    renderTvQueuePopover();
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
    armTvKeyboardSearch();
    btnIdleStart.classList.add('hidden');
    await attachRoom(roomId);
    await waitForYtReady();
    if (isExtensionModeActive()) {
      sendExtensionState(true, clampPitch(roomData?.playback?.pitchSemitones));
    }
    if (roomData) applyRoomState(roomData);
    showCenterToast('พร้อมใช้งาน', 'สแกน QR เพื่อสั่งเพลง', 1600);
  } catch {
    showCenterToast('เริ่มใช้งานไม่สำเร็จ', 'ลองเข้าสู่ระบบอีกครั้ง');
  }
}

btnIdleStart.addEventListener('click', () => handleStartOrUnlock(idleAuthFallback));
btnUnlock.addEventListener('click', () => handleStartOrUnlock(unlockAuthFallback));
btnIdleBridge.addEventListener('click', () => {
  if (extensionDetected) activateExtensionMode();
  else openExtModal();
});
btnModeExt.addEventListener('click', activateExtensionMode);
btnModeShare.addEventListener('click', activateShareMode);
btnPillExt.addEventListener('click', activateExtensionMode);
btnPillShare.addEventListener('click', activateShareMode);
btnExtUseShare.addEventListener('click', activateShareMode);
btnExtModalClose.addEventListener('click', closeExtModal);
extModal.addEventListener('click', (e) => {
  if (e.target === extModal) closeExtModal();
});

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

let copyResetTimer = null;
if (btnCopyExtUrl) {
  btnCopyExtUrl.addEventListener('click', async () => {
    const text = btnCopyExtUrl.dataset.copy || 'chrome://extensions';
    const labelEl = btnCopyExtUrl.querySelector('.copy-inline-label');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      btnCopyExtUrl.classList.add('copied');
      if (labelEl) labelEl.textContent = 'คัดลอกแล้ว';
      showCenterToast('คัดลอกแล้ว', text);
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        btnCopyExtUrl.classList.remove('copied');
        if (labelEl) labelEl.textContent = 'คัดลอก';
      }, 1800);
    } else {
      showCenterToast('คัดลอกไม่สำเร็จ', 'เลือกข้อความแล้วกด Ctrl+C / Cmd+C');
    }
  });
}

btnTvSearch?.addEventListener('click', (e) => {
  e.stopPropagation();
  setSearchPopoverOpen(!searchPopoverOpen);
});
btnTvSearchClose?.addEventListener('click', () => setSearchPopoverOpen(false));
tvSearchForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (tvLiveSearchTimer) {
    clearTimeout(tvLiveSearchTimer);
    tvLiveSearchTimer = null;
  }
  runTvSearch();
});
tvSearchInput?.addEventListener('input', scheduleTvTypeahead);
tvSearchInput?.addEventListener('search', () => {
  if (!tvSearchInput.value.trim()) clearTvSearch();
});

btnTvQueue?.addEventListener('click', (e) => {
  e.stopPropagation();
  setQueuePopoverOpen(!queuePopoverOpen);
});
btnTvQueueClose?.addEventListener('click', () => setQueuePopoverOpen(false));

btnKeyMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  setPopoverOpen(!popoverOpen);
});
btnTvKeyDown.addEventListener('click', () => setPitchFromTv((roomData?.playback?.pitchSemitones || 0) - 1));
btnTvKeyUp.addEventListener('click', () => setPitchFromTv((roomData?.playback?.pitchSemitones || 0) + 1));
btnTvKeyReset.addEventListener('click', () => setPitchFromTv(0));
for (const btn of presetButtons) {
  btn.addEventListener('click', () => setPitchFromTv(Number(btn.dataset.pitch)));
}

tvTypeCatcher?.addEventListener('input', (e) => {
  if (!e.isComposing) flushTypeCatcher();
});
tvTypeCatcher?.addEventListener('compositionend', flushTypeCatcher);
window.addEventListener('focus', armTvKeyboardSearch);

document.addEventListener('click', (e) => {
  if (popoverOpen && !keyPopover.contains(e.target) && !btnKeyMenu.contains(e.target)) {
    setPopoverOpen(false);
  }
  if (searchPopoverOpen && tvSearchPopover && !tvSearchPopover.contains(e.target) && !btnTvSearch?.contains(e.target)) {
    setSearchPopoverOpen(false);
  }
  if (queuePopoverOpen && tvQueuePopover && !tvQueuePopover.contains(e.target) && !btnTvQueue?.contains(e.target)) {
    setQueuePopoverOpen(false);
  }
  if (
    !e.target.closest('a, button, input, textarea, select, .tv-code-chip, [role="dialog"]')
    && !window.getSelection()?.toString()
  ) {
    armTvKeyboardSearch();
  }
});

btnErrorSkip.addEventListener('click', () => {
  if (isValidRoomId(roomId)) {
    advanceRoomSong(roomId, null, {
      roomSnapshot: roomData,
      nextItem: queuedSongs[0] || null,
    }).catch(() => {});
  }
});

btnToggleQr.addEventListener('click', () => {
  if (roomData && isValidRoomId(roomId)) {
    const prev = { ...(roomData.playback || {}) };
    const nextShow = prev.showQr === false;
    roomData.playback = { ...prev, showQr: nextShow };
    applyRoomState(roomData);
    updateRoomPlayback(roomId, { showQr: nextShow }, prev).catch(() => {});
  }
  armTvKeyboardSearch();
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
  armTvKeyboardSearch();
});

window.addEventListener('mousemove', wakeHud);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!extModal.classList.contains('hidden')) {
      closeExtModal();
      return;
    }
    if (searchPopoverOpen) {
      setSearchPopoverOpen(false);
      return;
    }
    if (queuePopoverOpen) {
      setQueuePopoverOpen(false);
      return;
    }
    if (popoverOpen) {
      setPopoverOpen(false);
      return;
    }
  }
  const tag = event.target?.tagName;
  const isRealInput = event.target !== tvTypeCatcher
    && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable);
  if (isRealInput) return;

  if (!extModal.classList.contains('hidden') || !unlockOverlay.classList.contains('hidden')) {
    return;
  }

  if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.code === 'KeyF') {
      event.preventDefault();
      btnFullscreen.click();
      return;
    }
    if (event.code === 'KeyQ') {
      event.preventDefault();
      btnToggleQr.click();
      return;
    }
  }

  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    setSearchPopoverOpen(true, { deferFocus: false });
    return;
  }

  if (event.code === 'Space' && !searchPopoverOpen) {
    event.preventDefault();
    if (unlocked && roomData && isValidRoomId(roomId)) {
      const prev = { ...(roomData.playback || {}) };
      const nextPlay = !prev.isPlaying;
      roomData.playback = { ...prev, isPlaying: nextPlay };
      applyRoomState(roomData);
      updateRoomPlayback(roomId, { isPlaying: nextPlay }, prev).catch(() => {});
    }
    return;
  }

  if (unlocked && roomData && isValidRoomId(roomId)) {
    if (event.key === 'ArrowRight') {
      advanceRoomSong(roomId, null, {
        roomSnapshot: roomData,
        nextItem: queuedSongs[0] || null,
      }).catch(() => {});
      return;
    }
    if (event.key === 'ArrowUp') {
      setPitchFromTv((roomData.playback?.pitchSemitones || 0) + 1);
      return;
    }
    if (event.key === 'ArrowDown') {
      setPitchFromTv((roomData.playback?.pitchSemitones || 0) - 1);
      return;
    }
  }

  // Fallback only when focus drifted to body/button: move focus to native type-catcher
  // without preventDefault or manual append so the browser inserts the char once.
  if (
    event.target !== tvTypeCatcher
    && !event.ctrlKey
    && !event.metaKey
    && !event.altKey
    && tvTypeCatcher
    && ((typeof event.key === 'string' && event.key.length === 1 && event.key !== ' ') || event.key === 'Process')
  ) {
    try {
      tvTypeCatcher.focus({ preventScroll: true });
    } catch {
      tvTypeCatcher.focus();
    }
  }
});

watchAuthState(async (user) => {
  currentUser = user;
  btnIdleBridge.classList.toggle('hidden', !supportsTabAudioCapture);
  if (!user) {
    roomUnsub?.();
    queueUnsub?.();
    roomUnsub = null;
    queueUnsub = null;
    if (isValidRoomId(roomId)) {
      unlockRoomCode.textContent = roomId;
      unlockDesc.textContent = 'เข้าสู่ระบบและกดเริ่ม 1 ครั้งเพื่อเปิดเสียง';
      updateMobileSwitchLink(roomId);
      unlockOverlay.classList.remove('hidden');
    }
    return;
  }

  if (isValidRoomId(roomId)) {
    unlockRoomCode.textContent = roomId;
    updateMobileSwitchLink(roomId);
    if (!unlocked) {
      unlockDesc.textContent = 'กดเริ่ม 1 ครั้งเพื่อเปิดเสียงและรับคำสั่ง';
      unlockOverlay.classList.remove('hidden');
    }
    await fetchQrForRoom(roomId);
  }
});
