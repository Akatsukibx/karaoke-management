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
  reorderQueueSongs,
  authFetch,
  isValidRoomId,
  extractRoomIdFromLocation,
} from './firebase-client.js';
import {
  disableYoutubeCaptions,
  computeRemainingNudgeSec,
  decideRemoteSyncAction,
} from './remote-sync-utils.js';

const SVG_PLAY = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
const SVG_PAUSE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const SVG_VOL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const SVG_MUTE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
const SVG_SEARCH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const SVG_SEARCH_SM = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const SVG_GRIP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';
const SVG_TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

const connDot = document.getElementById('conn-dot');
const connText = document.getElementById('conn-text');
const btnTvQr = document.getElementById('btn-tv-qr');
const btnShareQr = document.getElementById('btn-share-qr');

const authBanner = document.getElementById('auth-banner');
const authBannerText = document.getElementById('auth-banner-text');
const btnGoogleSignin = document.getElementById('btn-google-signin');
const authFallback = document.getElementById('auth-fallback');

const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const btnSearch = document.getElementById('btn-search');
const suggestList = document.getElementById('suggest-list');
const btnQuickAdd = document.getElementById('btn-quick-add');
const filterPills = [...document.querySelectorAll('.pill')];
const resultsContainer = document.getElementById('results-container');

const remoteVideoStage = document.getElementById('remote-video-stage');
const remoteVideoBadge = document.getElementById('remote-video-badge');
const btnRemoteSyncMinus = document.getElementById('btn-remote-sync-minus');
const btnRemoteResync = document.getElementById('btn-remote-resync');
const btnRemoteSyncPlus = document.getElementById('btn-remote-sync-plus');
const btnRemoteFullscreen = document.getElementById('btn-remote-fullscreen');
const btnRemoteTapPlay = document.getElementById('btn-remote-tap-play');
const remoteVideoErrorEl = document.getElementById('remote-video-error');
const btnToggleVideo = document.getElementById('btn-toggle-video');

const nowThumb = document.getElementById('now-thumb');
const nowTitle = document.getElementById('now-title');
const nowStatus = document.getElementById('now-status');

const btnReplay = document.getElementById('btn-replay');
const btnPlayPause = document.getElementById('btn-play-pause');
const playPauseIcon = document.getElementById('play-pause-icon');
const playPauseLabel = document.getElementById('play-pause-label');
const btnSkip = document.getElementById('btn-skip');

const bridgeStateWrap = document.getElementById('bridge-state-wrap');
const bridgeStateDot = document.getElementById('bridge-state-dot');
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

const roomId = extractRoomIdFromLocation();
if (isValidRoomId(roomId) && window.location.pathname !== `/r/${roomId}`) {
  window.history.replaceState({}, '', `/r/${encodeURIComponent(roomId)}`);
}

let currentUser = null;
let filterMode = 'karaoke';
let roomData = null;
let queuedSongs = [];
let historySongs = [];
let roomUnsub = null;
let queueUnsub = null;
let toastTimer = null;
let lastShareUrl = '';
let suggestTimer = null;
let liveSearchTimer = null;
let suggestAbort = null;
let searchAbort = null;
let suggestSeq = 0;
let searchSeq = 0;
let lastSearchedKey = '';
let isDraggingQueue = false;
let pendingListsRender = false;

let remoteYtPlayer = null;
let remoteYtReady = false;
let remoteLoadedQueueId = null;
let remoteEndedQueueId = null;
let remoteAnchorQueueId = null;
let remoteGotLiveTvPulse = false;
let remoteNeedsPostLoadSnap = false;
let remoteLastSeekSeq = 0;
let remoteLastSyncAtMs = 0;
let remoteSyncAnchorSec = 0;
let remoteSyncAnchorLocalMs = 0;
let remoteLastActualSeekAt = 0;
let remoteRateNudgeTimer = null;
let remoteNudgeActive = false;
let remoteNudgePlannedSec = 0;
let remoteNudgeStartedAt = 0;
let remoteNudgeRate = 1;
let remoteNudgeSettleUntil = 0;
let remoteTapFallbackTimer = null;
const DEFAULT_REMOTE_SYNC_OFFSET_SEC = -0.2;
let remoteOffsetSec = (() => {
  try {
    const raw = localStorage.getItem('kt_remote_sync_offset');
    if (raw === null || raw === '') return DEFAULT_REMOTE_SYNC_OFFSET_SEC;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.max(-2, Math.min(2, Math.round(v * 10) / 10)) : DEFAULT_REMOTE_SYNC_OFFSET_SEC;
  } catch {
    return DEFAULT_REMOTE_SYNC_OFFSET_SEC;
  }
})();
let remoteVideoVisible = (() => {
  try {
    return localStorage.getItem('kt_remote_show_video') !== '0';
  } catch {
    return true;
  }
})();
let remotePseudoFullscreen = false;

function renderSyncOffsetButton() {
  if (!btnRemoteResync) return;
  if (remoteOffsetSec === 0) {
    btnRemoteResync.textContent = 'ซิงค์';
  } else {
    const sign = remoteOffsetSec > 0 ? '+' : '−';
    btnRemoteResync.textContent = `${sign}${Math.abs(remoteOffsetSec).toFixed(1)}s`;
  }
  btnRemoteResync.classList.toggle('shifted', remoteOffsetSec !== DEFAULT_REMOTE_SYNC_OFFSET_SEC);
}

renderSyncOffsetButton();

function isRemoteFullscreenActive() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  return Boolean((fsEl && fsEl === remoteVideoStage) || remotePseudoFullscreen);
}

function updateFullscreenButtonLabel() {
  if (!btnRemoteFullscreen) return;
  btnRemoteFullscreen.textContent = isRemoteFullscreenActive() ? 'ย่อ' : 'เต็มจอ';
}

function exitRemoteFullscreenIfNeeded() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  if (fsEl && fsEl === remoteVideoStage) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  }
  if (remotePseudoFullscreen) {
    remotePseudoFullscreen = false;
    remoteVideoStage?.classList.remove('is-fullscreen');
  }
  updateFullscreenButtonLabel();
}

function clearTapFallbackTimer() {
  if (remoteTapFallbackTimer) {
    clearTimeout(remoteTapFallbackTimer);
    remoteTapFallbackTimer = null;
  }
}

function resetRemotePlaybackRate({ settleMs = 0 } = {}) {
  const wasActive = remoteNudgeActive;
  if (remoteRateNudgeTimer) {
    clearTimeout(remoteRateNudgeTimer);
    remoteRateNudgeTimer = null;
  }
  remoteNudgeActive = false;
  remoteNudgePlannedSec = 0;
  remoteNudgeStartedAt = 0;
  remoteNudgeRate = 1;
  if (settleMs > 0) {
    remoteNudgeSettleUntil = Math.max(remoteNudgeSettleUntil, Date.now() + settleMs);
  }
  if (remoteYtReady && remoteYtPlayer) {
    try {
      const curRate = remoteYtPlayer.getPlaybackRate?.();
      if (wasActive || (typeof curRate === 'number' && curRate !== 1)) {
        remoteYtPlayer.setPlaybackRate?.(1);
      }
    } catch {
      // Ignore playback rate errors
    }
  }
}

function startRemoteRateNudge({ rate, durationMs, plannedSec }) {
  if (remoteRateNudgeTimer) {
    clearTimeout(remoteRateNudgeTimer);
    remoteRateNudgeTimer = null;
  }
  remoteNudgeActive = true;
  remoteNudgePlannedSec = plannedSec;
  remoteNudgeStartedAt = Date.now();
  remoteNudgeRate = rate;
  try {
    remoteYtPlayer?.setPlaybackRate?.(rate);
  } catch {
    // Ignore playback rate errors
  }
  remoteRateNudgeTimer = setTimeout(() => {
    remoteRateNudgeTimer = null;
    resetRemotePlaybackRate({ settleMs: 900 });
  }, durationMs);
}

function getExpectedTvTimeSec() {
  const pb = roomData?.playback || {};
  const maxDur = Number(roomData?.currentSong?.durationSec) || 7200;
  let sec = remoteSyncAnchorSec;
  if (pb.isPlaying && remoteSyncAnchorLocalMs > 0) {
    sec += Math.max(0, (Date.now() - remoteSyncAnchorLocalMs) / 1000);
  }
  sec += remoteOffsetSec;
  return Math.max(0, Math.min(maxDur > 0 ? maxDur : 7200, sec));
}

function updateRemoteSyncAnchor(song, pb) {
  if (!song) {
    remoteAnchorQueueId = null;
    remoteLastSyncAtMs = 0;
    remoteGotLiveTvPulse = false;
    remoteNeedsPostLoadSnap = false;
    remoteSyncAnchorSec = 0;
    remoteSyncAnchorLocalMs = 0;
    return { gotFreshLivePulse: false };
  }
  const hasSyncSec = typeof pb.syncTimeSec === 'number' && Number.isFinite(pb.syncTimeSec);
  const syncSec = hasSyncSec ? Math.max(0, Math.min(7200, pb.syncTimeSec)) : null;
  const syncAtMs = pb.syncAt && typeof pb.syncAt.toMillis === 'function' ? pb.syncAt.toMillis() : 0;

  if (remoteAnchorQueueId !== song.queueId) {
    remoteAnchorQueueId = song.queueId;
    remoteGotLiveTvPulse = false;
    remoteNeedsPostLoadSnap = true;
    if (syncSec !== null && syncAtMs > 0) {
      if (syncSec > 0.25) {
        // Mid-song join: cap elapsed estimation to 6s to resist device clock skew; next TV pulse locks exact
        const elapsed = pb.isPlaying ? Math.max(0, Math.min(6, (Date.now() - syncAtMs) / 1000)) : 0;
        remoteSyncAnchorSec = syncSec + elapsed;
        remoteGotLiveTvPulse = true;
      } else {
        remoteSyncAnchorSec = syncSec;
      }
      remoteSyncAnchorLocalMs = Date.now();
      remoteLastSyncAtMs = syncAtMs;
    } else {
      remoteSyncAnchorSec = Math.max(0, Math.min(7200, Number(pb.seekTarget) || 0));
      remoteSyncAnchorLocalMs = Date.now();
      remoteLastSyncAtMs = 0;
    }
    return { gotFreshLivePulse: false };
  }

  if (syncSec !== null && syncAtMs > 0 && syncAtMs !== remoteLastSyncAtMs) {
    remoteLastSyncAtMs = syncAtMs;
    remoteSyncAnchorSec = syncSec;
    remoteSyncAnchorLocalMs = Date.now();
    if (syncSec > 0.05 || !pb.isPlaying) {
      remoteGotLiveTvPulse = true;
      return { gotFreshLivePulse: true };
    }
  }
  return { gotFreshLivePulse: false };
}

function createRemoteYtPlayer() {
  if (remoteYtPlayer || !window.YT?.Player || !document.getElementById('remote-yt-player')) return;
  remoteYtPlayer = new window.YT.Player('remote-yt-player', {
    width: '100%',
    height: '100%',
    playerVars: {
      autoplay: 1,
      mute: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      iv_load_policy: 3,
      cc_load_policy: 0,
    },
    events: {
      onReady: () => {
        remoteYtReady = true;
        remoteYtPlayer.mute?.();
        disableYoutubeCaptions(remoteYtPlayer);
        syncRemoteVideo({ forceSeek: true });
      },
      onApiChange: () => {
        disableYoutubeCaptions(remoteYtPlayer);
      },
      onStateChange: (event) => {
        const st = event.data;
        if (st === 1 || st === 3) {
          remoteYtPlayer?.mute?.();
        }
        if (st === 1 || st === 3 || st === 5) {
          disableYoutubeCaptions(remoteYtPlayer);
        }
        if (st === 2 || st === 3) {
          resetRemotePlaybackRate();
        }
        if (st === 0) {
          resetRemotePlaybackRate();
          remoteEndedQueueId = remoteLoadedQueueId;
          clearTapFallbackTimer();
          btnRemoteTapPlay?.classList.add('hidden');
          if (remoteVideoBadge) remoteVideoBadge.textContent = 'จบเพลงแล้ว';
          return;
        }
        if (st === 1) {
          remoteEndedQueueId = null;
          btnRemoteTapPlay?.classList.add('hidden');
          clearTapFallbackTimer();
          syncRemoteVideo({ fromLivePulse: remoteGotLiveTvPulse });
        }
        // Never call advanceRoomSong from remote on ENDED (0)
      },
      onError: (event) => {
        resetRemotePlaybackRate();
        if (!remoteVideoErrorEl) return;
        const code = event.data;
        remoteVideoErrorEl.textContent = (code === 101 || code === 150)
          ? 'คลิปนี้ปิดการฝังวิดีโอ'
          : 'ไม่สามารถแสดงภาพได้';
        remoteVideoErrorEl.classList.remove('hidden');
        btnRemoteTapPlay?.classList.add('hidden');
        clearTapFallbackTimer();
      },
    },
  });
}

const prevRemoteYtReady = window.onYouTubeIframeAPIReady;
window.onYouTubeIframeAPIReady = () => {
  prevRemoteYtReady?.();
  if (roomData?.currentSong && remoteVideoVisible) {
    createRemoteYtPlayer();
  }
};

function syncRemoteVideo({ forceSeek = false, fromLivePulse = false, deltaHint = 0 } = {}) {
  const song = roomData?.currentSong || null;
  const pb = roomData?.playback || {};

  if (!song) {
    exitRemoteFullscreenIfNeeded();
    clearTapFallbackTimer();
    btnToggleVideo?.classList.add('hidden');
    remoteVideoStage?.classList.add('hidden');
    remoteVideoErrorEl?.classList.add('hidden');
    btnRemoteTapPlay?.classList.add('hidden');
    nowThumb?.classList.add('hidden');
    resetRemotePlaybackRate();
    if (remoteLoadedQueueId !== null && remoteYtReady && remoteYtPlayer) {
      remoteYtPlayer.stopVideo?.();
    }
    remoteLoadedQueueId = null;
    remoteEndedQueueId = null;
    return;
  }

  if (btnToggleVideo) {
    btnToggleVideo.classList.remove('hidden');
    btnToggleVideo.textContent = remoteVideoVisible ? 'ซ่อนภาพ' : 'แสดงภาพ';
  }
  const stNow = remoteYtReady && remoteYtPlayer ? remoteYtPlayer.getPlayerState?.() : undefined;
  const endedNow = stNow === 0 || remoteEndedQueueId === song.queueId;
  if (remoteVideoBadge) {
    if (endedNow) {
      remoteVideoBadge.textContent = 'จบเพลงแล้ว';
    } else if (!pb.isPlaying) {
      remoteVideoBadge.textContent = 'หยุดชั่วคราว';
    } else if (remoteGotLiveTvPulse) {
      remoteVideoBadge.textContent = 'ปิดเสียง · ซิงค์ทีวี';
    } else {
      remoteVideoBadge.textContent = 'ปิดเสียง · รอซิงค์ทีวี';
    }
  }

  if (!remoteVideoVisible) {
    exitRemoteFullscreenIfNeeded();
    clearTapFallbackTimer();
    remoteVideoStage?.classList.add('hidden');
    btnRemoteTapPlay?.classList.add('hidden');
    if (song.thumbnail) {
      nowThumb.src = song.thumbnail;
      nowThumb.classList.remove('hidden');
    } else {
      nowThumb.classList.add('hidden');
    }
    resetRemotePlaybackRate();
    if (remoteYtReady && remoteYtPlayer) {
      remoteYtPlayer.pauseVideo?.();
    }
    return;
  }

  nowThumb?.classList.add('hidden');
  remoteVideoStage?.classList.remove('hidden');
  if (!remoteYtPlayer) {
    createRemoteYtPlayer();
  }
  if (!remoteYtReady || !remoteYtPlayer) return;

  remoteYtPlayer.mute?.();
  disableYoutubeCaptions(remoteYtPlayer);
  const targetSec = getExpectedTvTimeSec();
  const curSeekSeq = Number(pb.seekSeq) || 0;
  const st = remoteYtPlayer.getPlayerState?.();
  let isEnded = st === 0 || remoteEndedQueueId === song.queueId;
  let loadedNow = false;

  if (remoteLoadedQueueId !== song.queueId) {
    remoteLoadedQueueId = song.queueId;
    remoteEndedQueueId = null;
    isEnded = false;
    remoteLastSeekSeq = curSeekSeq;
    loadedNow = true;
    remoteVideoErrorEl?.classList.add('hidden');
    btnRemoteTapPlay?.classList.add('hidden');
    resetRemotePlaybackRate();
    if (pb.isPlaying) {
      remoteYtPlayer.loadVideoById?.({ videoId: song.videoId, startSeconds: targetSec });
    } else {
      remoteYtPlayer.cueVideoById?.({ videoId: song.videoId, startSeconds: targetSec });
    }
  } else if (curSeekSeq > remoteLastSeekSeq) {
    remoteLastSeekSeq = curSeekSeq;
    remoteEndedQueueId = null;
    isEnded = false;
    const seekToSec = Math.max(0, Math.min(7200, Number(pb.seekTarget) || 0));
    remoteSyncAnchorSec = seekToSec;
    remoteSyncAnchorLocalMs = Date.now();
    remoteNeedsPostLoadSnap = true;
    resetRemotePlaybackRate({ settleMs: 900 });
    remoteLastActualSeekAt = Date.now();
    remoteYtPlayer.seekTo?.(Math.max(0, seekToSec + remoteOffsetSec), true);
    disableYoutubeCaptions(remoteYtPlayer);
  } else if (!isEnded && (st === 1 || st === 2 || forceSeek)) {
    const playerCur = Number(remoteYtPlayer.getCurrentTime?.() || 0);
    const signedDrift = targetSec - playerCur;
    const nowMs = Date.now();
    const nudgeRemainingSec = remoteNudgeActive
      ? computeRemainingNudgeSec({
          plannedSec: remoteNudgePlannedSec,
          rate: remoteNudgeRate,
          startedAtMs: remoteNudgeStartedAt,
          nowMs,
        })
      : 0;
    const consumePostLoadSnap = Boolean(!forceSeek && fromLivePulse && remoteNeedsPostLoadSnap && remoteGotLiveTvPulse);
    let availableRates = null;
    try {
      availableRates = typeof remoteYtPlayer.getAvailablePlaybackRates === 'function'
        ? remoteYtPlayer.getAvailablePlaybackRates()
        : null;
    } catch {
      availableRates = null;
    }
    const action = decideRemoteSyncAction({
      signedDrift,
      isPlaying: Boolean(pb.isPlaying),
      playerState: st,
      forceSeek,
      deltaHint,
      fromLivePulse,
      needsPostLoadSnap: remoteNeedsPostLoadSnap,
      gotLiveTvPulse: remoteGotLiveTvPulse,
      nudgeActive: remoteNudgeActive,
      nudgeRemainingSec,
      nowMs,
      lastActualSeekAtMs: remoteLastActualSeekAt,
      settleUntilMs: remoteNudgeSettleUntil,
      availableRates,
    });
    if (consumePostLoadSnap) {
      remoteNeedsPostLoadSnap = false;
    }
    if (action.type === 'cancel_nudge') {
      resetRemotePlaybackRate({ settleMs: 900 });
    } else if (action.type === 'nudge') {
      startRemoteRateNudge(action);
    } else if (action.type === 'seek') {
      resetRemotePlaybackRate({ settleMs: 900 });
      remoteLastActualSeekAt = nowMs;
      remoteYtPlayer.seekTo?.(targetSec, true);
      disableYoutubeCaptions(remoteYtPlayer);
    }
  }

  if (remoteVideoBadge && isEnded) {
    remoteVideoBadge.textContent = 'จบเพลงแล้ว';
  }

  if (pb.isPlaying && !isEnded) {
    if (!loadedNow && st !== 1 && st !== 3) {
      remoteYtPlayer.playVideo?.();
    }
    if (!remoteTapFallbackTimer && st !== 1 && st !== 3) {
      remoteTapFallbackTimer = setTimeout(() => {
        remoteTapFallbackTimer = null;
        if (!remoteVideoVisible || !roomData?.playback?.isPlaying || !remoteYtReady || !remoteYtPlayer) return;
        const curState = remoteYtPlayer.getPlayerState?.();
        if (remoteEndedQueueId === roomData?.currentSong?.queueId || curState === 0) return;
        if (curState !== 1 && curState !== 3 && remoteVideoErrorEl?.classList.contains('hidden')) {
          btnRemoteTapPlay?.classList.remove('hidden');
        }
      }, 1600);
    }
  } else {
    clearTapFallbackTimer();
    btnRemoteTapPlay?.classList.add('hidden');
    if (!pb.isPlaying && (st === 1 || st === 3)) {
      resetRemotePlaybackRate();
      remoteYtPlayer.pauseVideo?.();
    }
  }
}

playPauseIcon.innerHTML = SVG_PLAY;
btnMute.innerHTML = SVG_VOL;

function showToast(text, level = 'info') {
  toastEl.textContent = text;
  toastEl.className = `toast-banner show ${level}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function clampPitch(n) {
  return Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
}

function cleanTitleForKeySearch(title) {
  return String(title || '')
    .replace(/\[.*?\]|\(.*?\)/g, ' ')
    .replace(/official\s*mv|คาราโอเกะ|karaoke|lyrics|เนื้อเพลง/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

// Prevent pinch/gesture/double-tap zoom on mobile while keeping single-finger taps fast
['gesturestart', 'gesturechange', 'gestureend'].forEach((evt) => {
  document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
});
document.addEventListener('touchmove', (e) => {
  if (e.touches && e.touches.length > 1) e.preventDefault();
}, { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

function clearSuggestions() {
  if (suggestTimer) {
    clearTimeout(suggestTimer);
    suggestTimer = null;
  }
  suggestAbort?.abort();
  suggestAbort = null;
  suggestSeq++;
  if (suggestList) {
    suggestList.innerHTML = '';
    suggestList.classList.add('hidden');
  }
}

function renderSuggestions(items) {
  if (!suggestList) return;
  suggestList.innerHTML = '';
  if (!items || items.length === 0) {
    suggestList.classList.add('hidden');
    return;
  }
  for (const text of items.slice(0, 3)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggest-item';
    btn.setAttribute('role', 'option');
    btn.innerHTML = SVG_SEARCH_SM;
    const span = document.createElement('span');
    span.textContent = text;
    btn.appendChild(span);
    btn.addEventListener('click', () => {
      suggestList.querySelectorAll('.suggest-item.active').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      searchInput.value = text;
      if (liveSearchTimer) {
        clearTimeout(liveSearchTimer);
        liveSearchTimer = null;
      }
      searchInput.blur();
      runSearch(text);
    });
    suggestList.appendChild(btn);
  }
  suggestList.classList.remove('hidden');
}

function clearSearchResults({ clearInput = false } = {}) {
  clearSuggestions();
  if (liveSearchTimer) {
    clearTimeout(liveSearchTimer);
    liveSearchTimer = null;
  }
  searchAbort?.abort();
  searchAbort = null;
  searchSeq++;
  lastSearchedKey = '';
  resultsContainer.innerHTML = '';
  resultsContainer.classList.add('hidden');
  if (clearInput) {
    searchInput.value = '';
    searchInput.blur();
  }
}

async function ensureAuth() {
  if (currentUser) return currentUser;
  const user = await signInWithGoogle(authFallback);
  currentUser = user;
  return user;
}

function applyOptimisticPlayback(patch) {
  if (!roomData) return null;
  const prev = { ...(roomData.playback || {}) };
  roomData.playback = { ...prev, ...patch };
  renderRoom();
  return prev;
}

function renderSearchResults(items) {
  resultsContainer.innerHTML = '';
  resultsContainer.classList.remove('hidden');
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ไม่พบเพลง';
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
    sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' · ');

    const actions = document.createElement('div');
    actions.className = 'song-actions';

    const addBtn = document.createElement('button');
    addBtn.className = 'mini-btn primary';
    addBtn.type = 'button';
    addBtn.textContent = 'ต่อคิว';
    addBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        clearSearchResults({ clearInput: true });
        const { startedImmediately } = await addSongToRoom(
          roomId,
          user,
          item,
          'queue',
          queuedSongs,
          roomData?.currentSong,
          roomData,
        );
        showToast(startedImmediately ? 'กำลังเปิดเพลง' : 'เพิ่มเข้าคิวแล้ว', 'success');
      } catch {
        showToast('เพิ่มเพลงไม่สำเร็จ', 'error');
      }
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'mini-btn';
    nextBtn.type = 'button';
    nextBtn.textContent = 'ถัดไป';
    nextBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        clearSearchResults({ clearInput: true });
        await addSongToRoom(roomId, user, item, 'play_next', queuedSongs, roomData?.currentSong, roomData);
        showToast('แทรกคิวถัดไปแล้ว', 'success');
      } catch {
        showToast('แทรกคิวไม่สำเร็จ', 'error');
      }
    });

    const nowBtn = document.createElement('button');
    nowBtn.className = 'mini-btn';
    nowBtn.type = 'button';
    nowBtn.textContent = 'เล่นเลย';
    nowBtn.addEventListener('click', async () => {
      try {
        const user = await ensureAuth();
        if (!user) return;
        clearSearchResults({ clearInput: true });
        await addSongToRoom(roomId, user, item, 'play_now', queuedSongs, roomData?.currentSong, roomData);
        showToast('กำลังเปิดเพลง', 'success');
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
  const pitch = clampPitch(pb.pitchSemitones);
  const volume = Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85;
  const isMuted = Boolean(pb.isMuted);
  const bridgeActive = Boolean(pb.pitchBridgeActive);

  btnTvQr.classList.toggle('active', pb.showQr !== false);

  if (song) {
    nowTitle.textContent = song.title;
    nowStatus.textContent = pb.isPlaying ? 'กำลังเล่น' : 'หยุดชั่วคราว';
    btnReplay.disabled = false;
    btnPlayPause.disabled = false;
    btnSkip.disabled = false;
    playPauseIcon.innerHTML = pb.isPlaying ? SVG_PAUSE : SVG_PLAY;
    playPauseLabel.textContent = pb.isPlaying ? 'หยุด' : 'เล่น';
  } else {
    nowTitle.textContent = 'ยังไม่มีเพลง';
    nowStatus.textContent = '';
    btnReplay.disabled = true;
    btnPlayPause.disabled = true;
    btnSkip.disabled = true;
    playPauseIcon.innerHTML = SVG_PLAY;
    playPauseLabel.textContent = 'เล่น';
  }

  const { gotFreshLivePulse } = updateRemoteSyncAnchor(song, pb);
  syncRemoteVideo({ fromLivePulse: gotFreshLivePulse });

  keyValue.textContent = formatKey(pitch);
  keyValue.classList.toggle('shifted', pitch !== 0);
  keyHint.textContent = pitch === 0 ? 'ต้นฉบับ' : 'semitone';
  btnPitchDown.disabled = pitch <= -6;
  btnPitchUp.disabled = pitch >= 6;
  btnPitchReset.disabled = pitch === 0;

  if (bridgeActive) {
    bridgeStateWrap.className = 'key-bridge-state active';
    bridgeStateDot.className = 'status-dot online';
    bridgeStatusText.textContent = 'เชื่อมแล้ว';
    bridgeWarningBox.classList.add('hidden');
    btnSearchKey.classList.add('hidden');
  } else {
    bridgeStateWrap.className = pitch !== 0 ? 'key-bridge-state warn' : 'key-bridge-state';
    bridgeStateDot.className = pitch !== 0 ? 'status-dot warm' : 'status-dot';
    bridgeStatusText.textContent = 'ยังไม่เชื่อมเสียง';
    if (pitch !== 0) {
      bridgeWarningBox.textContent = 'กดปุ่มคีย์มุมขวาบนจอทีวี เพื่อเชื่อมเสียงเปลี่ยนคีย์สด';
      bridgeWarningBox.classList.remove('hidden');
    } else {
      bridgeWarningBox.classList.add('hidden');
    }
    btnSearchKey.classList.toggle('hidden', !(song && pitch !== 0));
    if (song && pitch !== 0) {
      btnSearchKey.textContent = `หาคลิปคีย์ ${formatKey(pitch)} บน YouTube`;
    }
  }

  volumeSlider.value = isMuted ? 0 : volume;
  volumeLabel.textContent = isMuted ? 'ปิด' : `${volume}%`;
  btnMute.innerHTML = isMuted || volume === 0 ? SVG_MUTE : SVG_VOL;
}

function updateQueueNumbering(orderIds = null) {
  const rows = [...queueList.querySelectorAll('.song-item[data-id]')];
  if (!orderIds) {
    rows.forEach((row, idx) => {
      const titleEl = row.querySelector('.song-title');
      if (titleEl && row.dataset.rawTitle !== undefined) {
        titleEl.textContent = `${idx + 1}. ${row.dataset.rawTitle}`;
      }
    });
    return;
  }
  const byId = new Map(rows.map((r) => [r.dataset.id, r]));
  orderIds.forEach((id, idx) => {
    const row = byId.get(id);
    const titleEl = row?.querySelector('.song-title');
    if (titleEl && row.dataset.rawTitle !== undefined) {
      titleEl.textContent = `${idx + 1}. ${row.dataset.rawTitle}`;
    }
  });
}

function attachQueueDrag(handle, row) {
  handle.addEventListener('pointerdown', (e) => {
    if (queuedSongs.length <= 1 || isDraggingQueue) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const items = [...queueList.querySelectorAll('.song-item[data-id]')];
    const startIdx = items.indexOf(row);
    if (startIdx < 0 || items.length <= 1) return;

    const rects = items.map((el) => el.getBoundingClientRect());
    const midpoints = rects.map((r) => r.top + r.height / 2);
    const startY = e.clientY;
    const pointerId = e.pointerId;
    const prevOrder = items.map((el) => el.dataset.id);
    const minDy = rects[0].top - rects[startIdx].top - 12;
    const maxDy = rects[rects.length - 1].bottom - rects[startIdx].bottom + 12;
    const dragSpan = rects[startIdx].height + 8;

    let targetIdx = startIdx;
    let moved = false;
    isDraggingQueue = true;
    pendingListsRender = false;

    row.classList.add('dragging');
    row.style.transform = 'translate3d(0, 0, 0) scale(1.015)';
    items.forEach((el, i) => {
      if (i !== startIdx) el.classList.add('drag-sibling');
    });

    const preventScroll = (ev) => {
      if (isDraggingQueue) ev.preventDefault();
    };

    const applySiblingShifts = (nextTargetIdx) => {
      items.forEach((el, i) => {
        if (i === startIdx) return;
        let shift = 0;
        if (nextTargetIdx > startIdx && i > startIdx && i <= nextTargetIdx) {
          shift = -dragSpan;
        } else if (nextTargetIdx < startIdx && i >= nextTargetIdx && i < startIdx) {
          shift = dragSpan;
        }
        el.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
      });
      const previewOrder = prevOrder.slice();
      const [movedId] = previewOrder.splice(startIdx, 1);
      previewOrder.splice(nextTargetIdx, 0, movedId);
      updateQueueNumbering(previewOrder);
    };

    const onMove = (ev) => {
      if (!isDraggingQueue) return;
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      ev.preventDefault();
      moved = true;

      const rawDy = ev.clientY - startY;
      const dy = Math.max(minDy, Math.min(maxDy, rawDy));
      row.style.transform = `translate3d(0, ${dy}px, 0) scale(1.015)`;

      const curCenter = midpoints[startIdx] + dy;
      let nextTargetIdx = startIdx;
      if (dy > 0) {
        for (let i = startIdx + 1; i < midpoints.length; i++) {
          if (curCenter > midpoints[i]) nextTargetIdx = i;
        }
      } else if (dy < 0) {
        for (let i = startIdx - 1; i >= 0; i--) {
          if (curCenter < midpoints[i]) nextTargetIdx = i;
        }
      }

      if (nextTargetIdx !== targetIdx) {
        targetIdx = nextTargetIdx;
        applySiblingShifts(targetIdx);
      }
    };

    const onEnd = async (ev) => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('touchmove', preventScroll);

      items.forEach((el) => {
        el.style.transform = '';
        el.classList.remove('dragging', 'drag-sibling');
      });
      isDraggingQueue = false;

      if (moved && targetIdx !== startIdx) {
        const prevQueue = queuedSongs.slice();
        const nextQueue = queuedSongs.slice();
        const [movedSong] = nextQueue.splice(startIdx, 1);
        nextQueue.splice(targetIdx, 0, movedSong);
        queuedSongs = nextQueue;
        const newIds = nextQueue.map((s) => s.id);
        pendingListsRender = false;
        renderLists();
        try {
          await reorderQueueSongs(roomId, newIds);
          showToast('จัดลำดับคิวแล้ว', 'success');
        } catch {
          queuedSongs = prevQueue;
          renderLists();
          showToast('จัดลำดับไม่สำเร็จ', 'error');
        }
      } else if (pendingListsRender) {
        pendingListsRender = false;
        renderLists();
      } else {
        updateQueueNumbering();
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('touchmove', preventScroll, { passive: false });
  });
}

function renderLists() {
  if (isDraggingQueue) {
    pendingListsRender = true;
    return;
  }
  queueCount.textContent = String(queuedSongs.length);
  queueList.innerHTML = '';
  if (queuedSongs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'คิวว่าง';
    queueList.appendChild(empty);
  } else {
    if (queuedSongs.length > 1) {
      const hint = document.createElement('div');
      hint.className = 'queue-drag-hint';
      hint.textContent = 'ลากแถบด้านซ้ายขึ้น-ลงเพื่อจัดลำดับ';
      queueList.appendChild(hint);
    }
    queuedSongs.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'song-item';
      row.dataset.id = item.id;
      row.dataset.rawTitle = item.title;

      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'drag-handle';
      handle.setAttribute('aria-label', 'ลากเพื่อจัดลำดับ');
      handle.title = 'ลากขึ้น-ลงเพื่อจัดลำดับ';
      handle.disabled = queuedSongs.length <= 1;
      handle.innerHTML = SVG_GRIP;
      attachQueueDrag(handle, row);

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
      sub.textContent = [item.channel, item.durationText, item.requestedBy].filter(Boolean).join(' · ');

      meta.append(title, sub);
      row.append(handle, img, meta);

      if (currentUser) {
        const delBtn = document.createElement('button');
        delBtn.className = 'queue-del-btn';
        delBtn.type = 'button';
        delBtn.setAttribute('aria-label', 'ลบออกจากคิว');
        delBtn.title = 'ลบออกจากคิว';
        delBtn.innerHTML = SVG_TRASH;
        delBtn.addEventListener('click', async () => {
          const prevQueue = queuedSongs;
          queuedSongs = queuedSongs.filter((s) => s.id !== item.id);
          renderLists();
          try {
            await removeQueueSong(roomId, item.id);
            showToast('ลบเพลงแล้ว', 'success');
          } catch {
            queuedSongs = prevQueue;
            renderLists();
            showToast('ลบเพลงไม่สำเร็จ', 'error');
          }
        });
        row.appendChild(delBtn);
      }

      queueList.appendChild(row);
    });
  }

  historyCount.textContent = String(historySongs.length);
  historyList.innerHTML = '';
  if (historySongs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'ยังไม่มีประวัติ';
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
      sub.textContent = [item.channel, item.durationText].filter(Boolean).join(' · ');
      const actions = document.createElement('div');
      actions.className = 'song-actions';
      const againBtn = document.createElement('button');
      againBtn.className = 'mini-btn primary';
      againBtn.type = 'button';
      againBtn.textContent = 'ร้องซ้ำ';
      againBtn.addEventListener('click', async () => {
        try {
          const user = await ensureAuth();
          if (!user) return;
          await addSongToRoom(roomId, user, item, 'queue', queuedSongs, roomData?.currentSong, roomData);
          showToast('เพิ่มเข้าคิวแล้ว', 'success');
        } catch {
          showToast('เพิ่มเพลงไม่สำเร็จ', 'error');
        }
      });
      actions.appendChild(againBtn);
      meta.append(title, sub, actions);
      row.append(img, meta);

      if (currentUser) {
        const delBtn = document.createElement('button');
        delBtn.className = 'queue-del-btn';
        delBtn.type = 'button';
        delBtn.setAttribute('aria-label', 'ลบออกจากประวัติ');
        delBtn.title = 'ลบออกจากประวัติ';
        delBtn.innerHTML = SVG_TRASH;
        delBtn.addEventListener('click', async () => {
          const prevHist = historySongs;
          historySongs = historySongs.filter((s) => s.id !== item.id);
          renderLists();
          try {
            await removeQueueSong(roomId, item.id);
            showToast('ลบออกจากประวัติแล้ว', 'success');
          } catch {
            historySongs = prevHist;
            renderLists();
            showToast('ลบไม่สำเร็จ', 'error');
          }
        });
        row.appendChild(delBtn);
      }

      historyList.appendChild(row);
    });
  }
}

async function runSearch(overrideQuery = null, overrideMode = null, pitch = 0, { live = false } = {}) {
  const q = (overrideQuery ?? searchInput.value).trim();
  if (!q) {
    if (!live) searchInput.focus();
    return;
  }
  if (live && !currentUser) return;

  const mode = overrideMode || filterMode;
  const reqKey = `${q}|${mode}|${pitch}`;
  if (live && reqKey === lastSearchedKey) return;

  searchAbort?.abort();
  const controller = new AbortController();
  searchAbort = controller;
  const mySeq = ++searchSeq;

  if (!live) {
    btnSearch.disabled = true;
    btnSearch.textContent = '...';
  }
  try {
    const user = live ? currentUser : await ensureAuth();
    if (!user || mySeq !== searchSeq) return;
    const res = await authFetch(
      `/api/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(mode)}&pitch=${encodeURIComponent(pitch)}`,
      { signal: controller.signal },
    );
    const data = await res.json();
    if (mySeq !== searchSeq) return;
    if (live && searchInput.value.trim() !== q) return;
    if (!res.ok) throw new Error(data.message || 'ค้นหาไม่สำเร็จ');
    lastSearchedKey = reqKey;
    renderSearchResults(data.items);
  } catch (err) {
    if (err?.name === 'AbortError' || mySeq !== searchSeq) return;
    if (!live) showToast(err.message || 'ค้นหาไม่สำเร็จ', 'error');
  } finally {
    if (!live && mySeq === searchSeq) {
      btnSearch.disabled = false;
      btnSearch.innerHTML = SVG_SEARCH;
    }
    if (searchAbort === controller) {
      searchAbort = null;
    }
  }
}

function scheduleTypeahead() {
  const q = searchInput.value.trim();
  if (!q) {
    clearSearchResults();
    return;
  }
  if (suggestTimer) {
    clearTimeout(suggestTimer);
    suggestTimer = null;
  }
  if (liveSearchTimer) {
    clearTimeout(liveSearchTimer);
    liveSearchTimer = null;
  }
  if (!currentUser) return;

  suggestTimer = setTimeout(async () => {
    suggestAbort?.abort();
    const controller = new AbortController();
    suggestAbort = controller;
    const mySeq = ++suggestSeq;
    try {
      const res = await authFetch(`/api/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      if (!res.ok || mySeq !== suggestSeq || searchInput.value.trim() !== q) return;
      const data = await res.json();
      if (mySeq !== suggestSeq || searchInput.value.trim() !== q) return;
      renderSuggestions(data.items);
    } catch {
      // Ignore abort or suggestion network errors
    } finally {
      if (suggestAbort === controller) {
        suggestAbort = null;
      }
    }
  }, 160);

  if (q.length >= 2) {
    liveSearchTimer = setTimeout(() => {
      runSearch(q, null, 0, { live: true });
    }, 420);
  }
}

async function runQuickAdd() {
  if (liveSearchTimer) {
    clearTimeout(liveSearchTimer);
    liveSearchTimer = null;
  }
  clearSuggestions();
  const q = searchInput.value.trim();
  if (!q) {
    showToast('พิมพ์ชื่อเพลงก่อน', 'error');
    searchInput.focus();
    return;
  }
  btnQuickAdd.disabled = true;
  const origText = btnQuickAdd.textContent;
  btnQuickAdd.textContent = 'กำลังค้นหา...';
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
    const { startedImmediately } = await addSongToRoom(
      roomId,
      user,
      data.chosen,
      'queue',
      queuedSongs,
      roomData?.currentSong,
      roomData,
    );
    showToast(startedImmediately ? 'กำลังเปิดเพลง' : 'เพิ่มเข้าคิวแล้ว', 'success');
    clearSearchResults({ clearInput: true });
  } catch (err) {
    showToast(err.message || 'ไม่พบเพลง', 'error');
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
    connText.textContent = 'ไม่มีห้อง';
    showToast('ไม่พบรหัสห้อง', 'error');
    return;
  }
  try {
    const joined = await joinRoom(user, roomId);
    if (!joined) {
      connDot.className = 'status-dot offline';
      connText.textContent = 'ไม่พบห้อง';
      showToast('ไม่พบห้องนี้', 'error');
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
searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (liveSearchTimer) {
    clearTimeout(liveSearchTimer);
    liveSearchTimer = null;
  }
  searchInput.blur();
  runSearch();
});
searchInput.addEventListener('input', scheduleTypeahead);
searchInput.addEventListener('search', () => {
  if (!searchInput.value.trim()) clearSearchResults();
});
btnQuickAdd.addEventListener('click', runQuickAdd);

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    filterPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    filterMode = pill.dataset.mode || 'karaoke';
    lastSearchedKey = '';
    if (searchInput.value.trim()) runSearch();
    else clearSearchResults();
  });
});

btnReplay.addEventListener('click', () => {
  if (!roomData) return;
  remoteSyncAnchorSec = 0;
  remoteSyncAnchorLocalMs = Date.now();
  const prev = applyOptimisticPlayback({ seekTarget: 0, isPlaying: true, syncTimeSec: 0 });
  updateRoomPlayback(roomId, {
    seekSeq: (prev?.seekSeq || 0) + 1,
    seekTarget: 0,
    isPlaying: true,
    syncTimeSec: 0,
  }, prev).catch(() => {});
});

btnPlayPause.addEventListener('click', () => {
  if (!roomData) return;
  const nextPlay = !roomData.playback?.isPlaying;
  const prev = applyOptimisticPlayback({ isPlaying: nextPlay });
  updateRoomPlayback(roomId, { isPlaying: nextPlay }, prev).catch(() => {});
});

btnSkip.addEventListener('click', () => {
  if (!roomData) return;
  advanceRoomSong(roomId, null, {
    roomSnapshot: roomData,
    nextItem: queuedSongs[0] || null,
  }).catch(() => {});
});

btnPitchDown.addEventListener('click', () => {
  if (!roomData) return;
  const cur = clampPitch(roomData.playback?.pitchSemitones);
  const next = clampPitch(cur - 1);
  if (next === cur) return;
  if (!roomData.playback?.pitchBridgeActive && cur === 0) {
    showToast('กดปุ่มคีย์บนจอทีวีเพื่อเชื่อมเสียง', 'warn');
  }
  const prev = applyOptimisticPlayback({ pitchSemitones: next });
  updateRoomPlayback(roomId, { pitchSemitones: next }, prev).catch(() => {});
});

btnPitchUp.addEventListener('click', () => {
  if (!roomData) return;
  const cur = clampPitch(roomData.playback?.pitchSemitones);
  const next = clampPitch(cur + 1);
  if (next === cur) return;
  if (!roomData.playback?.pitchBridgeActive && cur === 0) {
    showToast('กดปุ่มคีย์บนจอทีวีเพื่อเชื่อมเสียง', 'warn');
  }
  const prev = applyOptimisticPlayback({ pitchSemitones: next });
  updateRoomPlayback(roomId, { pitchSemitones: next }, prev).catch(() => {});
});

btnPitchReset.addEventListener('click', () => {
  if (!roomData) return;
  const prev = applyOptimisticPlayback({ pitchSemitones: 0 });
  updateRoomPlayback(roomId, { pitchSemitones: 0 }, prev).catch(() => {});
});

btnSearchKey.addEventListener('click', () => {
  if (!roomData?.currentSong) return;
  const cleaned = cleanTitleForKeySearch(roomData.currentSong.title);
  const p = clampPitch(roomData.playback?.pitchSemitones);
  searchInput.value = cleaned;
  runSearch(cleaned, 'key', p);
});

btnMute.addEventListener('click', () => {
  if (!roomData) return;
  const nextMuted = !roomData.playback?.isMuted;
  const prev = applyOptimisticPlayback({ isMuted: nextMuted });
  updateRoomPlayback(roomId, { isMuted: nextMuted }, prev).catch(() => {});
});

volumeSlider.addEventListener('input', () => {
  const val = Number(volumeSlider.value);
  volumeLabel.textContent = val === 0 ? 'ปิด' : `${val}%`;
  btnMute.innerHTML = val === 0 ? SVG_MUTE : SVG_VOL;
});

volumeSlider.addEventListener('change', () => {
  if (!roomData) return;
  const val = Number(volumeSlider.value);
  const prev = applyOptimisticPlayback({ volume: val, isMuted: val === 0 });
  updateRoomPlayback(roomId, { volume: val, isMuted: val === 0 }, prev).catch(() => {});
});

btnTvQr.addEventListener('click', () => {
  if (!roomData) return;
  const nextShow = roomData.playback?.showQr === false;
  const prev = applyOptimisticPlayback({ showQr: nextShow });
  updateRoomPlayback(roomId, { showQr: nextShow }, prev).catch(() => {});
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
    showToast('คัดลอกแล้ว', 'success');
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

connText.textContent = roomId || '----';
authBannerText.textContent = isValidRoomId(roomId)
  ? `เข้าสู่ระบบเพื่อเข้าห้อง ${roomId}`
  : 'เข้าสู่ระบบด้วย Google';

btnToggleVideo?.addEventListener('click', () => {
  remoteVideoVisible = !remoteVideoVisible;
  try {
    localStorage.setItem('kt_remote_show_video', remoteVideoVisible ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  renderRoom();
  if (remoteVideoVisible) {
    syncRemoteVideo({ forceSeek: true });
  }
});

function adjustRemoteSyncOffset(delta) {
  const prevOffset = remoteOffsetSec;
  remoteOffsetSec = Math.max(-2, Math.min(2, Math.round((remoteOffsetSec + delta) * 10) / 10));
  const appliedDelta = Math.round((remoteOffsetSec - prevOffset) * 10) / 10;
  try {
    localStorage.setItem('kt_remote_sync_offset', String(remoteOffsetSec));
  } catch {
    // Ignore storage errors
  }
  renderSyncOffsetButton();
  syncRemoteVideo({ forceSeek: true, deltaHint: appliedDelta });
  if (remoteOffsetSec === 0) {
    showToast('รีเซ็ตเวลา 0 วิ', 'success');
  } else {
    const sign = remoteOffsetSec > 0 ? '+' : '−';
    showToast(`ปรับเวลา ${sign}${Math.abs(remoteOffsetSec).toFixed(1)} วิ`, 'success');
  }
}

btnRemoteSyncMinus?.addEventListener('click', () => adjustRemoteSyncOffset(-0.2));
btnRemoteSyncPlus?.addEventListener('click', () => adjustRemoteSyncOffset(0.2));

btnRemoteResync?.addEventListener('click', () => {
  syncRemoteVideo({ forceSeek: true });
  showToast('ซิงค์เวลาแล้ว', 'success');
});

btnRemoteFullscreen?.addEventListener('click', async () => {
  if (!remoteVideoStage) return;
  if (isRemoteFullscreenActive()) {
    exitRemoteFullscreenIfNeeded();
    return;
  }
  const reqFs = remoteVideoStage.requestFullscreen || remoteVideoStage.webkitRequestFullscreen;
  if (reqFs) {
    try {
      await reqFs.call(remoteVideoStage);
      updateFullscreenButtonLabel();
      return;
    } catch {
      // Fallback to viewport-fixed fullscreen mode
    }
  }
  remotePseudoFullscreen = true;
  remoteVideoStage.classList.add('is-fullscreen');
  updateFullscreenButtonLabel();
});

document.addEventListener('fullscreenchange', updateFullscreenButtonLabel);
document.addEventListener('webkitfullscreenchange', updateFullscreenButtonLabel);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && remotePseudoFullscreen) {
    exitRemoteFullscreenIfNeeded();
  }
});

btnRemoteTapPlay?.addEventListener('click', () => {
  btnRemoteTapPlay.classList.add('hidden');
  clearTapFallbackTimer();
  if (!remoteYtReady || !remoteYtPlayer) return;
  if (remoteEndedQueueId && remoteEndedQueueId === roomData?.currentSong?.queueId) return;
  remoteYtPlayer.mute?.();
  resetRemotePlaybackRate({ settleMs: 900 });
  remoteYtPlayer.seekTo?.(getExpectedTvTimeSec(), true);
  disableYoutubeCaptions(remoteYtPlayer);
  remoteYtPlayer.playVideo?.();
});

setInterval(() => {
  if (!remoteVideoVisible || !roomData?.currentSong || document.visibilityState !== 'visible') return;
  if (!remoteYtReady || !remoteYtPlayer) return;
  syncRemoteVideo();
}, 1000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    resetRemotePlaybackRate();
    return;
  }
  if (remoteVideoVisible && roomData?.currentSong) {
    syncRemoteVideo({ forceSeek: true });
  }
});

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
